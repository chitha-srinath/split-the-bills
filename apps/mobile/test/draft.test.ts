import { describe, expect, it } from "vitest";
import { hasContent, type BillDraft } from "@bill-splitter/core/bill-form";
import { draftKey, draftPrefix } from "../src/lib/draft";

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
    unconfirmed: false,
    requestId: "request-1",
  };
  it("keeps only drafts with something in them", () => {
    expect(hasContent(empty)).toBe(false);
    expect(hasContent({ ...empty, amount: "12," })).toBe(true);
    expect(hasContent({ ...empty, unconfirmed: true })).toBe(true);
  });
  it("never shares a draft between accounts", () => {
    expect(draftKey("a", "g1").startsWith(draftPrefix("a"))).toBe(true);
    expect(draftKey("ab").startsWith(draftPrefix("a"))).toBe(false);
  });
});
