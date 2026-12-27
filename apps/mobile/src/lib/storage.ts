import { Directory, File, Paths } from "expo-file-system";

// The app's private folder. One small file per key; the login cookie is not kept here.
const folder = new Directory(Paths.document, "splinzu");
const fileFor = (key: string) => new File(folder, `${encodeURIComponent(key)}.json`);

/** What was saved under `key`, or null when there is nothing readable. */
export function readStored<T>(key: string): T | null {
  try {
    const file = fileFor(key);
    return file.exists ? (JSON.parse(file.textSync()) as T) : null;
  } catch {
    return null;
  }
}

/** False when the phone couldn't save it (storage full, say). */
export function writeStored(key: string, value: unknown): boolean {
  try {
    if (!folder.exists) folder.create({ intermediates: true, idempotent: true });
    fileFor(key).write(JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}

export function removeStored(key: string) {
  try {
    const file = fileFor(key);
    if (file.exists) file.delete();
  } catch {
    // Already gone.
  }
}

export function storedKeys(prefix: string): string[] {
  try {
    return folder
      .list()
      .map((entry) => decodeURIComponent(entry.name.replace(/\.json$/, "")))
      .filter((key) => key.startsWith(prefix));
  } catch {
    return [];
  }
}
