import type { Model } from "mongoose";
import {
  DEFAULT_CURRENCY,
  MAX_BILL_PHOTO_BYTES,
  SUPPORTED_CURRENCIES,
  type PhotoUpload,
  type SupportedCurrencyCode,
  type UpdateProfileInput,
  type UserProfilePreferences,
} from "@bill-splitter/core";
import { normalizeHandle, ProfileModel, type ProfileDocument } from "../models/profile.js";
import type { PhotoFile, PhotoStorage } from "../photo-storage.js";
import { RepositoryValidationError } from "./bill-repository.js";
import { isDuplicateKey } from "./mongo-errors.js";

export { RepositoryValidationError };

/** Thrown when another profile already uses the handle (any letter case). */
export class HandleTakenError extends RepositoryValidationError {
  constructor() {
    super("That handle is taken", [{ path: "handle", message: "That handle is taken" }]);
  }
}

/** One file per user, so a new photo replaces the old one. Renaming this path would lose saved avatars. */
export const avatarKey = (userId: string) => `splinzu/avatars/${userId}`;

/** The photo to show for a profile: the file in storage, else the one kept in the profile. */
export const avatarUrl = (
  doc: Pick<ProfileDocument, "userId" | "avatar" | "avatarFile">,
  photoStorage?: PhotoStorage,
): string | null =>
  doc.avatarFile && photoStorage
    ? photoStorage.url(avatarKey(doc.userId), doc.avatarFile.version)
    : (doc.avatar ?? null);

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
    emailNotifications: document.emailNotifications ?? true,
    avatar: document.avatar ?? null,
    updatedAt,
  };
}

/** Callers pass input already parsed by `updateProfileSchema` (the PATCH /profile route does). */
export interface ProfileRepository {
  /** `currency` only applies when this call creates the profile. */
  getOrCreateDefault(
    userId: string,
    currency?: SupportedCurrencyCode | null,
  ): Promise<UserProfilePreferences>;
  updateProfile(userId: string, input: UpdateProfileInput): Promise<UserProfilePreferences>;
  /** Signs a browser upload of the user's photo; null without photo storage. */
  signAvatarUpload(userId: string): PhotoUpload | null;
  /** Makes the uploaded photo the user's photo. */
  finishAvatarUpload(userId: string): Promise<UserProfilePreferences>;
  /** Which of these users turned email notifications off (no profile yet means on). */
  emailOptOuts(userIds: string[]): Promise<Set<string>>;
}

export class MongooseProfileRepository implements ProfileRepository {
  constructor(
    private readonly profileModel: Model<ProfileDocument> = ProfileModel,
    /** Without one, the photo stays in the profile as a data URL. */
    private readonly photoStorage?: PhotoStorage,
  ) {}

  private toPreferences(doc: ProfileDocument): UserProfilePreferences {
    return { ...toUserProfilePreferences(doc), avatar: avatarUrl(doc, this.photoStorage) };
  }

  async getOrCreateDefault(
    userId: string,
    currency?: SupportedCurrencyCode | null,
  ): Promise<UserProfilePreferences> {
    // Read first: an upsert would write updatedAt on every page load.
    const found = await this.profileModel.findOne({ userId: userId }).lean();
    if (found) return this.toPreferences(found as ProfileDocument);
    try {
      const doc = await this.profileModel
        .findOneAndUpdate(
          { userId: userId },
          // setDefaultsOnInsert fills every other field from the schema's defaults.
          { $setOnInsert: { userId: userId, ...(currency && { defaultCurrency: currency }) } },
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

      return this.toPreferences(doc as ProfileDocument);
    } catch (error) {
      if (isDuplicateKey(error)) {
        const existing = await this.profileModel.findOne({ userId: userId }).lean();
        if (existing) {
          return this.toPreferences(existing as ProfileDocument);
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

  signAvatarUpload(userId: string): PhotoUpload | null {
    return this.photoStorage?.signUpload(avatarKey(userId), true) ?? null;
  }

  async finishAvatarUpload(userId: string): Promise<UserProfilePreferences> {
    const file = await this.photoStorage?.find(avatarKey(userId));
    if (!file) throw new RepositoryValidationError("The photo didn't upload. Try again.");
    if (file.bytes > MAX_BILL_PHOTO_BYTES) {
      await this.updateProfile(userId, { avatar: null });
      throw new RepositoryValidationError("Photo is too large");
    }
    return this.saveProfile(userId, { avatar: null }, file);
  }

  async updateProfile(userId: string, input: UpdateProfileInput): Promise<UserProfilePreferences> {
    const saved = await this.saveProfile(userId, input);
    if (input.avatar !== undefined) await this.photoStorage?.delete(avatarKey(userId));
    return saved;
  }

  private async saveProfile(
    userId: string,
    input: UpdateProfileInput,
    avatarFile: PhotoFile | null = null,
  ): Promise<UserProfilePreferences> {
    const setFields: Partial<
      Pick<
        ProfileDocument,
        "handle" | "defaultCurrency" | "emailNotifications" | "avatar" | "avatarFile"
      >
    > = {};
    if (input.avatar !== undefined) {
      setFields.avatar = input.avatar;
      setFields.avatarFile = avatarFile;
    }
    if (input.handle !== undefined) {
      setFields.handle = normalizeHandle(input.handle);
    }
    if (input.defaultCurrency !== undefined) {
      setFields.defaultCurrency = input.defaultCurrency;
    }
    if (input.emailNotifications !== undefined) {
      setFields.emailNotifications = input.emailNotifications;
    }

    // Fields not being set come from the schema's defaults (setDefaultsOnInsert).
    const setOnInsert = { $setOnInsert: { userId: userId } };
    const updateDoc =
      Object.keys(setFields).length > 0 ? { $set: setFields, ...setOnInsert } : setOnInsert;

    try {
      const doc = await this.profileModel
        .findOneAndUpdate({ userId: userId }, updateDoc, {
          upsert: true,
          returnDocument: "after",
          setDefaultsOnInsert: true,
          runValidators: true,
        })
        .lean();

      if (!doc) {
        throw new Error("Failed to update profile");
      }

      return this.toPreferences(doc as ProfileDocument);
    } catch (error) {
      if (isHandleConflict(error)) throw new HandleTakenError();
      if (isDuplicateKey(error)) {
        const retryDoc =
          Object.keys(setFields).length > 0
            ? await this.profileModel
                .findOneAndUpdate(
                  { userId: userId },
                  { $set: setFields },
                  { returnDocument: "after", runValidators: true },
                )
                .lean()
            : await this.profileModel.findOne({ userId: userId }).lean();
        if (retryDoc) {
          return this.toPreferences(retryDoc as ProfileDocument);
        }
      }
      throw error;
    }
  }
}
