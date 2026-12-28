const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

const sameDay = (a: Date, b: Date) => a.toDateString() === b.toDateString();
const yesterdayOf = (now: Date) => new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
const monthDay = (date: Date) =>
  date.toLocaleDateString(undefined, { month: "short", day: "numeric" });

/** Notifications: "now", "5m", "3h", "yesterday", then the date. */
export function timeAgo(iso: string, now = new Date()): string {
  const date = new Date(iso);
  const minutes = Math.round((now.getTime() - date.getTime()) / MINUTE);
  if (minutes < 1) return "now";
  if (minutes < 60) return `${minutes}m`;
  if (minutes < 60 * 24) return `${Math.round(minutes / 60)}h`;
  if (sameDay(date, yesterdayOf(now))) return "yesterday";
  return date.toLocaleDateString();
}

/** Group cards: "now", "5m", "2h", "3d", "2w", then months. */
export function shortAge(iso: string, now = new Date()): string {
  const ms = Math.max(0, now.getTime() - new Date(iso).getTime());
  if (ms < MINUTE) return "now";
  if (ms < HOUR) return `${Math.floor(ms / MINUTE)}m`;
  if (ms < DAY) return `${Math.floor(ms / HOUR)}h`;
  if (ms < 7 * DAY) return `${Math.floor(ms / DAY)}d`;
  if (ms < 30 * DAY) return `${Math.floor(ms / (7 * DAY))}w`;
  return `${Math.floor(ms / (30 * DAY))}mo`;
}

/** Owner's ledger: "Today", "Yesterday", "Nov 24". */
export function dayLabel(iso: string, now = new Date()): string {
  const date = new Date(iso);
  if (sameDay(date, now)) return "Today";
  if (sameDay(date, yesterdayOf(now))) return "Yesterday";
  return monthDay(date);
}

/** Member view: "3h ago", "Yesterday", "2d ago", then "Nov 24". */
export function agoLabel(iso: string, now = new Date()): string {
  const date = new Date(iso);
  const ms = Math.max(0, now.getTime() - date.getTime());
  if (ms < HOUR) return ms < MINUTE ? "Just now" : `${Math.floor(ms / MINUTE)}m ago`;
  if (sameDay(date, now)) return `${Math.floor(ms / HOUR)}h ago`;
  if (sameDay(date, yesterdayOf(now))) return "Yesterday";
  // Calendar days, so Saturday evening to Monday morning is "2d ago".
  const midnight = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const days = Math.round((midnight(now) - midnight(date)) / DAY);
  if (days < 7) return `${days}d ago`;
  return monthDay(date);
}
