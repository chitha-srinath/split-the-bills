import { selfOpenShares, type AnalyticsRange } from "./analytics.js";
import { initials } from "./initials.js";
import type { Bill, GroupSummary, ProfileResponse, SpendAnalyticsSummary } from "./types.js";

/** What a bill still owes you (positive) or you still owe on it (negative). */
export function billBalance(bill: Bill, aliases: readonly string[]) {
  return selfOpenShares(bill, aliases).reduce(
    (balance, { split, owedToYou }) => balance + (owedToYou ? split.amount : -split.amount),
    0,
  );
}

/** "Split 4 ways", "By percent", "Exact amounts" — how the bill was divided. */
export function splitLabel(bill: Pick<Bill, "splitMode" | "participants">): string {
  if (bill.splitMode === "percentage") return "By percent";
  if (bill.splitMode === "exact") return "Exact amounts";
  return `Split ${bill.participants.length} ways`;
}

/** Has bills, and you neither owe nor are owed on any of them. */
export const isSettled = (group: GroupSummary) =>
  group.billCount > 0 && group.netBalanceDisplay === 0 && !group.hasOpenDebts;

/** Currencies still owed in groups with an open balance: settled bills add nothing to a total. */
export const openCurrencies = (groups: readonly GroupSummary[]) =>
  groups
    .filter((group) => group.netBalanceDisplay !== 0)
    .flatMap((group) => group.transfers.map((transfer) => transfer.currency));

/** "Zoya owes you", "Kenji & Sora owe you", "You owe Rohan" — the Stitch balance sentence. */
export function balanceSentence(
  net: number,
  transfers: readonly { from: string; to: string }[],
  isSelf: (name: string) => boolean,
  hasOpenDebts = false,
): string {
  const names = (list: string[]) => [...new Set(list)].join(" & ");
  // A bill paid under one self alias and split under another is not a debt to or from anyone else.
  const others = transfers.filter((t) => !(isSelf(t.from) && isSelf(t.to)));
  if (net > 0) {
    const owers = others.filter((t) => isSelf(t.to)).map((t) => t.from);
    if (owers.length === 0) return "Friends owe you";
    return `${names(owers)} ${new Set(owers).size === 1 ? "owes" : "owe"} you`;
  }
  if (net < 0) {
    const owees = others.filter((t) => isSelf(t.from)).map((t) => t.to);
    return `You owe ${owees.length ? names(owees) : "friends"}`;
  }
  // Your debts here cancel out, but nobody has paid them yet. The simplified transfers may skip you.
  if (hasOpenDebts || others.some((t) => isSelf(t.from) || isSelf(t.to)))
    return "Your balance is even, but not settled";
  return others.length === 0 ? "Everyone is settled" : "You're all settled";
}

export function profileInitials(
  identity: Pick<ProfileResponse, "name" | "email" | "handle">,
): string {
  if (identity.name?.trim()) return initials(identity.name);
  const cleanHandle = identity.handle?.trim().replace(/^@+/, "");
  return (identity.email?.trim()[0] ?? cleanHandle?.[0] ?? "S").toUpperCase();
}

const RANGE_LABELS = {
  month: "This month",
  quarter: "3 months",
  year: "", // the current year, e.g. "2026"
  all: "All time",
} as const satisfies Record<AnalyticsRange, string>;

export function analyticsRangeLabel(range: AnalyticsRange, now = new Date()): string {
  return range === "year" ? String(now.getFullYear()) : RANGE_LABELS[range];
}

/** The category card's period tag: the month itself ("Dec 2026") rather than "This month". */
export function categoryPeriodLabel(range: AnalyticsRange, now = new Date()): string {
  return range === "month"
    ? now.toLocaleDateString("en-US", { month: "short", year: "numeric" })
    : analyticsRangeLabel(range, now);
}

export function buildCategoryTotals(categories: SpendAnalyticsSummary["categories"]): {
  dining: number;
  transit: number;
  staysOther: number;
} {
  const totals = categories.reduce(
    (acc, entry) => {
      if (["dining", "meal", "groceries"].includes(entry.category)) {
        acc.dining += entry.amount;
      } else if (entry.category === "transit") {
        acc.transit += entry.amount;
      } else {
        acc.staysOther += entry.amount;
      }
      return acc;
    },
    { dining: 0, transit: 0, staysOther: 0 },
  );

  return {
    dining: Number(totals.dining.toFixed(6)),
    transit: Number(totals.transit.toFixed(6)),
    staysOther: Number(totals.staysOther.toFixed(6)),
  };
}
