// Photo storage against a real MongoDB, with an in-memory provider. Skipped unless MONGODB_URI_TEST is set.
import { randomBytes } from "node:crypto";
import { MAX_BILL_PHOTO_BYTES, MAX_BILL_PHOTOS, type CreateBillInput } from "@bill-splitter/core";
import mongoose from "mongoose";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { migratePhotos } from "../../scripts/photo-migration.js";
import { BillPhotoModel } from "../../src/models/bill-photo.js";
import type { PhotoFile, PhotoStorage, StoredPhoto } from "../../src/photo-storage.js";
import { MongooseBillRepository } from "../../src/repositories/bill-repository.js";
import { ProfileModel } from "../../src/models/profile.js";
import {
  MAX_AVATAR_UPLOADS,
  MongooseProfileRepository,
} from "../../src/repositories/profile-repository.js";

const uri = process.env.MONGODB_URI_TEST;
const photo = { mime: "image/png", data: Buffer.from("receipt") };
const dinner: CreateBillInput = {
  title: "Dinner",
  totalAmount: 10,
  currency: "USD",
  participants: ["You", "Bob"],
  paidBy: "You",
  splitMode: "equal",
  group: null,
};

describe.skipIf(!uri)("photo storage against a real MongoDB", () => {
  const files = new Map<string, StoredPhoto>();
  const meta = ({ mime, data }: StoredPhoto): PhotoFile => ({
    mime,
    bytes: data.length,
    width: 1,
    height: 1,
    version: String(data),
  });
  const storage: PhotoStorage = {
    signUpload: (key) => ({ url: "upload", fields: { key } }),
    find: async (key) => (files.has(key) ? meta(files.get(key)!) : null),
    put: async (key, value) => {
      files.set(key, value);
      return meta(value);
    },
    url: (key, version) => `signed:${key}:${version}`,
    delete: async (key) => void files.delete(key),
  };
  const bills = new MongooseBillRepository(undefined, undefined, storage);
  const profiles = new MongooseProfileRepository(undefined, storage);

  /** Signs an upload and, like a browser, sends the photo to storage. */
  async function upload(billId: string, userId: string, value = photo) {
    const started = await bills.startPhotoUpload(billId, userId);
    if (!started?.upload) throw new Error("not signed");
    files.set(started.upload.fields.key!, value);
    return started.photoId;
  }

  beforeAll(async () => {
    await mongoose.connect(uri!, {
      dbName: `bill-splitter-test-${randomBytes(4).toString("hex")}`,
    });
  });
  beforeEach(() => files.clear());
  afterAll(async () => {
    await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
  });

  it("keeps only metadata in MongoDB and deletes the file with the photo", async () => {
    const bill = await bills.create("u1", dinner);
    const photoId = await upload(bill.id, "u1");
    expect((await bills.finishPhotoUpload(bill.id, "u1", photoId))?.photos).toEqual([photoId]);
    const record = (await BillPhotoModel.findById(photoId).lean())!;
    expect(record).toMatchObject({ ...meta(photo), storageKey: `splinzu/receipts/${photoId}` });
    expect(record).not.toHaveProperty("data");
    expect(record).not.toHaveProperty("pending");
    expect(await bills.findPhoto(bill.id, photoId)).toEqual({
      url: `signed:splinzu/receipts/${photoId}:receipt`,
    });

    expect(await bills.removePhoto(bill.id, "someone-else", photoId)).toBeNull();
    expect(files.size).toBe(1);
    expect((await bills.removePhoto(bill.id, "u1", photoId))?.photos ?? []).toEqual([]);
    expect(files.size).toBe(0);
  });

  it("accepts only the user's own upload, for the bill it was signed for", async () => {
    const bill = await bills.create("u2", dinner);
    const other = await bills.create("thief", dinner);
    const photoId = await upload(bill.id, "u2");
    expect(await bills.startPhotoUpload(bill.id, "thief")).toBeNull();
    expect(await bills.finishPhotoUpload(bill.id, "thief", photoId)).toBeNull();
    expect(await bills.finishPhotoUpload(other.id, "thief", photoId)).toBeNull();
  });

  it("refuses a photo that never arrived or is too large", async () => {
    const bill = await bills.create("u5", dinner);
    const missing = await upload(bill.id, "u5");
    files.clear();
    await expect(bills.finishPhotoUpload(bill.id, "u5", missing)).rejects.toThrow("didn't upload");
    const data = Buffer.alloc(MAX_BILL_PHOTO_BYTES + 1);
    const large = await upload(bill.id, "u5", { mime: "image/png", data });
    await expect(bills.finishPhotoUpload(bill.id, "u5", large)).rejects.toThrow("too large");
    expect(files.size).toBe(0);
  });

  it("deletes a photo that would pass the bill's limit", async () => {
    const bill = await bills.create("u6", dinner);
    for (let i = 0; i < MAX_BILL_PHOTOS; i++)
      await bills.finishPhotoUpload(bill.id, "u6", await upload(bill.id, "u6"));
    const extra = await upload(bill.id, "u6");
    expect(await bills.finishPhotoUpload(bill.id, "u6", extra)).toBeNull();
    expect(files.size).toBe(MAX_BILL_PHOTOS);
  });

  it("clears abandoned uploads, which stop counting toward the quota", async () => {
    const bill = await bills.create("u7", dinner);
    const photoId = await upload(bill.id, "u7");
    expect(await bills.countPhotos("u7")).toBe(1);
    await BillPhotoModel.collection.updateOne(
      { _id: new mongoose.Types.ObjectId(photoId) },
      { $set: { createdAt: new Date(Date.now() - 2 * 60 * 60 * 1000) } },
    );
    expect(await bills.countPhotos("u7")).toBe(0);
    await bills.startPhotoUpload(bill.id, "u7");
    expect(files.size).toBe(0);
  });

  /** Signs a profile photo upload and, like a browser, sends it to storage. */
  async function uploadAvatar(userId: string, data: Buffer) {
    const key = (await profiles.signAvatarUpload(userId))!.fields.key!;
    files.set(key, { mime: "image/png", data });
    return key;
  }

  it("gives every profile photo its own key, and deletes the one it replaces", async () => {
    await expect(profiles.finishAvatarUpload("u3")).rejects.toThrow("didn't upload");
    // A photo from before uploads had their own keys.
    const oldKey = "splinzu/avatars/u3";
    files.set(oldKey, { mime: "image/png", data: Buffer.from("old") });
    await ProfileModel.create({ userId: "u3", avatarFile: await storage.find(oldKey) });
    expect((await profiles.getOrCreateDefault("u3")).avatar).toBe(`signed:${oldKey}:old`);

    const seen = new Set([oldKey]);
    for (const text of ["one", "two"]) {
      const before = (await profiles.getOrCreateDefault("u3")).avatar;
      await uploadAvatar("u3", Buffer.from("abandoned"));
      const key = await uploadAvatar("u3", Buffer.from(text));
      expect(seen).not.toContain(key);
      seen.add(key);
      // The current photo stays until the new one is saved.
      expect((await profiles.getOrCreateDefault("u3")).avatar).toBe(before);
      expect((await profiles.finishAvatarUpload("u3")).avatar).toBe(`signed:${key}:${text}`);
      expect([...files.keys()]).toEqual([key]);
    }

    const current = (await profiles.getOrCreateDefault("u3")).avatar;
    await uploadAvatar("u3", Buffer.alloc(MAX_BILL_PHOTO_BYTES + 1));
    await expect(profiles.finishAvatarUpload("u3")).rejects.toThrow("too large");
    expect(files.size).toBe(1);
    const unrelated = await profiles.updateProfile("u3", { emailNotifications: false });
    expect(unrelated.avatar).toBe(current);
    expect((await profiles.updateProfile("u3", { avatar: null })).avatar).toBeNull();
    expect(files.size).toBe(0);
  });

  it("limits profile photo uploads, and cleans up a file sent after its photo was replaced", async () => {
    const late = await uploadAvatar("u8", Buffer.from("one"));
    await profiles.finishAvatarUpload("u8");
    const current = await uploadAvatar("u8", Buffer.from("two"));
    await profiles.finishAvatarUpload("u8");
    files.set(late, photo);
    for (let i = 2; i < MAX_AVATAR_UPLOADS; i++) await profiles.signAvatarUpload("u8");
    expect([...files.keys()]).toEqual([current]);
    await expect(profiles.signAvatarUpload("u8")).rejects.toThrow("Too many photo changes");

    files.set(late, photo);
    await ProfileModel.collection.updateOne(
      { userId: "u8" },
      { $set: { "avatarKeys.$[].signedAt": new Date(Date.now() - 2 * 60 * 60 * 1000) } },
    );
    await profiles.signAvatarUpload("u8");
    expect([...files.keys()]).toEqual([current]);
    // The photo in use, and the upload just started.
    expect((await ProfileModel.findOne({ userId: "u8" }).lean())!.avatarKeys).toHaveLength(2);
  });

  it("changes the profile photo even when the old file can't be deleted, and deletes it later", async () => {
    const old = await uploadAvatar("u9", Buffer.from("one"));
    await profiles.finishAvatarUpload("u9");
    const broken = vi.spyOn(storage, "delete").mockRejectedValue(new Error("Storage is down"));
    try {
      const key = await uploadAvatar("u9", Buffer.from("two"));
      expect((await profiles.finishAvatarUpload("u9")).avatar).toBe(`signed:${key}:two`);
      // Even once the upload window is over, the file is not forgotten.
      await ProfileModel.collection.updateOne(
        { userId: "u9" },
        { $set: { "avatarKeys.$[].signedAt": new Date(Date.now() - 2 * 60 * 60 * 1000) } },
      );
      expect((await profiles.updateProfile("u9", { avatar: null })).avatar).toBeNull();
      expect([...files.keys()]).toEqual([old, key]);
    } finally {
      broken.mockRestore();
    }
    await profiles.signAvatarUpload("u9");
    expect(files.size).toBe(0);
  });

  it("moves photos already in MongoDB, once", async () => {
    const oldBills = new MongooseBillRepository();
    const bill = await oldBills.create("u4", dinner);
    const photoId = (await oldBills.addPhoto(bill.id, "u4", photo))!.photos![0]!;
    const avatar = `data:image/png;base64,${Buffer.from("me").toString("base64")}`;
    await new MongooseProfileRepository().updateProfile("u4", { avatar });

    expect(await migratePhotos(storage)).toEqual({ receipts: 1, avatars: 1 });
    expect(await BillPhotoModel.findById(photoId).lean()).not.toHaveProperty("data");
    expect(await bills.findPhoto(bill.id, photoId)).toEqual({
      url: `signed:splinzu/receipts/${photoId}:receipt`,
    });
    expect(files.get(`splinzu/receipts/${photoId}`)?.data.toString()).toBe("receipt");
    expect((await profiles.getOrCreateDefault("u4")).avatar).toBe("signed:splinzu/avatars/u4:me");
    expect(await migratePhotos(storage)).toEqual({ receipts: 0, avatars: 0 });
  });
});
