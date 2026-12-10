import { describe, it, expect, vi } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { pathToFileURL } from "node:url";
import { type Model } from "mongoose";
import { billSchema, BillModel, type BillDocument } from "../../src/models/bill.js";
import {
  type BillRepository,
  type BillListFilters,
  RepositoryValidationError,
  toBill,
  toPublicBillSummary,
  MongooseBillRepository,
  InMemoryBillRepository,
} from "../../src/repositories/bill-repository.js";
import { BILL_CATEGORIES, type BillCategory, type BillLineItem } from "@bill-splitter/core";

const VALID_ID = "507f1f77bcf86cd799439011";

/** Mongoose query stand-in: `model.findOne(...).lean()` resolves to `value`. */
const lean = (value: unknown) => ({ lean: vi.fn().mockResolvedValue(value) });
const VALID_ID_2 = "507f1f77bcf86cd799439012";

describe("ST-004 — API data layer & BillRepository", () => {
  describe("1. billSchema fields and index definitions", () => {
    it("has additive schema paths with expected defaults and constraints", () => {
      const currencyPath = billSchema.path("currency");
      expect(currencyPath).toBeDefined();
      expect((currencyPath as any).defaultValue).toBe("USD");

      const paidByPath = billSchema.path("paidBy");
      expect(paidByPath).toBeDefined();

      const splitModePath = billSchema.path("splitMode");
      expect(splitModePath).toBeDefined();
      expect((splitModePath as any).defaultValue).toBe("equal");

      const splitsPath = billSchema.path("splits");
      expect(splitsPath).toBeDefined();

      const groupPath = billSchema.path("group");
      expect(groupPath).toBeDefined();
      expect((groupPath as any).defaultValue).toBe(null);

      const shareTokenPath = billSchema.path("shareToken");
      expect(shareTokenPath).toBeDefined();
      expect((shareTokenPath as any).defaultValue).toBe(null);

      // Verify shareToken does NOT have unique/index at field level
      expect((shareTokenPath as any)._index).toBeFalsy();
    });

    it("registers the 3 required compound and partial-unique indexes", () => {
      const indexes = billSchema.indexes();
      expect(indexes).toBeDefined();

      // Index 1: { userId: 1, createdAt: -1 }
      const hasUserCreatedIndex = indexes.some(
        ([fields]) =>
          fields.userId === 1 && fields.createdAt === -1 && Object.keys(fields).length === 2,
      );
      expect(hasUserCreatedIndex).toBe(true);

      // Index 2: { userId: 1, group: 1, createdAt: -1 }
      const hasUserGroupCreatedIndex = indexes.some(
        ([fields]) =>
          fields.userId === 1 &&
          fields.group === 1 &&
          fields.createdAt === -1 &&
          Object.keys(fields).length === 3,
      );
      expect(hasUserGroupCreatedIndex).toBe(true);

      // Index 3: { shareToken: 1 } with unique: true and partialFilterExpression
      const shareTokenIndex = indexes.find(
        ([fields]) => fields.shareToken === 1 && Object.keys(fields).length === 1,
      );
      expect(shareTokenIndex).toBeDefined();
      const [, options] = shareTokenIndex!;
      expect(options?.unique).toBe(true);
      expect(options?.partialFilterExpression).toEqual({
        shareToken: { $type: "string" },
      });

      // Confirm no non-partial unique index exists on shareToken
      const nonPartialShareIndex = indexes.find(
        ([fields, opts]) =>
          fields.shareToken === 1 && opts?.unique && !opts?.partialFilterExpression,
      );
      expect(nonPartialShareIndex).toBeUndefined();
    });
  });

  describe("2. apps/api/tsconfig.json build-cache isolation", () => {
    it("contains tsBuildInfoFile pointing to node_modules/.cache/tsc/tsconfig.tsbuildinfo", () => {
      const tsconfigPath = path.resolve(import.meta.dirname, "../../tsconfig.json");
      const content = fs.readFileSync(tsconfigPath, "utf-8");
      const parsed = JSON.parse(content);
      expect(parsed.compilerOptions?.tsBuildInfoFile).toBe(
        "./node_modules/.cache/tsc/tsconfig.tsbuildinfo",
      );
    });
  });

  describe("3. toBill() & toPublicBillSummary() normalization", () => {
    it("normalizes a legacy MongoDB document with complete defaults", () => {
      const legacyDoc = {
        _id: VALID_ID,
        userId: "user-123",
        title: "Team Lunch",
        totalAmount: 90,
        participants: ["Alice", "Bob", "Cara"],
        splitAmount: 30,
        createdAt: new Date("2026-01-15T12:00:00.000Z"),
      };

      const bill = toBill(legacyDoc as any);
      expect(bill.id).toBe(VALID_ID);
      expect(bill.title).toBe("Team Lunch");
      expect(bill.totalAmount).toBe(90);
      expect(bill.currency).toBe("USD");
      expect(bill.paidBy).toBe("Alice");
      expect(bill.splitMode).toBe("equal");
      expect(bill.group).toBeNull();
      expect(bill.shareToken).toBeNull();
      expect(bill.createdAt).toBe("2026-01-15T12:00:00.000Z");
      expect(bill.splits).toEqual([
        { participant: "Alice", amount: 30, settled: false },
        { participant: "Bob", amount: 30, settled: false },
        { participant: "Cara", amount: 30, settled: false },
      ]);
    });

    it("toPublicBillSummary omits userId and shareToken while retaining public fields", () => {
      const bill = {
        id: VALID_ID,
        title: "Team Lunch",
        totalAmount: 90,
        currency: "USD",
        paidBy: "Alice",
        splitMode: "equal" as const,
        participants: ["Alice", "Bob", "Cara"],
        splitAmount: 30,
        group: "Engineering",
        shareToken: "secret-token-1234567890123456",
        createdAt: "2026-01-15T12:00:00.000Z",
        splits: [
          { participant: "Alice", amount: 30, settled: false },
          { participant: "Bob", amount: 30, settled: false },
          { participant: "Cara", amount: 30, settled: false },
        ],
      };

      const summary = toPublicBillSummary(bill);
      expect(summary.id).toBe(VALID_ID);
      expect(summary.title).toBe("Team Lunch");
      expect(summary.totalAmount).toBe(90);
      expect(summary.currency).toBe("USD");
      expect(summary.paidBy).toBe("Alice");
      expect(summary.splitMode).toBe("equal");
      expect(summary.participants).toEqual(["Alice", "Bob", "Cara"]);
      expect(summary.splitAmount).toBe(30);
      expect(summary.group).toBe("Engineering");
      expect(summary.createdAt).toBe("2026-01-15T12:00:00.000Z");
      expect(summary.splits).toHaveLength(3);

      expect((summary as any).userId).toBeUndefined();
      expect((summary as any).shareToken).toBeUndefined();
    });
  });

  describe("4. MongooseBillRepository (mocked BillModel, zero live mongod)", () => {
    it("findOwnedById returns null for malformed IDs without querying DB", async () => {
      const mockModel = {
        findOne: vi.fn(),
      } as unknown as Model<BillDocument>;

      const repo = new MongooseBillRepository(mockModel);
      const result = await repo.findOwnedById("not-an-objectid", "user-1");

      expect(result).toBeNull();
      expect(mockModel.findOne).not.toHaveBeenCalled();
    });

    it("findOwnedById returns bill for valid ID", async () => {
      const mockDoc = {
        _id: VALID_ID,
        userId: "user-1",
        title: "Dinner",
        totalAmount: 50,
        currency: "USD",
        paidBy: "Alice",
        splitMode: "equal",
        participants: ["Alice", "Bob"],
        splitAmount: 25,
        splits: [
          { participant: "Alice", amount: 25, settled: false },
          { participant: "Bob", amount: 25, settled: false },
        ],
        group: null,
        shareToken: null,
        createdAt: new Date("2026-01-01T00:00:00.000Z"),
      };

      const mockModel = {
        findOne: vi.fn().mockReturnValue({
          lean: vi.fn().mockResolvedValue(mockDoc),
        }),
      } as unknown as Model<BillDocument>;

      const repo = new MongooseBillRepository(mockModel);
      const result = await repo.findOwnedById(VALID_ID, "user-1");

      expect(mockModel.findOne).toHaveBeenCalledWith({ _id: VALID_ID, userId: "user-1" });
      expect(result?.title).toBe("Dinner");
      expect(result?.id).toBe(VALID_ID);
    });

    it("toggleSettle flips one share with a single atomic positional update", async () => {
      const updatedDoc = {
        _id: VALID_ID,
        userId: "user-1",
        title: "Coffee",
        totalAmount: 10,
        participants: ["Alice", "Bob"],
        splitAmount: 5,
        currency: "USD",
        paidBy: "Alice",
        splitMode: "equal",
        splits: [
          { participant: "Alice", amount: 5, settled: false },
          { participant: "Bob", amount: 5, settled: true },
        ],
        createdAt: new Date("2026-01-01T00:00:00.000Z"),
      };
      const mockModel = {
        findOneAndUpdate: vi.fn().mockReturnValue(lean(updatedDoc)),
        findOne: vi.fn(),
      } as unknown as Model<BillDocument>;

      const repo = new MongooseBillRepository(mockModel);
      const updated = await repo.toggleSettle(VALID_ID, "user-1", {
        participant: " Bob ",
        settled: true,
      });

      expect(mockModel.findOneAndUpdate).toHaveBeenCalledWith(
        { _id: VALID_ID, userId: "user-1", "splits.participant": "Bob" },
        { $set: { "splits.$.settled": true } },
        { returnDocument: "after" },
      );
      expect(mockModel.findOne).not.toHaveBeenCalled();
      expect(updated?.splits?.find((s) => s.participant === "Bob")?.settled).toBe(true);
    });

    it("toggleSettle stores computed splits once on legacy docs that have none", async () => {
      const legacyDoc = {
        _id: VALID_ID,
        userId: "user-1",
        title: "Coffee",
        totalAmount: 10,
        participants: ["Alice", "Bob"],
        splitAmount: 5,
        createdAt: new Date("2026-01-01T00:00:00.000Z"),
      };
      const findOneAndUpdate = vi
        .fn()
        .mockReturnValueOnce(lean(null))
        .mockImplementationOnce((_filter, update) =>
          lean({ ...legacyDoc, splits: update.$set.splits }),
        );
      const mockModel = {
        findOneAndUpdate,
        findOne: vi.fn().mockReturnValue(lean(legacyDoc)),
      } as unknown as Model<BillDocument>;

      const repo = new MongooseBillRepository(mockModel);
      const updated = await repo.toggleSettle(VALID_ID, "user-1", {
        participant: "Bob",
        settled: true,
      });

      // The migration write only matches while splits are still missing.
      expect(findOneAndUpdate.mock.calls[1]?.[0]).toEqual({
        _id: VALID_ID,
        userId: "user-1",
        $or: [{ splits: { $exists: false } }, { splits: { $size: 0 } }],
      });
      expect(updated?.splits?.find((s) => s.participant === "Bob")?.settled).toBe(true);
      expect(updated?.splits?.find((s) => s.participant === "Alice")?.settled).toBe(false);
      expect(updated?.currency).toBe("USD");
      expect(updated?.paidBy).toBe("Alice");
    });

    it("toggleSettle throws RepositoryValidationError for non-member participant without writing", async () => {
      const mockDoc = {
        _id: VALID_ID,
        userId: "user-1",
        title: "Coffee",
        totalAmount: 10,
        participants: ["Alice", "Bob"],
        splitAmount: 5,
        currency: "USD",
        paidBy: "Alice",
        splitMode: "equal",
        splits: [
          { participant: "Alice", amount: 5, settled: false },
          { participant: "Bob", amount: 5, settled: false },
        ],
        createdAt: new Date(),
      };
      const mockModel = {
        findOneAndUpdate: vi.fn().mockReturnValue(lean(null)),
        findOne: vi.fn().mockReturnValue(lean(mockDoc)),
      } as unknown as Model<BillDocument>;

      const repo = new MongooseBillRepository(mockModel);

      await expect(
        repo.toggleSettle(VALID_ID, "user-1", { participant: "Charlie", settled: true }),
      ).rejects.toThrow(RepositoryValidationError);
      // Only the positional settle was attempted; it matched nothing, so nothing was written.
      expect(mockModel.findOneAndUpdate).toHaveBeenCalledTimes(1);
    });

    it("updateOwned validates merged fields, recomputes splits, and calls doc.save()", async () => {
      const legacyDoc: any = {
        _id: VALID_ID,
        userId: "user-1",
        title: "Dinner",
        totalAmount: 60,
        participants: ["Alice", "Bob"],
        splitAmount: 30,
        createdAt: new Date(),
        save: vi.fn().mockResolvedValue(undefined),
      };

      const mockModel = {
        findOne: vi.fn().mockResolvedValue(legacyDoc),
      } as unknown as Model<BillDocument>;

      const repo = new MongooseBillRepository(mockModel);
      const updated = await repo.updateOwned(VALID_ID, "user-1", {
        title: "Dinner & Drinks",
        totalAmount: 90,
        participants: ["Alice", "Bob", "Charlie"],
        paidBy: "Bob",
      });

      expect(legacyDoc.save).toHaveBeenCalled();
      expect(updated?.title).toBe("Dinner & Drinks");
      expect(updated?.totalAmount).toBe(90);
      expect(updated?.paidBy).toBe("Bob");
      expect(updated?.participants).toEqual(["Alice", "Bob", "Charlie"]);
      expect(updated?.splitAmount).toBe(30);
      expect(updated?.splits).toHaveLength(3);
    });

    it("updateOwned throws RepositoryValidationError when merged invariants are violated", async () => {
      const mockDoc: any = {
        _id: VALID_ID,
        userId: "user-1",
        title: "Dinner",
        totalAmount: 60,
        participants: ["Alice", "Bob"],
        splitAmount: 30,
        currency: "USD",
        paidBy: "Alice",
        splitMode: "equal",
        splits: [
          { participant: "Alice", amount: 30, settled: false },
          { participant: "Bob", amount: 30, settled: false },
        ],
        createdAt: new Date(),
        save: vi.fn(),
      };

      const mockModel = {
        findOne: vi.fn().mockResolvedValue(mockDoc),
      } as unknown as Model<BillDocument>;

      const repo = new MongooseBillRepository(mockModel);

      // Violate paidBy invariant: paidBy "Eve" is not in ["Alice", "Bob"]
      await expect(
        repo.updateOwned(VALID_ID, "user-1", {
          paidBy: "Eve",
        }),
      ).rejects.toThrow(RepositoryValidationError);

      expect(mockDoc.save).not.toHaveBeenCalled();
    });

    it("setShareToken writes only the token, minting only when none is stored unless rotating", async () => {
      const baseDoc = {
        _id: VALID_ID,
        userId: "user-1",
        title: "Trip",
        totalAmount: 100,
        participants: ["Alice"],
        splitAmount: 100,
        currency: "USD",
        paidBy: "Alice",
        splitMode: "equal",
        splits: [{ participant: "Alice", amount: 100, settled: false }],
        createdAt: new Date(),
      };
      let stored: string | null = null;
      // Mimics the filters the repository sends: "no token yet" vs. any owned bill.
      const findOneAndUpdate = vi.fn((filter, update) => {
        const onlyWhenMissing = "shareToken" in filter;
        if (onlyWhenMissing && stored !== null) return lean(null);
        stored = update.$set.shareToken;
        return lean({ ...baseDoc, shareToken: stored });
      });
      const findOne = vi.fn(() => lean({ ...baseDoc, shareToken: stored }));
      const mockModel = { findOneAndUpdate, findOne } as unknown as Model<BillDocument>;
      const repo = new MongooseBillRepository(mockModel);

      const enabled = await repo.setShareToken(VALID_ID, "user-1", { enabled: true });
      expect(enabled?.shareToken).toMatch(/^[A-Za-z0-9_-]{32}$/);
      expect(findOneAndUpdate.mock.calls[0]?.[0]).toEqual({
        _id: VALID_ID,
        userId: "user-1",
        shareToken: { $not: { $type: "string" } },
      });

      const again = await repo.setShareToken(VALID_ID, "user-1", { enabled: true });
      expect(again?.shareToken).toBe(enabled?.shareToken);

      const rotated = await repo.setShareToken(VALID_ID, "user-1", { enabled: true, rotate: true });
      expect(rotated?.shareToken).toBeTruthy();
      expect(rotated?.shareToken).not.toBe(enabled?.shareToken);

      const revoked = await repo.setShareToken(VALID_ID, "user-1", { enabled: false });
      expect(revoked?.shareToken).toBeNull();
      expect(findOneAndUpdate.mock.calls.at(-1)?.[1]).toEqual({ $set: { shareToken: null } });
    });

    it("findByShareToken validates token format and returns public summary", async () => {
      const mockModel = {
        findOne: vi.fn(),
      } as unknown as Model<BillDocument>;

      const repo = new MongooseBillRepository(mockModel);

      // Malformed / short tokens
      expect(await repo.findByShareToken("short")).toBeNull();
      expect(await repo.findByShareToken("invalid!characters#")).toBeNull();
      expect(mockModel.findOne).not.toHaveBeenCalled();

      // Valid token query
      const validToken = "a".repeat(32);
      const mockDoc = {
        _id: VALID_ID,
        userId: "user-1",
        title: "Shared Bill",
        totalAmount: 100,
        currency: "USD",
        paidBy: "Alice",
        splitMode: "equal",
        participants: ["Alice", "Bob"],
        splitAmount: 50,
        splits: [
          { participant: "Alice", amount: 50, settled: false },
          { participant: "Bob", amount: 50, settled: false },
        ],
        group: "Trip",
        shareToken: validToken,
        createdAt: new Date(),
      };

      (mockModel.findOne as any).mockReturnValue({
        lean: vi.fn().mockResolvedValue(mockDoc),
      });

      const summary = await repo.findByShareToken(validToken);
      expect(mockModel.findOne).toHaveBeenCalledWith({ shareToken: validToken });
      expect(summary).toBeDefined();
      expect(summary?.title).toBe("Shared Bill");
      expect((summary as any)?.userId).toBeUndefined();
      expect((summary as any)?.shareToken).toBeUndefined();
    });

    it("deleteOwned removes doc and returns boolean", async () => {
      const mockModel = {
        findOneAndDelete: vi.fn().mockResolvedValue({ _id: VALID_ID }),
      } as unknown as Model<BillDocument>;

      const repo = new MongooseBillRepository(mockModel);

      expect(await repo.deleteOwned("invalid-id", "user-1")).toBe(false);
      expect(mockModel.findOneAndDelete).not.toHaveBeenCalled();

      const deleted = await repo.deleteOwned(VALID_ID, "user-1");
      expect(mockModel.findOneAndDelete).toHaveBeenCalledWith({ _id: VALID_ID, userId: "user-1" });
      expect(deleted).toBe(true);
    });

    it("listByUser queries by userId and applies filters post-normalization", async () => {
      const mockDocs = [
        {
          _id: VALID_ID,
          userId: "user-1",
          title: "Dinner Party",
          totalAmount: 100,
          currency: "USD",
          paidBy: "Alice",
          splitMode: "equal",
          participants: ["Alice", "Bob"],
          splitAmount: 50,
          splits: [
            { participant: "Alice", amount: 50, settled: true },
            { participant: "Bob", amount: 50, settled: true },
          ],
          group: "Weekend",
          shareToken: null,
          createdAt: new Date("2026-01-02"),
        },
        {
          _id: VALID_ID_2,
          userId: "user-1",
          title: "Coffee Break",
          totalAmount: 20,
          currency: "EUR",
          paidBy: "Bob",
          splitMode: "equal",
          participants: ["Alice", "Bob"],
          splitAmount: 10,
          splits: [
            { participant: "Alice", amount: 10, settled: false },
            { participant: "Bob", amount: 10, settled: false },
          ],
          group: null,
          shareToken: null,
          createdAt: new Date("2026-01-01"),
        },
      ];

      const mockModel = {
        find: vi.fn().mockReturnValue({
          sort: vi.fn().mockReturnValue({
            lean: vi.fn().mockResolvedValue(mockDocs),
          }),
        }),
      } as unknown as Model<BillDocument>;

      const repo = new MongooseBillRepository(mockModel);

      // Unfiltered
      const all = await repo.listByUser("user-1");
      expect(all).toHaveLength(2);

      // Filter by status: settled
      const settledOnly = await repo.listByUser("user-1", { status: "settled" });
      expect(settledOnly).toHaveLength(1);
      expect(settledOnly[0].title).toBe("Dinner Party");

      // Filter by currency: EUR
      const eurOnly = await repo.listByUser("user-1", { currency: "EUR" });
      expect(eurOnly).toHaveLength(1);
      expect(eurOnly[0].title).toBe("Coffee Break");

      // Filter by query q: "dinner"
      const qMatch = await repo.listByUser("user-1", { q: "dinner" });
      expect(qMatch).toHaveLength(1);
      expect(qMatch[0].title).toBe("Dinner Party");
    });
  });

  describe("5. InMemoryBillRepository CRUD, filtering, isolation, and parity", () => {
    it("never changes a bill object it already returned, like the Mongo repository", async () => {
      const repo = new InMemoryBillRepository();
      const created = await repo.create("user-1", {
        title: "Snapshot",
        totalAmount: 20,
        currency: "USD",
        participants: ["Alice", "Bob"],
        paidBy: "Alice",
        splitMode: "equal",
        group: null,
      });

      const shared = await repo.setShareToken(created.id, "user-1", { enabled: true });

      expect(shared?.shareToken).toBeTruthy();
      expect(created.shareToken).toBeNull();
    });

    it("rejects malformed IDs and cross-user operations", async () => {
      const repo = new InMemoryBillRepository();
      const created = await repo.create("user-1", {
        title: "Lunch",
        totalAmount: 30,
        currency: "USD",
        paidBy: "Alice",
        splitMode: "equal",
        participants: ["Alice", "Bob"],
      });

      // Malformed ID
      expect(await repo.findOwnedById("invalid-id", "user-1")).toBeNull();
      expect(await repo.updateOwned("invalid-id", "user-1", { title: "New" })).toBeNull();
      expect(
        await repo.toggleSettle("invalid-id", "user-1", { participant: "Bob", settled: true }),
      ).toBeNull();
      expect(await repo.setShareToken("invalid-id", "user-1", { enabled: true })).toBeNull();
      expect(await repo.deleteOwned("invalid-id", "user-1")).toBe(false);

      // Cross-user access with valid ID
      expect(await repo.findOwnedById(created.id, "user-2")).toBeNull();
      expect(await repo.updateOwned(created.id, "user-2", { title: "New" })).toBeNull();
      expect(
        await repo.toggleSettle(created.id, "user-2", { participant: "Bob", settled: true }),
      ).toBeNull();
      expect(await repo.setShareToken(created.id, "user-2", { enabled: true })).toBeNull();
      expect(await repo.deleteOwned(created.id, "user-2")).toBe(false);
    });

    it("creates bills with equal, exact, and percentage splits accurately", async () => {
      const repo = new InMemoryBillRepository();

      // Equal USD $100 / 3 -> 33.34, 33.33, 33.33
      const equalUsd = await repo.create("user-1", {
        title: "Equal USD",
        totalAmount: 100,
        currency: "USD",
        paidBy: "Alice",
        splitMode: "equal",
        participants: ["Alice", "Bob", "Charlie"],
      });
      expect(equalUsd.splits?.map((s) => s.amount)).toEqual([33.34, 33.33, 33.33]);
      expect(equalUsd.splitAmount).toBe(33.33);

      // Equal JPY 100 / 3 -> 34, 33, 33
      const equalJpy = await repo.create("user-1", {
        title: "Equal JPY",
        totalAmount: 100,
        currency: "JPY",
        paidBy: "Alice",
        splitMode: "equal",
        participants: ["Alice", "Bob", "Charlie"],
      });
      expect(equalJpy.splits?.map((s) => s.amount)).toEqual([34, 33, 33]);
      expect(equalJpy.splitAmount).toBe(33);

      // Exact splits
      const exactBill = await repo.create("user-1", {
        title: "Exact",
        totalAmount: 100,
        currency: "USD",
        paidBy: "Alice",
        splitMode: "exact",
        participants: ["Alice", "Bob"],
        splits: [
          { participant: "Alice", amount: 60 },
          { participant: "Bob", amount: 40 },
        ],
      });
      expect(exactBill.splits?.map((s) => s.amount)).toEqual([60, 40]);

      // Percentage splits
      const pctBill = await repo.create("user-1", {
        title: "Percentage",
        totalAmount: 200,
        currency: "USD",
        paidBy: "Alice",
        splitMode: "percentage",
        participants: ["Alice", "Bob"],
        splits: [
          { participant: "Alice", percentage: 70 },
          { participant: "Bob", percentage: 30 },
        ],
      });
      expect(pctBill.splits?.map((s) => s.amount)).toEqual([140, 60]);
    });

    it("hydrates seeded legacy records and handles toggleSettle and filtering", async () => {
      const repo = new InMemoryBillRepository();
      repo.seedLegacy([
        {
          id: VALID_ID,
          userId: "user-1",
          title: "Seeded Legacy Dinner",
          totalAmount: 90,
          participants: ["Alice", "Bob", "Cara"],
          splitAmount: 30,
          createdAt: new Date("2026-01-01T10:00:00.000Z"),
        },
      ]);

      // Legacy doc normalizes properly
      const fetched = await repo.findOwnedById(VALID_ID, "user-1");
      expect(fetched?.currency).toBe("USD");
      expect(fetched?.paidBy).toBe("Alice");
      expect(fetched?.splitMode).toBe("equal");
      expect(fetched?.splits).toHaveLength(3);

      // toggleSettle on legacy doc
      const updated = await repo.toggleSettle(VALID_ID, "user-1", {
        participant: "Bob",
        settled: true,
      });
      expect(updated?.splits?.find((s) => s.participant === "Bob")?.settled).toBe(true);

      // Non-member participant throws RepositoryValidationError
      await expect(
        repo.toggleSettle(VALID_ID, "user-1", { participant: "Eve", settled: true }),
      ).rejects.toThrow(RepositoryValidationError);

      // List filtering: unsettled vs settled
      const unsettledList = await repo.listByUser("user-1", { status: "unsettled" });
      expect(unsettledList).toHaveLength(1);

      const settledList = await repo.listByUser("user-1", { status: "settled" });
      expect(settledList).toHaveLength(0);
    });

    it("setShareToken and findByShareToken manage tokens and sanitize public summary", async () => {
      const repo = new InMemoryBillRepository();
      const created = await repo.create("user-1", {
        title: "Trip Share",
        totalAmount: 120,
        currency: "USD",
        paidBy: "Alice",
        splitMode: "equal",
        participants: ["Alice", "Bob"],
      });

      // Enable share token
      const shared = await repo.setShareToken(created.id, "user-1", { enabled: true });
      const token1 = shared?.shareToken;
      expect(token1).toBeTruthy();

      // Retrieve via findByShareToken
      const summary = await repo.findByShareToken(token1!);
      expect(summary).toBeDefined();
      expect(summary?.title).toBe("Trip Share");
      expect((summary as any)?.userId).toBeUndefined();
      expect((summary as any)?.shareToken).toBeUndefined();

      // Rotate token
      const rotated = await repo.setShareToken(created.id, "user-1", {
        enabled: true,
        rotate: true,
      });
      const token2 = rotated?.shareToken;
      expect(token2).toBeTruthy();
      expect(token2).not.toBe(token1);

      // Old token invalid
      expect(await repo.findByShareToken(token1!)).toBeNull();
      // New token valid
      expect(await repo.findByShareToken(token2!)).toBeDefined();

      // Revoke token
      await repo.setShareToken(created.id, "user-1", { enabled: false });
      expect(await repo.findByShareToken(token2!)).toBeNull();
    });

    it("returns defensive copies to prevent caller mutations from mutating repository", async () => {
      const repo = new InMemoryBillRepository();
      const created = await repo.create("user-1", {
        title: "Immutable Test",
        totalAmount: 50,
        currency: "USD",
        paidBy: "Alice",
        splitMode: "equal",
        participants: ["Alice", "Bob"],
      });

      // Mutate returned object
      created.title = "Hacked Title";
      if (created.splits && created.splits[0]) {
        created.splits[0].amount = 9999;
      }

      // Re-fetch
      const fresh = await repo.findOwnedById(created.id, "user-1");
      expect(fresh?.title).toBe("Immutable Test");
      expect(fresh?.splits?.[0].amount).toBe(25);
    });
  });
});

function ensureApiBuild(pairs: ReadonlyArray<readonly [string, string]>): string {
  const apiRoot = path.resolve(import.meta.dirname, "../..");
  const isFresh = () =>
    pairs.every(([srcRel, distRel]) => {
      const srcPath = path.join(apiRoot, srcRel);
      const distPath = path.join(apiRoot, distRel);
      if (!fs.existsSync(srcPath) || !fs.existsSync(distPath)) {
        return false;
      }
      return fs.statSync(distPath).mtimeMs >= fs.statSync(srcPath).mtimeMs;
    });

  if (!isFresh()) {
    const cacheDir = path.join(apiRoot, "node_modules", ".cache");
    const lockDir = path.join(cacheDir, "vitest-api-build.lock");
    fs.mkdirSync(cacheDir, { recursive: true });
    const deadline = Date.now() + 30_000;
    const sleepBuf = new Int32Array(new SharedArrayBuffer(4));
    let acquired = false;
    while (!acquired) {
      try {
        fs.mkdirSync(lockDir);
        acquired = true;
      } catch {
        if (Date.now() > deadline) {
          throw new Error("Timed out waiting for API build lock");
        }
        Atomics.wait(sleepBuf, 0, 0, 50);
      }
    }
    try {
      if (!isFresh()) {
        // TypeScript 5.x doesn't export bin/tsc, use pnpm tsc directly
        const command = process.platform === "win32" ? "cmd.exe" : "pnpm";
        const args =
          process.platform === "win32"
            ? ["/d", "/s", "/c", "pnpm exec tsc -b"]
            : ["exec", "tsc", "-b"];
        execFileSync(command, args, {
          cwd: apiRoot,
          encoding: "utf-8",
        });
      }
    } finally {
      fs.rmSync(lockDir, { recursive: true, force: true });
    }
  }
  return apiRoot;
}

describe("ST-005 — Node 24 ESM compatibility and additive category/items persistence", () => {
  describe("1. Node 24 ESM smoke for built bill model and repository", () => {
    it(
      "loads built dist/models/bill.js and dist/repositories/bill-repository.js under native Node ESM without runtime named Mongoose imports",
      { timeout: 15000 },
      () => {
        const apiRoot = ensureApiBuild([
          ["src/models/bill.ts", "dist/models/bill.js"],
          ["src/repositories/bill-repository.ts", "dist/repositories/bill-repository.js"],
        ]);
        const distBillModelPath = path.join(apiRoot, "dist/models/bill.js");
        const distBillRepoPath = path.join(apiRoot, "dist/repositories/bill-repository.js");

        const modelSource = fs.readFileSync(distBillModelPath, "utf-8");
        const repoSource = fs.readFileSync(distBillRepoPath, "utf-8");
        expect(modelSource).not.toMatch(
          /import\s+(?:mongoose\s*,\s*)?\{[^}]*\}\s*from\s*["']mongoose["']/,
        );
        expect(repoSource).not.toMatch(
          /import\s+(?:mongoose\s*,\s*)?\{[^}]*\}\s*from\s*["']mongoose["']/,
        );
        expect(modelSource).toMatch(/import\s+mongoose\s+from\s+["']mongoose["']/);
        expect(repoSource).toMatch(/import\s+mongoose\s+from\s+["']mongoose["']/);

        const script = [
          `Promise.all([`,
          `  import(${JSON.stringify(pathToFileURL(distBillModelPath).href)}),`,
          `  import(${JSON.stringify(pathToFileURL(distBillRepoPath).href)}),`,
          `])`,
          `  .then(([modelMod, repoMod]) => {`,
          `    if (!modelMod.BillModel || !modelMod.billSchema) process.exit(2);`,
          `    if (!repoMod.MongooseBillRepository || !repoMod.InMemoryBillRepository || typeof repoMod.toBill !== "function" || typeof repoMod.toPublicBillSummary !== "function") process.exit(3);`,
          `    console.log("OK");`,
          `  })`,
          `  .catch((err) => { console.error(err); process.exit(1); });`,
        ].join("\n");
        const output = execFileSync(process.execPath, ["--input-type=module", "-e", script], {
          encoding: "utf-8",
        });
        expect(output.trim()).toBe("OK");
      },
    );
  });

  describe("2. billSchema additive category and items paths with preserved indexes", () => {
    it("defines optional category enum and items paths while keeping shareToken unindexed at field level", () => {
      const categoryPath = billSchema.path("category");
      expect(categoryPath).toBeDefined();
      expect(categoryPath.options.default).toBeUndefined();
      expect((categoryPath as { enumValues?: string[] }).enumValues).toEqual([...BILL_CATEGORIES]);

      const itemsPath = billSchema.path("items");
      expect(itemsPath).toBeDefined();
      expect(itemsPath.options.default).toBeUndefined();

      const shareTokenPath = billSchema.path("shareToken");
      expect(shareTokenPath.options.index).toBeFalsy();

      const omittedDoc = new BillModel({
        userId: "user-1",
        title: "Legacy Shape",
        totalAmount: 20,
        participants: ["Alice"],
        splitAmount: 20,
      });
      expect(omittedDoc.category).toBeUndefined();
      expect(omittedDoc.items).toBeUndefined();
      expect(omittedDoc.validateSync()).toBeUndefined();

      const validAdditive = new BillModel({
        userId: "user-1",
        title: "Ramen Night",
        totalAmount: 30,
        participants: ["Alice", "Bob"],
        splitAmount: 15,
        category: "dining",
        items: [{ id: "item-1", name: "Tonkotsu", amount: 30, participants: ["Alice", "Bob"] }],
      }).validateSync();
      expect(validAdditive).toBeUndefined();

      const invalidCategory = new BillModel({
        userId: "user-1",
        title: "Groceries",
        totalAmount: 30,
        participants: ["Alice"],
        splitAmount: 30,
        category: "groceries",
      }).validateSync();
      expect(invalidCategory).toBeDefined();

      const negativeItemAmount = new BillModel({
        userId: "user-1",
        title: "Bad Amount",
        totalAmount: 30,
        participants: ["Alice"],
        splitAmount: 30,
        items: [{ id: "item-1", name: "Coffee", amount: -5, participants: ["Alice"] }],
      }).validateSync();
      expect(negativeItemAmount).toBeDefined();
      expect(negativeItemAmount?.errors["items.0.amount"]).toBeDefined();

      const blankItemName = new BillModel({
        userId: "user-1",
        title: "Blank Name",
        totalAmount: 30,
        participants: ["Alice"],
        splitAmount: 30,
        items: [{ id: "item-1", name: "   ", amount: 5, participants: ["Alice"] }],
      }).validateSync();
      expect(blankItemName).toBeDefined();
      expect(blankItemName?.errors["items.0.name"]).toBeDefined();

      const missingItemName = new BillModel({
        userId: "user-1",
        title: "Missing Name",
        totalAmount: 30,
        participants: ["Alice"],
        splitAmount: 30,
        items: [{ id: "item-1", amount: 5, participants: ["Alice"] }] as unknown as BillLineItem[],
      }).validateSync();
      expect(missingItemName).toBeDefined();
      expect(missingItemName?.errors["items.0.name"]).toBeDefined();
    });
  });

  describe("3. toBill() and toPublicBillSummary() additive mapping symmetry", () => {
    it("preserves optional category and defensive copies of items while omitting secrets", () => {
      const sourceItems: BillLineItem[] = [
        { id: "i1", name: "Ramen", amount: 24, participants: ["Alice", "Bob"] },
      ];
      const doc = {
        _id: VALID_ID,
        userId: "user-1",
        title: "Dinner",
        totalAmount: 24,
        participants: ["Alice", "Bob"],
        splitAmount: 12,
        category: "dining" as const,
        items: sourceItems,
        shareToken: "secret-share-token-1234567890",
        createdAt: new Date("2026-12-05T00:00:00.000Z"),
        updatedAt: new Date("2026-12-05T00:00:00.000Z"),
      };

      const bill = toBill(doc);
      expect(bill.category).toBe("dining");
      expect(bill.items).toEqual([
        { id: "i1", name: "Ramen", amount: 24, participants: ["Alice", "Bob"] },
      ]);

      // Mutate source document items to verify defensive copy
      sourceItems[0].name = "Mutated";
      sourceItems[0].participants.push("Mallory");
      expect(bill.items?.[0].name).toBe("Ramen");
      expect(bill.items?.[0].participants).toEqual(["Alice", "Bob"]);

      const summary = toPublicBillSummary(bill);
      expect(summary.category).toBe("dining");
      expect(summary.items).toEqual([
        { id: "i1", name: "Ramen", amount: 24, participants: ["Alice", "Bob"] },
      ]);
      expect("userId" in summary).toBe(false);
      expect("shareToken" in summary).toBe(false);

      // Mutating summary items must not mutate bill
      summary.items![0].name = "Changed";
      summary.items![0].participants.push("Eve");
      expect(bill.items?.[0].name).toBe("Ramen");
      expect(bill.items?.[0].participants).toEqual(["Alice", "Bob"]);
    });

    it("leaves category and items undefined when omitted on legacy records", () => {
      const bill = toBill({
        _id: VALID_ID,
        userId: "user-1",
        title: "Taxi",
        totalAmount: 15,
        participants: ["Alice"],
        splitAmount: 15,
        createdAt: new Date("2026-12-05T00:00:00.000Z"),
        updatedAt: new Date("2026-12-05T00:00:00.000Z"),
      });
      expect(bill.category).toBeUndefined();
      expect(bill.items).toBeUndefined();

      const summary = toPublicBillSummary(bill);
      expect(summary.category).toBeUndefined();
      expect(summary.items).toBeUndefined();
    });
  });

  describe("4. MongooseBillRepository additive category and items persistence", () => {
    it("persists and hydrates category and items across create, updateOwned, listByUser, and findByShareToken", async () => {
      const inputItems: BillLineItem[] = [
        { id: "i1", name: "Train", amount: 50, participants: ["Alice", "Bob"] },
      ];
      const createdDoc = {
        _id: VALID_ID,
        userId: "user-1",
        title: "KTX",
        totalAmount: 50,
        participants: ["Alice", "Bob"],
        splitAmount: 25,
        currency: "USD",
        paidBy: "Alice",
        splitMode: "equal" as const,
        splits: [
          { participant: "Alice", amount: 25, settled: false },
          { participant: "Bob", amount: 25, settled: false },
        ],
        group: "Seoul",
        shareToken: "tok_1234567890abcdef",
        category: "transit" as const,
        items: [{ id: "i1", name: "Train", amount: 50, participants: ["Alice", "Bob"] }],
        createdAt: new Date("2026-12-05T00:00:00.000Z"),
        updatedAt: new Date("2026-12-05T00:00:00.000Z"),
        save: vi.fn().mockResolvedValue(undefined),
      };

      const mockModel = {
        create: vi.fn().mockResolvedValue(createdDoc),
        findOne: vi.fn().mockResolvedValue(createdDoc),
        find: vi.fn().mockReturnValue({
          sort: vi.fn().mockReturnValue({
            lean: vi.fn().mockResolvedValue([createdDoc]),
          }),
        }),
      } as unknown as Model<BillDocument>;

      const repo = new MongooseBillRepository(mockModel);
      const created = await repo.create("user-1", {
        title: "KTX",
        totalAmount: 50,
        currency: "USD",
        participants: ["Alice", "Bob"],
        paidBy: "Alice",
        splitMode: "equal",
        group: "Seoul",
        category: "transit",
        items: inputItems,
      });

      expect(mockModel.create).toHaveBeenCalledWith(
        expect.objectContaining({
          category: "transit",
          items: [{ id: "i1", name: "Train", amount: 50, participants: ["Alice", "Bob"] }],
        }),
      );
      expect(created.category).toBe("transit");
      expect(created.items).toEqual([
        { id: "i1", name: "Train", amount: 50, participants: ["Alice", "Bob"] },
      ]);

      // Update preserves category when omitted and replaces items when provided
      const updated = await repo.updateOwned(VALID_ID, "user-1", {
        items: [{ id: "i2", name: "Express", amount: 50, participants: ["Alice", "Bob"] }],
      });
      expect(createdDoc.save).toHaveBeenCalled();
      expect(updated?.category).toBe("transit");
      expect(updated?.items).toEqual([
        { id: "i2", name: "Express", amount: 50, participants: ["Alice", "Bob"] },
      ]);

      const listed = await repo.listByUser("user-1");
      expect(listed[0]?.category).toBe("transit");
      expect(listed[0]?.items?.[0]?.id).toBe("i2");

      // findByShareToken returns public summary with category/items and no userId/shareToken
      (mockModel.findOne as ReturnType<typeof vi.fn>).mockReturnValueOnce({
        lean: vi.fn().mockResolvedValue(createdDoc),
      });
      const shared = await repo.findByShareToken("tok_1234567890abcdef");
      expect(shared?.category).toBe("transit");
      expect(shared?.items).toEqual([
        { id: "i2", name: "Express", amount: 50, participants: ["Alice", "Bob"] },
      ]);
      expect("userId" in (shared ?? {})).toBe(false);
      expect("shareToken" in (shared ?? {})).toBe(false);
    });

    it("throws RepositoryValidationError on invalid category during create and updateOwned", async () => {
      const existingDoc = {
        _id: VALID_ID,
        userId: "user-1",
        title: "Lunch",
        totalAmount: 30,
        participants: ["Alice", "Bob"],
        splitAmount: 15,
        currency: "USD",
        paidBy: "Alice",
        splitMode: "equal" as const,
        splits: [
          { participant: "Alice", amount: 15, settled: false },
          { participant: "Bob", amount: 15, settled: false },
        ],
        group: null,
        shareToken: null,
        category: "dining" as const,
        createdAt: new Date("2026-12-05T00:00:00.000Z"),
        updatedAt: new Date("2026-12-05T00:00:00.000Z"),
        save: vi.fn().mockResolvedValue(undefined),
      };
      const createMock = vi.fn();
      const mockModel = {
        create: createMock,
        findOne: vi.fn().mockResolvedValue(existingDoc),
      } as unknown as Model<BillDocument>;

      const repo = new MongooseBillRepository(mockModel);

      await expect(
        repo.create("user-1", {
          title: "Invalid",
          totalAmount: 20,
          currency: "USD",
          participants: ["Alice"],
          paidBy: "Alice",
          splitMode: "equal",
          group: null,
          category: "groceries" as unknown as BillCategory,
        }),
      ).rejects.toThrow(RepositoryValidationError);
      expect(createMock).not.toHaveBeenCalled();

      await expect(
        repo.updateOwned(VALID_ID, "user-1", {
          category: "groceries" as unknown as BillCategory,
        }),
      ).rejects.toThrow(RepositoryValidationError);
      expect(existingDoc.save).not.toHaveBeenCalled();
    });

    it("hydrates and preserves category and defensive copies of items in findOwnedById, toggleSettle, and setShareToken", async () => {
      const docItems: BillLineItem[] = [
        { id: "i1", name: "Ramen", amount: 40, participants: ["Alice", "Bob"] },
      ];
      const billDoc = {
        _id: VALID_ID,
        userId: "user-1",
        title: "Ramen Dinner",
        totalAmount: 40,
        participants: ["Alice", "Bob"],
        splitAmount: 20,
        currency: "USD",
        paidBy: "Alice",
        splitMode: "equal" as const,
        splits: [
          { participant: "Alice", amount: 20, settled: false },
          { participant: "Bob", amount: 20, settled: false },
        ],
        group: null,
        shareToken: null,
        category: "dining" as const,
        items: docItems,
        createdAt: new Date("2026-12-05T00:00:00.000Z"),
        updatedAt: new Date("2026-12-05T00:00:00.000Z"),
      };
      const mockModel = {
        findOne: vi.fn().mockReturnValue(lean(billDoc)),
        findOneAndUpdate: vi.fn().mockReturnValue(lean(billDoc)),
      } as unknown as Model<BillDocument>;

      const repo = new MongooseBillRepository(mockModel);

      const found = await repo.findOwnedById(VALID_ID, "user-1");
      expect(found?.category).toBe("dining");
      expect(found?.items).toEqual([
        { id: "i1", name: "Ramen", amount: 40, participants: ["Alice", "Bob"] },
      ]);
      found!.items![0].name = "MutatedRead";
      found!.items![0].participants.push("Eve");
      expect(billDoc.items[0].name).toBe("Ramen");
      expect(billDoc.items[0].participants).toEqual(["Alice", "Bob"]);

      const settled = await repo.toggleSettle(VALID_ID, "user-1", {
        participant: "Bob",
        settled: true,
      });
      expect(settled?.category).toBe("dining");
      expect(settled?.items).toEqual([
        { id: "i1", name: "Ramen", amount: 40, participants: ["Alice", "Bob"] },
      ]);
      settled!.items![0].name = "MutatedSettled";
      settled!.items![0].participants.push("Mallory");
      expect(billDoc.items[0].name).toBe("Ramen");
      expect(billDoc.items[0].participants).toEqual(["Alice", "Bob"]);

      const shared = await repo.setShareToken(VALID_ID, "user-1", { enabled: true });
      expect(shared?.category).toBe("dining");
      expect(shared?.items).toEqual([
        { id: "i1", name: "Ramen", amount: 40, participants: ["Alice", "Bob"] },
      ]);
      shared!.items![0].name = "MutatedShared";
      shared!.items![0].participants.push("Intruder");
      expect(billDoc.items[0].name).toBe("Ramen");
      expect(billDoc.items[0].participants).toEqual(["Alice", "Bob"]);
    });
  });

  describe("5. InMemoryBillRepository additive category and items parity", () => {
    it("persists, updates, seeds, isolates, and deep-clones category and items", async () => {
      const repo = new InMemoryBillRepository();
      const inputItems: BillLineItem[] = [
        { id: "i1", name: "Sushi", amount: 40, participants: ["Alice", "Bob"] },
      ];

      const created = await repo.create("user-1", {
        title: "Sushi Dinner",
        totalAmount: 40,
        currency: "USD",
        participants: ["Alice", "Bob"],
        paidBy: "Alice",
        splitMode: "equal",
        category: "dining",
        items: inputItems,
      });

      // Mutate original input array and returned object to verify isolation
      inputItems[0].name = "TamperedInput";
      inputItems[0].participants.push("Mallory");
      created.items![0].name = "TamperedReturn";
      created.items![0].participants.push("Eve");

      const fetched = await repo.findOwnedById(created.id, "user-1");
      expect(fetched?.category).toBe("dining");
      expect(fetched?.items).toEqual([
        { id: "i1", name: "Sushi", amount: 40, participants: ["Alice", "Bob"] },
      ]);

      // Cross-user isolation
      expect(await repo.updateOwned(created.id, "user-2", { category: "other" })).toBeNull();

      // Update category while preserving items when omitted
      const updated = await repo.updateOwned(created.id, "user-1", {
        category: "stays",
      });
      expect(updated?.category).toBe("stays");
      expect(updated?.items).toEqual([
        { id: "i1", name: "Sushi", amount: 40, participants: ["Alice", "Bob"] },
      ]);

      // Settle & share preserve category/items and return defensive copies
      const settled = await repo.toggleSettle(created.id, "user-1", {
        participant: "Bob",
        settled: true,
      });
      expect(settled?.category).toBe("stays");
      expect(settled?.items).toEqual([
        { id: "i1", name: "Sushi", amount: 40, participants: ["Alice", "Bob"] },
      ]);
      settled!.items![0].name = "MutatedSettled";
      settled!.items![0].participants.push("Mallory");

      const shared = await repo.setShareToken(created.id, "user-1", { enabled: true });
      expect(shared?.category).toBe("stays");
      expect(shared?.items).toEqual([
        { id: "i1", name: "Sushi", amount: 40, participants: ["Alice", "Bob"] },
      ]);
      shared!.items![0].name = "MutatedShared";
      shared!.items![0].participants.push("Intruder");

      const publicSummary = await repo.findByShareToken(shared!.shareToken!);
      expect(publicSummary?.category).toBe("stays");
      expect(publicSummary?.items).toEqual([
        { id: "i1", name: "Sushi", amount: 40, participants: ["Alice", "Bob"] },
      ]);
      expect("userId" in (publicSummary ?? {})).toBe(false);
      expect("shareToken" in (publicSummary ?? {})).toBe(false);

      // Invalid category throws RepositoryValidationError on create and updateOwned
      await expect(
        repo.create("user-1", {
          title: "Invalid Category",
          totalAmount: 25,
          currency: "USD",
          participants: ["Alice"],
          paidBy: "Alice",
          splitMode: "equal",
          group: null,
          category: "groceries" as unknown as BillCategory,
        }),
      ).rejects.toThrow(RepositoryValidationError);

      await expect(
        repo.updateOwned(created.id, "user-1", {
          category: "groceries" as unknown as BillCategory,
        }),
      ).rejects.toThrow(RepositoryValidationError);

      const unchanged = await repo.findOwnedById(created.id, "user-1");
      expect(unchanged?.category).toBe("stays");
      expect(unchanged?.items).toEqual([
        { id: "i1", name: "Sushi", amount: 40, participants: ["Alice", "Bob"] },
      ]);

      // Seed legacy with optional category/items
      const seedItems: BillLineItem[] = [
        { id: "s1", name: "Hotel", amount: 120, participants: ["Alice", "Bob"] },
      ];
      repo.seedLegacy([
        {
          id: VALID_ID_2,
          userId: "user-1",
          title: "Seeded Stay",
          totalAmount: 120,
          participants: ["Alice", "Bob"],
          category: "stays",
          items: seedItems,
        },
      ]);
      seedItems[0].participants.push("Intruder");

      const seeded = await repo.findOwnedById(VALID_ID_2, "user-1");
      expect(seeded?.category).toBe("stays");
      expect(seeded?.items).toEqual([
        { id: "s1", name: "Hotel", amount: 120, participants: ["Alice", "Bob"] },
      ]);
    });
  });
});

describe("updateOwned keeps settled marks", () => {
  it("keeps who has paid when the split mode changes", async () => {
    const repo = new InMemoryBillRepository();
    const bill = await repo.create("u1", {
      title: "Dinner",
      totalAmount: 90,
      currency: "USD",
      participants: ["You", "Bob", "Cy"],
      paidBy: "You",
      splitMode: "exact",
      group: null,
      splits: [
        { participant: "You", amount: 30 },
        { participant: "Bob", amount: 30 },
        { participant: "Cy", amount: 30 },
      ],
    });
    await repo.toggleSettle(bill.id, "u1", { participant: "Bob", settled: true });

    const updated = await repo.updateOwned(bill.id, "u1", { splitMode: "equal" });

    expect(updated?.splits?.map((s) => [s.participant, s.settled])).toEqual([
      ["You", false],
      ["Bob", true],
      ["Cy", false],
    ]);
  });
});
