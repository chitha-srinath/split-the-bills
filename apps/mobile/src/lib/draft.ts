import type {
  Bill,
  BillCategory,
  CreateBillInput,
  SplitMode,
  SupportedCurrencyCode,
} from "@bill-splitter/core";

/** A half-typed new bill, kept on the phone exactly as typed. It is never sent by itself. */
export interface BillDraft {
  title: string;
  amount: string;
  pickedCurrency: SupportedCurrencyCode | null;
  group: string;
  category: BillCategory;
  mode: SplitMode;
  participants: string[];
  paidBy: string;
  exact: Record<string, string>;
  percent: Record<string, string>;
  /** Files of photos not uploaded yet. */
  photos: string[];
  /** The bill was saved without all its photos: saving again must update it. */
  unfinishedId: string | null;
  /** A save that got no reply: the server may have the bill already. */
  unconfirmed: { input: CreateBillInput; at: number } | null;
}

/** Drafts belong to one account; a bill started inside a group has its own. */
export const draftPrefix = (userId: string) => `draft:${userId}:`;
export const draftKey = (userId: string, groupId = "") => `${draftPrefix(userId)}${groupId}`;

/** Worth keeping: something was typed, added or already sent. */
export const hasContent = (draft: BillDraft) =>
  Boolean(
    draft.title.trim() ||
    draft.amount.trim() ||
    draft.photos.length ||
    draft.unfinishedId ||
    draft.unconfirmed,
  );

// Phone and server clocks can differ by a little.
const CLOCK_SLACK_MS = 10 * 60_000;

/**
 * The bill an unanswered save did create, if it did; saving again must then update that one.
 * shortcut: matches on content, as the API has no request id; the same bill added twice on purpose
 * within minutes of a lost reply counts as one. Add an id to POST /bills if that ever matters.
 */
export function findUnconfirmed(
  bills: readonly Bill[],
  { input, at }: NonNullable<BillDraft["unconfirmed"]>,
  userId: string,
): Bill | undefined {
  return bills.find(
    (bill) =>
      (bill.createdBy ?? userId) === userId &&
      new Date(bill.createdAt).getTime() >= at - CLOCK_SLACK_MS &&
      bill.title === input.title &&
      bill.totalAmount === input.totalAmount &&
      bill.currency === input.currency &&
      bill.paidBy === input.paidBy &&
      bill.participants.join("\n") === input.participants.join("\n"),
  );
}
