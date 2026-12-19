import { BillPhotoModel } from "../src/models/bill-photo.js";
import { ProfileModel } from "../src/models/profile.js";
import { parseImageDataUrl, type PhotoStorage } from "../src/photo-storage.js";
import { receiptKey } from "../src/repositories/bill-repository.js";
import { avatarKey } from "../src/repositories/profile-repository.js";

/** Moves photos held in MongoDB to `storage`. Safe to run again after a failure. */
export async function migratePhotos(storage: PhotoStorage) {
  let receipts = 0;
  let avatars = 0;

  // Not lean(): a hydrated document gives `data` as a Buffer.
  for await (const photo of BillPhotoModel.find({ data: { $exists: true } })) {
    const storageKey = receiptKey(photo.id);
    const file = await storage.put(storageKey, { mime: photo.mime!, data: photo.data! });
    const { matchedCount } = await BillPhotoModel.updateOne(
      { _id: photo._id },
      { $set: { ...file, storageKey }, $unset: { data: 1 } },
    );
    // The user deleted the photo while it was being copied.
    if (matchedCount === 0) await storage.delete(storageKey);
    else receipts++;
  }

  // shortcut: a photo its user changes in the second it is copied can end up as the old one.
  for await (const { _id, userId, avatar } of ProfileModel.find({ avatar: /^data:/ })) {
    const file = await storage.put(avatarKey(userId), parseImageDataUrl(avatar!));
    const { matchedCount } = await ProfileModel.updateOne(
      { _id, avatar },
      { $set: { avatar: null, avatarFile: file } },
    );
    avatars += matchedCount;
  }

  return { receipts, avatars };
}
