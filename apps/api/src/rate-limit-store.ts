import type { Collection } from "mongodb";

export interface RateLimitRow {
  /** `${visitor and path}:${window start}`, or a remembered key. */
  _id: string;
  count: number;
  expiresAt: Date;
}

/**
 * Counts login requests in the database, so a restart doesn't hand out new limits. Windows are fixed
 * (a day is a UTC day): better-auth's own database storage starts over only after a whole window
 * without a request, which would lock out a busy shared address for good.
 */
export const createRateLimitStore = (rows: Collection<RateLimitRow>) => ({
  async consume(key: string, { window, max }: { window: number; max: number }) {
    const windowMs = window * 1000;
    const now = Date.now();
    const start = Math.floor(now / windowMs) * windowMs;
    const row = await rows.findOneAndUpdate(
      { _id: `${key}:${start}` },
      { $inc: { count: 1 }, $setOnInsert: { expiresAt: new Date(start + windowMs) } },
      { upsert: true, returnDocument: "after" },
    );
    const allowed = row!.count <= max;
    return { allowed, retryAfter: allowed ? null : Math.ceil((start + windowMs - now) / 1000) };
  },
  /** Keeps a key until `seconds` from now. True when it was already there. */
  async remember(key: string, seconds: number) {
    const before = await rows.findOneAndUpdate(
      { _id: key },
      { $set: { expiresAt: new Date(Date.now() + seconds * 1000) }, $setOnInsert: { count: 0 } },
      { upsert: true, returnDocument: "before" },
    );
    return before !== null;
  },
});
