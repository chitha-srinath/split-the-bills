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
import { isDuplicateKey } from "./mongo-errors.js";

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
  isDuplicateKey(error) && "handle" in ((error as { keyPattern?: object }).keyPattern ?? {});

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
    avatar: document.avatar ?? null,
    updatedAt,
  };
}

/** Callers pass input already parsed by `updateProfileSchema` (the PATCH /profile route does). */
export interface ProfileRepository {
  getOrCreateDefault(userId: string): Promise<UserProfilePreferences>;
  updateProfile(userId: string, input: UpdateProfileInput): Promise<UserProfilePreferences>;
  /** Which of these users turned email notifications off (no profile yet means on). */
  emailOptOuts(userIds: string[]): Promise<Set<string>>;
}

export class MongooseProfileRepository implements ProfileRepository {
  constructor(private readonly profileModel: Model<ProfileDocument> = ProfileModel) {}

  async getOrCreateDefault(userId: string): Promise<UserProfilePreferences> {
    const normalizedUserId = requireValidUserId(userId);
    try {
      const doc = await this.profileModel
        .findOneAndUpdate(
          { userId: normalizedUserId },
          // setDefaultsOnInsert fills every other field from the schema's defaults.
          { $setOnInsert: { userId: normalizedUserId } },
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
      if (isDuplicateKey(error)) {
        const existing = await this.profileModel.findOne({ userId: normalizedUserId }).lean();
        if (existing) {
          return toUserProfilePreferences(existing as ProfileDocument);
        }
      }
      throw error;
    }
  }

  async emailOptOuts(userIds: string[]): Promise<Set<string>> {
    if (userIds.length === 0) return new Set();
    const docs = await this.profileModel
      .find({ userId: { $in: userIds }, emailNotifications: false }, { userId: 1 })
      .lean();
    return new Set(docs.map((doc) => doc.userId));
  }

  async updateProfile(userId: string, input: UpdateProfileInput): Promise<UserProfilePreferences> {
    const normalizedUserId = requireValidUserId(userId);

    const setFields: Partial<
      Pick<
        ProfileDocument,
        "handle" | "defaultCurrency" | "autoSplitTaxTip" | "emailNotifications" | "avatar"
      >
    > = {};
    if (input.avatar !== undefined) {
      setFields.avatar = input.avatar;
    }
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

    // Fields not being set come from the schema's defaults (setDefaultsOnInsert).
    const setOnInsert = { $setOnInsert: { userId: normalizedUserId } };
    const updateDoc =
      Object.keys(setFields).length > 0 ? { $set: setFields, ...setOnInsert } : setOnInsert;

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
      if (isDuplicateKey(error)) {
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
