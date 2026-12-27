import type { Bill, GroupSummary, SplitMode, SupportedCurrencyCode } from "./types.js";
import { carrySettled, computeBillSplits, isFullPercentage, roundToCurrency } from "./utils.js";

/** Your own groups are filed by name; a shared one by id, as its name may match one of yours. */
export const groupValue = (group: GroupSummary) =>
  group.role === "member" ? group.id : group.name;

/** A typed amount. "12,50" is 12.5: many phone keypads have no dot. "1,234" is refused (NaN), not guessed at. */
export const typedNumber = (text: string) =>
  Number(/^\s*\d*,\d{0,2}\s*$/.test(text) ? text.replace(",", ".") : text);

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
    return `Percentages must total 100% (currently ${percentSum || 0}%).`;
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
