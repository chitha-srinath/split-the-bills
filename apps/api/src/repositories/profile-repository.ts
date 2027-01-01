import { randomUUID } from "node:crypto";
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
import type { PhotoStorage } from "../photo-storage.js";
import { RepositoryValidationError, UPLOAD_WINDOW_MS } from "./bill-repository.js";
import { isDuplicateKey } from "./mongo-errors.js";

export { RepositoryValidationError };

/** Thrown when another profile already uses the handle (any letter case). */
export class HandleTakenError extends RepositoryValidationError {
  constructor() {
    super("That handle is taken", [{ path: "handle", message: "That handle is taken" }]);
  }
}

/**
 * Where a user's photo was kept before every upload got its own key, and still is for photos not
 * changed since. Renaming this path would lose them.
 */
export const avatarKey = (userId: string) => `splinzu/avatars/${userId}`;

/** The photo to show for a profile: the file in storage, else the one kept in the profile. */
export const avatarUrl = (
  doc: Pick<ProfileDocument, "userId" | "avatar" | "avatarFile">,
  photoStorage?: PhotoStorage,
): string | null =>
  doc.avatarFile && photoStorage
    ? photoStorage.url(doc.avatarFile.key ?? avatarKey(doc.userId), doc.avatarFile.version)
    : (doc.avatar ?? null);

/** Uploads a user may start within one upload window; each could leave a file until it is cleaned up. */
export const MAX_AVATAR_UPLOADS = 10;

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
  signAvatarUpload(userId: string): Promise<PhotoUpload | null>;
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
    private readonly log?: { error: (error: unknown, message: string) => void },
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

  /** Every upload gets its own key, so a link to one photo never opens a later one. */
  async signAvatarUpload(userId: string): Promise<PhotoUpload | null> {
    if (!this.photoStorage) return null;
    const doc = await this.profileModel.findOne({ userId }).lean();
    // Clears uploads that were never finished.
    await this.deleteAvatarFiles(userId, doc?.avatarKeys, this.currentKey(doc));
    const key = `${avatarKey(userId)}-${randomUUID()}`;
    try {
      // Checked and added in one write: with the list full nothing matches, and the upsert hits the unique userId.
      await this.profileModel.updateOne(
        { userId, [`avatarKeys.${MAX_AVATAR_UPLOADS - 1}`]: { $exists: false } },
        { $push: { avatarKeys: { key, signedAt: new Date() } } },
        { upsert: true },
      );
    } catch (error) {
      if (!isDuplicateKey(error)) throw error;
      throw new RepositoryValidationError("Too many photo changes. Try again in an hour.");
    }
    return this.photoStorage.signUpload(key);
  }

  private currentKey(doc: ProfileDocument | null) {
    return doc?.avatarFile ? (doc.avatarFile.key ?? avatarKey(doc.userId)) : undefined;
  }

  /**
   * Deletes the user's photos from storage except `keep`. A key is forgotten only once its upload
   * permission has expired, or a file sent after this would never be cleaned up. A failed delete is
   * only logged: the photo change itself worked, and the next one tries the file again.
   */
  private async deleteAvatarFiles(
    userId: string,
    keys: ProfileDocument["avatarKeys"] = [],
    keep?: string,
  ) {
    const storage = this.photoStorage;
    if (!storage) return;
    const expired = new Date(Date.now() - UPLOAD_WINDOW_MS);
    const unused = [avatarKey(userId), ...keys.map(({ key }) => key)].filter((key) => key !== keep);
    const failed = new Set<string>();
    await Promise.all(
      unused.map((key) =>
        storage.delete(key).catch((error: unknown) => {
          failed.add(key);
          this.log?.error(error, "deleting an old profile photo failed");
        }),
      ),
    );
    const deleted = unused.filter((key) => !failed.has(key));
    await this.profileModel.updateOne(
      { userId },
      { $pull: { avatarKeys: { key: { $in: deleted }, signedAt: { $lt: expired } } } },
    );
  }

  async finishAvatarUpload(userId: string): Promise<UserProfilePreferences> {
    const doc = await this.profileModel.findOne({ userId }).lean();
    const key = doc?.avatarKeys?.at(-1)?.key;
    const file = key && (await this.photoStorage?.find(key));
    if (!file) throw new RepositoryValidationError("The photo didn't upload. Try again.");
    if (file.bytes > MAX_BILL_PHOTO_BYTES) {
      await this.deleteAvatarFiles(userId, doc?.avatarKeys, this.currentKey(doc));
      throw new RepositoryValidationError("Photo is too large");
    }
    const saved = await this.saveProfile(userId, { avatar: null }, { ...file, key });
    await this.deleteAvatarFiles(userId, doc?.avatarKeys, key);
    return saved;
  }

  async updateProfile(userId: string, input: UpdateProfileInput): Promise<UserProfilePreferences> {
    const saved = await this.saveProfile(userId, input);
    if (input.avatar !== undefined && this.photoStorage) {
      const doc = await this.profileModel.findOne({ userId }).lean();
      await this.deleteAvatarFiles(userId, doc?.avatarKeys, this.currentKey(doc));
    }
    return saved;
  }

  private async saveProfile(
    userId: string,
    input: UpdateProfileInput,
    avatarFile: ProfileDocument["avatarFile"] = null,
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
