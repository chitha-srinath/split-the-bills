import type { Bill, CreateBillInput } from "@bill-splitter/core";
import { describe, expect, it } from "vitest";
import {
  draftKey,
  draftPrefix,
  findUnconfirmed,
  hasContent,
  type BillDraft,
} from "../src/lib/draft";

const at = Date.parse("2026-12-27T10:00:00Z");
const input = {
  title: "Dinner",
  totalAmount: 90,
  currency: "INR",
  paidBy: "Asha",
  participants: ["Asha", "Ravi"],
  splitMode: "equal",
} as CreateBillInput;
const saved: Bill = {
  id: "b1",
  title: "Dinner",
  totalAmount: 90,
  currency: "INR",
  paidBy: "Asha",
  participants: ["Asha", "Ravi"],
  createdBy: "me",
  createdAt: "2026-12-27T10:00:02Z",
};
const find = (bill: Partial<Bill>) =>
  findUnconfirmed([{ ...saved, ...bill }], { input, at }, "me")?.id;

describe("a save that got no reply", () => {
  it("finds the bill it created, so saving again updates it", () => {
    expect(find({})).toBe("b1");
  });
  it("ignores older, different and other people's bills", () => {
    expect(find({ createdAt: "2026-12-26T10:00:00Z" })).toBeUndefined();
    expect(find({ totalAmount: 91 })).toBeUndefined();
    expect(find({ participants: ["Asha", "Zoya"] })).toBeUndefined();
    expect(find({ createdBy: "friend" })).toBeUndefined();
  });
});

describe("drafts", () => {
  const empty: BillDraft = {
    title: " ",
    amount: "",
    pickedCurrency: null,
    group: "",
    category: "dining",
    mode: "equal",
    participants: ["You", "Friend"],
    paidBy: "You",
    exact: {},
    percent: {},
    photos: [],
    unfinishedId: null,
    unconfirmed: null,
  };
  it("keeps only drafts with something in them", () => {
    expect(hasContent(empty)).toBe(false);
    expect(hasContent({ ...empty, amount: "12," })).toBe(true);
    expect(hasContent({ ...empty, unconfirmed: { input, at } })).toBe(true);
  });
  it("never shares a draft between accounts", () => {
    expect(draftKey("a", "g1").startsWith(draftPrefix("a"))).toBe(true);
    expect(draftKey("ab").startsWith(draftPrefix("a"))).toBe(false);
  });
});
