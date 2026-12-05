import type { Model } from "mongoose";
import {
  DEFAULT_CURRENCY,
  SUPPORTED_CURRENCIES,
  updateProfileSchema,
  type SupportedCurrencyCode,
  type UpdateProfileInput,
  type UserProfilePreferences,
} from "@bill-splitter/core";
import { normalizeHandle, ProfileModel, type ProfileDocument } from "../models/profile.js";
import { RepositoryValidationError } from "./bill-repository.js";

export { RepositoryValidationError };

const ALLOWED_UPDATE_FIELDS = new Set(["handle", "defaultCurrency", "autoSplitTaxTip"]);

function requireValidUserId(userId: string): string {
  if (typeof userId !== "string" || userId.trim().length === 0) {
    throw new RepositoryValidationError("User ID is required", [
      { path: "userId", message: "User ID is required" },
    ]);
  }
  return userId.trim();
}

function validateUpdateProfileInput(input: UpdateProfileInput): UpdateProfileInput {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    throw new RepositoryValidationError("Invalid profile data", [
      { path: "", message: "Profile update payload must be an object" },
    ]);
  }

  const excessKeys = Object.keys(input).filter((key) => !ALLOWED_UPDATE_FIELDS.has(key));
  if (excessKeys.length > 0) {
    throw new RepositoryValidationError(
      `Unsupported profile fields: ${excessKeys.join(", ")}`,
      excessKeys.map((key) => ({
        path: key,
        message: `Field '${key}' is not a persistable profile preference`,
      })),
    );
  }

  const parsed = updateProfileSchema.safeParse(input);
  if (!parsed.success) {
    throw new RepositoryValidationError(
      "Invalid profile data",
      parsed.error.issues.map((issue) => ({
        path: issue.path.join("."),
        message: issue.message,
      })),
    );
  }

  return parsed.data;
}

function isDuplicateKeyError(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    (error as { code?: unknown }).code === 11000
  );
}

export function toUserProfilePreferences(
  document: Partial<ProfileDocument> & { userId: string },
): UserProfilePreferences {
  const defaultCurrency =
    typeof document.defaultCurrency === "string" && document.defaultCurrency in SUPPORTED_CURRENCIES
      ? (document.defaultCurrency as SupportedCurrencyCode)
      : DEFAULT_CURRENCY;

  const updatedAt =
    document.updatedAt instanceof Date
      ? document.updatedAt.toISOString()
      : typeof document.updatedAt === "string" && !Number.isNaN(Date.parse(document.updatedAt))
        ? new Date(document.updatedAt).toISOString()
        : new Date().toISOString();

  return {
    userId: String(document.userId),
    handle: normalizeHandle(document.handle ?? null),
    defaultCurrency,
    autoSplitTaxTip: document.autoSplitTaxTip ?? true,
    updatedAt,
  };
}

export interface ProfileRepository {
  getOrCreateDefault(userId: string): Promise<UserProfilePreferences>;
  updateProfile(userId: string, input: UpdateProfileInput): Promise<UserProfilePreferences>;
}

export class MongooseProfileRepository implements ProfileRepository {
  constructor(private readonly profileModel: Model<ProfileDocument> = ProfileModel) {}

  async getOrCreateDefault(userId: string): Promise<UserProfilePreferences> {
    const normalizedUserId = requireValidUserId(userId);
    try {
      const doc = await this.profileModel
        .findOneAndUpdate(
          { userId: normalizedUserId },
          {
            $setOnInsert: {
              userId: normalizedUserId,
              handle: null,
              defaultCurrency: DEFAULT_CURRENCY,
              autoSplitTaxTip: true,
            },
          },
          {
            upsert: true,
            returnDocument: "after",
            setDefaultsOnInsert: true,
          },
        )
        .lean();

      if (!doc) {
        throw new Error("Failed to load or initialize profile");
      }

      return toUserProfilePreferences(doc as ProfileDocument);
    } catch (error) {
      if (isDuplicateKeyError(error)) {
        const existing = await this.profileModel.findOne({ userId: normalizedUserId }).lean();
        if (existing) {
          return toUserProfilePreferences(existing as ProfileDocument);
        }
      }
      throw error;
    }
  }

  async updateProfile(userId: string, input: UpdateProfileInput): Promise<UserProfilePreferences> {
    const normalizedUserId = requireValidUserId(userId);
    const validated = validateUpdateProfileInput(input);

    const setFields: Partial<
      Pick<ProfileDocument, "handle" | "defaultCurrency" | "autoSplitTaxTip">
    > = {};
    if (validated.handle !== undefined) {
      setFields.handle = normalizeHandle(validated.handle);
    }
    if (validated.defaultCurrency !== undefined) {
      setFields.defaultCurrency = validated.defaultCurrency;
    }
    if (validated.autoSplitTaxTip !== undefined) {
      setFields.autoSplitTaxTip = validated.autoSplitTaxTip;
    }

    const setOnInsertFields: Partial<ProfileDocument> = {
      userId: normalizedUserId,
    };
    if (!("handle" in setFields)) {
      setOnInsertFields.handle = null;
    }
    if (!("defaultCurrency" in setFields)) {
      setOnInsertFields.defaultCurrency = DEFAULT_CURRENCY;
    }
    if (!("autoSplitTaxTip" in setFields)) {
      setOnInsertFields.autoSplitTaxTip = true;
    }

    const updateDoc =
      Object.keys(setFields).length > 0
        ? { $set: setFields, $setOnInsert: setOnInsertFields }
        : { $setOnInsert: setOnInsertFields };

    try {
      const doc = await this.profileModel
        .findOneAndUpdate({ userId: normalizedUserId }, updateDoc, {
          upsert: true,
          returnDocument: "after",
          setDefaultsOnInsert: true,
          runValidators: true,
        })
        .lean();

      if (!doc) {
        throw new Error("Failed to update profile");
      }

      return toUserProfilePreferences(doc as ProfileDocument);
    } catch (error) {
      if (isDuplicateKeyError(error)) {
        const retryDoc =
          Object.keys(setFields).length > 0
            ? await this.profileModel
                .findOneAndUpdate(
                  { userId: normalizedUserId },
                  { $set: setFields },
                  { returnDocument: "after", runValidators: true },
                )
                .lean()
            : await this.profileModel.findOne({ userId: normalizedUserId }).lean();
        if (retryDoc) {
          return toUserProfilePreferences(retryDoc as ProfileDocument);
        }
      }
      throw error;
    }
  }
}

interface StoredProfileRecord {
  userId: string;
  handle: string | null;
  defaultCurrency: SupportedCurrencyCode;
  autoSplitTaxTip: boolean;
  updatedAt: Date;
}

export class InMemoryProfileRepository implements ProfileRepository {
  private readonly storage = new Map<string, StoredProfileRecord>();

  async getOrCreateDefault(userId: string): Promise<UserProfilePreferences> {
    const normalizedUserId = requireValidUserId(userId);
    let record = this.storage.get(normalizedUserId);
    if (!record) {
      record = {
        userId: normalizedUserId,
        handle: null,
        defaultCurrency: DEFAULT_CURRENCY,
        autoSplitTaxTip: true,
        updatedAt: new Date(),
      };
      this.storage.set(normalizedUserId, record);
    }
    return toUserProfilePreferences(record);
  }

  async updateProfile(userId: string, input: UpdateProfileInput): Promise<UserProfilePreferences> {
    const normalizedUserId = requireValidUserId(userId);
    const validated = validateUpdateProfileInput(input);

    let record = this.storage.get(normalizedUserId);
    if (!record) {
      record = {
        userId: normalizedUserId,
        handle: null,
        defaultCurrency: DEFAULT_CURRENCY,
        autoSplitTaxTip: true,
        updatedAt: new Date(),
      };
      this.storage.set(normalizedUserId, record);
    }

    if (validated.handle !== undefined) {
      record.handle = normalizeHandle(validated.handle);
    }
    if (validated.defaultCurrency !== undefined) {
      record.defaultCurrency = validated.defaultCurrency;
    }
    if (validated.autoSplitTaxTip !== undefined) {
      record.autoSplitTaxTip = validated.autoSplitTaxTip;
    }
    record.updatedAt = new Date();

    return toUserProfilePreferences(record);
  }
}
