import mongoose, { type Model } from "mongoose";
import {
  DEFAULT_PROFILE_CURRENCY,
  SUPPORTED_CURRENCIES,
  type SupportedCurrencyCode,
} from "@bill-splitter/core";
import type { PhotoFile } from "../photo-storage.js";

const { Schema } = mongoose;

const CURRENCY_CODES = Object.keys(SUPPORTED_CURRENCIES) as SupportedCurrencyCode[];

export interface ProfileDocument {
  userId: string;
  handle: string | null;
  defaultCurrency: SupportedCurrencyCode;
  emailNotifications: boolean;
  /** A data URL, when there is no photo storage. */
  avatar: string | null;
  /** The photo in storage, under `key`; without one it is an older photo under avatarKey(userId). */
  avatarFile?: (PhotoFile & { key?: string }) | null;
  /** Keys signed for upload, newest last, kept while they can still be uploaded to or hold the photo in use. */
  avatarKeys?: { key: string; signedAt: Date }[];
  createdAt: Date;
  updatedAt: Date;
}

export function normalizeHandle(handle: string | null | undefined): string | null {
  if (handle === null || handle === undefined) {
    return null;
  }
  const trimmed = handle.trim();
  if (trimmed.length === 0) {
    return null;
  }
  return trimmed.startsWith("@") ? trimmed : `@${trimmed}`;
}

export const profileSchema = new Schema<ProfileDocument>(
  {
    userId: { type: String, required: true },
    handle: {
      type: String,
      trim: true,
      default: null,
      set: (value: string | null | undefined) => normalizeHandle(value),
      validate: {
        validator: (value: string | null) => value === null || /^@[A-Za-z0-9_]{2,30}$/.test(value),
        message: "Handle must be 2-30 alphanumeric or underscore characters",
      },
    },
    defaultCurrency: {
      type: String,
      enum: CURRENCY_CODES,
      required: true,
      default: DEFAULT_PROFILE_CURRENCY,
    },
    emailNotifications: { type: Boolean, default: true },
    avatar: { type: String, default: null },
    avatarFile: {
      type: new Schema<PhotoFile & { key?: string }>(
        {
          key: String,
          mime: String,
          bytes: Number,
          width: Number,
          height: Number,
          version: String,
        },
        { _id: false },
      ),
    },
    avatarKeys: {
      type: [new Schema({ key: String, signedAt: Date }, { _id: false })],
      default: undefined,
    },
  },
  { timestamps: true },
);

profileSchema.index({ userId: 1 }, { unique: true });
/** Handles compare case-insensitively: "@Bob" and "@bob" are the same person. */
export const HANDLE_COLLATION = { locale: "en", strength: 2 } as const;
profileSchema.index(
  { handle: 1 },
  {
    // Own name: an older plain `handle_1` index may exist, and a same-name clash blocks the build.
    name: "handle_unique_ci",
    unique: true,
    collation: HANDLE_COLLATION,
    partialFilterExpression: { handle: { $type: "string" } },
  },
);

export const ProfileModel: Model<ProfileDocument> =
  (mongoose.models.Profile as Model<ProfileDocument> | undefined) ??
  mongoose.model<ProfileDocument>("Profile", profileSchema);
