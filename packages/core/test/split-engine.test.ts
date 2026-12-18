import { describe, it, expect } from "vitest";
import {
  roundToCurrency,
  computeBillSplits,
  normalizeLegacyBill,
  calculateNetBalances,
  Bill,
  computeItemizedSplits,
  createBillSchema,
} from "../src/index.js";

describe("ST-002 itemized split engine", () => {
  it("allocates zero-delta assigned items in exact minor units", () => {
    const result = computeItemizedSplits({
      totalAmount: 10,
      currency: "USD",
      items: [
        { id: "1", name: "A", amount: 6, participants: ["Maya"] },
        { id: "2", name: "B", amount: 4, participants: ["Lee"] },
      ],
    });
    expect(result.roundedTotal).toBe(10);
    expect(result.splits).toEqual([
      { participant: "Maya", amount: 6, settled: false },
      { participant: "Lee", amount: 4, settled: false },
    ]);
    expect(result.splits.reduce((sum, split) => sum + split.amount, 0)).toBe(10);
  });

  it("splits equalExtra evenly on top of proportional item shares, in exact minor units", () => {
    const result = computeItemizedSplits({
      totalAmount: 10,
      currency: "USD",
      equalExtra: 1,
      items: [
        { id: "1", name: "Steak", amount: 8, participants: ["Maya"] },
        { id: "2", name: "Salad", amount: 2, participants: ["Lee", "Ana"] },
      ],
    });
    expect(result.roundedTotal).toBe(11);
    expect(result.splits.map((split) => split.amount)).toEqual([8.34, 1.33, 1.33]);
    expect(Math.round(result.splits.reduce((sum, s) => sum + s.amount, 0) * 100)).toBe(1100);
  });

  it("distributes shared item remainders deterministically in encounter order", () => {
    const result = computeItemizedSplits({
      totalAmount: 10,
      currency: "USD",
      items: [{ id: "1", name: "Pizza", amount: 10, participants: ["A", "B", "C"] }],
    });
    expect(result.roundedTotal).toBe(10);
    expect(result.splits.map((split) => split.amount)).toEqual([3.34, 3.33, 3.33]);
    expect(result.splits.reduce((sum, split) => sum + split.amount, 0)).toBe(10);
  });

  it("allocates proportional tax/tip and breaks exact tied remainders in encounter order", () => {
    // Zero-remainder proportional tax/tip
    const exactResult = computeItemizedSplits({
      totalAmount: 13,
      currency: "USD",
      items: [
        { id: "1", name: "A", amount: 6, participants: ["Maya"] },
        { id: "2", name: "B", amount: 4, participants: ["Lee", "Maya"] },
      ],
    });
    expect(exactResult.roundedTotal).toBe(13);
    expect(exactResult.splits).toEqual([
      { participant: "Maya", amount: 10.4, settled: false },
      { participant: "Lee", amount: 2.6, settled: false },
    ]);

    // Non-zero non-tied remainder
    const nonTied = computeItemizedSplits({
      totalAmount: 10,
      currency: "USD",
      items: [
        { id: "1", name: "Small", amount: 3, participants: ["A"] },
        { id: "2", name: "Large", amount: 6, participants: ["B"] },
      ],
    });
    expect(nonTied.splits).toEqual([
      { participant: "A", amount: 3.33, settled: false },
      { participant: "B", amount: 6.67, settled: false },
    ]);

    // Exact tied remainder (6/15) across differing subtotals when totalAmount < itemSubtotal
    // IEEE-754 (2.4 - 2 = 0.3999999999999999 < 0.4) must NOT break P1_six encounter-order priority
    const tiedBelowSubtotal = computeItemizedSplits({
      totalAmount: 0.06,
      currency: "USD",
      items: [
        { id: "1", name: "Item 1", amount: 0.06, participants: ["P1_six"] },
        { id: "2", name: "Item 2", amount: 0.01, participants: ["P2_one"] },
        { id: "3", name: "Item 3", amount: 0.08, participants: ["P3_eight"] },
      ],
    });
    expect(tiedBelowSubtotal.roundedTotal).toBe(0.06);
    expect(tiedBelowSubtotal.splits).toEqual([
      { participant: "P1_six", amount: 0.03, settled: false },
      { participant: "P2_one", amount: 0, settled: false },
      { participant: "P3_eight", amount: 0.03, settled: false },
    ]);

    // Exact tied remainder (6/15) across differing subtotals when totalAmount > itemSubtotal
    const tiedAboveSubtotal = computeItemizedSplits({
      totalAmount: 0.21,
      currency: "USD",
      items: [
        { id: "1", name: "Item 1", amount: 0.06, participants: ["P1_six"] },
        { id: "2", name: "Item 2", amount: 0.01, participants: ["P2_one"] },
        { id: "3", name: "Item 3", amount: 0.08, participants: ["P3_eight"] },
      ],
    });
    expect(tiedAboveSubtotal.roundedTotal).toBe(0.21);
    expect(tiedAboveSubtotal.splits).toEqual([
      { participant: "P1_six", amount: 0.09, settled: false },
      { participant: "P2_one", amount: 0.01, settled: false },
      { participant: "P3_eight", amount: 0.11, settled: false },
    ]);
  });

  it("uses deterministic integer minor units for fractional raw JPY and KRW totals and passes createBillSchema", () => {
    const jpyResult = computeItemizedSplits({
      totalAmount: 1000.4,
      currency: "JPY",
      items: [
        { id: "1", name: "Ramen", amount: 400, participants: ["A"] },
        { id: "2", name: "Sushi", amount: 500, participants: ["B"] },
      ],
    });
    expect(jpyResult.roundedTotal).toBe(1000);
    expect(jpyResult.splits).toEqual([
      { participant: "A", amount: 444, settled: false },
      { participant: "B", amount: 556, settled: false },
    ]);
    expect(jpyResult.splits.every((split) => Number.isInteger(split.amount))).toBe(true);
    expect(
      createBillSchema.safeParse({
        title: "Tokyo Meal",
        totalAmount: jpyResult.roundedTotal,
        currency: "JPY",
        participants: jpyResult.splits.map((s) => s.participant),
        paidBy: "A",
        splitMode: "exact",
        splits: jpyResult.splits,
      }).success,
    ).toBe(true);

    const krwResult = computeItemizedSplits({
      totalAmount: 1000.4,
      currency: "KRW",
      items: [{ id: "1", name: "Meal", amount: 900, participants: ["A", "B"] }],
    });
    expect(krwResult.roundedTotal).toBe(1000);
    expect(krwResult.splits.every((split) => Number.isInteger(split.amount))).toBe(true);
    expect(
      createBillSchema.safeParse({
        title: "Seoul Meal",
        totalAmount: krwResult.roundedTotal,
        currency: "KRW",
        participants: krwResult.splits.map((s) => s.participant),
        paidBy: "A",
        splitMode: "exact",
        splits: krwResult.splits,
      }).success,
    ).toBe(true);
  });

  it("guards empty items, empty participants, duplicates, zero subtotal, negative values, and non-finite inputs", () => {
    expect(computeItemizedSplits({ totalAmount: 10, currency: "USD", items: [] })).toEqual({
      roundedTotal: 10,
      splits: [],
    });

    expect(
      computeItemizedSplits({
        totalAmount: 10,
        currency: "USD",
        items: [
          { id: "1", name: "Unassigned", amount: 5, participants: [] },
          { id: "2", name: "Blank", amount: 5, participants: ["   ", ""] },
        ],
      }),
    ).toEqual({
      roundedTotal: 10,
      splits: [],
    });

    // Valid item with duplicate/whitespace participants deduplicates before splitting
    expect(
      computeItemizedSplits({
        totalAmount: 10,
        currency: "USD",
        items: [{ id: "1", name: "Shared", amount: 10, participants: ["A", "A", " B "] }],
      }),
    ).toEqual({
      roundedTotal: 10,
      splits: [
        { participant: "A", amount: 5, settled: false },
        { participant: "B", amount: 5, settled: false },
      ],
    });

    // Zero item subtotal with positive totalAmount distributes equally in minor units
    expect(
      computeItemizedSplits({
        totalAmount: 10,
        currency: "USD",
        items: [{ id: "1", name: "Promo", amount: 0, participants: ["A", "B", "C"] }],
      }),
    ).toEqual({
      roundedTotal: 10,
      splits: [
        { participant: "A", amount: 3.34, settled: false },
        { participant: "B", amount: 3.33, settled: false },
        { participant: "C", amount: 3.33, settled: false },
      ],
    });

    // Negative totalAmount clamps safely to 0 without -0
    const negTotal = computeItemizedSplits({
      totalAmount: -10,
      currency: "USD",
      items: [{ id: "1", name: "Meal", amount: 10, participants: ["A", "B"] }],
    });
    expect(negTotal.roundedTotal).toBe(0);
    expect(negTotal.splits).toEqual([
      { participant: "A", amount: 0, settled: false },
      { participant: "B", amount: 0, settled: false },
    ]);
    expect(negTotal.splits.every((s) => !Object.is(s.amount, -0))).toBe(true);

    // Negative and non-finite item amounts are ignored without affecting valid items
    const mixedInvalidItems = computeItemizedSplits({
      totalAmount: 10,
      currency: "USD",
      items: [
        { id: "1", name: "Neg", amount: -5, participants: ["A"] },
        { id: "2", name: "Inf", amount: Number.POSITIVE_INFINITY, participants: ["A"] },
        { id: "3", name: "Valid", amount: 10, participants: ["B"] },
      ],
    });
    expect(mixedInvalidItems.splits).toEqual([{ participant: "B", amount: 10, settled: false }]);

    // Non-finite totalAmount returns roundedTotal 0 and zeroed finite splits
    const nonFiniteTotal = computeItemizedSplits({
      totalAmount: Number.NaN,
      currency: "USD",
      items: [{ id: "1", name: "Valid", amount: 10, participants: ["A"] }],
    });
    expect(nonFiniteTotal.roundedTotal).toBe(0);
    expect(nonFiniteTotal.splits).toEqual([{ participant: "A", amount: 0, settled: false }]);

    // Total below subtotal scales down cleanly with non-negative splits
    const discounted = computeItemizedSplits({
      totalAmount: 8,
      currency: "USD",
      items: [
        { id: "1", name: "A", amount: 6, participants: ["Maya"] },
        { id: "2", name: "B", amount: 4, participants: ["Lee"] },
      ],
    });
    expect(discounted.splits).toEqual([
      { participant: "Maya", amount: 4.8, settled: false },
      { participant: "Lee", amount: 3.2, settled: false },
    ]);
  });
});

describe("ST-002 Split Engine & Utilities", () => {
  describe("roundToCurrency", () => {
    it("rounds 2-decimal USD/EUR amounts and 0-decimal JPY amounts", () => {
      expect(roundToCurrency(1.005, "USD")).toBe(1.01);
      expect(roundToCurrency(10 / 3, "USD")).toBe(3.33);
      expect(roundToCurrency(-0, "USD")).toBe(0);

      expect(roundToCurrency(333.6, "JPY")).toBe(334);
      expect(roundToCurrency(333.4, "JPY")).toBe(333);
      expect(roundToCurrency(NaN, "USD")).toBe(0);
      expect(roundToCurrency(Infinity, "USD")).toBe(0);
    });
  });

  describe("computeBillSplits", () => {
    it("computes equal splits in USD distributing remainder from index 0", () => {
      const splits = computeBillSplits({
        totalAmount: 100,
        currency: "USD",
        participants: ["Alex", "Sam", "Jordan"],
        paidBy: "Alex",
        splitMode: "equal",
      });
      expect(splits).toHaveLength(3);
      expect(splits.map((s) => s.amount)).toEqual([33.34, 33.33, 33.33]);
      expect(splits.reduce((sum, s) => sum + s.amount, 0)).toBe(100);
      expect(splits.every((s) => s.settled === false)).toBe(true);
    });

    it("distributes sub-dollar minor units deterministically", () => {
      const splits = computeBillSplits({
        totalAmount: 0.05,
        currency: "USD",
        participants: ["A", "B", "C"],
        paidBy: "A",
        splitMode: "equal",
      });
      expect(splits.map((s) => s.amount)).toEqual([0.02, 0.02, 0.01]);
      expect(
        roundToCurrency(
          splits.reduce((sum, s) => sum + s.amount, 0),
          "USD",
        ),
      ).toBe(0.05);
    });

    it("computes equal splits in JPY without fractional yen", () => {
      const splits = computeBillSplits({
        totalAmount: 1000,
        currency: "JPY",
        participants: ["Alex", "Sam", "Jordan"],
        paidBy: "Alex",
        splitMode: "equal",
      });
      expect(splits.map((s) => s.amount)).toEqual([334, 333, 333]);
      expect(splits.reduce((sum, s) => sum + s.amount, 0)).toBe(1000);
    });

    it("handles exact splits and reconciles minor boundary differences", () => {
      const splits = computeBillSplits({
        totalAmount: 100,
        currency: "USD",
        participants: ["Alex", "Sam"],
        paidBy: "Alex",
        splitMode: "exact",
        customAmounts: { Alex: 45.5, Sam: 54.5 },
      });
      expect(splits.map((s) => s.amount)).toEqual([45.5, 54.5]);
      expect(splits.reduce((sum, s) => sum + s.amount, 0)).toBe(100);

      // Reconciles ±0.01 boundary difference from index 0
      const reconciledSplits = computeBillSplits({
        totalAmount: 100,
        currency: "USD",
        participants: ["Alex", "Sam", "Jordan"],
        paidBy: "Alex",
        splitMode: "exact",
        splits: [
          { participant: "Alex", amount: 33.33 },
          { participant: "Sam", amount: 33.33 },
          { participant: "Jordan", amount: 33.33 },
        ],
      });
      expect(reconciledSplits.map((s) => s.amount)).toEqual([33.34, 33.33, 33.33]);
      expect(reconciledSplits.reduce((sum, s) => sum + s.amount, 0)).toBe(100);
    });

    it("computes percentage splits via largest-remainder allocation", () => {
      const splits = computeBillSplits({
        totalAmount: 10,
        currency: "USD",
        participants: ["A", "B", "C"],
        paidBy: "A",
        splitMode: "percentage",
        customPercentages: { A: 33.33, B: 33.33, C: 33.34 },
      });
      expect(splits.map((s) => s.amount)).toEqual([3.33, 3.33, 3.34]);
      expect(splits.reduce((sum, s) => sum + s.amount, 0)).toBe(10);

      // JPY percentage split
      const jpySplits = computeBillSplits({
        totalAmount: 1000,
        currency: "JPY",
        participants: ["A", "B", "C"],
        paidBy: "A",
        splitMode: "percentage",
        customPercentages: { A: 33.33, B: 33.33, C: 33.34 },
      });
      expect(jpySplits.map((s) => s.amount)).toEqual([333, 333, 334]);
      expect(jpySplits.reduce((sum, s) => sum + s.amount, 0)).toBe(1000);
    });

    it("keeps percentage shares equal to the total when the percentages are off 100 by the allowed 0.01", () => {
      const cents = (splits: { amount: number }[]) =>
        splits.reduce((sum, s) => sum + Math.round(s.amount * 100), 0);
      const under = computeBillSplits({
        totalAmount: 10000,
        currency: "USD",
        participants: ["A", "B", "C"],
        paidBy: "A",
        splitMode: "percentage",
        customPercentages: { A: 33.333, B: 33.333, C: 33.333 },
      });
      expect(cents(under)).toBe(1_000_000);
      expect(under.map((s) => s.percentage)).toEqual([33.333, 33.333, 33.333]);

      const over = computeBillSplits({
        totalAmount: 250000,
        currency: "USD",
        participants: ["A", "B"],
        paidBy: "A",
        splitMode: "percentage",
        customPercentages: { A: 50.004, B: 49.999 },
      });
      expect(cents(over)).toBe(25_000_000);
    });

    it("returns empty array when participants are empty", () => {
      const splits = computeBillSplits({
        totalAmount: 100,
        currency: "USD",
        participants: [],
        paidBy: "A",
        splitMode: "equal",
      });
      expect(splits).toEqual([]);
    });
  });

  describe("normalizeLegacyBill", () => {
    it("normalizes a legacy document missing currency, paidBy, splitMode, splits, group, shareToken", () => {
      const legacyRaw = {
        _id: "6745ef1234567890abcdef12",
        title: "Dinner",
        totalAmount: 100,
        participants: ["Alice", "Bob", "Charlie"],
        createdAt: new Date("2026-11-20T12:00:00Z"),
      };
      const bill = normalizeLegacyBill(legacyRaw);
      expect(bill.id).toBe("6745ef1234567890abcdef12");
      expect(bill.currency).toBe("USD");
      expect(bill.paidBy).toBe("Alice");
      expect(bill.splitMode).toBe("equal");
      expect(bill.splitAmount).toBe(33.33);
      expect(bill.splits).toHaveLength(3);
      expect(bill.splits?.[0]).toEqual({
        participant: "Alice",
        amount: 33.34,
        settled: false,
      });
      expect(bill.group).toBeNull();
      expect(bill.shareToken).toBeNull();
      expect(bill.createdAt).toBe("2026-11-20T12:00:00.000Z");
    });

    it("preserves existing splits and handles empty participants gracefully", () => {
      const withSplits = normalizeLegacyBill({
        id: "bill-existing-splits",
        title: "Lunch",
        totalAmount: 50,
        participants: ["Alice", "Bob"],
        paidBy: "Alice",
        splits: [
          { participant: "Alice", amount: 20, settled: true },
          { participant: "Bob", amount: 30, settled: false },
        ],
        group: "Office",
        shareToken: "token-123",
        createdAt: "2026-11-20T12:00:00Z",
      });
      expect(withSplits.group).toBe("Office");
      expect(withSplits.shareToken).toBe("token-123");
      expect(withSplits.splits).toEqual([
        { participant: "Alice", amount: 20, settled: true },
        { participant: "Bob", amount: 30, settled: false },
      ]);

      const emptyParticipants = normalizeLegacyBill({
        title: "Empty",
        totalAmount: 0,
        participants: [],
        createdAt: "invalid-date",
      });
      expect(emptyParticipants.paidBy).toBe("Unknown");
      expect(emptyParticipants.splitAmount).toBe(0);
      expect(emptyParticipants.splits).toEqual([]);
    });
  });

  describe("calculateNetBalances", () => {
    it("nets reciprocal debts into a single simplified transfer", () => {
      const bill1: Bill = {
        id: "1",
        title: "Dinner",
        totalAmount: 60,
        currency: "USD",
        paidBy: "Alex",
        splitMode: "equal",
        splitAmount: 30,
        participants: ["Alex", "Bob"],
        splits: [
          { participant: "Alex", amount: 30, settled: false },
          { participant: "Bob", amount: 30, settled: false },
        ],
        createdAt: "2026-11-20T12:00:00Z",
      };
      const bill2: Bill = {
        id: "2",
        title: "Coffee",
        totalAmount: 20,
        currency: "USD",
        paidBy: "Bob",
        splitMode: "equal",
        splitAmount: 10,
        participants: ["Alex", "Bob"],
        splits: [
          { participant: "Alex", amount: 10, settled: false },
          { participant: "Bob", amount: 10, settled: false },
        ],
        createdAt: "2026-11-20T13:00:00Z",
      };

      const transfers = calculateNetBalances([bill1, bill2]);
      expect(transfers).toEqual([{ currency: "USD", from: "Bob", to: "Alex", amount: 20 }]);
    });

    it("separates transfers by currency", () => {
      const billUSD: Bill = {
        id: "1",
        title: "Lunch",
        totalAmount: 20,
        currency: "USD",
        paidBy: "Alice",
        splitMode: "equal",
        splitAmount: 10,
        participants: ["Alice", "Bob"],
        splits: [
          { participant: "Alice", amount: 10, settled: false },
          { participant: "Bob", amount: 10, settled: false },
        ],
        createdAt: "2026-11-20T12:00:00Z",
      };
      const billJPY: Bill = {
        id: "2",
        title: "Metro",
        totalAmount: 600,
        currency: "JPY",
        paidBy: "Bob",
        splitMode: "equal",
        splitAmount: 300,
        participants: ["Alice", "Bob"],
        splits: [
          { participant: "Alice", amount: 300, settled: false },
          { participant: "Bob", amount: 300, settled: false },
        ],
        createdAt: "2026-11-20T13:00:00Z",
      };

      const transfers = calculateNetBalances([billUSD, billJPY]);
      expect(transfers).toHaveLength(2);
      expect(transfers).toContainEqual({
        currency: "USD",
        from: "Bob",
        to: "Alice",
        amount: 10,
      });
      expect(transfers).toContainEqual({
        currency: "JPY",
        from: "Alice",
        to: "Bob",
        amount: 300,
      });
    });

    it("excludes settled splits and payer self-shares, returning empty when fully settled", () => {
      const bill: Bill = {
        id: "1",
        title: "Settled Bill",
        totalAmount: 100,
        currency: "USD",
        paidBy: "Alex",
        splitMode: "equal",
        splitAmount: 50,
        participants: ["Alex", "Sam"],
        splits: [
          { participant: "Alex", amount: 50, settled: false }, // payer self share excluded
          { participant: "Sam", amount: 50, settled: true }, // settled excluded
        ],
        createdAt: "2026-11-20T12:00:00Z",
      };
      expect(calculateNetBalances([bill])).toEqual([]);
    });

    it("nets multi-party cycles greedily without losing minor units", () => {
      // Alex paid $30 for Sam, Sam paid $30 for Jordan, Jordan paid $30 for Alex -> net balance is 0
      const bills: Bill[] = [
        {
          id: "1",
          title: "B1",
          totalAmount: 30,
          currency: "USD",
          paidBy: "Alex",
          splitMode: "exact",
          splitAmount: 30,
          participants: ["Alex", "Sam"],
          splits: [{ participant: "Sam", amount: 30, settled: false }],
          createdAt: "2026-11-20T12:00:00Z",
        },
        {
          id: "2",
          title: "B2",
          totalAmount: 30,
          currency: "USD",
          paidBy: "Sam",
          splitMode: "exact",
          splitAmount: 30,
          participants: ["Sam", "Jordan"],
          splits: [{ participant: "Jordan", amount: 30, settled: false }],
          createdAt: "2026-11-20T13:00:00Z",
        },
        {
          id: "3",
          title: "B3",
          totalAmount: 30,
          currency: "USD",
          paidBy: "Jordan",
          splitMode: "exact",
          splitAmount: 30,
          participants: ["Jordan", "Alex"],
          splits: [{ participant: "Alex", amount: 30, settled: false }],
          createdAt: "2026-11-20T14:00:00Z",
        },
      ];
      expect(calculateNetBalances(bills)).toEqual([]);
    });

    it("treats names that differ only in case as one person", () => {
      const bill = (id: string, paidBy: string, other: string): Bill => ({
        id,
        title: id,
        totalAmount: 20,
        currency: "USD",
        paidBy,
        splitMode: "equal",
        splitAmount: 10,
        participants: [paidBy, other],
        splits: [
          { participant: paidBy, amount: 10, settled: false },
          { participant: other, amount: 10, settled: false },
        ],
        createdAt: "2026-11-20T12:00:00Z",
      });
      // Sam paid for Bob, then "bob" paid the same for Sam: nobody owes anything.
      expect(calculateNetBalances([bill("1", "Sam", "Bob"), bill("2", "bob", "Sam")])).toEqual([]);
      // One open debt keeps the first spelling seen.
      expect(calculateNetBalances([bill("1", "Sam", "Bob"), bill("2", "SAM", "bob")])).toEqual([
        { currency: "USD", from: "Bob", to: "Sam", amount: 20 },
      ]);
    });
  });
});
