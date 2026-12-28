import { randomBytes } from "node:crypto";
import mongoose, { type Model, type QueryFilter } from "mongoose";
import {
  BILL_CATEGORIES,
  DEFAULT_CURRENCY,
  MAX_BILL_PHOTO_BYTES,
  MAX_BILL_PHOTOS,
  carrySettled,
  computeBillSplits,
  formatCurrency,
  normalizeLegacyBill,
  type Bill,
  type BillCategory,
  type CreateBillInput,
  type LegacyBillRecord,
  type PhotoUpload,
  type PublicBillSummary,
  type SettleBillInput,
  type ShareBillInput,
} from "@bill-splitter/core";
import { BillModel, type BillDocument } from "../models/bill.js";
import { isDuplicateKey } from "./mongo-errors.js";
import { BillPhotoModel, type BillPhotoDocument } from "../models/bill-photo.js";
import type { PhotoStorage, StoredPhoto } from "../photo-storage.js";

const { isValidObjectId } = mongoose;

const VALID_BILL_CATEGORIES = new Set<string>(BILL_CATEGORIES);

function normalizeCategory(category: unknown): BillCategory | undefined {
  if (typeof category !== "string") {
    return undefined;
  }
  return VALID_BILL_CATEGORIES.has(category) ? (category as BillCategory) : undefined;
}

export class RepositoryValidationError extends Error {
  readonly issues?: Array<{ path: string; message: string }>;

  constructor(message: string, issues?: Array<{ path: string; message: string }>) {
    super(message);
    this.name = "RepositoryValidationError";
    this.issues = issues;
  }
}

/** Refuses to settle a different debt than the user agreed to: the bill was edited meanwhile. */
export function checkAgreedShare(bill: Bill, participant: string, agreed: SettleBillInput) {
  const share = bill.splits?.find((split) => split.participant === participant);
  if (!share) return;
  const { amount = share.amount, currency = bill.currency, paidBy = bill.paidBy } = agreed;
  if (amount === share.amount && currency === bill.currency && paidBy === bill.paidBy) return;
  throw new RepositoryValidationError(
    `This bill has changed: ${participant}'s share is now ${formatCurrency(share.amount, bill.currency)}, owed to ${bill.paidBy}. Check it, then try again.`,
  );
}

/** A bill document as `.lean()` or `.toObject()` returns it. */
type StoredBill = Omit<LegacyBillRecord, "id"> & {
  _id: unknown;
  userId?: string;
  groupOwnerId?: string | null;
  updatedAt?: Date;
};

export function toBill(document: StoredBill): Bill {
  // An unknown stored category is dropped rather than shown.
  const category = normalizeCategory(document.category);
  return {
    ...normalizeLegacyBill({ ...document, id: String(document._id), category }),
    ...(document.userId ? { createdBy: document.userId } : {}),
    ...(document.groupOwnerId ? { groupOwnerId: document.groupOwnerId } : {}),
  };
}

/** Share links belong to whoever added the bill; nobody else in the group sees them. */
export const hideShareToken = (bill: Bill, viewerId: string): Bill =>
  bill.createdBy === viewerId ? bill : { ...bill, shareToken: null };

export function toPublicBillSummary(bill: Bill): PublicBillSummary {
  return {
    id: bill.id,
    title: bill.title,
    totalAmount: bill.totalAmount,
    currency: bill.currency,
    paidBy: bill.paidBy,
    splitMode: bill.splitMode,
    splits: bill.splits ? bill.splits.map((s) => ({ ...s })) : undefined,
    participants: [...bill.participants],
    group: bill.group ?? null,
    ...(bill.category !== undefined ? { category: bill.category } : {}),
    createdAt: bill.createdAt,
  };
}

/** A signed upload works for an hour; after that an unconfirmed one is abandoned. */
export const UPLOAD_WINDOW_MS = 60 * 60 * 1000;
/** How often an edit starts over because the bill changed while it was being worked out. */
const UPDATE_ATTEMPTS = 5;
/** $type repeats the partial index's filter; without it the planner cannot use the index and scans every bill. */
const inGroupsOf = (ownerId: string) => ({ $eq: ownerId, $type: "string" as const });
export const receiptKey = (photoId: string) => `splinzu/receipts/${photoId}`;

/** The stored fields that come straight from what the user typed, for a new bill and an edit alike. */
function billFields(input: CreateBillInput) {
  const currency = input.currency ?? DEFAULT_CURRENCY;
  const splitMode = input.splitMode ?? "equal";
  return {
    title: input.title,
    totalAmount: input.totalAmount,
    participants: [...input.participants],
    currency,
    paidBy: input.paidBy,
    splitMode,
    splits: computeBillSplits({ ...input, currency, splitMode }),
    group: input.group ?? null,
    ...(input.category !== undefined ? { category: input.category } : {}),
  };
}

export interface BillRepository {
  /** Bills the user added, plus bills others added to the user's own groups, newest first. */
  listByUser(userId: string): Promise<Bill[]>;
  /** Each group's bills, whoever added them, newest first: one list per input, in input order. */
  listGroups(groups: ReadonlyArray<{ ownerId: string; name: string }>): Promise<Bill[][]>;
  /** True when any of the user's bills is filed under their own group with this name. */
  hasGroup(userId: string, group: string): Promise<boolean>;
  /** Every distinct name of the user's own groups on their bills. */
  groupNames(userId: string): Promise<string[]>;
  findOwnedById(id: string, userId: string): Promise<Bill | null>;
  /** Bills the user added, without those handed over to them. */
  countBills(userId: string): Promise<number>;
  /** The user's bill an earlier request with this id added, if any. */
  findIdByRequest(userId: string, requestId: string): Promise<string | null>;
  /** `groupOwnerId`: set when `input.group` belongs to someone else. */
  create(userId: string, input: CreateBillInput, groupOwnerId?: string): Promise<Bill>;
  /** Replaces the bill's details; returns the bill before and after, or null if not the owner's. */
  update(
    id: string,
    userId: string,
    input: CreateBillInput,
    groupOwnerId?: string,
  ): Promise<{ before: Bill; after: Bill } | null>;
  /** Any user's bill, with who added it: for checking a group member's read access. */
  findWithOwner(id: string): Promise<{ bill: Bill; ownerId: string } | null>;
  /** Adds a photo to the owner's bill; null when the bill isn't theirs or already has the most. */
  addPhoto(id: string, userId: string, photo: StoredPhoto): Promise<Bill | null>;
  /** Signs a browser upload for the owner's bill (null if it isn't); `upload` is null without photo storage. */
  startPhotoUpload(
    id: string,
    userId: string,
  ): Promise<{ photoId: string; upload: PhotoUpload } | { upload: null } | null>;
  /** Adds an uploaded photo to the bill; null when there is no such upload or the bill is full. */
  finishPhotoUpload(id: string, userId: string, photoId: string): Promise<Bill | null>;
  /** The photo's bytes, or a signed link when it is in photo storage. */
  findPhoto(billId: string, photoId: string): Promise<StoredPhoto | { url: string } | null>;
  /** Photos the user has stored across all their bills, without those handed over to them. */
  countPhotos(userId: string): Promise<number>;
  removePhoto(id: string, userId: string, photoId: string): Promise<Bill | null>;
  toggleSettle(id: string, userId: string, input: SettleBillInput): Promise<Bill | null>;
  setShareToken(id: string, userId: string, input: ShareBillInput): Promise<Bill | null>;
  deleteOwned(id: string, userId: string): Promise<boolean>;
  /**
   * Makes the group's owner the creator of every bill a departing member added there (to all of
   * the owner's groups without `group`), so someone can still change them. Safe to repeat.
   */
  handOver(memberId: string, ownerId: string, group?: string): Promise<void>;
  findByShareToken(token: string): Promise<PublicBillSummary | null>;
}

export class MongooseBillRepository implements BillRepository {
  constructor(
    private readonly billModel: Model<BillDocument> = BillModel,
    private readonly photoModel: Model<BillPhotoDocument> = BillPhotoModel,
    /** Without one, photo bytes stay in MongoDB. */
    private readonly photoStorage?: PhotoStorage,
  ) {}

  async listByUser(userId: string): Promise<Bill[]> {
    const documents = await this.billModel
      .find({ $or: [{ userId }, { groupOwnerId: inGroupsOf(userId) }] })
      .sort({ createdAt: -1 })
      .lean();
    return documents.map(toBill);
  }

  async listGroups(groups: ReadonlyArray<{ ownerId: string; name: string }>): Promise<Bill[][]> {
    if (groups.length === 0) return [];
    // One query for every group; each $or branch uses a { userId or groupOwnerId, group, createdAt } index.
    const key = (ownerId: string, name: string) => `${ownerId}\u0000${name}`;
    const pairs = groups.map((g) => ({ userId: g.ownerId, group: g.name.trim() }));
    const lists = new Map(pairs.map((p) => [key(p.userId, p.group), [] as Bill[]]));
    const documents = await this.billModel
      .find({
        $or: pairs.flatMap(({ userId, group }) => [
          { userId, group, groupOwnerId: null },
          { groupOwnerId: inGroupsOf(userId), group },
        ]),
      })
      .sort({ createdAt: -1 })
      .lean();
    for (const doc of documents) {
      lists.get(key(doc.groupOwnerId ?? doc.userId, doc.group ?? ""))?.push(toBill(doc));
    }
    return pairs.map((p) => lists.get(key(p.userId, p.group))!);
  }

  async hasGroup(userId: string, group: string): Promise<boolean> {
    // Stored group names are trimmed on write, so an exact match is enough.
    const own = { userId, group: group.trim(), groupOwnerId: null };
    return (await this.billModel.exists(own)) !== null;
  }

  async groupNames(userId: string): Promise<string[]> {
    const names = await this.billModel.distinct("group", {
      userId,
      group: { $type: "string" },
      groupOwnerId: null,
    });
    return names.filter((name): name is string => typeof name === "string" && name.length > 0);
  }

  async findOwnedById(id: string, userId: string): Promise<Bill | null> {
    if (!isValidObjectId(id)) {
      return null;
    }
    const doc = await this.billModel.findOne({ _id: id, userId }).lean();
    return doc ? toBill(doc) : null;
  }

  countBills(userId: string): Promise<number> {
    return this.billModel.countDocuments({ userId, handedOver: { $ne: true } }).exec();
  }

  async findIdByRequest(userId: string, requestId: string): Promise<string | null> {
    // $type repeats the partial index's filter; without it the planner cannot use the index and scans.
    const found = await this.billModel.exists({
      userId,
      requestId: { $eq: requestId, $type: "string" },
    });
    return found && String(found._id);
  }

  async create(userId: string, input: CreateBillInput, groupOwnerId?: string): Promise<Bill> {
    const { requestId } = input;
    try {
      const doc = await this.billModel.create({
        userId,
        ...billFields(input),
        shareToken: null,
        ...(requestId ? { requestId } : {}),
        ...(groupOwnerId ? { groupOwnerId } : {}),
      });
      return toBill(doc.toObject());
    } catch (error) {
      if (!requestId || !isDuplicateKey(error)) throw error;
      // The same request arrived twice at once and the other one added the bill.
      const id = await this.findIdByRequest(userId, requestId);
      const bill = id && (await this.findOwnedById(id, userId));
      if (!bill) throw error;
      return bill;
    }
  }

  async update(
    id: string,
    userId: string,
    input: CreateBillInput,
    groupOwnerId?: string,
  ): Promise<{ before: Bill; after: Bill } | null> {
    if (!isValidObjectId(id)) return null;
    for (let attempt = 0; attempt < UPDATE_ATTEMPTS; attempt++) {
      const stored = await this.billModel.findOne({ _id: id, userId }).lean();
      if (!stored) return null;
      const updated = await this.replaceUnchanged(stored, input, groupOwnerId);
      if (updated) return updated;
    }
    throw new RepositoryValidationError("This bill is being changed elsewhere. Try again.");
  }

  /** Writes the edit only if the bill is still as read, so a share settled meanwhile isn't undone. */
  private async replaceUnchanged(
    stored: BillDocument & { _id: unknown; updatedAt?: Date },
    input: CreateBillInput,
    groupOwnerId?: string,
  ): Promise<{ before: Bill; after: Bill } | null> {
    const before = toBill(stored);
    const fields = billFields(input);
    const doc = await this.billModel
      .findOneAndUpdate(
        // null also matches bills stored before updatedAt existed.
        { _id: stored._id, userId: stored.userId, updatedAt: stored.updatedAt ?? null },
        {
          $set: {
            ...fields,
            splits: carrySettled(before, fields),
            groupOwnerId: groupOwnerId ?? null,
          },
          ...(fields.category === undefined ? { $unset: { category: 1 } } : {}),
        },
        { returnDocument: "after", runValidators: true },
      )
      .lean();
    return doc ? { before, after: toBill(doc) } : null;
  }

  async findWithOwner(id: string): Promise<{ bill: Bill; ownerId: string } | null> {
    if (!isValidObjectId(id)) return null;
    const doc = await this.billModel.findById(id).lean();
    return doc ? { bill: toBill(doc), ownerId: doc.userId } : null;
  }

  async addPhoto(id: string, userId: string, photo: StoredPhoto): Promise<Bill | null> {
    if (!isValidObjectId(id) || !(await this.billModel.exists({ _id: id, userId }))) return null;
    const stored = await this.photoModel.create({ billId: id, userId, ...photo });
    return this.attachPhoto(id, userId, String(stored._id));
  }

  async startPhotoUpload(id: string, userId: string) {
    if (!isValidObjectId(id) || !(await this.billModel.exists({ _id: id, userId }))) return null;
    if (!this.photoStorage) return { upload: null };
    await this.deletePhotos({ userId, pending: true, createdAt: { $lt: this.uploadDeadline() } });
    const photoId = String(new mongoose.Types.ObjectId());
    const storageKey = receiptKey(photoId);
    await this.photoModel.create({ _id: photoId, billId: id, userId, storageKey, pending: true });
    return { photoId, upload: this.photoStorage.signUpload(storageKey) };
  }

  async finishPhotoUpload(id: string, userId: string, photoId: string): Promise<Bill | null> {
    if (!isValidObjectId(id) || !isValidObjectId(photoId)) return null;
    const mine = { _id: photoId, billId: id, userId, pending: true };
    const photo = await this.photoModel.findOne(mine).lean();
    if (!photo) return null;
    const file = await this.requireStorage().find(photo.storageKey!);
    if (!file) throw new RepositoryValidationError("The photo didn't upload. Try again.");
    if (file.bytes > MAX_BILL_PHOTO_BYTES) {
      await this.deletePhotos(mine);
      throw new RepositoryValidationError("Photo is too large");
    }
    const { modifiedCount } = await this.photoModel.updateOne(mine, {
      $set: file,
      $unset: { pending: 1 },
    });
    return modifiedCount ? this.attachPhoto(id, userId, photoId) : null;
  }

  private uploadDeadline() {
    return new Date(Date.now() - UPLOAD_WINDOW_MS);
  }

  /** Lists a saved photo on its bill; deletes it and returns null when the bill is full or gone. */
  private async attachPhoto(id: string, userId: string, photoId: string): Promise<Bill | null> {
    // The size check and the push are one write, so two uploads at once can't pass the limit.
    const doc = await this.billModel
      .findOneAndUpdate(
        { _id: id, userId, [`photos.${MAX_BILL_PHOTOS - 1}`]: { $exists: false } },
        { $push: { photos: photoId } },
        { returnDocument: "after" },
      )
      .lean();
    if (!doc) await this.deletePhotos({ _id: photoId });
    return doc ? toBill(doc) : null;
  }

  async findPhoto(billId: string, photoId: string): Promise<StoredPhoto | { url: string } | null> {
    if (!isValidObjectId(photoId)) return null;
    const doc = await this.photoModel.findOne({ _id: photoId, billId }).lean();
    if (!doc) return null;
    if (doc.storageKey) return { url: this.requireStorage().url(doc.storageKey, doc.version!) };
    // lean() returns BSON Binary rather than a Buffer.
    const raw = doc.data as unknown as Uint8Array | { buffer: Uint8Array };
    return { mime: doc.mime!, data: Buffer.from(raw instanceof Uint8Array ? raw : raw.buffer) };
  }

  countPhotos(userId: string): Promise<number> {
    const abandoned = { pending: true, createdAt: { $lt: this.uploadDeadline() } };
    return this.photoModel
      .countDocuments({ userId, $nor: [abandoned, { handedOver: true }] })
      .exec();
  }

  async removePhoto(id: string, userId: string, photoId: string): Promise<Bill | null> {
    if (!isValidObjectId(id) || !isValidObjectId(photoId)) return null;
    if (!(await this.billModel.exists({ _id: id, userId }))) return null;
    // The file first: if that fails, the photo is still on the bill to remove again.
    await this.deletePhotos({ _id: photoId, billId: id });
    const doc = await this.billModel
      .findOneAndUpdate(
        { _id: id, userId },
        { $pull: { photos: photoId } },
        { returnDocument: "after" },
      )
      .lean();
    return doc ? toBill(doc) : null;
  }

  /** Deletes the matching photos' stored files, then their records. */
  private async deletePhotos(filter: QueryFilter<BillPhotoDocument>): Promise<void> {
    const stored = await this.photoModel
      .find({ ...filter, storageKey: { $type: "string" } }, { storageKey: 1 })
      .lean();
    await Promise.all(stored.map((photo) => this.requireStorage().delete(photo.storageKey!)));
    await this.photoModel.deleteMany(filter);
  }

  private requireStorage(): PhotoStorage {
    if (!this.photoStorage)
      throw new Error("This photo is in photo storage, but none is configured");
    return this.photoStorage;
  }

  async toggleSettle(id: string, userId: string, input: SettleBillInput): Promise<Bill | null> {
    if (!isValidObjectId(id)) {
      return null;
    }
    const participantName = input.participant.trim();
    let share: QueryFilter<BillDocument> = { "splits.participant": participantName };
    if (input.amount !== undefined) {
      const found = await this.billModel.findOne({ _id: id, userId }).lean();
      if (!found) return null;
      checkAgreedShare(toBill(found), participantName, input);
      // Match the debt as stored (older bills may hold unrounded amounts), so an edit landing now isn't settled.
      const stored = found.splits?.find((split) => split.participant === participantName);
      if (stored)
        share = {
          splits: { $elemMatch: { participant: participantName, amount: stored.amount } },
          // null also matches a missing field, on older bills.
          currency: found.currency ?? null,
          paidBy: found.paidBy ?? null,
        } as QueryFilter<BillDocument>;
    }
    // One atomic write per share, so settling two people at once never loses either change.
    const settled = await this.billModel
      .findOneAndUpdate(
        { _id: id, userId, ...share },
        { $set: { "splits.$.settled": input.settled } },
        { returnDocument: "after" },
      )
      .lean();
    if (settled) {
      return toBill(settled);
    }

    const doc = await this.billModel.findOne({ _id: id, userId }).lean();
    if (!doc) {
      return null;
    }
    const current = toBill(doc);
    const splits = (current.splits ?? []).map((s) => ({ ...s }));
    const targetSplit = splits.find((s) => s.participant === participantName);
    if (!targetSplit) {
      throw new RepositoryValidationError("Participant not found in bill", [
        { path: "participant", message: "Participant is not part of this bill" },
      ]);
    }
    targetSplit.settled = input.settled;

    // Legacy bill with no stored splits: store the computed ones, but only while still missing.
    const migrated = await this.billModel
      .findOneAndUpdate(
        // null also matches a missing field; leaving it out made `splits: null` recurse forever.
        { _id: id, userId, splits: { $in: [null, []] } },
        { $set: { splits } },
        { returnDocument: "after" },
      )
      .lean();
    if (migrated) {
      return toBill(migrated);
    }
    // Another request stored the splits first; settle against them atomically.
    return this.toggleSettle(id, userId, input);
  }

  async setShareToken(id: string, userId: string, input: ShareBillInput): Promise<Bill | null> {
    if (!isValidObjectId(id)) {
      return null;
    }
    const owned = { _id: id, userId };
    const keepExisting = input.enabled !== false;
    const shareToken = input.enabled === false ? null : randomBytes(24).toString("base64url");
    // Write only the token, atomically; "keep existing" only mints when no token is stored yet.
    const doc =
      (await this.billModel
        .findOneAndUpdate(
          keepExisting ? { ...owned, shareToken: { $not: { $type: "string" } } } : owned,
          { $set: { shareToken } },
          { returnDocument: "after" },
        )
        .lean()) ?? (keepExisting ? await this.billModel.findOne(owned).lean() : null);
    return doc ? toBill(doc) : null;
  }

  async deleteOwned(id: string, userId: string): Promise<boolean> {
    if (!isValidObjectId(id)) {
      return false;
    }
    if (!(await this.billModel.exists({ _id: id, userId }))) return false;
    // Photos first: if the bill delete then fails, the bill is still there to delete again,
    // while photos left behind without a bill would count toward the user's quota forever.
    await this.deletePhotos({ billId: id });
    return Boolean(await this.billModel.findOneAndDelete({ _id: id, userId }));
  }

  async handOver(memberId: string, ownerId: string, group?: string): Promise<void> {
    const left = {
      userId: memberId,
      groupOwnerId: ownerId,
      ...(group === undefined ? {} : { group: group.trim() }),
    };
    const ids = await this.billModel.distinct("_id", left);
    if (ids.length === 0) return;
    // Photos first: if the bill update then fails, the bills still match and a retry finishes.
    await this.photoModel.updateMany(
      { billId: { $in: ids.map(String) } },
      { $set: { userId: ownerId, handedOver: true } },
    );
    // The departing member knows the share link, so it stops working with their access.
    await this.billModel.updateMany(left, {
      $set: { userId: ownerId, groupOwnerId: null, shareToken: null, handedOver: true },
      // Only its sender repeats a request, and one matching another of the owner's would fail this.
      $unset: { requestId: 1 },
    });
  }

  async findByShareToken(token: string): Promise<PublicBillSummary | null> {
    if (!/^[A-Za-z0-9_-]{16,64}$/.test(token)) {
      return null;
    }
    // $type repeats the partial index's filter; without it the planner cannot use the index and scans.
    const doc = await this.billModel
      .findOne({ shareToken: { $eq: token, $type: "string" } })
      .lean();
    return doc ? toPublicBillSummary(toBill(doc)) : null;
  }
}
