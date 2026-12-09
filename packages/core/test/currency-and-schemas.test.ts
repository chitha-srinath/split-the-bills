import { describe, it, expect, vi, afterEach } from "vitest";
import {
  APP_NAME,
  DEFAULT_CURRENCY,
  SUPPORTED_CURRENCIES,
  LOCALE_CURRENCY_MAP,
  SPLIT_MODES,
  detectDefaultCurrency,
  formatCurrency,
  createBillSchema,
  updateBillSchema,
  settleBillSchema,
  shareBillSchema,
  REFERENCE_FX_RATES,
  BILL_CATEGORIES,
  convertCurrency,
  billCategorySchema,
  billLineItemSchema,
  updateProfileSchema,
  normalizeLegacyBill,
  roundToCurrency,
  type Bill,
  type GroupDetail,
  type ProfileResponse,
  type SupportedCurrencyCode,
  type UserProfilePreferences,
  GROUP_CATEGORIES,
} from "../src/index.js";

describe("ST-002 expanded currency, schema, and DTO contract", () => {
  it("exposes KRW metadata, locale mapping, finite reference rates, and zero-decimal formatting", () => {
    expect(SUPPORTED_CURRENCIES.KRW).toEqual({
      code: "KRW",
      name: "South Korean Won",
      symbol: "₩",
      decimals: 0,
    });
    expect(LOCALE_CURRENCY_MAP.KR).toBe("KRW");
    expect(detectDefaultCurrency("ko-KR")).toBe("KRW");
    expect(detectDefaultCurrency("ko_KR")).toBe("KRW");
    expect(Object.keys(SUPPORTED_CURRENCIES)).toHaveLength(8);
    expect(Object.keys(REFERENCE_FX_RATES)).toHaveLength(8);
    expect(
      Object.values(REFERENCE_FX_RATES).every((rate) => Number.isFinite(rate) && rate > 0),
    ).toBe(true);
    expect(formatCurrency(1234.6, "KRW", "en-US")).toBe("₩1,235");
    expect(formatCurrency(1234.4, "KRW", "en-US")).toBe("₩1,234");
    expect(formatCurrency(1234.6, "JPY", "en-US")).toBe("¥1,235");
    expect(formatCurrency(1234.5, "USD", "en-US")).toBe("$1,234.50");
    expect(formatCurrency(1234.5, "EUR", "en-US")).toBe("€1,234.50");
  });

  it("converts currencies deterministically across reference rates, rounding, normalization, and fallbacks", () => {
    // Exact bidirectional REFERENCE_FX_RATES conversions (USD <-> EUR/INR/JPY/KRW)
    expect(convertCurrency(100, "USD", "EUR")).toBe(
      roundToCurrency(100 * REFERENCE_FX_RATES.EUR, "EUR"),
    );
    expect(convertCurrency(92, "EUR", "USD")).toBe(100);
    expect(convertCurrency(10, "USD", "INR")).toBe(
      roundToCurrency(10 * REFERENCE_FX_RATES.INR, "INR"),
    );
    expect(convertCurrency(835, "INR", "USD")).toBe(10);
    expect(convertCurrency(10, "USD", "JPY")).toBe(
      roundToCurrency(10 * REFERENCE_FX_RATES.JPY, "JPY"),
    );
    expect(convertCurrency(1500, "JPY", "USD")).toBe(10);
    expect(convertCurrency(10, "USD", "KRW")).toBe(
      roundToCurrency(10 * REFERENCE_FX_RATES.KRW, "KRW"),
    );
    expect(convertCurrency(13800, "KRW", "USD")).toBe(10);

    // Target-currency decimal rounding (0-decimal KRW/JPY vs 2-decimal USD)
    expect(convertCurrency(0.01, "USD", "KRW")).toBe(14);
    expect(convertCurrency(1000, "KRW", "USD")).toBe(0.72);
    expect(convertCurrency(0.01, "USD", "JPY")).toBe(2);
    expect(convertCurrency(100, "JPY", "USD")).toBe(0.67);

    // Round-trip precision tolerance across all supported currencies
    for (const code of Object.keys(SUPPORTED_CURRENCIES) as SupportedCurrencyCode[]) {
      const converted = convertCurrency(12.34, "USD", code);
      const roundTrip = convertCurrency(converted, code, "USD");
      expect(Math.abs(roundTrip - 12.34)).toBeLessThanOrEqual(0.01);
    }

    // Same-currency stability and code trimming/case normalization
    expect(convertCurrency(10, "USD", "USD")).toBe(10);
    expect(convertCurrency(1234, "KRW", "KRW")).toBe(1234);
    expect(convertCurrency(10, "usd", " krw ")).toBe(13800);
    expect(convertCurrency(1380, "  krw ", "  usd ")).toBe(1);

    // Non-finite, unknown codes, target rounding fallback, and -0 normalization
    expect(convertCurrency(Number.NaN, "USD", "EUR")).toBe(0);
    expect(convertCurrency(Number.POSITIVE_INFINITY, "USD", "EUR")).toBe(0);
    expect(convertCurrency(Number.NEGATIVE_INFINITY, "USD", "KRW")).toBe(0);
    expect(convertCurrency(10, "BAD", "EUR")).toBe(10);
    expect(convertCurrency(10.4, "BAD", "KRW")).toBe(10);
    expect(convertCurrency(10.456, "USD", "BAD")).toBe(10.46);
    expect(Object.is(convertCurrency(-0, "USD", "KRW"), 0)).toBe(true);
    expect(Object.is(convertCurrency(-0, "BAD", "EUR"), 0)).toBe(true);
    expect(Object.is(convertCurrency(-0, "BAD", "UNKNOWN"), 0)).toBe(true);
  });

  it("validates categories, individual line-item failures, and profile updates", () => {
    for (const category of BILL_CATEGORIES) {
      expect(billCategorySchema.safeParse(category).success).toBe(true);
    }
    expect(billCategorySchema.safeParse("unknown").success).toBe(false);
    expect(billCategorySchema.safeParse("").success).toBe(false);

    const validItem = billLineItemSchema.safeParse({
      id: "  i1  ",
      name: "  Ramen  ",
      amount: 12,
      participants: ["  Maya  "],
    });
    expect(validItem.success).toBe(true);
    if (validItem.success) {
      expect(validItem.data).toEqual({
        id: "i1",
        name: "Ramen",
        amount: 12,
        participants: ["Maya"],
      });
    }
    expect(
      billLineItemSchema.safeParse({ id: "i0", name: "Free", amount: 0, participants: ["Maya"] })
        .success,
    ).toBe(true);

    // Individual billLineItemSchema rejections
    expect(
      billLineItemSchema.safeParse({ id: "   ", name: "Ramen", amount: 12, participants: ["Maya"] })
        .success,
    ).toBe(false);
    expect(
      billLineItemSchema.safeParse({ id: "i1", name: "   ", amount: 12, participants: ["Maya"] })
        .success,
    ).toBe(false);
    expect(
      billLineItemSchema.safeParse({ id: "i1", name: "Ramen", amount: -1, participants: ["Maya"] })
        .success,
    ).toBe(false);
    expect(
      billLineItemSchema.safeParse({
        id: "i1",
        name: "Ramen",
        amount: Number.NaN,
        participants: ["Maya"],
      }).success,
    ).toBe(false);
    expect(
      billLineItemSchema.safeParse({
        id: "i1",
        name: "Ramen",
        amount: Number.POSITIVE_INFINITY,
        participants: ["Maya"],
      }).success,
    ).toBe(false);
    expect(
      billLineItemSchema.safeParse({ id: "i1", name: "Ramen", amount: 12, participants: [] })
        .success,
    ).toBe(false);
    expect(
      billLineItemSchema.safeParse({ id: "i1", name: "Ramen", amount: 12, participants: ["   "] })
        .success,
    ).toBe(false);
    expect(
      billLineItemSchema.safeParse({
        id: "i1",
        name: "Ramen",
        amount: 12,
        participants: ["Maya", ""],
      }).success,
    ).toBe(false);

    // updateProfileSchema partial, trimmed, and invalid inputs
    expect(updateProfileSchema.safeParse({}).success).toBe(true);
    expect(updateProfileSchema.safeParse({ handle: null }).success).toBe(true);
    expect(updateProfileSchema.safeParse({ autoSplitTaxTip: false }).success).toBe(true);
    expect(updateProfileSchema.safeParse({ defaultCurrency: "KRW" }).success).toBe(true);
    const trimmedHandle = updateProfileSchema.safeParse({ handle: "  @maya  " });
    expect(trimmedHandle.success).toBe(true);
    if (trimmedHandle.success) {
      expect(trimmedHandle.data.handle).toBe("@maya");
    }
    expect(
      updateProfileSchema.safeParse({
        handle: "@maya",
        defaultCurrency: "KRW",
        autoSplitTaxTip: true,
      }).success,
    ).toBe(true);

    expect(updateProfileSchema.safeParse({ defaultCurrency: "BTC" }).success).toBe(false);
    expect(updateProfileSchema.safeParse({ handle: "a" }).success).toBe(false);
    expect(updateProfileSchema.safeParse({ handle: "@" }).success).toBe(false);
    expect(updateProfileSchema.safeParse({ handle: "bad handle!" }).success).toBe(false);
    expect(updateProfileSchema.safeParse({ handle: `@${"a".repeat(31)}` }).success).toBe(false);
  });

  it("validates additive create/update bill fields, rejects malformed ones, and preserves legacy normalization", () => {
    const items = [{ id: "i1", name: "Ramen", amount: 12, participants: ["Maya", "Lee"] }];
    const body = {
      title: "Meal",
      totalAmount: 12,
      participants: ["Maya", "Lee"],
      paidBy: "Maya",
      category: "dining" as const,
      items,
    };
    expect(createBillSchema.safeParse(body).success).toBe(true);
    expect(updateBillSchema.safeParse({ category: "dining", items }).success).toBe(true);

    // Negative createBillSchema & updateBillSchema checks for invalid category and items
    expect(createBillSchema.safeParse({ ...body, category: "groceries" }).success).toBe(false);
    expect(
      createBillSchema.safeParse({
        ...body,
        items: [{ id: " ", name: "Ramen", amount: 12, participants: ["Maya"] }],
      }).success,
    ).toBe(false);
    expect(
      createBillSchema.safeParse({
        ...body,
        items: [{ id: "i1", name: "Ramen", amount: -5, participants: ["Maya"] }],
      }).success,
    ).toBe(false);
    expect(updateBillSchema.safeParse({ category: "groceries" }).success).toBe(false);
    expect(
      updateBillSchema.safeParse({
        items: [{ id: "i1", name: "   ", amount: 12, participants: ["Maya"] }],
      }).success,
    ).toBe(false);
    expect(
      updateBillSchema.safeParse({
        items: [{ id: "i1", name: "Ramen", amount: Number.NaN, participants: ["Maya"] }],
      }).success,
    ).toBe(false);

    // Legacy normalization with supplied category/items and deep-copy immutability
    const normalized = normalizeLegacyBill({
      ...body,
      group: "Seoul",
      shareToken: "tok-1",
      createdAt: "2026-12-05T00:00:00Z",
    });
    expect(normalized.category).toBe("dining");
    expect(normalized.items).toEqual(items);
    expect(normalized.group).toBe("Seoul");
    expect(normalized.shareToken).toBe("tok-1");

    body.participants.push("Mutated");
    items[0].name = "Changed";
    items[0].participants.push("Mutated");
    expect(normalized.participants).toEqual(["Maya", "Lee"]);
    expect(normalized.items).toEqual([
      { id: "i1", name: "Ramen", amount: 12, participants: ["Maya", "Lee"] },
    ]);

    // Legacy normalization without optional category/items leaves both undefined
    const legacy = normalizeLegacyBill({
      id: "legacy-1",
      title: "Taxi",
      totalAmount: 20,
      participants: ["Maya", "Lee"],
      group: "Seoul",
      shareToken: "tok-legacy",
      createdAt: "2026-12-05T00:00:00Z",
    });
    expect(legacy.category).toBeUndefined();
    expect(legacy.items).toBeUndefined();
    expect("category" in legacy).toBe(false);
    expect("items" in legacy).toBe(false);
    expect(legacy.group).toBe("Seoul");
    expect(legacy.shareToken).toBe("tok-legacy");
    expect(legacy.splits).toHaveLength(2);
  });

  it("binds canonical preference, response, and ledger-complete group-detail DTOs", () => {
    const preferences = {
      userId: "u1",
      handle: null,
      defaultCurrency: "KRW",
      autoSplitTaxTip: true,
      updatedAt: "2026-12-05T00:00:00Z",
    } satisfies UserProfilePreferences;
    expect("name" in preferences).toBe(false);
    expect("email" in preferences).toBe(false);

    const responseNullableName = {
      ...preferences,
      name: null,
      email: "maya@example.com",
    } satisfies ProfileResponse;
    const responseNullableEmail = {
      ...preferences,
      name: "Maya",
      email: null,
    } satisfies ProfileResponse;
    expect(responseNullableName.userId).toBe(preferences.userId);
    expect(responseNullableName.handle).toBeNull();
    expect(responseNullableName.defaultCurrency).toBe("KRW");
    expect(responseNullableName.autoSplitTaxTip).toBe(true);
    expect(responseNullableName.updatedAt).toBe(preferences.updatedAt);
    expect(responseNullableEmail.name).toBe("Maya");
    expect(responseNullableEmail.email).toBeNull();

    const detail = {
      group: {
        id: "trip~12345678",
        name: "Trip",
        billCount: 2,
        currencies: ["KRW", "USD"],
        members: ["Maya", "Lee"],
        totalSpendDisplay: 100,
        netBalanceDisplay: 25,
        transfers: [{ currency: "USD", from: "Lee", to: "Maya", amount: 25 }],
      },
      bills: [
        {
          id: "b2",
          title: "KTX",
          totalAmount: 50,
          currency: "USD",
          paidBy: "Maya",
          participants: ["Maya", "Lee"],
          splitAmount: 25,
          splitMode: "equal",
          splits: [
            { participant: "Maya", amount: 25, settled: true },
            { participant: "Lee", amount: 25, settled: false },
          ],
          group: "Trip",
          category: "transit",
          createdAt: "2026-12-05T12:00:00Z",
        },
        {
          id: "b1",
          title: "Ramen",
          totalAmount: 20000,
          currency: "KRW",
          paidBy: "Lee",
          participants: ["Maya", "Lee"],
          splitAmount: 10000,
          splitMode: "exact",
          splits: [
            { participant: "Maya", amount: 10000, settled: true },
            { participant: "Lee", amount: 10000, settled: true },
          ],
          group: "Trip",
          category: "dining",
          items: [{ id: "i1", name: "Ramen", amount: 20000, participants: ["Maya", "Lee"] }],
          createdAt: "2026-12-04T12:00:00Z",
        },
      ],
    } satisfies GroupDetail;

    expect(detail.bills).toHaveLength(2);
    for (const bill of detail.bills) {
      expect("settled" in bill).toBe(false);
      expect(bill.splits?.every((split) => typeof split.settled === "boolean")).toBe(true);
    }

    // Compile-time @ts-expect-error contract guards
    // @ts-expect-error updatedAt is required on UserProfilePreferences
    const missingUpdatedAt: UserProfilePreferences = {
      userId: "u1",
      handle: null,
      defaultCurrency: "USD",
      autoSplitTaxTip: true,
    };
    // @ts-expect-error name and email are required on ProfileResponse
    const missingIdentity: ProfileResponse = {
      userId: "u1",
      handle: null,
      defaultCurrency: "USD",
      autoSplitTaxTip: true,
      updatedAt: "2026-12-05T00:00:00Z",
    };
    // @ts-expect-error bills is required on GroupDetail
    const missingBills: GroupDetail = {
      group: detail.group,
    };
    const billWithTopLevelSettled: Bill = {
      id: "b3",
      title: "Coffee",
      totalAmount: 5,
      participants: ["Maya"],
      splitAmount: 5,
      createdAt: "2026-12-05T00:00:00Z",
      // @ts-expect-error settled belongs only on BillSplit, never top-level Bill
      settled: true,
    };

    expect(missingUpdatedAt.userId).toBe("u1");
    expect(missingIdentity.userId).toBe("u1");
    expect(missingBills.group.id).toBe("trip~12345678");
    expect(billWithTopLevelSettled.id).toBe("b3");
  });
});

describe("single source lists", () => {
  it("offers exactly the supported currencies as profile defaults", () => {
    expect(updateProfileSchema.shape.defaultCurrency.unwrap().options).toEqual(
      Object.keys(SUPPORTED_CURRENCIES),
    );
  });

  it("exports the group categories the API and web app share", () => {
    expect(GROUP_CATEGORIES).toEqual(["Home", "Dining", "Groceries", "Friends"]);
  });
});

describe("ST-002 Currency & Schemas", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("exports correct branding and currency constants", () => {
    expect(APP_NAME).toBe("Splitly");
    expect(DEFAULT_CURRENCY).toBe("USD");
    expect(SPLIT_MODES).toEqual(["equal", "exact", "percentage"]);
    expect(Object.keys(SUPPORTED_CURRENCIES)).toEqual(
      expect.arrayContaining(["USD", "EUR", "GBP", "INR", "JPY", "CAD", "AUD"]),
    );
    expect(SUPPORTED_CURRENCIES.JPY.decimals).toBe(0);
    expect(SUPPORTED_CURRENCIES.USD.decimals).toBe(2);
    expect(LOCALE_CURRENCY_MAP.US).toBe("USD");
    expect(LOCALE_CURRENCY_MAP.DE).toBe("EUR");
    expect(LOCALE_CURRENCY_MAP.IN).toBe("INR");
  });

  it("detectDefaultCurrency resolves ISO code from locale region", () => {
    expect(detectDefaultCurrency("en-US")).toBe("USD");
    expect(detectDefaultCurrency("en-GB")).toBe("GBP");
    expect(detectDefaultCurrency("ja-JP")).toBe("JPY");
    expect(detectDefaultCurrency("en-IN")).toBe("INR");
    expect(detectDefaultCurrency("de-DE")).toBe("EUR");
    expect(detectDefaultCurrency("fr-FR")).toBe("EUR");
    expect(detectDefaultCurrency("de-AT")).toBe("EUR");
    expect(detectDefaultCurrency("en-CA")).toBe("CAD");
    expect(detectDefaultCurrency("en-AU")).toBe("AUD");
    expect(detectDefaultCurrency("en_GB")).toBe("GBP");
    expect(detectDefaultCurrency("zh-Latn-IN")).toBe("INR");
    expect(detectDefaultCurrency("unknown-LOCALE")).toBe("USD");
    expect(detectDefaultCurrency("xx-ZZ")).toBe("USD");
    expect(detectDefaultCurrency("")).toBe("USD");
    expect(detectDefaultCurrency([])).toBe("USD");
  });

  it("detectDefaultCurrency reads navigator when called without arguments", () => {
    if (typeof globalThis.navigator !== "undefined") {
      const spy = vi.spyOn(globalThis.navigator, "languages", "get").mockReturnValue(["ja-JP"]);
      expect(detectDefaultCurrency()).toBe("JPY");
      spy.mockRestore();
    }
  });

  it("formatCurrency formats with correct currency decimals and symbol", () => {
    expect(formatCurrency(1234.5, "USD", "en-US")).toBe("$1,234.50");
    expect(formatCurrency(1234, "JPY", "ja-JP")).toBe("￥1,234");
    expect(formatCurrency(0, "USD", "en-US")).toBe("$0.00");

    // Normalizes lowercase currency
    expect(formatCurrency(50, "usd", "en-US")).toBe("$50.00");

    // Falls back gracefully on invalid currency codes
    expect(formatCurrency(50, "$", "en-US")).toBe("$50.00");
    expect(formatCurrency(50, "", "en-US")).toBe("$50.00");
  });

  it("formatCurrency caches Intl.NumberFormat instances", () => {
    const spy = vi.spyOn(Intl, "NumberFormat");
    formatCurrency(10, "EUR", "fr-FR");
    const countAfterFirst = spy.mock.calls.length;
    formatCurrency(20, "EUR", "fr-FR");
    expect(spy.mock.calls.length).toBe(countAfterFirst);
  });

  describe("createBillSchema", () => {
    it("validates valid equal split input and applies defaults", () => {
      const result = createBillSchema.safeParse({
        title: "Dinner",
        totalAmount: 60,
        participants: ["Alex", "Sam"],
        paidBy: "Alex",
      });
      expect(result.success).toBe(true);
      if (result.success) {
        expect(result.data.currency).toBe("USD");
        expect(result.data.splitMode).toBe("equal");
        expect(result.data.group).toBeNull();
      }
    });

    it("normalizes non-empty group string", () => {
      const result = createBillSchema.safeParse({
        title: "Dinner",
        totalAmount: 60,
        participants: ["Alex", "Sam"],
        paidBy: "Alex",
        group: "  Trip 2026  ",
      });
      expect(result.success).toBe(true);
      if (result.success) {
        expect(result.data.group).toBe("Trip 2026");
      }
    });

    it("rejects duplicate participants and missing payer", () => {
      const dup = createBillSchema.safeParse({
        title: "Dinner",
        totalAmount: 60,
        participants: ["Alex", "Alex"],
        paidBy: "Alex",
      });
      expect(dup.success).toBe(false);

      const notInList = createBillSchema.safeParse({
        title: "Dinner",
        totalAmount: 60,
        participants: ["Alex", "Sam"],
        paidBy: "Charlie",
      });
      expect(notInList.success).toBe(false);
    });

    it("rejects non-positive total amount", () => {
      const result = createBillSchema.safeParse({
        title: "Zero",
        totalAmount: 0,
        participants: ["Alex"],
        paidBy: "Alex",
      });
      expect(result.success).toBe(false);
    });

    it("rejects non-finite or negative split amounts in exact mode", () => {
      const negative = createBillSchema.safeParse({
        title: "Drinks",
        totalAmount: 100,
        participants: ["Alex", "Sam"],
        paidBy: "Alex",
        splitMode: "exact",
        splits: [
          { participant: "Alex", amount: -10 },
          { participant: "Sam", amount: 110 },
        ],
      });
      expect(negative.success).toBe(false);
    });

    it("rejects missing splits or mismatched participants in exact mode", () => {
      const missingSplits = createBillSchema.safeParse({
        title: "Drinks",
        totalAmount: 100,
        participants: ["Alex", "Sam"],
        paidBy: "Alex",
        splitMode: "exact",
      });
      expect(missingSplits.success).toBe(false);

      const mismatchedSplits = createBillSchema.safeParse({
        title: "Drinks",
        totalAmount: 100,
        participants: ["Alex", "Sam"],
        paidBy: "Alex",
        splitMode: "exact",
        splits: [{ participant: "Alex", amount: 100 }],
      });
      expect(mismatchedSplits.success).toBe(false);
    });

    it("rejects missing splits or mismatched participants in percentage mode", () => {
      const missingSplits = createBillSchema.safeParse({
        title: "Drinks",
        totalAmount: 100,
        participants: ["Alex", "Sam"],
        paidBy: "Alex",
        splitMode: "percentage",
      });
      expect(missingSplits.success).toBe(false);

      const mismatchedSplits = createBillSchema.safeParse({
        title: "Drinks",
        totalAmount: 100,
        participants: ["Alex", "Sam"],
        paidBy: "Alex",
        splitMode: "percentage",
        splits: [{ participant: "Alex", percentage: 100 }],
      });
      expect(mismatchedSplits.success).toBe(false);
    });

    it("rejects non-finite or out-of-bound percentages in percentage mode", () => {
      const overHundred = createBillSchema.safeParse({
        title: "Drinks",
        totalAmount: 100,
        participants: ["Alex", "Sam"],
        paidBy: "Alex",
        splitMode: "percentage",
        splits: [
          { participant: "Alex", percentage: 110 },
          { participant: "Sam", percentage: -10 },
        ],
      });
      expect(overHundred.success).toBe(false);
    });

    it("validates exact splits summing to totalAmount within 0.01 tolerance", () => {
      const valid = createBillSchema.safeParse({
        title: "Drinks",
        totalAmount: 100,
        currency: "USD",
        participants: ["Alex", "Sam"],
        paidBy: "Alex",
        splitMode: "exact",
        splits: [
          { participant: "Alex", amount: 40 },
          { participant: "Sam", amount: 60 },
        ],
      });
      expect(valid.success).toBe(true);

      const invalid = createBillSchema.safeParse({
        title: "Drinks",
        totalAmount: 100,
        currency: "USD",
        participants: ["Alex", "Sam"],
        paidBy: "Alex",
        splitMode: "exact",
        splits: [
          { participant: "Alex", amount: 40 },
          { participant: "Sam", amount: 50 },
        ],
      });
      expect(invalid.success).toBe(false);
    });

    it("validates percentage splits summing to 100 within 0.01 tolerance", () => {
      const valid = createBillSchema.safeParse({
        title: "Groceries",
        totalAmount: 80,
        currency: "USD",
        participants: ["Alex", "Sam"],
        paidBy: "Alex",
        splitMode: "percentage",
        splits: [
          { participant: "Alex", percentage: 50 },
          { participant: "Sam", percentage: 50 },
        ],
      });
      expect(valid.success).toBe(true);

      const invalid = createBillSchema.safeParse({
        title: "Groceries",
        totalAmount: 80,
        currency: "USD",
        participants: ["Alex", "Sam"],
        paidBy: "Alex",
        splitMode: "percentage",
        splits: [
          { participant: "Alex", percentage: 40 },
          { participant: "Sam", percentage: 50 },
        ],
      });
      expect(invalid.success).toBe(false);
    });

    it("validates equal split with matching or mismatched splits provided", () => {
      const valid = createBillSchema.safeParse({
        title: "Groceries",
        totalAmount: 80,
        participants: ["Alex", "Sam"],
        paidBy: "Alex",
        splitMode: "equal",
        splits: [{ participant: "Alex" }, { participant: "Sam" }],
      });
      expect(valid.success).toBe(true);

      const mismatched = createBillSchema.safeParse({
        title: "Groceries",
        totalAmount: 80,
        participants: ["Alex", "Sam"],
        paidBy: "Alex",
        splitMode: "equal",
        splits: [{ participant: "Alex" }],
      });
      expect(mismatched.success).toBe(false);
    });
  });

  describe("updateBillSchema", () => {
    it("validates valid partial updates", () => {
      expect(updateBillSchema.safeParse({ title: "Updated Title" }).success).toBe(true);
      expect(updateBillSchema.safeParse({ totalAmount: 50 }).success).toBe(true);
    });

    it("rejects invalid exact splits on update", () => {
      const invalid = updateBillSchema.safeParse({
        splitMode: "exact",
        totalAmount: 100,
        participants: ["Alex", "Sam"],
        splits: [
          { participant: "Alex", amount: 40 },
          { participant: "Sam", amount: 40 },
        ],
      });
      expect(invalid.success).toBe(false);
    });

    it("validates and rejects percentage splits on update", () => {
      const valid = updateBillSchema.safeParse({
        splitMode: "percentage",
        participants: ["Alex", "Sam"],
        splits: [
          { participant: "Alex", percentage: 50 },
          { participant: "Sam", percentage: 50 },
        ],
      });
      expect(valid.success).toBe(true);

      const invalid = updateBillSchema.safeParse({
        splitMode: "percentage",
        participants: ["Alex", "Sam"],
        splits: [
          { participant: "Alex", percentage: 60 },
          { participant: "Sam", percentage: 50 },
        ],
      });
      expect(invalid.success).toBe(false);
    });

    it("rejects mismatched participants or missing splits on update", () => {
      const missingSplits = updateBillSchema.safeParse({
        splitMode: "exact",
      });
      expect(missingSplits.success).toBe(false);

      const mismatched = updateBillSchema.safeParse({
        participants: ["Alex", "Sam"],
        splits: [{ participant: "Charlie", amount: 50 }],
      });
      expect(mismatched.success).toBe(false);

      const dupParticipants = updateBillSchema.safeParse({
        participants: ["Alex", "Alex"],
      });
      expect(dupParticipants.success).toBe(false);

      const badPayer = updateBillSchema.safeParse({
        participants: ["Alex"],
        paidBy: "Sam",
      });
      expect(badPayer.success).toBe(false);
    });
  });

  describe("settleBillSchema & shareBillSchema", () => {
    it("validates settleBillSchema", () => {
      expect(settleBillSchema.safeParse({ participant: "Sam", settled: true }).success).toBe(true);
      expect(settleBillSchema.safeParse({ participant: "", settled: true }).success).toBe(false);
    });

    it("validates shareBillSchema", () => {
      expect(shareBillSchema.safeParse({ enabled: true, rotate: true }).success).toBe(true);
      expect(shareBillSchema.safeParse({ enabled: false }).success).toBe(true);
    });
  });
});
