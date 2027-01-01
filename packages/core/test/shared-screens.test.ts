import { expect, it } from "vitest";
import { deviceKind, homeBalances, sortSessions, type Bill } from "../src/index.js";

const bill = (id: string, paidBy: string, participant: string, amount: number, currency = "USD") =>
  ({
    id,
    title: id,
    paidBy,
    currency,
    totalAmount: amount,
    participants: [paidBy, participant],
    splits: [{ participant, amount, settled: false }],
    createdBy: "u1",
  }) as unknown as Bill;

it("lists your debts first, then what you are owed, each largest first in one currency", () => {
  const { open, summary } = homeBalances(
    [
      bill("owed-small", "Maya", "Ravi", 5),
      bill("owe-small", "Ravi", "Maya", 300, "INR"),
      bill("owed-big", "Maya", "Ravi", 50),
      bill("owe-big", "Ravi", "Maya", 20),
    ],
    { userId: "u1", selfAliases: ["Maya"], groups: [], currency: "USD" },
  );
  expect(open.map((share) => share.bill.id)).toEqual([
    "owe-big",
    "owe-small",
    "owed-big",
    "owed-small",
  ]);
  expect(summary.owedToYou).toBe(55);
});

it("puts this device first, then the most recently used", () => {
  const session = (token: string, updatedAt: string) => ({ id: token, token, updatedAt });
  const list = [
    session("old", "2026-01-01"),
    session("here", "2025-01-01"),
    session("new", "2026-02-01"),
  ];
  expect(sortSessions(list, "here").map(({ token }) => token)).toEqual(["here", "new", "old"]);
});

it("tells phones, tablets and computers apart", () => {
  expect(deviceKind("Splinzu (Linux; Android; Mobile)")).toBe("phone");
  expect(deviceKind("Mozilla/5.0 (iPad; CPU OS 18_0) Mobile Safari/604.1")).toBe("tablet");
  expect(deviceKind(null)).toBe("laptop");
});
