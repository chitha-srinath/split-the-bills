import { describe, it, expect, vi } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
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

describe("ST-005 — Profile model and ProfileRepository", () => {
  describe("1. Node 24 ESM smoke for built profile model and repository", () => {
    it(
      "loads built dist/models/profile.js and dist/repositories/profile-repository.js under native Node ESM without runtime named Mongoose imports",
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
          `Promise.all([`,
          `  import(${JSON.stringify(pathToFileURL(distProfileModelPath).href)}),`,
          `  import(${JSON.stringify(pathToFileURL(distProfileRepoPath).href)}),`,
          `])`,
          `  .then(([modelMod, repoMod]) => {`,
          `    if (!modelMod.ProfileModel || !modelMod.profileSchema || typeof modelMod.normalizeHandle !== "function") process.exit(2);`,
          `    if (!repoMod.MongooseProfileRepository || typeof repoMod.toUserProfilePreferences !== "function") process.exit(3);`,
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
      const rawDoc = {
        userId: "user-1",
        handle: "maya",
        defaultCurrency: "EUR",
        autoSplitTaxTip: false,
        createdAt: new Date("2026-12-05T12:00:00.000Z"),
        updatedAt: new Date("2026-12-05T12:00:00.000Z"),
        _id: "507f1f77bcf86cd799439011",
        name: "Maya",
        email: "maya@example.com",
      } satisfies ProfileDocument & Record<string, unknown>;
      const mapped = toUserProfilePreferences(rawDoc);

      expect(mapped).toEqual({
        userId: "user-1",
        handle: "@maya",
        defaultCurrency: "EUR",
        autoSplitTaxTip: false,
        emailNotifications: true,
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
        emailNotifications: true,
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
        emailNotifications: true,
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
        emailNotifications: true,
        updatedAt: "2026-12-05T14:00:00.000Z",
      });
      expect("name" in result).toBe(false);
      expect("email" in result).toBe(false);
    });

    it("rejects a blank user id without persisting", async () => {
      const findOneAndUpdateMock = vi.fn();
      const mockModel = {
        findOneAndUpdate: findOneAndUpdateMock,
      } as unknown as Model<ProfileDocument>;
      const repo = new MongooseProfileRepository(mockModel);

      await expect(repo.getOrCreateDefault("   ")).rejects.toThrow(RepositoryValidationError);
      await expect(repo.updateProfile("   ", { handle: "maya" })).rejects.toThrow(
        RepositoryValidationError,
      );

      expect(findOneAndUpdateMock).not.toHaveBeenCalled();
    });

    it("updateProfile isolates single-field partial upserts between $set and $setOnInsert", async () => {
      const currencyUpdatedDoc = {
        userId: "user-1",
        handle: "@existing",
        defaultCurrency: "KRW" as const,
        autoSplitTaxTip: true,
        createdAt: new Date("2026-12-05T12:00:00.000Z"),
        updatedAt: new Date("2026-12-05T14:30:00.000Z"),
      };
      const handleUpdatedDoc = {
        userId: "user-2",
        handle: "@maya",
        defaultCurrency: "USD" as const,
        autoSplitTaxTip: true,
        createdAt: new Date("2026-12-05T12:00:00.000Z"),
        updatedAt: new Date("2026-12-05T14:35:00.000Z"),
      };
      const findOneAndUpdateMock = vi
        .fn()
        .mockReturnValueOnce({ lean: vi.fn().mockResolvedValue(currencyUpdatedDoc) })
        .mockReturnValueOnce({ lean: vi.fn().mockResolvedValue(handleUpdatedDoc) });
      const mockModel = {
        findOneAndUpdate: findOneAndUpdateMock,
      } as unknown as Model<ProfileDocument>;

      const repo = new MongooseProfileRepository(mockModel);

      const currencyResult = await repo.updateProfile("user-1", { defaultCurrency: "KRW" });
      expect(findOneAndUpdateMock).toHaveBeenNthCalledWith(
        1,
        { userId: "user-1" },
        {
          $set: { defaultCurrency: "KRW" },
          $setOnInsert: {
            userId: "user-1",
            handle: null,
            autoSplitTaxTip: true,
          },
        },
        expect.objectContaining({
          upsert: true,
          returnDocument: "after",
          setDefaultsOnInsert: true,
          runValidators: true,
        }),
      );
      expect(currencyResult).toEqual({
        userId: "user-1",
        handle: "@existing",
        defaultCurrency: "KRW",
        autoSplitTaxTip: true,
        emailNotifications: true,
        updatedAt: "2026-12-05T14:30:00.000Z",
      });

      const handleResult = await repo.updateProfile("user-2", { handle: "maya" });
      expect(findOneAndUpdateMock).toHaveBeenNthCalledWith(
        2,
        { userId: "user-2" },
        {
          $set: { handle: "@maya" },
          $setOnInsert: {
            userId: "user-2",
            defaultCurrency: DEFAULT_CURRENCY,
            autoSplitTaxTip: true,
          },
        },
        expect.objectContaining({
          upsert: true,
          returnDocument: "after",
          setDefaultsOnInsert: true,
          runValidators: true,
        }),
      );
      expect(handleResult.handle).toBe("@maya");
      expect(handleResult.defaultCurrency).toBe(DEFAULT_CURRENCY);
    });

    it("updateProfile handles empty {} upsert via $setOnInsert without an empty $set", async () => {
      const defaultDoc = {
        userId: "user-empty",
        handle: null,
        defaultCurrency: "USD" as const,
        autoSplitTaxTip: true,
        createdAt: new Date("2026-12-05T12:00:00.000Z"),
        updatedAt: new Date("2026-12-05T15:00:00.000Z"),
      };
      const findOneAndUpdateMock = vi.fn().mockReturnValue({
        lean: vi.fn().mockResolvedValue(defaultDoc),
      });
      const mockModel = {
        findOneAndUpdate: findOneAndUpdateMock,
      } as unknown as Model<ProfileDocument>;

      const repo = new MongooseProfileRepository(mockModel);
      const result = await repo.updateProfile("user-empty", {});

      expect(findOneAndUpdateMock).toHaveBeenCalledWith(
        { userId: "user-empty" },
        {
          $setOnInsert: {
            userId: "user-empty",
            handle: null,
            defaultCurrency: DEFAULT_CURRENCY,
            autoSplitTaxTip: true,
          },
        },
        expect.objectContaining({
          upsert: true,
          returnDocument: "after",
          setDefaultsOnInsert: true,
          runValidators: true,
        }),
      );
      const updateArg = findOneAndUpdateMock.mock.calls[0]?.[1] as Record<string, unknown>;
      expect("$set" in updateArg).toBe(false);
      expect(result).toEqual({
        userId: "user-empty",
        handle: null,
        defaultCurrency: DEFAULT_CURRENCY,
        autoSplitTaxTip: true,
        emailNotifications: true,
        updatedAt: "2026-12-05T15:00:00.000Z",
      });
    });

    it("updateProfile recovers from concurrent upsert duplicate key error (11000) for both non-empty and empty payloads", async () => {
      const dupError = Object.assign(new Error("E11000 duplicate key"), { code: 11000 });
      const retriedUpdatedDoc = {
        userId: "user-race-1",
        handle: null,
        defaultCurrency: "JPY" as const,
        autoSplitTaxTip: false,
        createdAt: new Date("2026-12-05T12:00:00.000Z"),
        updatedAt: new Date("2026-12-05T16:00:00.000Z"),
      };
      const findOneAndUpdateMock = vi
        .fn()
        .mockReturnValueOnce({ lean: vi.fn().mockRejectedValue(dupError) })
        .mockReturnValueOnce({ lean: vi.fn().mockResolvedValue(retriedUpdatedDoc) })
        .mockReturnValueOnce({ lean: vi.fn().mockRejectedValue(dupError) });
      const existingEmptyRaceDoc = {
        userId: "user-race-2",
        handle: "@existing",
        defaultCurrency: "EUR" as const,
        autoSplitTaxTip: true,
        createdAt: new Date("2026-12-05T12:00:00.000Z"),
        updatedAt: new Date("2026-12-05T16:05:00.000Z"),
      };
      const findOneMock = vi.fn().mockReturnValue({
        lean: vi.fn().mockResolvedValue(existingEmptyRaceDoc),
      });
      const mockModel = {
        findOneAndUpdate: findOneAndUpdateMock,
        findOne: findOneMock,
      } as unknown as Model<ProfileDocument>;

      const repo = new MongooseProfileRepository(mockModel);

      const retried = await repo.updateProfile("user-race-1", {
        defaultCurrency: "JPY",
        autoSplitTaxTip: false,
      });
      expect(findOneAndUpdateMock).toHaveBeenNthCalledWith(
        2,
        { userId: "user-race-1" },
        { $set: { defaultCurrency: "JPY", autoSplitTaxTip: false } },
        { returnDocument: "after", runValidators: true },
      );
      expect(retried).toEqual({
        userId: "user-race-1",
        handle: null,
        defaultCurrency: "JPY",
        autoSplitTaxTip: false,
        emailNotifications: true,
        updatedAt: "2026-12-05T16:00:00.000Z",
      });

      const emptyRetried = await repo.updateProfile("user-race-2", {});
      expect(findOneMock).toHaveBeenCalledWith({ userId: "user-race-2" });
      expect(emptyRetried).toEqual({
        userId: "user-race-2",
        handle: "@existing",
        defaultCurrency: "EUR",
        autoSplitTaxTip: true,
        emailNotifications: true,
        updatedAt: "2026-12-05T16:05:00.000Z",
      });
    });
  });

  describe("5. Compile-time ProfileRepository boundary proof", () => {
    it("binds the repository to exact UserProfilePreferences signatures without ProfileResponse", async () => {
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

      const prefs = (await mongoRepo.updateProfile("u1", {})) satisfies UserProfilePreferences;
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
