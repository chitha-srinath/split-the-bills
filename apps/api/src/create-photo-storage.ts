import type { Env } from "./config.js";
import { createCloudinaryStorage, type PhotoStorage } from "./photo-storage.js";
import { createS3Storage } from "./s3-storage.js";

/** The provider PHOTO_STORAGE names, or undefined to keep photos in MongoDB. */
export async function createPhotoStorage(
  env: Env,
  origins: string[],
): Promise<PhotoStorage | undefined> {
  // config checks that each provider's settings come together.
  if (env.PHOTO_STORAGE === "s3") {
    const storage = createS3Storage({
      endpoint: env.S3_ENDPOINT!,
      bucket: env.S3_BUCKET!,
      region: env.S3_REGION,
      accessKey: env.S3_ACCESS_KEY!,
      secretKey: env.S3_SECRET_KEY!,
    });
    // Not fatal: the rules are kept by the bucket, and everything but uploading works without them.
    await storage.allowOrigins(origins).catch((error: unknown) => {
      // eslint-disable-next-line no-console
      console.error("Couldn't allow browser uploads to photo storage:", error);
    });
    return storage;
  }
  if (!env.CLOUDINARY_CLOUD_NAME) return undefined;
  return createCloudinaryStorage({
    cloudName: env.CLOUDINARY_CLOUD_NAME,
    apiKey: env.CLOUDINARY_API_KEY!,
    apiSecret: env.CLOUDINARY_API_SECRET!,
  });
}
