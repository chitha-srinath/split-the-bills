// Photo storage against a real MongoDB, with an in-memory provider. Skipped unless MONGODB_URI_TEST is set.
import { randomBytes } from "node:crypto";
import { MAX_BILL_PHOTO_BYTES, MAX_BILL_PHOTOS, type CreateBillInput } from "@bill-splitter/core";
import mongoose from "mongoose";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { migratePhotos } from "../../scripts/photo-migration.js";
import { BillPhotoModel } from "../../src/models/bill-photo.js";
import type { PhotoFile, PhotoStorage, StoredPhoto } from "../../src/photo-storage.js";
import { MongooseBillRepository } from "../../src/repositories/bill-repository.js";
import { MongooseProfileRepository } from "../../src/repositories/profile-repository.js";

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

  it("replaces and clears a profile photo", async () => {
    await expect(profiles.finishAvatarUpload("u3")).rejects.toThrow("didn't upload");
    for (const text of ["one", "two"]) {
      const { key } = profiles.signAvatarUpload("u3")!.fields;
      files.set(key!, { mime: "image/png", data: Buffer.from(text) });
      const saved = await profiles.finishAvatarUpload("u3");
      expect(saved.avatar).toBe(`signed:splinzu/avatars/u3:${text}`);
    }
    const unrelated = await profiles.updateProfile("u3", { emailNotifications: false });
    expect(unrelated.avatar).toBe("signed:splinzu/avatars/u3:two");
    expect((await profiles.updateProfile("u3", { avatar: null })).avatar).toBeNull();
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
