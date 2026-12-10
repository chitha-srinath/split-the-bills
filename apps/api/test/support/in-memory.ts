// In-memory stand-ins for the Mongo repositories, so route tests run without a database.
// The real repositories are tested against MongoDB in test/repository/mongo.integration.test.ts.
import { randomBytes } from "node:crypto";
import {
  DEFAULT_CURRENCY,
  computeBillSplits,
  roundToCurrency,
  type Bill,
  type CreateBillInput,
  type CreateGroupInput,
  type PublicBillSummary,
  type SettleBillInput,
  type ShareBillInput,
  type UpdateProfileInput,
  type UserProfilePreferences,
} from "@bill-splitter/core";
import type { BillDocument } from "../../src/models/bill.js";
import { normalizeHandle, type ProfileDocument } from "../../src/models/profile.js";
import {
  RepositoryValidationError,
  toBill,
  toPublicBillSummary,
  type BillRepository,
} from "../../src/repositories/bill-repository.js";
import type { GroupRepository } from "../../src/repositories/group-repository.js";
import {
  toUserProfilePreferences,
  type ProfileRepository,
} from "../../src/repositories/profile-repository.js";

type StoredBill = Omit<BillDocument, "createdAt"> & { _id: string; createdAt: Date };
type LegacyBillSeed = Partial<StoredBill> &
  Pick<StoredBill, "userId" | "title" | "totalAmount" | "participants"> & { id?: string };

const isObjectId = (id: string) => /^[0-9a-fA-F]{24}$/.test(id);
const read = (record: StoredBill) => toBill(record as unknown as BillDocument & { _id: unknown });

export class InMemoryBillRepository implements BillRepository {
  private readonly storage = new Map<string, StoredBill>();

  private owned(id: string, userId: string): StoredBill | null {
    const record = isObjectId(id) ? this.storage.get(id) : undefined;
    return record && record.userId === userId ? record : null;
  }

  /** Store raw, possibly incomplete records, like documents written before splits existed. */
  seedLegacy(records: LegacyBillSeed[]): void {
    for (const raw of records) {
      const id = String(raw.id ?? raw._id ?? randomBytes(12).toString("hex"));
      this.storage.set(id, {
        ...raw,
        _id: id,
        participants: [...raw.participants],
        splitAmount: raw.splitAmount ?? roundToCurrency(raw.totalAmount / raw.participants.length),
        createdAt: raw.createdAt ?? new Date(),
        updatedAt: raw.updatedAt ?? new Date(),
      });
    }
  }

  async listByUser(userId: string): Promise<Bill[]> {
    return [...this.storage.values()]
      .filter((record) => record.userId === userId)
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
      .map(read);
  }

  async hasGroup(userId: string, group: string): Promise<boolean> {
    return [...this.storage.values()].some(
      (r) => r.userId === userId && r.group?.trim() === group.trim(),
    );
  }

  async findOwnedById(id: string, userId: string): Promise<Bill | null> {
    const record = this.owned(id, userId);
    return record ? read(record) : null;
  }

  async create(userId: string, input: CreateBillInput): Promise<Bill> {
    const id = randomBytes(12).toString("hex");
    const currency = input.currency ?? DEFAULT_CURRENCY;
    const now = new Date();
    const record: StoredBill = {
      _id: id,
      userId,
      title: input.title,
      totalAmount: input.totalAmount,
      participants: [...input.participants],
      splitAmount: roundToCurrency(input.totalAmount / input.participants.length, currency),
      currency,
      paidBy: input.paidBy,
      splitMode: input.splitMode,
      splits: computeBillSplits({ ...input, currency }),
      group: input.group ?? null,
      shareToken: null,
      ...(input.category !== undefined ? { category: input.category } : {}),
      ...(input.items !== undefined ? { items: input.items } : {}),
      createdAt: now,
      updatedAt: now,
    };
    this.storage.set(id, record);
    return read(record);
  }

  async toggleSettle(id: string, userId: string, input: SettleBillInput): Promise<Bill | null> {
    const record = this.owned(id, userId);
    if (!record) return null;
    // Legacy records have no stored splits; the read fills them in, like the Mongo migration.
    const splits = read(record).splits ?? [];
    const target = splits.find((split) => split.participant === input.participant.trim());
    if (!target) {
      throw new RepositoryValidationError("Participant not found in bill", [
        { path: "participant", message: "Participant is not part of this bill" },
      ]);
    }
    target.settled = input.settled;
    record.splits = splits;
    return read(record);
  }

  async setShareToken(id: string, userId: string, input: ShareBillInput): Promise<Bill | null> {
    const record = this.owned(id, userId);
    if (!record) return null;
    if (input.enabled === false) record.shareToken = null;
    else if (!record.shareToken || input.rotate === true) {
      record.shareToken = randomBytes(24).toString("base64url");
    }
    return read(record);
  }

  async deleteOwned(id: string, userId: string): Promise<boolean> {
    return this.owned(id, userId) ? this.storage.delete(id) : false;
  }

  async findByShareToken(token: string): Promise<PublicBillSummary | null> {
    if (!/^[A-Za-z0-9_-]{16,64}$/.test(token)) return null;
    const record = [...this.storage.values()].find((r) => r.shareToken === token);
    return record ? toPublicBillSummary(read(record)) : null;
  }
}

export class InMemoryProfileRepository implements ProfileRepository {
  private readonly storage = new Map<string, ProfileDocument>();

  async getOrCreateDefault(userId: string): Promise<UserProfilePreferences> {
    return toUserProfilePreferences(this.record(userId));
  }

  async updateProfile(userId: string, input: UpdateProfileInput): Promise<UserProfilePreferences> {
    const record = this.record(userId);
    if (input.handle !== undefined) record.handle = normalizeHandle(input.handle);
    if (input.defaultCurrency !== undefined) record.defaultCurrency = input.defaultCurrency;
    if (input.autoSplitTaxTip !== undefined) record.autoSplitTaxTip = input.autoSplitTaxTip;
    record.updatedAt = new Date();
    return toUserProfilePreferences(record);
  }

  private record(userId: string): ProfileDocument {
    let record = this.storage.get(userId);
    if (!record) {
      const now = new Date();
      record = {
        userId,
        handle: null,
        defaultCurrency: DEFAULT_CURRENCY,
        autoSplitTaxTip: true,
        createdAt: now,
        updatedAt: now,
      };
      this.storage.set(userId, record);
    }
    return record;
  }
}

export class InMemoryGroupRepository implements GroupRepository {
  private readonly records = new Map<string, Map<string, CreateGroupInput>>();

  async list(userId: string) {
    return [...(this.records.get(userId)?.values() ?? [])];
  }

  async create(userId: string, group: CreateGroupInput) {
    const groups = this.records.get(userId) ?? new Map<string, CreateGroupInput>();
    if (groups.has(group.name)) return false;
    groups.set(group.name, group);
    this.records.set(userId, groups);
    return true;
  }
}
