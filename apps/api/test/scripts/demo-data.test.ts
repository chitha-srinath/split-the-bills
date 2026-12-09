import {
  computeNetBalanceSummary,
  isSelfParticipant,
  normalizeLegacyBill,
  resolveSelfAliases,
} from "@bill-splitter/core";
import { describe, expect, it } from "vitest";
import { buildDemoBills, DEMO_ACCOUNT, toBillDocuments } from "../../scripts/demo-data.js";

describe("demo data", () => {
  const aliases = resolveSelfAliases({ userName: DEMO_ACCOUNT.name, handle: DEMO_ACCOUNT.handle });
  const bills = toBillDocuments("demo-user", buildDemoBills()).map((doc) =>
    normalizeLegacyBill({ ...doc, id: doc.title }),
  );

  it("recognises the demo user in every bill", () => {
    for (const bill of bills) {
      expect(bill.participants.some((name) => isSelfParticipant(name, aliases))).toBe(true);
    }
  });

  it("gives the home page open balances in both directions", () => {
    const summary = computeNetBalanceSummary(bills, aliases, "INR");
    expect(summary.owedToYou).toBeGreaterThan(0);
    expect(summary.youOwe).toBeGreaterThan(0);
  });
});
