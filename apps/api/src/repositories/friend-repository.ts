import { createHash, randomBytes } from "node:crypto";
import mongoose, { type Model } from "mongoose";
import { isDuplicateKey } from "./mongo-errors.js";

/** One row per pair. An invite has no addressee until someone signs up and claims its token. */
export interface Friendship {
  id: string;
  requesterId: string;
  addresseeId: string | null;
  /** Set with `addresseeId` while pending: a request sent by email, hidden from its sender. */
  inviteEmail: string | null;
  status: "pending" | "accepted";
}

interface FriendshipDocument extends Omit<Friendship, "id"> {
  inviteTokenHash: string | null;
  /** Both user ids, sorted: one row per pair whichever side asked. Null on unclaimed invites. */
  pairKey: string | null;
}

const schema = new mongoose.Schema<FriendshipDocument>(
  {
    requesterId: { type: String, required: true },
    addresseeId: { type: String, default: null },
    inviteEmail: { type: String, default: null, lowercase: true, trim: true },
    inviteTokenHash: { type: String, default: null },
    pairKey: { type: String, default: null },
    status: { type: String, enum: ["pending", "accepted"], required: true },
  },
  { timestamps: true },
);
schema.index(
  { requesterId: 1, addresseeId: 1 },
  { unique: true, partialFilterExpression: { addresseeId: { $type: "string" } } },
);
schema.index({ addresseeId: 1 });
// The partial index above skips unclaimed invites, so `requesterId` alone (the $or in `mine`) needs its own.
schema.index({ requesterId: 1 });
schema.index(
  { pairKey: 1 },
  { unique: true, partialFilterExpression: { pairKey: { $type: "string" } } },
);
schema.index(
  { inviteTokenHash: 1 },
  { unique: true, partialFilterExpression: { inviteTokenHash: { $type: "string" } } },
);
// One open invite per email. $type "null" is an unclaimed invite; a claimed one may be sent again.
schema.index(
  { requesterId: 1, inviteEmail: 1 },
  {
    unique: true,
    partialFilterExpression: { addresseeId: { $type: "null" }, inviteEmail: { $type: "string" } },
  },
);
export const FriendshipModel =
  (mongoose.models.Friendship as Model<FriendshipDocument> | undefined) ??
  mongoose.model<FriendshipDocument>("Friendship", schema);

/**
 * Keeps only the newest of the open invites one person sent to one email, then builds the unique
 * index that stops new duplicates (it can't be built while there are any). Safe to repeat.
 */
export async function removeDuplicateInvites() {
  const repeated = await FriendshipModel.aggregate<{ ids: mongoose.Types.ObjectId[] }>([
    { $match: { addresseeId: { $type: "null" }, inviteEmail: { $type: "string" } } },
    { $sort: { updatedAt: -1 } },
    {
      $group: {
        _id: { from: "$requesterId", email: "$inviteEmail" },
        ids: { $push: "$_id" },
      },
    },
    { $match: { "ids.1": { $exists: true } } },
  ]);
  const extra = repeated.flatMap(({ ids }) => ids.slice(1));
  // Still unclaimed: someone may have just accepted one.
  if (extra.length) await FriendshipModel.deleteMany({ _id: { $in: extra }, addresseeId: null });
  await FriendshipModel.createIndexes();
}

export const hashToken = (token: string) => createHash("sha256").update(token).digest("hex");
export const pairKey = (a: string, b: string) => [a, b].sort().join(":");

export interface FriendRepository {
  /** Every row the user is part of, as requester or addressee. */
  list(userId: string): Promise<Friendship[]>;
  /** One row by id, only if the user is part of it. */
  find(id: string, userId: string): Promise<Friendship | null>;
  /** The row between two users, in either direction. */
  between(a: string, b: string): Promise<Friendship | null>;
  /**
   * Null when the two users already have a row, in either direction.
   * `email`: what the requester typed, when they added the person by email.
   */
  request(from: string, to: string, email?: string): Promise<Friendship | null>;
  /** The sender now also asked by @handle, so they may see the request. Null when it is gone. */
  showRequest(id: string): Promise<Friendship | null>;
  /** Cancels the request behind an invite entry, if that email has an account. */
  dropHiddenRequest(from: string, email: string): Promise<void>;
  /** Creates or refreshes an email invite; returns the new token (only its hash is stored). */
  invite(from: string, email: string): Promise<string>;
  /** Deletes the unclaimed invite `from` sent to this email, if any. */
  dropInvite(from: string, email: string): Promise<void>;
  /** Only the addressee of a pending request can accept it. */
  accept(id: string, userId: string): Promise<Friendship | null>;
  /** Either side can decline, cancel or unfriend. Returns the removed row. */
  remove(id: string, userId: string): Promise<Friendship | null>;
  /** The unclaimed invite behind a token, unless `userId` sent it. */
  findInvite(token: string, userId: string): Promise<Friendship | null>;
  /** Accepts a request already waiting between the two; null if they are friends already. */
  claimInvite(token: string, userId: string): Promise<Friendship | null>;
  friendIds(userId: string): Promise<string[]>;
}

type Lean = FriendshipDocument & { _id: unknown };
const toFriendship = (doc: Lean): Friendship => ({
  id: String(doc._id),
  requesterId: doc.requesterId,
  addresseeId: doc.addresseeId ?? null,
  inviteEmail: doc.inviteEmail ?? null,
  status: doc.status,
});
/** An invite link stops working this long after it was sent (re-inviting sends a fresh one). */
export const INVITE_MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;
const inviteFilter = (token: string, userId: string) => ({
  // $type repeats the partial index's filter; without it the planner cannot use the index and scans.
  inviteTokenHash: { $eq: hashToken(token), $type: "string" as const },
  requesterId: { $ne: userId },
  updatedAt: { $gte: new Date(Date.now() - INVITE_MAX_AGE_MS) },
});
const pair = (a: string, b: string) => ({
  $or: [
    { requesterId: a, addresseeId: b },
    { requesterId: b, addresseeId: a },
  ],
});
const mine = (userId: string) => ({ $or: [{ requesterId: userId }, { addresseeId: userId }] });

export class MongooseFriendRepository implements FriendRepository {
  async list(userId: string) {
    return (await FriendshipModel.find(mine(userId)).lean<Lean[]>().exec()).map(toFriendship);
  }
  async find(id: string, userId: string) {
    if (!mongoose.isValidObjectId(id)) return null;
    const doc = await FriendshipModel.findOne({ _id: id, ...mine(userId) })
      .lean<Lean>()
      .exec();
    return doc ? toFriendship(doc) : null;
  }
  async between(a: string, b: string) {
    const doc = await FriendshipModel.findOne(pair(a, b)).lean<Lean>().exec();
    return doc ? toFriendship(doc) : null;
  }
  async request(from: string, to: string, email?: string) {
    try {
      const doc = await FriendshipModel.create({
        requesterId: from,
        addresseeId: to,
        inviteEmail: email ?? null,
        pairKey: pairKey(from, to),
        status: "pending",
      });
      return toFriendship(doc.toObject() as Lean);
    } catch (error) {
      if (isDuplicateKey(error)) return null;
      throw error;
    }
  }
  async showRequest(id: string) {
    const doc = await FriendshipModel.findOneAndUpdate(
      { _id: id, status: "pending" },
      { $set: { inviteEmail: null } },
      { returnDocument: "after" },
    )
      .lean<Lean>()
      .exec();
    return doc ? toFriendship(doc) : null;
  }
  async dropHiddenRequest(from: string, email: string) {
    await FriendshipModel.deleteMany({
      requesterId: from,
      addresseeId: { $ne: null },
      inviteEmail: email.toLowerCase(),
      status: "pending",
    }).exec();
  }
  async invite(from: string, email: string) {
    const token = randomBytes(24).toString("base64url");
    const save = () =>
      FriendshipModel.updateOne(
        { requesterId: from, addresseeId: null, inviteEmail: email.toLowerCase() },
        { $set: { inviteTokenHash: hashToken(token), status: "pending" } },
        { upsert: true },
      ).exec();
    // Two at once can both try to insert; the one refused then finds the other's row.
    await save().catch((error: unknown) => {
      if (isDuplicateKey(error)) return save();
      throw error;
    });
    return token;
  }
  async dropInvite(from: string, email: string) {
    await FriendshipModel.deleteMany({
      requesterId: from,
      addresseeId: null,
      inviteEmail: email.toLowerCase(),
    }).exec();
  }
  async accept(id: string, userId: string) {
    if (!mongoose.isValidObjectId(id)) return null;
    const doc = await FriendshipModel.findOneAndUpdate(
      { _id: id, addresseeId: userId, status: "pending" },
      { $set: { status: "accepted" } },
      { returnDocument: "after" },
    )
      .lean<Lean>()
      .exec();
    return doc ? toFriendship(doc) : null;
  }
  async remove(id: string, userId: string) {
    if (!mongoose.isValidObjectId(id)) return null;
    const doc = await FriendshipModel.findOneAndDelete({ _id: id, ...mine(userId) })
      .lean<Lean>()
      .exec();
    return doc ? toFriendship(doc) : null;
  }
  async findInvite(token: string, userId: string) {
    const doc = await FriendshipModel.findOne(inviteFilter(token, userId)).lean<Lean>().exec();
    return doc ? toFriendship(doc) : null;
  }
  async claimInvite(token: string, userId: string) {
    const invite = await this.findInvite(token, userId);
    if (!invite) return null;
    // The two already have a row: the invite is spent, and a request still waiting there is accepted.
    const spend = async () => {
      const accepted = await FriendshipModel.findOneAndUpdate(
        { ...pair(invite.requesterId, userId), status: "pending" },
        { $set: { status: "accepted" } },
        { returnDocument: "after" },
      )
        .lean<Lean>()
        .exec();
      await FriendshipModel.deleteOne({ _id: invite.id }).exec();
      return accepted ? toFriendship(accepted) : null;
    };
    // Rows from before pairKey existed have none, so check directly; the index covers races.
    if (await this.between(invite.requesterId, userId)) return spend();
    try {
      const doc = await FriendshipModel.findOneAndUpdate(
        inviteFilter(token, userId),
        {
          $set: {
            addresseeId: userId,
            pairKey: pairKey(invite.requesterId, userId),
            status: "accepted",
            inviteTokenHash: null,
          },
        },
        { returnDocument: "after" },
      )
        .lean<Lean>()
        .exec();
      return doc ? toFriendship(doc) : null;
    } catch (error) {
      if (!isDuplicateKey(error)) throw error;
      return spend();
    }
  }
  async friendIds(userId: string) {
    const rows = await FriendshipModel.find({ ...mine(userId), status: "accepted" })
      .lean<Lean[]>()
      .exec();
    return rows.map((row) => (row.requesterId === userId ? row.addresseeId! : row.requesterId));
  }
}
