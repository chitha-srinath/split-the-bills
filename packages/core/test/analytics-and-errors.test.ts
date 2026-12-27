import { describe, it, expect } from "vitest";
import {
  BILL_CATEGORIES,
  DEFAULT_CURRENCY,
  REFERENCE_FX_RATES,
  calculateNetBalances,
  computeNetBalanceSummary,
  computeSpendAnalytics,
  convertCurrency,
  describeUserAgent,
  isSelfParticipant,
  photoOnBill,
  resolveSelfAliases,
  selfOpenShares,
  roundToCurrency,
  summarizeGroups,
  toGroupId,
  type AnalyticsRange,
  type Bill,
  type GroupSummary,
  type NetBalanceSummary,
  type ResolveSelfAliasesInput,
  type SpendAnalyticsSummary,
} from "../src/index.js";

function makeBill(overrides: Partial<Bill> = {}): Bill {
  return {
    id: "bill-1",
    title: "Test Bill",
    totalAmount: 100,
    participants: ["You", "Maya"],
    currency: DEFAULT_CURRENCY,
    paidBy: "You",
    splitMode: "equal",
    splits: [
      { participant: "You", amount: 50, settled: false },
      { participant: "Maya", amount: 50, settled: false },
    ],
    group: null,
    shareToken: null,
    createdAt: "2026-12-05T12:00:00.000Z",
    ...overrides,
  };
}

describe("photoOnBill", () => {
  const group = (photo: string, extra: Partial<GroupSummary>) =>
    ({
      name: "Trip",
      members: ["You", "Maya"],
      memberPhotos: [null, photo],
      ...extra,
    }) as GroupSummary;
  const groups = [
    group("theirs", { role: "member", ownerId: "sam" }),
    group("mine", { role: "owner" }),
  ];
  const photo = (bill: Partial<Bill>, name = "maya ") =>
    photoOnBill(makeBill(bill), name, "me", groups);

  it("comes from the bill's own group, even when a shared one has the same name", () => {
    expect(photo({ group: "Trip" })).toBe("mine");
    expect(photo({ group: "Trip", groupOwnerId: "sam" })).toBe("theirs");
  });

  it("is null without a group, a photo, or a matching member", () => {
    expect(photo({ group: null })).toBeNull();
    expect(photo({ group: "Trip", groupOwnerId: "zoe" })).toBeNull();
    expect(photo({ group: "Trip" }, "You")).toBeNull();
    expect(photo({ group: "Trip" }, "Ravi")).toBeNull();
  });
});

describe("ST-004 resolveSelfAliases & isSelfParticipant", () => {
  it("returns ['you'] when called with no arguments or nullish userName/handle", () => {
    expect(resolveSelfAliases()).toEqual(["you"]);
    const emptyInput: ResolveSelfAliasesInput = {
      userName: null,
      handle: undefined,
    };
    expect(resolveSelfAliases(emptyInput)).toEqual(["you"]);
  });

  it("includes normalized 'you', userName, and @-prefixed handle", () => {
    const withAt = resolveSelfAliases({
      userName: "  Sai Chithra ",
      handle: "  @Sai  ",
    });
    expect(withAt).toEqual(["you", "sai chithra", "@sai"]);

    const withoutAt = resolveSelfAliases({
      userName: "Maya Lin",
      handle: "maya",
    });
    expect(withoutAt).toEqual(["you", "maya lin", "@maya"]);
  });

  it("ignores whitespace-only values and bare '@' handles", () => {
    expect(
      resolveSelfAliases({
        userName: "   ",
        handle: " @ ",
      }),
    ).toEqual(["you"]);
  });

  it("isSelfParticipant matches case/whitespace-insensitively and rejects non-self or blank inputs", () => {
    const aliases = resolveSelfAliases({
      userName: "Sai Chithra",
      handle: "@sai",
    });

    expect(isSelfParticipant("You", aliases)).toBe(true);
    expect(isSelfParticipant("  YOU  ", aliases)).toBe(true);
    expect(isSelfParticipant("Sai Chithra", aliases)).toBe(true);
    expect(isSelfParticipant("@sai", aliases)).toBe(true);
    // A bare name may be a friend's, so only the @ form is you.
    expect(isSelfParticipant("sai", aliases)).toBe(false);

    expect(isSelfParticipant("Maya", aliases)).toBe(false);
    expect(isSelfParticipant("", aliases)).toBe(false);
    expect(isSelfParticipant("   ", aliases)).toBe(false);
    expect(isSelfParticipant(null, aliases)).toBe(false);
    expect(isSelfParticipant(undefined, aliases)).toBe(false);
  });
});

describe("ST-004 toGroupId", () => {
  it("generates distinct IDs for 'Tokyo \\'26' vs 'Tokyo 26'", () => {
    const apostropheId = toGroupId("Tokyo '26");
    const spaceId = toGroupId("Tokyo 26");

    expect(apostropheId).not.toBe(spaceId);
    expect(apostropheId).toMatch(/^tokyo-26~[0-9a-f]{8}$/);
    expect(spaceId).toMatch(/^tokyo-26~[0-9a-f]{8}$/);
  });

  it("produces URL-safe [a-z0-9-~] slugs with deterministic 8-hex suffix", () => {
    const first = toGroupId("Seoul & Tokyo '26 / Fall? #1");
    const second = toGroupId("Seoul & Tokyo '26 / Fall? #1");

    expect(first).toBe(second);
    expect(first).toMatch(/^[a-z0-9-]+~[0-9a-f]{8}$/);
    expect(first.startsWith("seoul-tokyo-26-fall-1~")).toBe(true);
  });

  it("trims whitespace and falls back to 'group' prefix for punctuation or emoji-only names", () => {
    expect(toGroupId("  Trip  ")).toBe(toGroupId("Trip"));
    const emojiId = toGroupId("🍜");
    expect(emojiId).toMatch(/^group~[0-9a-f]{8}$/);
    expect(toGroupId("!!!")).toMatch(/^group~[0-9a-f]{8}$/);
  });
});

describe("ST-004 computeNetBalanceSummary", () => {
  it("counts what a friend owes even when their name equals your handle", () => {
    const bill = makeBill({
      id: "b-sam",
      totalAmount: 100,
      currency: "USD",
      paidBy: "Samantha Lee",
      participants: ["Samantha Lee", "Sam"],
      splits: [
        { participant: "Samantha Lee", amount: 50, settled: false },
        { participant: "Sam", amount: 50, settled: false },
      ],
    });
    const aliases = resolveSelfAliases({ userName: "Samantha Lee", handle: "@sam" });
    expect(computeNetBalanceSummary([bill], aliases, "USD").owedToYou).toBe(50);
  });

  it("uses your name on each bill when given a function", () => {
    const splits = ["Al", "Bo"].map((participant) => ({ participant, amount: 10, settled: false }));
    const bill = {
      totalAmount: 20,
      currency: "USD",
      participants: ["Al", "Bo"],
      splits,
    } satisfies Partial<Bill>;
    const bills = [
      makeBill({ ...bill, id: "mine", paidBy: "Al" }),
      makeBill({ ...bill, id: "shared", paidBy: "Al" }),
      makeBill({ ...bill, id: "left", paidBy: "Al" }),
    ];
    const names: Record<string, string[]> = { mine: ["Al"], shared: ["Bo"], left: [] };
    expect(computeNetBalanceSummary(bills, ({ id }) => names[id] ?? [], "USD")).toMatchObject({
      owedToYou: 10,
      youOwe: 10,
      netAmount: 0,
    });
  });

  const selfAliases = resolveSelfAliases({
    userName: "Sai Chithra",
    handle: "@sai",
  });

  it("resolves self aliases across currencies and converts balances into displayCurrency", () => {
    const bills: Bill[] = [
      makeBill({
        id: "b-jpy",
        totalAmount: 15000,
        currency: "JPY",
        paidBy: "You",
        participants: ["You", "Maya"],
        splits: [
          { participant: "You", amount: 7500, settled: false },
          { participant: "Maya", amount: 7500, settled: false },
        ],
      }),
      makeBill({
        id: "b-krw",
        totalAmount: 27600,
        currency: "KRW",
        paidBy: "Sai Chithra",
        participants: ["Sai Chithra", "Alex"],
        splits: [
          { participant: "Sai Chithra", amount: 13800, settled: false },
          { participant: "Alex", amount: 13800, settled: false },
        ],
      }),
      makeBill({
        id: "b-eur",
        totalAmount: 92,
        currency: "EUR",
        paidBy: "Maya",
        participants: ["Maya", "@sai"],
        splits: [
          { participant: "Maya", amount: 46, settled: false },
          { participant: "@sai", amount: 46, settled: false },
        ],
      }),
    ];

    const summary: NetBalanceSummary = computeNetBalanceSummary(bills, selfAliases, "USD");
    const expectedOwed = roundToCurrency(
      convertCurrency(7500, "JPY", "USD") + convertCurrency(13800, "KRW", "USD"),
      "USD",
    );
    const expectedOwe = roundToCurrency(convertCurrency(46, "EUR", "USD"), "USD");
    const expectedNet = roundToCurrency(expectedOwed - expectedOwe, "USD");

    expect(summary).toEqual({
      owedToYou: expectedOwed,
      youOwe: expectedOwe,
      netAmount: expectedNet,
      openBillCount: 3,
      currencyCount: 3,
    });
  });

  it("ignores payer's own unsettled split entry when all other shares are settled", () => {
    const bills: Bill[] = [
      makeBill({
        id: "b-settled-1",
        paidBy: "You",
        participants: ["You", "Maya"],
        splits: [
          { participant: "You", amount: 50, settled: false },
          { participant: "Maya", amount: 50, settled: true },
        ],
      }),
      makeBill({
        id: "b-settled-2",
        paidBy: "You",
        participants: ["You", "Sai Chithra", "Maya"],
        splits: [
          { participant: "Sai Chithra", amount: 30, settled: false },
          { participant: "Maya", amount: 70, settled: true },
        ],
      }),
    ];

    expect(computeNetBalanceSummary(bills, selfAliases, "USD")).toEqual({
      netAmount: 0,
      owedToYou: 0,
      youOwe: 0,
      openBillCount: 0,
      currencyCount: 1,
    });
  });

  it("handles negative netAmount, ignores non-self peer-to-peer splits, and returns +0 for empty bills", () => {
    const empty = computeNetBalanceSummary([], selfAliases, "USD");
    expect(empty).toEqual({
      netAmount: 0,
      owedToYou: 0,
      youOwe: 0,
      openBillCount: 0,
      currencyCount: 0,
    });
    expect(Object.is(empty.netAmount, -0)).toBe(false);
    expect(Object.is(empty.owedToYou, -0)).toBe(false);
    expect(Object.is(empty.youOwe, -0)).toBe(false);

    const bills: Bill[] = [
      makeBill({
        id: "b-owe",
        totalAmount: 120,
        paidBy: "Maya",
        participants: ["Maya", "@sai"],
        splits: [
          { participant: "Maya", amount: 60, settled: false },
          { participant: "@sai", amount: 60, settled: false },
        ],
      }),
      makeBill({
        id: "b-peer",
        totalAmount: 80,
        paidBy: "Alice",
        participants: ["Alice", "Bob"],
        splits: [
          { participant: "Alice", amount: 40, settled: false },
          { participant: "Bob", amount: 40, settled: false },
        ],
      }),
    ];

    const summary = computeNetBalanceSummary(bills, selfAliases, "USD");
    expect(summary.owedToYou).toBe(0);
    expect(summary.youOwe).toBe(60);
    expect(summary.netAmount).toBe(-60);
    expect(summary.currencyCount).toBe(1);
  });
});

describe("selfOpenShares", () => {
  const aliases = resolveSelfAliases({ userName: "Maya", handle: "@maya" });
  const bill = (paidBy: string, splits: Bill["splits"], participants?: string[]): Bill => ({
    id: "b",
    title: "Dinner",
    totalAmount: 90,
    currency: "USD",
    participants: participants ?? (splits ?? []).map((s) => s.participant),
    paidBy,
    splitMode: "equal",
    splits,
    group: null,
    shareToken: null,
    createdAt: "2026-12-01T00:00:00.000Z",
  });

  it("lists what others owe you when you paid, skipping settled, zero and your own share", () => {
    const shares = selfOpenShares(
      bill("maya", [
        { participant: "Maya", amount: 30, settled: false },
        { participant: "Ravi", amount: 30, settled: false },
        { participant: "Zoe", amount: 30, settled: true },
        { participant: "Kai", amount: 0, settled: false },
      ]),
      aliases,
    );
    expect(shares).toEqual([
      { split: { participant: "Ravi", amount: 30, settled: false }, owedToYou: true },
    ]);
  });

  it("lists what you owe when someone else paid, and ignores debts between others", () => {
    const shares = selfOpenShares(
      bill("Ravi", [
        { participant: "Ravi", amount: 30, settled: false },
        { participant: "@maya", amount: 30, settled: false },
        { participant: "Zoe", amount: 30, settled: false },
      ]),
      aliases,
    );
    expect(shares).toEqual([
      { split: { participant: "@maya", amount: 30, settled: false }, owedToYou: false },
    ]);
  });

  it("treats the first participant as payer when paidBy is blank", () => {
    const shares = selfOpenShares(
      bill("  ", [{ participant: "Ravi", amount: 45, settled: false }], ["Maya", "Ravi"]),
      aliases,
    );
    expect(shares.map((s) => s.owedToYou)).toEqual([true]);
  });
});

describe("ST-004 summarizeGroups", () => {
  const selfAliases = resolveSelfAliases({
    userName: "Sai Chithra",
    handle: "@sai",
  });

  it("reports open debts that cancel out to a zero balance, until they are settled", () => {
    const bills = (settled: boolean) => [
      makeBill({
        id: "a",
        group: "Trip",
        splits: [{ participant: "Maya", amount: 50, settled }],
      }),
      makeBill({
        id: "b",
        group: "Trip",
        paidBy: "Ed",
        splits: [{ participant: "You", amount: 50, settled }],
      }),
    ];
    const [open] = summarizeGroups(bills(false), selfAliases, DEFAULT_CURRENCY);
    expect(open).toMatchObject({ netBalanceDisplay: 0, hasOpenDebts: true });
    const [paid] = summarizeGroups(bills(true), selfAliases, DEFAULT_CURRENCY);
    expect(paid).toMatchObject({ netBalanceDisplay: 0, hasOpenDebts: false });
  });

  it("aggregates by trimmed group name, skips ungrouped bills, and keeps punctuation variants separate", () => {
    const bills: Bill[] = [
      makeBill({ id: "g1", group: "Tokyo '26", totalAmount: 15000, currency: "JPY" }),
      makeBill({ id: "g2", group: "  Tokyo 26 ", totalAmount: 100, currency: "USD" }),
      makeBill({ id: "g3", group: null }),
      makeBill({ id: "g4", group: "" }),
      makeBill({ id: "g5", group: "   " }),
    ];

    const groups = summarizeGroups(bills, selfAliases, "USD");
    expect(groups).toHaveLength(2);
    expect(groups.map((g) => g.name)).toEqual(["Tokyo '26", "Tokyo 26"]);
    expect(groups[0].id).toBe(toGroupId("Tokyo '26"));
    expect(groups[1].id).toBe(toGroupId("Tokyo 26"));
    expect(groups[0].id).not.toBe(groups[1].id);
  });

  it("computes billCount, sorted currencies, deduplicated members, converted totals, netBalanceDisplay, and transfers", () => {
    const groupBills: Bill[] = [
      makeBill({
        id: "t1",
        group: "  Kyoto Trip ",
        totalAmount: 15000,
        currency: "JPY",
        paidBy: "You",
        participants: ["You", "Maya"],
        splits: [
          { participant: "You", amount: 7500, settled: false },
          { participant: "Maya", amount: 7500, settled: false },
        ],
      }),
      makeBill({
        id: "t2",
        group: "Kyoto Trip",
        totalAmount: 60,
        currency: "USD",
        paidBy: "maya",
        participants: ["maya", "@sai", "Alex"],
        splits: [
          { participant: "maya", amount: 20, settled: false },
          { participant: "@sai", amount: 20, settled: false },
          { participant: "Alex", amount: 20, settled: false },
        ],
      }),
    ];

    const summaries: GroupSummary[] = summarizeGroups(groupBills, selfAliases, "USD");
    expect(summaries).toHaveLength(1);
    const [kyoto] = summaries;

    const expectedTotalSpend = roundToCurrency(
      convertCurrency(15000, "JPY", "USD") + convertCurrency(60, "USD", "USD"),
      "USD",
    );
    const expectedNet = roundToCurrency(convertCurrency(7500, "JPY", "USD") - 20, "USD");

    expect(kyoto.id).toBe(toGroupId("Kyoto Trip"));
    expect(kyoto.name).toBe("Kyoto Trip");
    expect(kyoto.billCount).toBe(2);
    expect(kyoto.currencies).toEqual(["JPY", "USD"]);
    expect(kyoto.members).toEqual(["You", "Maya", "@sai", "Alex"]);
    expect(kyoto.totalSpendDisplay).toBe(expectedTotalSpend);
    expect(kyoto.netBalanceDisplay).toBe(expectedNet);
    expect(kyoto.transfers).toEqual(calculateNetBalances(groupBills));
  });
});

describe("ST-004 computeSpendAnalytics", () => {
  const selfAliases = resolveSelfAliases({
    userName: "Sai Chithra",
    handle: "@sai",
  });
  const now = new Date("2026-02-15T12:00:00.000Z");
  // Local wall-clock time, so the month edges below hold in any machine time zone.
  const local = (...parts: [number, number, number, number?, number?, number?]) =>
    new Date(...parts).toISOString();

  it("filters bills across month, quarter, and all ranges using local calendar months and ignores invalid dates in bounded ranges", () => {
    const bills: Bill[] = [
      makeBill({ id: "feb", totalAmount: 100, createdAt: local(2026, 1, 1, 0, 0, 0) }),
      makeBill({ id: "jan", totalAmount: 200, createdAt: local(2026, 0, 31, 23, 59, 59) }),
      makeBill({ id: "dec", totalAmount: 300, createdAt: local(2025, 11, 10, 8) }),
      makeBill({ id: "nov", totalAmount: 400, createdAt: local(2025, 10, 30, 23, 59, 59) }),
      makeBill({ id: "future", totalAmount: 500, createdAt: local(2026, 2, 1, 0, 0, 0) }),
      makeBill({ id: "invalid", totalAmount: 600, createdAt: "not-a-date" }),
    ];

    const monthRange: AnalyticsRange = "month";
    const quarterRange: AnalyticsRange = "quarter";
    const allRange: AnalyticsRange = "all";

    const monthStats = computeSpendAnalytics(bills, monthRange, selfAliases, "USD", now);
    expect(monthStats.billCount).toBe(1);
    expect(monthStats.totalSplit).toBe(100);

    const quarterStats = computeSpendAnalytics(bills, quarterRange, selfAliases, "USD", now);
    expect(quarterStats.billCount).toBe(3);
    expect(quarterStats.totalSplit).toBe(600);

    const allStats = computeSpendAnalytics(bills, allRange, selfAliases, "USD", now);
    expect(allStats.billCount).toBe(6);
    expect(allStats.totalSplit).toBe(2100);

    // This calendar year so far: feb and jan, not last year's or the future bill.
    const yearStats = computeSpendAnalytics(bills, "year", selfAliases, "USD", now);
    expect(yearStats.billCount).toBe(2);
    expect(yearStats.totalSplit).toBe(300);
  });

  it("counts groups like the group list does: by owner and exact name", () => {
    const bills = [
      makeBill({ id: "a", group: "Home", createdBy: "me" }),
      // A friend's bill in your group stores you as the group's owner.
      makeBill({ id: "b", group: "Home", createdBy: "friend", groupOwnerId: "me" }),
      makeBill({ id: "c", group: "Home", createdBy: "me", groupOwnerId: "friend" }),
      makeBill({ id: "d", group: "home", createdBy: "me" }),
      makeBill({ id: "e", group: null, createdBy: "me" }),
    ];
    expect(computeSpendAnalytics(bills, "all", selfAliases, "USD", now).groupCount).toBe(3);
  });

  it("reports how much of what the top partner owed you they settled", () => {
    const bills = [
      makeBill({
        id: "a",
        paidBy: "You",
        splits: [
          { participant: "You", amount: 50, settled: false },
          { participant: "Maya", amount: 30, settled: true },
        ],
      }),
      makeBill({
        id: "b",
        paidBy: "You",
        splits: [
          { participant: "You", amount: 50, settled: false },
          { participant: "Maya", amount: 10, settled: false },
        ],
      }),
    ];
    const self = resolveSelfAliases({ userName: "You" });
    expect(computeSpendAnalytics(bills, "all", self, "USD", now).topPartner).toEqual({
      name: "Maya",
      billCount: 2,
      settledPercentage: 75,
    });
  });

  it("counts a bill in the user's local month, not the UTC month", () => {
    const previousTz = process.env.TZ;
    process.env.TZ = "Asia/Kolkata";
    try {
      // 01:30 on 1 March in India is still 28 February in UTC.
      const lateNight = makeBill({
        id: "ist",
        totalAmount: 100,
        createdAt: "2026-02-28T20:00:00.000Z",
      });
      const march = new Date("2026-03-10T06:00:00.000Z");
      expect(computeSpendAnalytics([lateNight], "month", selfAliases, "USD", march).billCount).toBe(
        1,
      );
    } finally {
      if (previousTz === undefined) delete process.env.TZ;
      else process.env.TZ = previousTz;
    }
  });

  it("converts cross-currency totals and shares, allocates category percentages summing to 100 or 0", () => {
    const bills: Bill[] = [
      makeBill({
        id: "c1",
        totalAmount: 15000,
        currency: "JPY",
        category: "dining",
        paidBy: "You",
        participants: ["You", "Maya"],
        splits: [
          { participant: "You", amount: 5000, settled: true },
          { participant: "Maya", amount: 10000, settled: false },
        ],
        createdAt: "2026-02-05T10:00:00.000Z",
      }),
      makeBill({
        id: "c2",
        totalAmount: 100,
        currency: "USD",
        category: "transit",
        paidBy: "Maya",
        participants: ["Maya", "Sai Chithra"],
        splits: [
          { participant: "Maya", amount: 50, settled: true },
          { participant: "Sai Chithra", amount: 50, settled: false },
        ],
        createdAt: "2026-02-06T10:00:00.000Z",
      }),
      makeBill({
        id: "c3",
        totalAmount: 100,
        currency: "USD",
        category: undefined,
        paidBy: "You",
        participants: ["You", "Alex"],
        splits: [
          { participant: "You", amount: 50, settled: false },
          { participant: "Alex", amount: 50, settled: false },
        ],
        createdAt: "2026-02-07T10:00:00.000Z",
      }),
    ];

    const summary: SpendAnalyticsSummary = computeSpendAnalytics(
      bills,
      "month",
      selfAliases,
      "USD",
      now,
    );

    const jpyTotalUsd = roundToCurrency(15000 / REFERENCE_FX_RATES.JPY, "USD");
    const jpyShareUsd = roundToCurrency(5000 / REFERENCE_FX_RATES.JPY, "USD");
    const expectedTotalSplit = roundToCurrency(jpyTotalUsd + 100 + 100, "USD");
    const expectedYourShare = roundToCurrency(jpyShareUsd + 50 + 50, "USD");

    expect(summary.billCount).toBe(3);
    expect(summary.currencyCount).toBe(2);
    expect(summary.totalSplit).toBe(expectedTotalSplit);
    expect(summary.yourShare).toBe(expectedYourShare);
    expect(summary.sharePercentage).toBe(
      Math.round((expectedYourShare / expectedTotalSplit) * 100),
    );

    expect(summary.categories.map((c) => c.category)).toEqual([...BILL_CATEGORIES]);
    expect(summary.categories.find((c) => c.category === "other")?.amount).toBe(100);
    const totalPct = summary.categories.reduce((acc, item) => acc + item.percentage, 0);
    expect(totalPct).toBe(100);

    const empty = computeSpendAnalytics([], "all", selfAliases, "USD", now);
    expect(empty.billCount).toBe(0);
    expect(empty.currencyCount).toBe(0);
    expect(empty.totalSplit).toBe(0);
    expect(empty.yourShare).toBe(0);
    expect(empty.sharePercentage).toBe(0);
    expect(empty.topPartner).toBeNull();
    expect(empty.categories.every((c) => c.amount === 0 && c.percentage === 0)).toBe(true);
    expect(empty.categories.reduce((acc, item) => acc + item.percentage, 0)).toBe(0);
  });

  it("computes topPartner deduplicated per bill, breaks ties alphabetically, and returns null when solo", () => {
    const soloBills: Bill[] = [
      makeBill({
        id: "solo",
        paidBy: "You",
        participants: ["You", "Sai Chithra"],
        splits: [{ participant: "@sai", amount: 100, settled: true }],
      }),
    ];
    expect(computeSpendAnalytics(soloBills, "all", selfAliases, "USD", now).topPartner).toBeNull();

    const tiedBills: Bill[] = [
      makeBill({
        id: "p1",
        paidBy: "Zoe",
        participants: ["You", "Zoe"],
        splits: [
          { participant: "zoe", amount: 50, settled: false },
          { participant: "You", amount: 50, settled: false },
        ],
      }),
      makeBill({
        id: "p2",
        paidBy: "You",
        participants: ["You", "Zoe"],
        splits: [
          { participant: "You", amount: 50, settled: false },
          { participant: "ZOE", amount: 50, settled: false },
        ],
      }),
      makeBill({
        id: "p3",
        paidBy: "Alice",
        participants: ["Alice", "You"],
        splits: [
          { participant: "Alice", amount: 50, settled: false },
          { participant: "You", amount: 50, settled: false },
        ],
      }),
      makeBill({
        id: "p4",
        paidBy: "You",
        participants: ["You", "alice"],
        splits: [
          { participant: "You", amount: 50, settled: false },
          { participant: "alice", amount: 50, settled: false },
        ],
      }),
    ];

    expect(computeSpendAnalytics(tiedBills, "all", selfAliases, "USD", now).topPartner).toEqual({
      name: "Alice",
      billCount: 2,
      // Alice owed 50 on p4 (You paid) and hasn't settled it.
      settledPercentage: 0,
    });
  });
});

describe("describeUserAgent", () => {
  it("names browser and OS, checking look-alike browsers first", () => {
    const chrome =
      "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36";
    expect(describeUserAgent(chrome)).toBe("Chrome on Windows");
    expect(describeUserAgent(`${chrome} Edg/131.0`)).toBe("Edge on Windows");
    expect(
      describeUserAgent(
        "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Version/18.0 Mobile/15E148 Safari/604.1",
      ),
    ).toBe("Safari on iOS");
    expect(describeUserAgent(undefined)).toBe("Unknown device");
  });
});
