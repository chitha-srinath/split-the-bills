/** Browser storage that never throws: where it is blocked, values last until the page is closed. */
const safe = (storage: () => Storage) => {
  const memory = new Map<string, string>();
  return {
    get(key: string): string | null {
      try {
        return storage().getItem(key) ?? memory.get(key) ?? null;
      } catch {
        return memory.get(key) ?? null;
      }
    },
    set(key: string, value: string) {
      try {
        storage().setItem(key, value);
      } catch {
        memory.set(key, value);
      }
    },
    remove(key: string) {
      memory.delete(key);
      try {
        storage().removeItem(key);
      } catch {
        // Blocked: only the copy in memory existed.
      }
    },
  };
};

export const safeLocal = safe(() => localStorage);
export const safeSession = safe(() => sessionStorage);
