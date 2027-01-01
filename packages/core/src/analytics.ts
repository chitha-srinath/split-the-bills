import { BILL_CATEGORIES, DEFAULT_CURRENCY } from "./constants.js";
import type {
  Bill,
  BillCategory,
  BillSplit,
  GroupSummary,
  NetBalanceSummary,
  SpendAnalyticsSummary,
} from "./types.js";
import {
  calculateNetBalances,
  convertCurrency,
  convertCurrencyExact,
  roundToCurrency,
  sameName,
} from "./utils.js";

/** Input accepted when deriving normalized participant aliases for the current user. */
export interface ResolveSelfAliasesInput {
  userName?: string | null;
  handle?: string | null;
}

/** Supported calendar timeframes for spend analytics aggregation. */
export type AnalyticsRange = "month" | "quarter" | "year" | "all";

const FNV1A_OFFSET_BASIS = 0x811c9dc5;
const FNV1A_PRIME = 0x01000193;
const textEncoder = new TextEncoder();

function normalizeCurrencyCode(currencyCode?: string): string {
  if (typeof currencyCode !== "string") {
    return DEFAULT_CURRENCY;
  }
  const trimmed = currencyCode.trim().toUpperCase();
  return trimmed.length > 0 ? trimmed : DEFAULT_CURRENCY;
}

function addNormalizedAlias(
  target: Set<string>,
  raw: string | null | undefined,
  expandLeadingAt: boolean,
): void {
  if (typeof raw !== "string") {
    return;
  }
  const trimmed = raw.trim().toLowerCase();
  if (trimmed.length === 0) {
    return;
  }

  if (trimmed.startsWith("@") || expandLeadingAt) {
    const bare = trimmed.replace(/^@+/, "");
    if (bare.length === 0) {
      return;
    }
    target.add(`@${bare}`);
    return;
  }

  target.add(trimmed);
}

function buildAliasSet(selfAliases: readonly string[]): Set<string> {
  const aliases = new Set<string>();
  for (const alias of selfAliases) {
    if (typeof alias !== "string") {
      continue;
    }
    const trimmed = alias.trim().toLowerCase();
    if (trimmed.length > 0) {
      aliases.add(trimmed);
    }
  }
  return aliases;
}

function matchesAliasSet(
  participantName: string | null | undefined,
  aliasSet: Set<string>,
): boolean {
  if (typeof participantName !== "string") {
    return false;
  }
  const normalized = participantName.trim().toLowerCase();
  if (normalized.length === 0) {
    return false;
  }
  return aliasSet.has(normalized);
}

function fnv1aHex8(value: string): string {
  const bytes = textEncoder.encode(value);
  let hash = FNV1A_OFFSET_BASIS;
  for (const byte of bytes) {
    hash ^= byte;
    hash = Math.imul(hash, FNV1A_PRIME);
  }
  return (hash >>> 0).toString(16).padStart(8, "0");
}

function resolvePayerName(bill: Bill): string {
  if (typeof bill.paidBy === "string" && bill.paidBy.trim().length > 0) {
    return bill.paidBy;
  }
  return bill.participants?.[0] ?? "";
}

function collectBillParticipantNames(bill: Bill): string[] {
  const names: string[] = [];
  if (typeof bill.paidBy === "string") {
    names.push(bill.paidBy);
  }
  for (const participant of bill.participants ?? []) {
    names.push(participant);
  }
  for (const split of bill.splits ?? []) {
    names.push(split.participant);
  }
  return names;
}

function resolveBillCategory(category: Bill["category"]): BillCategory {
  if (category && BILL_CATEGORIES.some((known) => known === category)) {
    return category;
  }
  return "other";
}

export function matchesAnalyticsRange(
  createdAt: string,
  range: AnalyticsRange,
  now: Date = new Date(),
): boolean {
  if (range === "all") {
    return true;
  }
  if (Number.isNaN(now.getTime())) {
    return false;
  }
  const parsed = new Date(createdAt);
  if (Number.isNaN(parsed.getTime())) {
    return false;
  }
  // Local calendar months: runs in the browser, so a bill counts in the month the user saw it.
  const monthDiff =
    (now.getFullYear() - parsed.getFullYear()) * 12 + (now.getMonth() - parsed.getMonth());
  if (range === "month") {
    return monthDiff === 0;
  }
  if (range === "year") {
    return parsed.getFullYear() === now.getFullYear() && monthDiff >= 0;
  }
  return monthDiff >= 0 && monthDiff < 3;
}

function computeBillSelfShare(
  bill: Bill,
  billCurrency: string,
  targetCurrency: string,
  aliasSet: Set<string>,
): number {
  let share = 0;
  for (const split of bill.splits ?? []) {
    if (!Number.isFinite(split.amount) || split.amount < 0) {
      continue;
    }
    if (matchesAliasSet(split.participant, aliasSet)) {
      share += convertCurrencyExact(split.amount, billCurrency, targetCurrency);
    }
  }
  return share;
}

function buildCategoryBreakdown(
  categoryTotals: Map<BillCategory, number>,
  totalRaw: number,
  totalSplit: number,
  targetCurrency: string,
): SpendAnalyticsSummary["categories"] {
  if (totalRaw <= 0 || totalSplit <= 0) {
    return BILL_CATEGORIES.map((category) => ({
      category,
      amount: 0,
      percentage: 0,
    }));
  }

  const allocations = BILL_CATEGORIES.map((category, index) => {
    const rawAmount = categoryTotals.get(category) ?? 0;
    const exactPct = (rawAmount / totalRaw) * 100;
    const floorPct = Math.floor(exactPct);
    return {
      category,
      index,
      rawAmount,
      floorPct,
      remainder: exactPct - floorPct,
    };
  });

  const floorSum = allocations.reduce((sum, item) => sum + item.floorPct, 0);
  const leftover = 100 - floorSum;
  const percentageByCategory = new Map<BillCategory, number>(
    allocations.map((item) => [item.category, item.floorPct]),
  );

  if (leftover > 0) {
    const byRemainder = [...allocations].sort((a, b) => {
      const diff = b.remainder - a.remainder;
      if (Math.abs(diff) > 1e-12) {
        return diff;
      }
      return a.index - b.index;
    });
    for (let i = 0; i < leftover && i < byRemainder.length; i += 1) {
      const cat = byRemainder[i].category;
      percentageByCategory.set(cat, (percentageByCategory.get(cat) ?? 0) + 1);
    }
  }

  return allocations.map((item) => ({
    category: item.category,
    amount: roundToCurrency(item.rawAmount, targetCurrency),
    percentage: percentageByCategory.get(item.category) ?? 0,
  }));
}

/**
 * Derive deduplicated lowercase participant aliases representing the authenticated user.
 * Always includes `"you"`. A handle only counts with its `@`: bare, it could be a friend's name.
 */
export function resolveSelfAliases(input?: ResolveSelfAliasesInput): string[] {
  const aliases = new Set<string>(["you"]);
  addNormalizedAlias(aliases, input?.userName, false);
  addNormalizedAlias(aliases, input?.handle, true);

  return [...aliases];
}

/** Check whether a participant label refers to the user via normalized self aliases. */
export function isSelfParticipant(
  participantName: string | null | undefined,
  selfAliases: readonly string[],
): boolean {
  const aliasSet = buildAliasSet(selfAliases);
  return matchesAliasSet(participantName, aliasSet);
}

/** Which names on a bill are the signed-in user, and the name their new bills use. */
export function selfIdentity(
  userName: string | null | undefined,
  handle: string | null | undefined,
) {
  const selfAliases = resolveSelfAliases({ userName, handle });
  return {
    selfAliases,
    isSelf: (participant: string) => isSelfParticipant(participant, selfAliases),
    creatorName: userName?.trim() || handle?.trim() || "You",
  };
}

/** Only the person who added a bill can change it. */
export const canEditBill = (bill: Bill, userId: string | undefined): boolean =>
  (bill.createdBy ?? userId) === userId;

/** False for a bill the user added to a group someone else owns; that group's balance covers it. */
export const isOwnLedgerBill = (bill: Bill, userId: string | undefined): boolean =>
  (bill.groupOwnerId ?? userId) === userId;

/** True for the shared group (as its member sees it) that a member's bill is filed in. */
export const isBillsSharedGroup = (group: GroupSummary, bill: Bill): boolean =>
  group.role === "member" && group.ownerId === bill.groupOwnerId && group.name === bill.group;

/** The photo of someone named on a bill, from the bill's group: a name means nothing outside it. */
export function photoOnBill(
  bill: Bill,
  name: string,
  userId: string | undefined,
  groups: readonly GroupSummary[],
): string | null {
  const group = groups.find((g) =>
    isOwnLedgerBill(bill, userId)
      ? bill.group && g.role !== "member" && g.name === bill.group
      : isBillsSharedGroup(g, bill),
  );
  const index = group?.members.findIndex((member) => sameName(member, name)) ?? -1;
  return group?.memberPhotos?.[index] ?? null;
}

/** The user's names on a bill, or null for a bill in a shared group they have left. */
export function selfAliasesFor(
  bill: Bill,
  userId: string | undefined,
  selfAliases: readonly string[],
  groups: readonly GroupSummary[],
): readonly string[] | null {
  if (isOwnLedgerBill(bill, userId)) return selfAliases;
  // In a shared group, "you" is the member name its owner linked you to.
  const group = groups.find((g) => isBillsSharedGroup(g, bill));
  return group?.selfName ? [group.selfName] : null;
}

/**
 * Build a collision-resistant, URL-safe identifier (`<slug>~<fnv1a8>`) from a group display name.
 */
export function toGroupId(groupName: string): string {
  const trimmed = groupName.trim();
  const slug =
    trimmed
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "") || "group";
  return `${slug}~${fnv1aHex8(trimmed)}`;
}

/**
 * Unsettled shares in one bill between the user and someone else. `owedToYou` is true when
 * the user paid and the other person still owes; false when someone else paid and the user owes.
 * Settled, zero, and self-to-self shares, and debts between two other people, are left out.
 */
export function selfOpenShares(
  bill: Bill,
  selfAliases: readonly string[],
): Array<{ split: BillSplit; owedToYou: boolean }> {
  const aliasSet = buildAliasSet(selfAliases);
  const paidBy = resolvePayerName(bill);
  const paidByKey = paidBy.trim().toLowerCase();
  const payerIsSelf = matchesAliasSet(paidBy, aliasSet);
  const shares: Array<{ split: BillSplit; owedToYou: boolean }> = [];
  for (const split of bill.splits ?? []) {
    if (!isOpenDebt(split, paidByKey)) continue;
    if (matchesAliasSet(split.participant, aliasSet) === payerIsSelf) continue;
    shares.push({ split, owedToYou: payerIsSelf });
  }
  return shares;
}

export type OpenShare = ReturnType<typeof selfOpenShares>[number] & { bill: Bill };

/** The home page's totals and open shares: your debts first, then what you are owed, each largest first. */
export function homeBalances(
  bills: readonly Bill[],
  {
    userId,
    selfAliases,
    groups,
    currency,
  }: {
    userId: string;
    selfAliases: readonly string[];
    groups: readonly GroupSummary[];
    currency: string;
  },
) {
  // Bills in a shared group you left count for nothing.
  const aliasesOn = (bill: Bill) => selfAliasesFor(bill, userId, selfAliases, groups) ?? [];
  const shown = ({ bill, split }: OpenShare) =>
    convertCurrency(split.amount, bill.currency ?? currency, currency);
  const open: OpenShare[] = bills
    .flatMap((bill) => selfOpenShares(bill, aliasesOn(bill)).map((share) => ({ bill, ...share })))
    .sort((a, b) => Number(a.owedToYou) - Number(b.owedToYou) || shown(b) - shown(a));
  return { summary: computeNetBalanceSummary(bills, aliasesOn, currency), open };
}

/** Open shares the home page draws before "Show all": hundreds at once make it slow. */
export const OPEN_SHARES_SHOWN = 20;

/** An unsettled, positive share owed by someone other than the payer. */
function isOpenDebt(split: BillSplit, paidByKey: string): boolean {
  return (
    typeof split.participant === "string" &&
    !split.settled &&
    Number.isFinite(split.amount) &&
    split.amount > 0 &&
    split.participant.trim().toLowerCase() !== paidByKey
  );
}

/**
 * Aggregate net unsettled balances for the current user across bills and currencies,
 * converted into `displayCurrency`. Pass a function when your name differs per bill (shared groups).
 */
export function computeNetBalanceSummary(
  bills: readonly Bill[],
  selfAliases: readonly string[] | ((bill: Bill) => readonly string[]),
  displayCurrency: string = DEFAULT_CURRENCY,
): NetBalanceSummary {
  const targetCurrency = normalizeCurrencyCode(displayCurrency);

  let owedToYouRaw = 0;
  let youOweRaw = 0;

  for (const bill of bills) {
    const billCurrency = normalizeCurrencyCode(bill.currency);
    const aliases = typeof selfAliases === "function" ? selfAliases(bill) : selfAliases;

    for (const { split, owedToYou } of selfOpenShares(bill, aliases)) {
      const converted = convertCurrencyExact(split.amount, billCurrency, targetCurrency);
      if (owedToYou) {
        owedToYouRaw += converted;
      } else {
        youOweRaw += converted;
      }
    }
  }

  const owedToYou = roundToCurrency(owedToYouRaw, targetCurrency);
  const youOwe = roundToCurrency(youOweRaw, targetCurrency);
  const netAmount = roundToCurrency(owedToYou - youOwe, targetCurrency);

  return {
    netAmount,
    owedToYou,
    youOwe,
  };
}

/**
 * Aggregate named bill groups into display-ready summaries including members, totals,
 * alias-aware net balance, and simplified debt transfers.
 */
export function summarizeGroups(
  bills: readonly Bill[],
  selfAliases: readonly string[],
  displayCurrency: string = DEFAULT_CURRENCY,
): GroupSummary[] {
  const targetCurrency = normalizeCurrencyCode(displayCurrency);
  const groupedBills = new Map<string, Bill[]>();

  for (const bill of bills) {
    const groupName = typeof bill.group === "string" ? bill.group.trim() : "";
    if (groupName.length === 0) {
      continue;
    }
    const existing = groupedBills.get(groupName);
    if (existing) {
      existing.push(bill);
    } else {
      groupedBills.set(groupName, [bill]);
    }
  }

  const summaries: GroupSummary[] = [];
  for (const [name, groupBills] of groupedBills.entries()) {
    const currencies = new Set<string>();
    const memberMap = new Map<string, string>();
    let totalSpendRaw = 0;

    for (const bill of groupBills) {
      const billCurrency = normalizeCurrencyCode(bill.currency);
      currencies.add(billCurrency);
      if (Number.isFinite(bill.totalAmount) && bill.totalAmount > 0) {
        totalSpendRaw += convertCurrencyExact(bill.totalAmount, billCurrency, targetCurrency);
      }

      for (const rawName of collectBillParticipantNames(bill)) {
        if (typeof rawName !== "string") {
          continue;
        }
        const trimmed = rawName.trim();
        if (trimmed.length === 0) {
          continue;
        }
        const key = trimmed.toLowerCase();
        if (!memberMap.has(key)) {
          memberMap.set(key, trimmed);
        }
      }
    }

    const { netAmount } = computeNetBalanceSummary(groupBills, selfAliases, targetCurrency);
    summaries.push({
      id: toGroupId(name),
      name,
      billCount: groupBills.length,
      currencies: [...currencies].sort(),
      members: [...memberMap.values()],
      totalSpendDisplay: roundToCurrency(totalSpendRaw, targetCurrency),
      netBalanceDisplay: netAmount,
      hasOpenDebts: groupBills.some((bill) => selfOpenShares(bill, selfAliases).length > 0),
      transfers: calculateNetBalances(groupBills),
      // ISO strings sort by time.
      lastActivityAt: groupBills
        .map((bill) => bill.createdAt)
        .sort()
        .at(-1),
    });
  }

  return summaries;
}

/**
 * Compute spend totals, personal share, category breakdown, and top split partner
 * over a local calendar timeframe converted into `displayCurrency`.
 * `selfAliases` may be a function, for bills that know the user by different names.
 */
export function computeSpendAnalytics(
  bills: readonly Bill[],
  range: AnalyticsRange,
  selfAliases: readonly string[] | ((bill: Bill) => readonly string[]),
  displayCurrency: string = DEFAULT_CURRENCY,
  now: Date = new Date(),
): SpendAnalyticsSummary {
  const targetCurrency = normalizeCurrencyCode(displayCurrency);
  const filteredBills = bills.filter((bill) => matchesAnalyticsRange(bill.createdAt, range, now));

  const categoryTotals = new Map<BillCategory, number>(
    BILL_CATEGORIES.map((category) => [category, 0]),
  );
  const partnerCounts = new Map<
    string,
    { name: string; billCount: number; owed: number; settled: number }
  >();
  const groups = new Set<string>();

  let totalRaw = 0;
  let yourShareRaw = 0;

  for (const bill of filteredBills) {
    const aliasSet = buildAliasSet(
      typeof selfAliases === "function" ? selfAliases(bill) : selfAliases,
    );
    const billCurrency = normalizeCurrencyCode(bill.currency);
    // By owner too: a friend's "Home" is not your own. Without a group owner, whoever added it owns it.
    if (bill.group)
      groups.add(JSON.stringify([bill.groupOwnerId ?? bill.createdBy, bill.group.trim()]));
    const youPaid = typeof bill.paidBy === "string" && matchesAliasSet(bill.paidBy, aliasSet);

    const convertedTotal =
      Number.isFinite(bill.totalAmount) && bill.totalAmount > 0
        ? convertCurrencyExact(bill.totalAmount, billCurrency, targetCurrency)
        : 0;
    totalRaw += convertedTotal;

    const category = resolveBillCategory(bill.category);
    categoryTotals.set(category, (categoryTotals.get(category) ?? 0) + convertedTotal);

    yourShareRaw += computeBillSelfShare(bill, billCurrency, targetCurrency, aliasSet);

    const seenInBill = new Set<string>();
    for (const rawName of collectBillParticipantNames(bill)) {
      if (typeof rawName !== "string") {
        continue;
      }
      const trimmed = rawName.trim();
      if (trimmed.length === 0 || matchesAliasSet(trimmed, aliasSet)) {
        continue;
      }
      const key = trimmed.toLowerCase();
      if (seenInBill.has(key)) {
        continue;
      }
      seenInBill.add(key);

      const partner = partnerCounts.get(key) ?? {
        name: trimmed,
        billCount: 0,
        owed: 0,
        settled: 0,
      };
      partner.billCount += 1;
      partnerCounts.set(key, partner);
      // What this partner owed you on a bill you paid, and how much of it they settled.
      const split = youPaid
        ? bill.splits?.find((s) => s.participant.trim().toLowerCase() === key)
        : undefined;
      if (split && split.amount > 0) {
        const owed = convertCurrencyExact(split.amount, billCurrency, targetCurrency);
        partner.owed += owed;
        if (split.settled) partner.settled += owed;
      }
    }
  }

  const totalSplit = roundToCurrency(totalRaw, targetCurrency);
  const yourShare = roundToCurrency(yourShareRaw, targetCurrency);
  const sharePercentage = totalSplit > 0 ? Math.round((yourShare / totalSplit) * 100) : 0;
  const categories = buildCategoryBreakdown(categoryTotals, totalRaw, totalSplit, targetCurrency);

  const sortedPartners = [...partnerCounts.values()].sort(
    (a, b) => b.billCount - a.billCount || a.name.localeCompare(b.name),
  );

  const top = sortedPartners[0];
  return {
    billCount: filteredBills.length,
    groupCount: groups.size,
    totalSplit,
    yourShare,
    sharePercentage,
    categories,
    topPartner: top
      ? {
          name: top.name,
          billCount: top.billCount,
          settledPercentage: top.owed > 0 ? Math.round((top.settled / top.owed) * 100) : null,
        }
      : null,
  };
}
