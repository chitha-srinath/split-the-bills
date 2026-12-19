/* eslint-disable no-console -- This CLI reports its progress. */
import { clientOrigins, env } from "../src/config.js";
import { connectToDatabase, disconnectFromDatabase } from "../src/database.js";
import { createPhotoStorage } from "../src/create-photo-storage.js";
import { migratePhotos } from "./photo-migration.js";

async function main() {
  const storage = await createPhotoStorage(env, clientOrigins);
  if (!storage) throw new Error("Configure photo storage first (see README).");
  await connectToDatabase();
  const { receipts, avatars } = await migratePhotos(storage);
  console.log(`Moved ${receipts} receipt photo(s) and ${avatars} profile photo(s).`);
}

main()
  .catch((error: unknown) => {
    console.error("Failed to move photos:", error);
    process.exitCode = 1;
  })
  .finally(disconnectFromDatabase);
