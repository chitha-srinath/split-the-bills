import { describe, it, expect, vi } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { pathToFileURL } from "node:url";
import { type Model } from "mongoose";
import { billSchema, BillModel, type BillDocument } from "../../src/models/bill.js";
import type { BillPhotoDocument } from "../../src/models/bill-photo.js";
import {
  RepositoryValidationError,
  toBill,
  toPublicBillSummary,
  MongooseBillRepository,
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
      expect(currencyPath.options.default).toBe("USD");

      const paidByPath = billSchema.path("paidBy");
      expect(paidByPath).toBeDefined();

      const splitModePath = billSchema.path("splitMode");
      expect(splitModePath).toBeDefined();
      expect(splitModePath.options.default).toBe("equal");

      const splitsPath = billSchema.path("splits");
      expect(splitsPath).toBeDefined();

      const groupPath = billSchema.path("group");
      expect(groupPath).toBeDefined();
      expect(groupPath.options.default).toBe(null);

      const shareTokenPath = billSchema.path("shareToken");
      expect(shareTokenPath).toBeDefined();
      expect(shareTokenPath.options.default).toBe(null);

      // Verify shareToken does NOT have unique/index at field level
      expect(shareTokenPath.options.index).toBeFalsy();
      expect(shareTokenPath.options.unique).toBeFalsy();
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

      const bill = toBill(legacyDoc as unknown as Parameters<typeof toBill>[0]);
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

      expect(summary).not.toHaveProperty("userId");
      expect(summary).not.toHaveProperty("shareToken");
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
        splits: { $in: [null, []] },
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
      const findOne = vi.fn();
      const mockModel = { findOne } as unknown as Model<BillDocument>;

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

      findOne.mockReturnValue({
        lean: vi.fn().mockResolvedValue(mockDoc),
      });

      const summary = await repo.findByShareToken(validToken);
      // $type must be in the filter or the partial shareToken index is skipped (full scan).
      expect(mockModel.findOne).toHaveBeenCalledWith({
        shareToken: { $eq: validToken, $type: "string" },
      });
      expect(summary).toBeDefined();
      expect(summary?.title).toBe("Shared Bill");
      expect(summary).not.toHaveProperty("userId");
      expect(summary).not.toHaveProperty("shareToken");
    });

    it("deleteOwned removes doc and returns boolean", async () => {
      const mockModel = {
        findOneAndDelete: vi.fn().mockResolvedValue({ _id: VALID_ID }),
      } as unknown as Model<BillDocument>;
      const photoModel = {
        deleteMany: vi.fn().mockResolvedValue({ deletedCount: 2 }),
      } as unknown as Model<BillPhotoDocument>;

      const repo = new MongooseBillRepository(mockModel, photoModel);

      expect(await repo.deleteOwned("invalid-id", "user-1")).toBe(false);
      expect(mockModel.findOneAndDelete).not.toHaveBeenCalled();

      const deleted = await repo.deleteOwned(VALID_ID, "user-1");
      expect(mockModel.findOneAndDelete).toHaveBeenCalledWith({ _id: VALID_ID, userId: "user-1" });
      expect(deleted).toBe(true);
      // The bill's receipt photos go with it.
      expect(photoModel.deleteMany).toHaveBeenCalledWith({ billId: VALID_ID });
    });

    it("listByUser queries by userId and normalizes every bill", async () => {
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
      expect(all.map((bill) => bill.title)).toEqual(["Dinner Party", "Coffee Break"]);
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
      { timeout: 60_000 }, // spawns a second Node process; slow when every package tests at once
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
          `    if (!repoMod.MongooseBillRepository || typeof repoMod.toBill !== "function" || typeof repoMod.toPublicBillSummary !== "function") process.exit(3);`,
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
        category: "gadgets",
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
    it("persists and hydrates category and items across create, listByUser, and findByShareToken", async () => {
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

      const listed = await repo.listByUser("user-1");
      expect(listed[0]?.category).toBe("transit");
      expect(listed[0]?.items?.[0]?.id).toBe("i1");

      // findByShareToken returns public summary with category/items and no userId/shareToken
      (mockModel.findOne as ReturnType<typeof vi.fn>).mockReturnValueOnce({
        lean: vi.fn().mockResolvedValue(createdDoc),
      });
      const shared = await repo.findByShareToken("tok_1234567890abcdef");
      expect(shared?.category).toBe("transit");
      expect(shared?.items).toEqual([
        { id: "i1", name: "Train", amount: 50, participants: ["Alice", "Bob"] },
      ]);
      expect("userId" in (shared ?? {})).toBe(false);
      expect("shareToken" in (shared ?? {})).toBe(false);
    });

    it("throws RepositoryValidationError on invalid category during create", async () => {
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
          category: "gadgets" as unknown as BillCategory,
        }),
      ).rejects.toThrow(RepositoryValidationError);
      expect(createMock).not.toHaveBeenCalled();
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
});
