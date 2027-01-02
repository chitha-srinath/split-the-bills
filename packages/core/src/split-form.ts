import type { Bill, GroupSummary, SplitMode, SupportedCurrencyCode } from "./types.js";
import {
  carrySettled,
  computeBillSplits,
  isFullPercentage,
  roundToCurrency,
  sameName,
  uniqueNames,
} from "./utils.js";

/** Your own groups are filed by name; a shared one by id, as its name may match one of yours. */
export const groupValue = (group: GroupSummary) =>
  group.role === "member" ? group.id : group.name;

/**
 * Why a bill can't be saved in the picked group: it is no longer in the user's list. Saved anyway,
 * a lost shared group's id would become the name of a new group of their own.
 */
export function missingGroupError(
  group: string,
  groups: readonly GroupSummary[],
  editing: boolean,
): string {
  if (!group || groups.some((item) => groupValue(item) === group)) return "";
  // An edited bill keeps its own group's name even while the list isn't loaded.
  if (editing && !/^s-[0-9a-f]{24}$/.test(group)) return "";
  return "That group isn't available right now. Pick another one, or No group.";
}

/**
 * A typed amount. "12,50" is 12.5: many phone keypads have no dot. "1,234" is refused (NaN), not
 * guessed at, and so are "1e3" and "0x10", which Number would read.
 */
export const typedNumber = (text: string) =>
  /[a-z]/i.test(text)
    ? NaN
    : Number(/^\s*\d*,\d{0,2}\s*$/.test(text) ? text.replace(",", ".") : text);

/** Typed shares for a stored bill, so editing starts from what was saved. */
export function storedShares(bill: Bill | undefined, key: "amount" | "percentage") {
  return Object.fromEntries(
    (bill?.splits ?? []).flatMap((s) =>
      s[key] === undefined ? [] : [[s.participant, String(s[key])]],
    ),
  );
}

/** An id for POST /bills. It only has to differ between one user's bills, so it needs no crypto (React Native has none). */
export const newRequestId = () =>
  `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12).padEnd(10, "0")}`;

export type FormatAmount = (amount: number) => string;

/** Who has paid their share but would owe again after this edit. */
export function sharesReopened(before: Bill, after: Parameters<typeof carrySettled>[1]): string[] {
  const paid = (before.splits ?? []).filter(
    (split) => split.settled && split.amount > 0 && split.participant !== before.paidBy,
  );
  return carrySettled(before, after)
    .filter(
      ({ participant, settled, amount }) =>
        !settled &&
        amount > 0 &&
        participant !== after.paidBy &&
        paid.some((split) => split.participant === participant),
    )
    .map(({ participant }) => participant);
}

export function splitFormError(input: {
  participants: string[];
  paidBy: string;
  amountUnreadable: boolean;
  total: number;
  mode: SplitMode;
  exactSum: number;
  percentSum: number;
  /** Someone whose typed share isn't a number; the sums count it as zero. */
  unreadable: string | undefined;
  formatAmount: FormatAmount;
}): string {
  const { participants, paidBy, total, mode, exactSum, percentSum } = input;
  if (!participants.length) return "Add at least one participant.";
  if (!participants.includes(paidBy)) return "Choose a payer.";
  if (input.amountUnreadable) return "Enter the amount as a plain number, like 1234.50.";
  if (total <= 0) return "Amount must be greater than zero.";
  if (input.unreadable) return `Enter ${input.unreadable}'s share as a number.`;
  if (mode === "exact" && Math.round(exactSum * 100) !== Math.round(total * 100))
    return `Exact amounts must total ${input.formatAmount(total)}.`;
  if (mode === "percentage" && !isFullPercentage(percentSum))
    return `Percentages must total 100% (currently ${Math.round(percentSum * 100) / 100 || 0}%).`;
  return "";
}

// Carry typed shares across Amount <-> Percent so the user doesn't retype them.
export function convertShares(input: {
  toPct: boolean;
  source: Record<string, string>;
  participants: string[];
  total: number;
  currency: SupportedCurrencyCode;
  /** The source split added up, so the converted one must too. */
  complete: boolean;
}): Record<string, string> | null {
  const { toPct, source, total, currency } = input;
  const filled = input.participants.filter(
    (p) => source[p]?.trim() && Number.isFinite(typedNumber(source[p])),
  );
  if (total <= 0 || !filled.length) return null;
  if (input.complete) {
    // The split engine shares out the rounding, so nobody ends up below zero. A percentage has
    // two decimals, like dollars.
    const weights = Object.fromEntries(filled.map((p) => [p, typedNumber(source[p])]));
    const shares = computeBillSplits({
      totalAmount: toPct ? 100 : total,
      currency: toPct ? "USD" : currency,
      participants: filled,
      paidBy: filled[0],
      splitMode: "percentage",
      customPercentages: weights,
    });
    return Object.fromEntries(shares.map((s) => [s.participant, String(s.amount)]));
  }
  const round = (n: number) => (toPct ? Math.round(n * 100) / 100 : roundToCurrency(n, currency));
  const convert = (n: number) => round(toPct ? (n / total) * 100 : (total * n) / 100);
  return Object.fromEntries(filled.map((p) => [p, String(convert(typedNumber(source[p])))]));
}

export function remainingText(
  mode: SplitMode,
  total: number,
  exactSum: number,
  percentSum: number,
  formatAmount: FormatAmount,
): string {
  if (mode === "equal") return "Auto-calculated equally";
  if (mode === "exact") return `${formatAmount(total - exactSum)} left`;
  return `${Math.round((100 - percentSum) * 100) / 100}% left`;
}

/** Who splits a new bill in this group, you first. */
export function groupParticipants(
  { members, selfName }: GroupSummary,
  { isSelf, creatorName }: { isSelf: (name: string) => boolean; creatorName: string },
): string[] {
  // In a group shared with you, "you" is the member name its owner linked you to. Your own group may
  // list you under another alias (e.g. your handle); keep its name, don't add yourself twice.
  const isMe = selfName === undefined ? isSelf : (m: string) => sameName(m, selfName);
  return [
    selfName ?? members.find(isSelf) ?? creatorName,
    ...uniqueNames(members.filter((m) => !isMe(m))),
  ];
}

/** Everything the bill form shows and sends, worked out from what was typed. */
export function splitPreview(input: {
  amount: string;
  currency: SupportedCurrencyCode;
  participants: string[];
  paidBy: string;
  mode: SplitMode;
  exact: Record<string, string>;
  percent: Record<string, string>;
  formatAmount: FormatAmount;
}) {
  const { currency, participants, paidBy, mode, exact, percent } = input;
  const total = roundToCurrency(typedNumber(input.amount) || 0, currency);
  const values = mode === "exact" ? exact : percent;
  const sum = (shares: Record<string, string>) =>
    participants.reduce((s, p) => s + (typedNumber(shares[p] ?? "") || 0), 0);
  const exactSum = sum(exact);
  const percentSum = sum(percent);
  const formError = splitFormError({
    participants,
    paidBy,
    amountUnreadable: !Number.isFinite(typedNumber(input.amount)),
    total,
    mode,
    exactSum,
    percentSum,
    unreadable: participants.find(
      (p) => mode !== "equal" && values[p]?.trim() && !Number.isFinite(typedNumber(values[p])),
    ),
    formatAmount: input.formatAmount,
  });
  const numbers = (shares: Record<string, string>) =>
    Object.fromEntries(Object.entries(shares).map(([k, v]) => [k, typedNumber(v)]));
  const splits = computeBillSplits({
    totalAmount: total,
    currency,
    participants,
    paidBy,
    splitMode: mode,
    customAmounts: mode === "exact" ? numbers(exact) : undefined,
    customPercentages: mode === "percentage" ? numbers(percent) : undefined,
  });
  // While unequal shares don't add up, the engine smears the gap across people; preview what was typed.
  const shareOf = (p: string) => {
    if (mode === "equal" || !formError) return splits.find((s) => s.participant === p)?.amount ?? 0;
    const typed = typedNumber(values[p] ?? "") || 0;
    return mode === "exact" ? typed : roundToCurrency((total * typed) / 100, currency);
  };
  // An equal split has its percentages before there is an amount.
  const percentShareOf = (p: string) => {
    const share = total ? shareOf(p) / total : mode === "equal" ? 1 / participants.length : 0;
    return Math.round(share * 1000) / 10;
  };
  return { total, exactSum, percentSum, formError, splits, shareOf, percentShareOf };
}

type SplitPeople = {
  participants: string[];
  paidBy: string;
  exact: Record<string, string>;
  percent: Record<string, string>;
};

/** The bill's people after picking another group, or null when they stay as they are. */
export function peopleForGroup(
  selected: GroupSummary | undefined,
  /** The shared group picked until now, if it was one. */
  previousShared: GroupSummary | undefined,
  people: SplitPeople,
  me: Parameters<typeof groupParticipants>[1],
): SplitPeople | null {
  if (selected) {
    const participants = groupParticipants(selected, me);
    return { participants, paidBy: participants[0]!, exact: {}, percent: {} };
  }
  if (!previousShared?.selfName) return null;
  // Your name in their group means nothing outside it; back to your own.
  const swap = nameSwap(previousShared.selfName, me.creatorName);
  return {
    participants: uniqueNames(people.participants.map(swap.name)),
    paidBy: swap.name(people.paidBy),
    exact: swap.shares(people.exact),
    percent: swap.shares(people.percent),
  };
}

/** Typed shares without a removed person's. */
export const withoutShare = (shares: Record<string, string>, name: string) =>
  Object.fromEntries(Object.entries(shares).filter(([person]) => person !== name));

/** Swaps your name in a bill's people and typed shares, for when it leaves a group that knows you by another. */
export function nameSwap(from: string, to: string) {
  const name = (n: string) => (sameName(n, from) ? to : n);
  return {
    name,
    shares: (shares: Record<string, string>) =>
      Object.fromEntries(Object.entries(shares).map(([n, share]) => [name(n), share])),
  };
}
