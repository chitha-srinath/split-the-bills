import { describe, it, expect, vi } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";
import { type Model } from "mongoose";
import {
  DEFAULT_CURRENCY,
  type ProfileResponse,
  type UpdateProfileInput,
  type UserProfilePreferences,
} from "@bill-splitter/core";
import {
  normalizeHandle,
  profileSchema,
  ProfileModel,
  type ProfileDocument,
} from "../../src/models/profile.js";
import {
  type ProfileRepository,
  RepositoryValidationError,
  toUserProfilePreferences,
  MongooseProfileRepository,
  InMemoryProfileRepository,
} from "../../src/repositories/profile-repository.js";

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
        const require = createRequire(import.meta.url);
        const tscBin = require.resolve("typescript/bin/tsc");
        execFileSync(process.execPath, [tscBin, "-b"], {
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

describe("ST-005 — Profile model and ProfileRepository", () => {
  describe("1. Node 24 ESM smoke for built profile model and repository", () => {
    it(
      "loads built dist/models/profile.js under native Node ESM without runtime named Mongoose imports",
      { timeout: 15000 },
      () => {
        const apiRoot = ensureApiBuild([
          ["src/models/profile.ts", "dist/models/profile.js"],
          ["src/repositories/profile-repository.ts", "dist/repositories/profile-repository.js"],
        ]);
        const distProfileModelPath = path.join(apiRoot, "dist/models/profile.js");
        const distProfileRepoPath = path.join(apiRoot, "dist/repositories/profile-repository.js");

        const modelSource = fs.readFileSync(distProfileModelPath, "utf-8");
        const repoSource = fs.readFileSync(distProfileRepoPath, "utf-8");
        expect(modelSource).not.toMatch(
          /import\s+(?:mongoose\s*,\s*)?\{[^}]*\}\s*from\s*["']mongoose["']/,
        );
        expect(repoSource).not.toMatch(
          /import\s+(?:mongoose\s*,\s*)?\{[^}]*\}\s*from\s*["']mongoose["']/,
        );
        expect(modelSource).toMatch(/import\s+mongoose\s+from\s+["']mongoose["']/);

        const script = [
          `import(${JSON.stringify(pathToFileURL(distProfileModelPath).href)})`,
          `  .then((m) => {`,
          `    if (!m.ProfileModel || !m.profileSchema) process.exit(2);`,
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

  describe("2. Profile preference schema, defaults, normalization, and identity exclusion", () => {
    it("enforces one unique userId index without duplicates and contains no name or email paths", () => {
      const indexes = profileSchema.indexes();
      const userIdIndexes = indexes.filter(
        ([fields]) => fields.userId === 1 && Object.keys(fields).length === 1,
      );
      expect(userIdIndexes).toHaveLength(1);
      expect(userIdIndexes[0]?.[1]?.unique).toBe(true);
      expect(profileSchema.path("userId")?.options.index).toBeFalsy();
      expect(profileSchema.path("userId")?.options.unique).toBeFalsy();

      expect(profileSchema.path("handle")).toBeDefined();
      expect(profileSchema.path("defaultCurrency")).toBeDefined();
      expect(profileSchema.path("autoSplitTaxTip")).toBeDefined();
      expect(profileSchema.path("updatedAt")).toBeDefined();
      expect(profileSchema.path("name")).toBeUndefined();
      expect(profileSchema.path("email")).toBeUndefined();
    });

    it("applies post-ST-002 defaults, normalizes nullable handle, and validates fields", () => {
      const defaultsDoc = new ProfileModel({ userId: "user-1" });
      expect(defaultsDoc.validateSync()).toBeUndefined();
      expect(defaultsDoc.handle).toBeNull();
      expect(defaultsDoc.defaultCurrency).toBe(DEFAULT_CURRENCY);
      expect(defaultsDoc.autoSplitTaxTip).toBe(true);

      expect(normalizeHandle(null)).toBeNull();
      expect(normalizeHandle(undefined)).toBeNull();
      expect(normalizeHandle("   ")).toBeNull();
      expect(normalizeHandle("maya")).toBe("@maya");
      expect(normalizeHandle("  @Maya_26  ")).toBe("@Maya_26");

      const normalizedDoc = new ProfileModel({
        userId: "user-2",
        handle: "  maya  ",
        defaultCurrency: "KRW",
        autoSplitTaxTip: false,
      });
      expect(normalizedDoc.validateSync()).toBeUndefined();
      expect(normalizedDoc.handle).toBe("@maya");
      expect(normalizedDoc.defaultCurrency).toBe("KRW");
      expect(normalizedDoc.autoSplitTaxTip).toBe(false);

      const badCurrency = new ProfileModel({
        userId: "user-3",
        defaultCurrency: "BTC",
      });
      expect(badCurrency.validateSync()).toBeDefined();

      const badHandle = new ProfileModel({
        userId: "user-4",
        handle: "bad handle!",
      });
      expect(badHandle.validateSync()).toBeDefined();
    });

    it("toUserProfilePreferences maps timestamps and strips non-preference fields", () => {
      const mapped = toUserProfilePreferences({
        userId: "user-1",
        handle: "maya",
        defaultCurrency: "EUR",
        autoSplitTaxTip: false,
        updatedAt: new Date("2026-12-05T12:00:00.000Z"),
        _id: "507f1f77bcf86cd799439011",
        name: "Maya",
        email: "maya@example.com",
      } as ProfileDocument & Record<string, unknown>);

      expect(mapped).toEqual({
        userId: "user-1",
        handle: "@maya",
        defaultCurrency: "EUR",
        autoSplitTaxTip: false,
        updatedAt: "2026-12-05T12:00:00.000Z",
      });
      expect("name" in mapped).toBe(false);
      expect("email" in mapped).toBe(false);
      expect("_id" in mapped).toBe(false);
    });
  });

  describe("3. MongooseProfileRepository (mocked ProfileModel, zero live mongod)", () => {
    it("lazily and idempotently provisions default UserProfilePreferences via getOrCreateDefault", async () => {
      const createdDoc = {
        _id: "507f1f77bcf86cd799439011",
        userId: "user-1",
        handle: null,
        defaultCurrency: "USD" as const,
        autoSplitTaxTip: true,
        createdAt: new Date("2026-12-05T12:00:00.000Z"),
        updatedAt: new Date("2026-12-05T12:00:00.000Z"),
      };
      const existingCustomizedDoc = {
        _id: "507f1f77bcf86cd799439011",
        userId: "user-1",
        handle: "@maya",
        defaultCurrency: "KRW" as const,
        autoSplitTaxTip: false,
        updatedAt: new Date("2026-12-05T13:00:00.000Z"),
      };

      const leanMock = vi
        .fn()
        .mockResolvedValueOnce(createdDoc)
        .mockResolvedValueOnce(existingCustomizedDoc);
      const findOneAndUpdateMock = vi.fn().mockReturnValue({ lean: leanMock });
      const mockModel = {
        findOneAndUpdate: findOneAndUpdateMock,
      } as unknown as Model<ProfileDocument>;

      const repo = new MongooseProfileRepository(mockModel);

      const first = await repo.getOrCreateDefault("user-1");
      expect(findOneAndUpdateMock).toHaveBeenCalledWith(
        { userId: "user-1" },
        {
          $setOnInsert: {
            userId: "user-1",
            handle: null,
            defaultCurrency: DEFAULT_CURRENCY,
            autoSplitTaxTip: true,
          },
        },
        expect.objectContaining({
          upsert: true,
          returnDocument: "after",
          setDefaultsOnInsert: true,
        }),
      );
      expect(first).toEqual({
        userId: "user-1",
        handle: null,
        defaultCurrency: "USD",
        autoSplitTaxTip: true,
        updatedAt: "2026-12-05T12:00:00.000Z",
      });
      expect("name" in first).toBe(false);
      expect("email" in first).toBe(false);

      const second = await repo.getOrCreateDefault("user-1");
      expect(second).toEqual({
        userId: "user-1",
        handle: "@maya",
        defaultCurrency: "KRW",
        autoSplitTaxTip: false,
        updatedAt: "2026-12-05T13:00:00.000Z",
      });
    });

    it("recovers from concurrent upsert duplicate key error (11000) in getOrCreateDefault", async () => {
      const existingDoc = {
        userId: "user-race",
        handle: null,
        defaultCurrency: "USD" as const,
        autoSplitTaxTip: true,
        updatedAt: new Date("2026-12-05T12:00:00.000Z"),
      };
      const dupError = Object.assign(new Error("E11000 duplicate key"), { code: 11000 });
      const mockModel = {
        findOneAndUpdate: vi.fn().mockReturnValue({
          lean: vi.fn().mockRejectedValue(dupError),
        }),
        findOne: vi.fn().mockReturnValue({
          lean: vi.fn().mockResolvedValue(existingDoc),
        }),
      } as unknown as Model<ProfileDocument>;

      const repo = new MongooseProfileRepository(mockModel);
      const prefs = await repo.getOrCreateDefault("user-race");

      expect(mockModel.findOne).toHaveBeenCalledWith({ userId: "user-race" });
      expect(prefs.userId).toBe("user-race");
      expect(prefs.defaultCurrency).toBe("USD");
    });

    it("updateProfile validates and merges only UpdateProfileInput fields scoped to userId", async () => {
      const updatedDoc = {
        userId: "user-1",
        handle: "@maya",
        defaultCurrency: "KRW" as const,
        autoSplitTaxTip: false,
        updatedAt: new Date("2026-12-05T14:00:00.000Z"),
      };
      const findOneAndUpdateMock = vi.fn().mockReturnValue({
        lean: vi.fn().mockResolvedValue(updatedDoc),
      });
      const mockModel = {
        findOneAndUpdate: findOneAndUpdateMock,
      } as unknown as Model<ProfileDocument>;

      const repo = new MongooseProfileRepository(mockModel);
      const result = await repo.updateProfile("user-1", {
        handle: "maya",
        defaultCurrency: "KRW",
        autoSplitTaxTip: false,
      });

      expect(findOneAndUpdateMock).toHaveBeenCalledWith(
        { userId: "user-1" },
        {
          $set: {
            handle: "@maya",
            defaultCurrency: "KRW",
            autoSplitTaxTip: false,
          },
          $setOnInsert: {
            userId: "user-1",
          },
        },
        expect.objectContaining({
          upsert: true,
          returnDocument: "after",
          setDefaultsOnInsert: true,
          runValidators: true,
        }),
      );
      expect(result).toEqual({
        userId: "user-1",
        handle: "@maya",
        defaultCurrency: "KRW",
        autoSplitTaxTip: false,
        updatedAt: "2026-12-05T14:00:00.000Z",
      });
      expect("name" in result).toBe(false);
      expect("email" in result).toBe(false);
    });

    it("rejects invalid inputs and name/email-shaped excess data without persisting", async () => {
      const findOneAndUpdateMock = vi.fn();
      const mockModel = {
        findOneAndUpdate: findOneAndUpdateMock,
      } as unknown as Model<ProfileDocument>;
      const repo = new MongooseProfileRepository(mockModel);

      await expect(repo.getOrCreateDefault("   ")).rejects.toThrow(RepositoryValidationError);
      await expect(repo.updateProfile("user-1", { handle: "bad handle!" })).rejects.toThrow(
        RepositoryValidationError,
      );
      await expect(
        repo.updateProfile("user-1", {
          defaultCurrency: "BTC" as UpdateProfileInput["defaultCurrency"],
        }),
      ).rejects.toThrow(RepositoryValidationError);
      await expect(
        repo.updateProfile("user-1", {
          defaultCurrency: "KRW",
          name: "Maya",
          email: "maya@example.com",
        } as UpdateProfileInput),
      ).rejects.toThrow(RepositoryValidationError);

      expect(findOneAndUpdateMock).not.toHaveBeenCalled();
    });
  });

  describe("4. InMemoryProfileRepository", () => {
    it("creates defaults lazily, merges updates with handle normalization, and isolates users", async () => {
      const repo = new InMemoryProfileRepository();

      const defaultsA = await repo.getOrCreateDefault("user-a");
      expect(defaultsA).toMatchObject({
        userId: "user-a",
        handle: null,
        defaultCurrency: "USD",
        autoSplitTaxTip: true,
      });
      expect(Number.isNaN(Date.parse(defaultsA.updatedAt))).toBe(false);
      expect("name" in defaultsA).toBe(false);
      expect("email" in defaultsA).toBe(false);

      const updatedA1 = await repo.updateProfile("user-a", {
        handle: "  alex_99  ",
        defaultCurrency: "JPY",
      });
      expect(updatedA1.handle).toBe("@alex_99");
      expect(updatedA1.defaultCurrency).toBe("JPY");
      expect(updatedA1.autoSplitTaxTip).toBe(true);

      // Partial update preserves previous handle & currency
      const updatedA2 = await repo.updateProfile("user-a", {
        autoSplitTaxTip: false,
      });
      expect(updatedA2.handle).toBe("@alex_99");
      expect(updatedA2.defaultCurrency).toBe("JPY");
      expect(updatedA2.autoSplitTaxTip).toBe(false);

      // Clear handle back to null
      const clearedA = await repo.updateProfile("user-a", { handle: null });
      expect(clearedA.handle).toBeNull();
      expect(clearedA.defaultCurrency).toBe("JPY");

      // User B remains isolated with clean defaults
      const defaultsB = await repo.getOrCreateDefault("user-b");
      expect(defaultsB).toMatchObject({
        userId: "user-b",
        handle: null,
        defaultCurrency: "USD",
        autoSplitTaxTip: true,
      });

      // Subsequent getOrCreateDefault returns persisted updates for user A
      const fetchedA = await repo.getOrCreateDefault("user-a");
      expect(fetchedA.defaultCurrency).toBe("JPY");
      expect(fetchedA.autoSplitTaxTip).toBe(false);
    });

    it("rejects invalid fields and name/email excess data and returns defensive copies", async () => {
      const repo = new InMemoryProfileRepository();
      await repo.updateProfile("user-a", { handle: "maya", defaultCurrency: "EUR" });

      await expect(
        repo.updateProfile("user-a", {
          defaultCurrency: "KRW",
          name: "Maya",
          email: "maya@example.com",
        } as UpdateProfileInput),
      ).rejects.toThrow(RepositoryValidationError);

      await expect(repo.updateProfile("user-a", { handle: "@" })).rejects.toThrow(
        RepositoryValidationError,
      );

      const fetched = await repo.getOrCreateDefault("user-a");
      expect(fetched.defaultCurrency).toBe("EUR");
      expect(fetched.handle).toBe("@maya");

      // Mutate returned copy
      fetched.handle = "@mutated";
      fetched.defaultCurrency = "KRW";
      fetched.autoSplitTaxTip = false;

      const refetch = await repo.getOrCreateDefault("user-a");
      expect(refetch.handle).toBe("@maya");
      expect(refetch.defaultCurrency).toBe("EUR");
      expect(refetch.autoSplitTaxTip).toBe(true);
    });
  });

  describe("5. Compile-time ProfileRepository boundary proof", () => {
    it("binds both implementations to exact UserProfilePreferences signatures without ProfileResponse", async () => {
      const inMemoryRepo = new InMemoryProfileRepository() satisfies ProfileRepository;
      const mongoRepo = new MongooseProfileRepository({
        findOneAndUpdate: vi.fn().mockReturnValue({
          lean: vi.fn().mockResolvedValue({
            userId: "u1",
            handle: null,
            defaultCurrency: "USD",
            autoSplitTaxTip: true,
            updatedAt: new Date("2026-12-05T00:00:00.000Z"),
          }),
        }),
      } as unknown as Model<ProfileDocument>) satisfies ProfileRepository;

      const prefs = (await inMemoryRepo.getOrCreateDefault("u1")) satisfies UserProfilePreferences;
      const updated = (await mongoRepo.updateProfile("u1", {
        defaultCurrency: "KRW",
      })) satisfies UserProfilePreferences;

      // @ts-expect-error ProfileRepository returns UserProfilePreferences, never ProfileResponse
      const invalidResponse: ProfileResponse = prefs;
      // @ts-expect-error UpdateProfileInput does not accept OAuth name/email
      const invalidUpdate: UpdateProfileInput = { name: "Maya", email: "maya@example.com" };

      expect(invalidResponse.userId).toBe("u1");
      expect(invalidUpdate).toBeDefined();
      expect(updated.userId).toBe("u1");
    });
  });
});
