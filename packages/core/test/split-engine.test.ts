import { describe, it, expect } from "vitest";
import {
  roundToCurrency,
  computeBillSplits,
  normalizeLegacyBill,
  calculateNetBalances,
  Bill,
} from "../src/index.js";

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
