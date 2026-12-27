import type { BillCategory, SplitMode, SupportedCurrencyCode } from "@bill-splitter/core";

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
  unconfirmed: boolean;
  /** Sent with the bill, so the server knows a repeated save. */
  requestId: string;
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
