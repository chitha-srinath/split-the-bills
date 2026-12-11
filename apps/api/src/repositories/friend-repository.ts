import { createHash, randomBytes } from "node:crypto";
import mongoose, { type Model } from "mongoose";

/** One row per pair. An invite has no addressee until someone signs up and claims its token. */
export interface Friendship {
  id: string;
  requesterId: string;
  addresseeId: string | null;
  inviteEmail: string | null;
  status: "pending" | "accepted";
}

interface FriendshipDocument extends Omit<Friendship, "id"> {
  inviteTokenHash: string | null;
}

const schema = new mongoose.Schema<FriendshipDocument>(
  {
    requesterId: { type: String, required: true },
    addresseeId: { type: String, default: null },
    inviteEmail: { type: String, default: null, lowercase: true, trim: true },
    inviteTokenHash: { type: String, default: null },
    status: { type: String, enum: ["pending", "accepted"], required: true },
  },
  { timestamps: true },
);
schema.index(
  { requesterId: 1, addresseeId: 1 },
  { unique: true, partialFilterExpression: { addresseeId: { $type: "string" } } },
);
schema.index({ addresseeId: 1 });
schema.index(
  { inviteTokenHash: 1 },
  { unique: true, partialFilterExpression: { inviteTokenHash: { $type: "string" } } },
);
export const FriendshipModel =
  (mongoose.models.Friendship as Model<FriendshipDocument> | undefined) ??
  mongoose.model<FriendshipDocument>("Friendship", schema);

export const hashToken = (token: string) => createHash("sha256").update(token).digest("hex");

export interface FriendRepository {
  /** Every row the user is part of, as requester or addressee. */
  list(userId: string): Promise<Friendship[]>;
  /** The row between two users, in either direction. */
  between(a: string, b: string): Promise<Friendship | null>;
  request(from: string, to: string): Promise<Friendship>;
  /** Creates or refreshes an email invite; returns the new token (only its hash is stored). */
  invite(from: string, email: string): Promise<string>;
  /** Only the addressee of a pending request can accept it. */
  accept(id: string, userId: string): Promise<Friendship | null>;
  /** Either side can decline, cancel or unfriend. Returns the removed row. */
  remove(id: string, userId: string): Promise<Friendship | null>;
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
const mine = (userId: string) => ({ $or: [{ requesterId: userId }, { addresseeId: userId }] });

export class MongooseFriendRepository implements FriendRepository {
  async list(userId: string) {
    return (await FriendshipModel.find(mine(userId)).lean<Lean[]>().exec()).map(toFriendship);
  }
  async between(a: string, b: string) {
    const doc = await FriendshipModel.findOne({
      $or: [
        { requesterId: a, addresseeId: b },
        { requesterId: b, addresseeId: a },
      ],
    })
      .lean<Lean>()
      .exec();
    return doc ? toFriendship(doc) : null;
  }
  async request(from: string, to: string) {
    const doc = await FriendshipModel.create({
      requesterId: from,
      addresseeId: to,
      status: "pending",
    });
    return toFriendship(doc.toObject() as Lean);
  }
  async invite(from: string, email: string) {
    const token = randomBytes(24).toString("base64url");
    await FriendshipModel.updateOne(
      { requesterId: from, addresseeId: null, inviteEmail: email.toLowerCase() },
      { $set: { inviteTokenHash: hashToken(token), status: "pending" } },
      { upsert: true },
    ).exec();
    return token;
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
  async claimInvite(token: string, userId: string) {
    const filter = { inviteTokenHash: hashToken(token), requesterId: { $ne: userId } };
    const invite = await FriendshipModel.findOne(filter).lean<Lean>().exec();
    if (!invite) return null;
    // Already friends another way: the invite is spent, keep the existing row.
    if (await this.between(invite.requesterId, userId)) {
      await FriendshipModel.deleteOne({ _id: invite._id }).exec();
      return null;
    }
    const doc = await FriendshipModel.findOneAndUpdate(
      filter,
      { $set: { addresseeId: userId, status: "accepted", inviteTokenHash: null } },
      { returnDocument: "after" },
    )
      .lean<Lean>()
      .exec();
    return doc ? toFriendship(doc) : null;
  }
  async friendIds(userId: string) {
    const rows = await FriendshipModel.find({ ...mine(userId), status: "accepted" })
      .lean<Lean[]>()
      .exec();
    return rows.map((row) => (row.requesterId === userId ? row.addresseeId! : row.requesterId));
  }
}
