import type { Model } from "mongoose";
import {
  DEFAULT_CURRENCY,
  SUPPORTED_CURRENCIES,
  type SupportedCurrencyCode,
  type UpdateProfileInput,
  type UserProfilePreferences,
} from "@bill-splitter/core";
import { normalizeHandle, ProfileModel, type ProfileDocument } from "../models/profile.js";
import { RepositoryValidationError } from "./bill-repository.js";

export { RepositoryValidationError };

function requireValidUserId(userId: string): string {
  if (typeof userId !== "string" || userId.trim().length === 0) {
    throw new RepositoryValidationError("User ID is required", [
      { path: "userId", message: "User ID is required" },
    ]);
  }
  return userId.trim();
}

/** Thrown when another profile already uses the handle (any letter case). */
export class HandleTakenError extends RepositoryValidationError {
  constructor() {
    super("That handle is taken", [{ path: "handle", message: "That handle is taken" }]);
  }
}

const isHandleConflict = (error: unknown) =>
  isDuplicateKeyError(error) && "handle" in ((error as { keyPattern?: object }).keyPattern ?? {});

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
    emailNotifications: document.emailNotifications ?? true,
    updatedAt,
  };
}

/** Callers pass input already parsed by `updateProfileSchema` (the PATCH /profile route does). */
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

    const setFields: Partial<
      Pick<ProfileDocument, "handle" | "defaultCurrency" | "autoSplitTaxTip" | "emailNotifications">
    > = {};
    if (input.handle !== undefined) {
      setFields.handle = normalizeHandle(input.handle);
    }
    if (input.defaultCurrency !== undefined) {
      setFields.defaultCurrency = input.defaultCurrency;
    }
    if (input.autoSplitTaxTip !== undefined) {
      setFields.autoSplitTaxTip = input.autoSplitTaxTip;
    }
    if (input.emailNotifications !== undefined) {
      setFields.emailNotifications = input.emailNotifications;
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
      if (isHandleConflict(error)) throw new HandleTakenError();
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
