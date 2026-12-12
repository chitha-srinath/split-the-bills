import { randomBytes } from "node:crypto";
import mongoose, { type Model } from "mongoose";
import {
  BILL_CATEGORIES,
  DEFAULT_CURRENCY,
  computeBillSplits,
  normalizeLegacyBill,
  roundToCurrency,
  type Bill,
  type BillCategory,
  type BillLineItem,
  type BillSplit,
  type CreateBillInput,
  type PublicBillSummary,
  type SettleBillInput,
  type ShareBillInput,
} from "@bill-splitter/core";
import { BillModel, type BillDocument } from "../models/bill.js";

const { isValidObjectId } = mongoose;

const VALID_BILL_CATEGORIES = new Set<string>(BILL_CATEGORIES);

function normalizeCategory(category: unknown): BillCategory | undefined {
  if (typeof category !== "string") {
    return undefined;
  }
  return VALID_BILL_CATEGORIES.has(category) ? (category as BillCategory) : undefined;
}

function assertValidOptionalCategory(category: unknown): BillCategory | undefined {
  if (category === undefined) {
    return undefined;
  }
  const normalized = normalizeCategory(category);
  if (!normalized) {
    throw new RepositoryValidationError("Invalid bill category", [
      { path: "category", message: "Category must be a valid bill category" },
    ]);
  }
  return normalized;
}

function cloneLineItems(items: readonly BillLineItem[]): BillLineItem[] {
  return items.map((item) => ({
    id: String(item.id ?? ""),
    name: String(item.name ?? ""),
    amount: Number(item.amount ?? 0),
    participants: Array.isArray(item.participants)
      ? item.participants.map((participant) => String(participant))
      : [],
  }));
}

export class RepositoryValidationError extends Error {
  readonly issues?: Array<{ path: string; message: string }>;

  constructor(message: string, issues?: Array<{ path: string; message: string }>) {
    super(message);
    this.name = "RepositoryValidationError";
    this.issues = issues;
  }
}

export function toBill(document: BillDocument & { _id: unknown; id?: string }): Bill {
  const rawSplits = document.splits
    ? (Array.isArray(document.splits) ? document.splits : []).map((s: BillSplit) => ({
        participant: String(s.participant ?? ""),
        amount: Number(s.amount ?? 0),
        ...(s.percentage !== undefined && s.percentage !== null
          ? { percentage: Number(s.percentage) }
          : {}),
        settled: Boolean(s.settled),
      }))
    : undefined;

  const id =
    document.id ??
    (document._id !== undefined && document._id !== null ? String(document._id) : "");

  const category = normalizeCategory(document.category);
  const rawItems = Array.isArray(document.items) ? cloneLineItems(document.items) : undefined;

  return normalizeLegacyBill({
    id,
    _id: document._id,
    title: document.title,
    totalAmount: document.totalAmount,
    participants: document.participants,
    splitAmount: document.splitAmount,
    currency: document.currency,
    paidBy: document.paidBy,
    splitMode: document.splitMode,
    splits: rawSplits,
    group: document.group,
    shareToken: document.shareToken,
    ...(category !== undefined ? { category } : {}),
    ...(rawItems !== undefined ? { items: rawItems } : {}),
    createdAt:
      document.createdAt instanceof Date
        ? document.createdAt.toISOString()
        : (document.createdAt ?? new Date().toISOString()),
  });
}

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
    splitAmount: bill.splitAmount,
    group: bill.group ?? null,
    ...(bill.category !== undefined ? { category: bill.category } : {}),
    ...(bill.items !== undefined ? { items: cloneLineItems(bill.items) } : {}),
    createdAt: bill.createdAt,
  };
}

export interface BillRepository {
  listByUser(userId: string): Promise<Bill[]>;
  /** Each group's bills (only its owner's), newest first: one list per input, in input order. */
  listGroups(groups: ReadonlyArray<{ ownerId: string; name: string }>): Promise<Bill[][]>;
  /** True when any of the user's bills is filed under this group name. */
  hasGroup(userId: string, group: string): Promise<boolean>;
  /** Every distinct group name on the user's bills. */
  groupNames(userId: string): Promise<string[]>;
  findOwnedById(id: string, userId: string): Promise<Bill | null>;
  create(userId: string, input: CreateBillInput): Promise<Bill>;
  toggleSettle(id: string, userId: string, input: SettleBillInput): Promise<Bill | null>;
  setShareToken(id: string, userId: string, input: ShareBillInput): Promise<Bill | null>;
  deleteOwned(id: string, userId: string): Promise<boolean>;
  findByShareToken(token: string): Promise<PublicBillSummary | null>;
}

export class MongooseBillRepository implements BillRepository {
  constructor(private readonly billModel: Model<BillDocument> = BillModel) {}

  async listByUser(userId: string): Promise<Bill[]> {
    const documents = await this.billModel.find({ userId }).sort({ createdAt: -1 }).lean();
    return documents.map((doc) => toBill(doc as unknown as BillDocument & { _id: unknown }));
  }

  async listGroups(groups: ReadonlyArray<{ ownerId: string; name: string }>): Promise<Bill[][]> {
    if (groups.length === 0) return [];
    // One query for every group; each $or branch uses the { userId, group, createdAt } index.
    const key = (ownerId: string, name: string) => `${ownerId}\u0000${name}`;
    const pairs = groups.map((g) => ({ userId: g.ownerId, group: g.name.trim() }));
    const lists = new Map(pairs.map((p) => [key(p.userId, p.group), [] as Bill[]]));
    const documents = await this.billModel.find({ $or: pairs }).sort({ createdAt: -1 }).lean();
    for (const doc of documents) {
      lists
        .get(key(doc.userId, doc.group ?? ""))
        ?.push(toBill(doc as unknown as BillDocument & { _id: unknown }));
    }
    return pairs.map((p) => lists.get(key(p.userId, p.group))!);
  }

  async hasGroup(userId: string, group: string): Promise<boolean> {
    // Stored group names are trimmed on write, so an exact match is enough.
    return (await this.billModel.exists({ userId, group: group.trim() })) !== null;
  }

  async groupNames(userId: string): Promise<string[]> {
    const names = await this.billModel.distinct("group", { userId, group: { $type: "string" } });
    return names.filter((name): name is string => typeof name === "string" && name.length > 0);
  }

  async findOwnedById(id: string, userId: string): Promise<Bill | null> {
    if (!isValidObjectId(id)) {
      return null;
    }
    const doc = await this.billModel.findOne({ _id: id, userId }).lean();
    return doc ? toBill(doc as unknown as BillDocument & { _id: unknown }) : null;
  }

  async create(userId: string, input: CreateBillInput): Promise<Bill> {
    const currency = input.currency ?? DEFAULT_CURRENCY;
    const splitMode = input.splitMode ?? "equal";
    const splits = computeBillSplits({
      totalAmount: input.totalAmount,
      currency,
      participants: input.participants,
      paidBy: input.paidBy,
      splitMode,
      splits: input.splits,
    });
    const splitAmount = roundToCurrency(
      input.totalAmount / Math.max(input.participants.length, 1),
      currency,
    );
    const group = input.group ?? null;
    const shareToken = null;
    const category = assertValidOptionalCategory(input.category);
    const items = input.items !== undefined ? cloneLineItems(input.items) : undefined;

    const doc = await this.billModel.create({
      userId,
      title: input.title,
      totalAmount: input.totalAmount,
      participants: [...input.participants],
      splitAmount,
      currency,
      paidBy: input.paidBy,
      splitMode,
      splits,
      group,
      shareToken,
      ...(category !== undefined ? { category } : {}),
      ...(items !== undefined ? { items } : {}),
    });

    return toBill(doc as unknown as BillDocument & { _id: unknown });
  }

  async toggleSettle(id: string, userId: string, input: SettleBillInput): Promise<Bill | null> {
    if (!isValidObjectId(id)) {
      return null;
    }
    const participantName = input.participant.trim();
    // One atomic write per share, so settling two people at once never loses either change.
    const settled = await this.billModel
      .findOneAndUpdate(
        { _id: id, userId, "splits.participant": participantName },
        { $set: { "splits.$.settled": input.settled } },
        { returnDocument: "after" },
      )
      .lean();
    if (settled) {
      return toBill(settled as unknown as BillDocument & { _id: unknown });
    }

    const doc = await this.billModel.findOne({ _id: id, userId }).lean();
    if (!doc) {
      return null;
    }
    const current = toBill(doc as unknown as BillDocument & { _id: unknown });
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
      return toBill(migrated as unknown as BillDocument & { _id: unknown });
    }
    // Another request stored the splits first; settle against them atomically.
    return this.toggleSettle(id, userId, input);
  }

  async setShareToken(id: string, userId: string, input: ShareBillInput): Promise<Bill | null> {
    if (!isValidObjectId(id)) {
      return null;
    }
    const owned = { _id: id, userId };
    const keepExisting = input.enabled !== false && input.rotate !== true;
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
    return doc ? toBill(doc as unknown as BillDocument & { _id: unknown }) : null;
  }

  async deleteOwned(id: string, userId: string): Promise<boolean> {
    if (!isValidObjectId(id)) {
      return false;
    }
    const deleted = await this.billModel.findOneAndDelete({ _id: id, userId });
    return Boolean(deleted);
  }

  async findByShareToken(token: string): Promise<PublicBillSummary | null> {
    if (!/^[A-Za-z0-9_-]{16,64}$/.test(token)) {
      return null;
    }
    // $type repeats the partial index's filter; without it the planner cannot use the index and scans.
    const doc = await this.billModel
      .findOne({ shareToken: { $eq: token, $type: "string" } })
      .lean();
    return doc
      ? toPublicBillSummary(toBill(doc as unknown as BillDocument & { _id: unknown }))
      : null;
  }
}
