import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { SUPPORTED_CURRENCIES, createBillSchema, roundToCurrency } from "@bill-splitter/core";
import { parseReceiptPreset, parseUploadedReceipt } from "../lib/receipt-parser";

const sourceRoot = path.resolve(import.meta.dirname, "..");

function read(relativePath: string) {
  return fs.readFileSync(path.join(sourceRoot, relativePath), "utf8");
}

describe("ST-011 split and scan routes", () => {
  it("declares both routes and uses shared split/validation helpers", () => {
    const split = read("routes/split.tsx");
    const scan = read("routes/scan.tsx");

    expect(split).toContain('createFileRoute("/split")');
    expect(split).toContain("computeBillSplits");
    expect(split).toContain("roundToCurrency");
    expect(split).toContain("createBillSchema.safeParse");
    expect(split).toContain("useCreateBill");
    expect(scan).toContain('createFileRoute("/scan")');
    expect(scan).toContain("computeItemizedSplits");
    expect(scan).toContain("parseReceiptPreset");
    expect(scan).toContain("parseUploadedReceipt");
    expect(scan).toContain("createBillSchema.safeParse");
    expect(scan).toContain("useCreateBill");
  });

  it("supports eight currencies and all split modes", () => {
    const split = read("routes/split.tsx");
    expect(Object.keys(SUPPORTED_CURRENCIES)).toEqual([
      "USD",
      "EUR",
      "GBP",
      "INR",
      "JPY",
      "CAD",
      "AUD",
      "KRW",
    ]);
    expect(split).toContain("Object.keys(SUPPORTED_CURRENCIES)");
    for (const mode of ["equal", "exact", "percentage"]) {
      expect(split).toContain(mode);
    }
    expect(roundToCurrency(7200.49, "JPY")).toBe(7200);
    expect(roundToCurrency(12.345, "USD")).toBe(12.35);
  });

  it("keeps receipt parsing deterministic and network-free", () => {
    const preset = parseReceiptPreset("ichiran-shibuya");
    expect(preset).toMatchObject({ merchant: "Ichiran Shibuya", currency: "JPY", total: 7200 });
    expect(preset.items).toHaveLength(4);

    const file = new File(["fixed receipt"], "lunch.png", { type: "image/png" });
    expect(parseUploadedReceipt(file)).toEqual(parseUploadedReceipt(file));
    expect(read("routes/scan.tsx")).not.toContain("fetch(");
  });

  it("ships a local safe receipt illustration and valid payload construction", () => {
    const svg = read("assets/receipt-preview.svg");
    expect(svg).not.toMatch(/<script|base64|<(?:image|use)[^>]+href=/i);
    expect(svg).toContain("<svg");

    expect(
      createBillSchema.safeParse({
        title: "Lunch",
        totalAmount: 20,
        currency: "USD",
        paidBy: "You",
        participants: ["You", "Maya"],
        splitMode: "equal",
        splits: [
          { participant: "You", amount: 10 },
          { participant: "Maya", amount: 10 },
        ],
      }).success,
    ).toBe(true);
  });
});
