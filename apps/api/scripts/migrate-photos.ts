/* eslint-disable no-console -- This CLI reports its progress. */
import { cloudinaryConfig } from "../src/config.js";
import { connectToDatabase, disconnectFromDatabase } from "../src/database.js";
import { createCloudinaryStorage } from "../src/photo-storage.js";
import { migratePhotos } from "./photo-migration.js";

async function main() {
  if (!cloudinaryConfig) throw new Error("Set the CLOUDINARY_* variables first.");
  await connectToDatabase();
  const { receipts, avatars } = await migratePhotos(createCloudinaryStorage(cloudinaryConfig));
  console.log(`Moved ${receipts} receipt photo(s) and ${avatars} profile photo(s).`);
}

main()
  .catch((error: unknown) => {
    console.error("Failed to move photos:", error);
    process.exitCode = 1;
  })
  .finally(disconnectFromDatabase);
