// @vitest-environment jsdom
import { QueryClient, QueryClientProvider, skipToken } from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react";
import fs from "node:fs";
import path from "node:path";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  DEFAULT_CURRENCY,
  SUPPORTED_CURRENCIES,
  convertCurrency,
  formatCurrency,
  type Bill,
  type CreateBillInput,
  type GroupDetail,
  type GroupSummary,
  type ProfileResponse,
  type PublicBillSummary,
  type SettleBillInput,
  type ShareBillInput,
  type SupportedCurrencyCode,
  type UpdateProfileInput,
} from "@bill-splitter/core";
import { useCurrency } from "../hooks/use-currency";
import { getApiBaseUrl } from "../lib/api-base";
import {
  billsQueryOptions,
  groupQueryOptions,
  groupsQueryOptions,
  profileQueryOptions,
  queryClient,
  sharedBillQueryOptions,
  useCreateBill,
  useSettleBill,
  useShareBill,
  useUpdateProfile,
} from "../lib/api-client";
import {
  authClient,
  beginAuthSetup,
  endAuthSetup,
  isAuthSetupPending,
  subscribeAuthSetup,
  useAuthSetupPending,
} from "../lib/auth-client";
import { createLocaleFormatter, formatters } from "../lib/formatters";

const STORAGE_KEY = "splitly_currency";
const WEB_SRC_DIR = path.resolve(import.meta.dirname, "..");

function createJsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function createQueryWrapper() {
  return function QueryWrapper({ children }: { children: ReactNode }) {
    return <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>;
  };
}

function createQueryContext<const TKey extends readonly unknown[]>(queryKey: TKey) {
  return {
    queryKey,
    signal: new AbortController().signal,
    meta: undefined,
    client: queryClient,
  };
}

describe("ST-006: Web API Client, Currency Precedence & Intl Formatters", () => {
  const originalApiUrl = import.meta.env.VITE_API_URL;

  beforeEach(() => {
    localStorage.clear();
    endAuthSetup();
  });

  afterEach(() => {
    localStorage.clear();
    endAuthSetup();
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
    queryClient.clear();
    if (originalApiUrl === undefined) {
      Reflect.deleteProperty(import.meta.env, "VITE_API_URL");
    } else {
      import.meta.env.VITE_API_URL = originalApiUrl;
    }
  });

  it("1. normalizes VITE_API_URL in getApiBaseUrl and shares it with authClient and api-client", async () => {
    Reflect.deleteProperty(import.meta.env, "VITE_API_URL");
    expect(getApiBaseUrl()).toBe("");

    vi.stubEnv("VITE_API_URL", "http://localhost:4000");
    expect(getApiBaseUrl()).toBe("http://localhost:4000");

    vi.stubEnv("VITE_API_URL", "http://localhost:4000/");
    expect(getApiBaseUrl()).toBe("http://localhost:4000");

    vi.stubEnv("VITE_API_URL", "http://localhost:4000///");
    expect(getApiBaseUrl()).toBe("http://localhost:4000");

    const authClientSource = fs.readFileSync(path.join(WEB_SRC_DIR, "lib/auth-client.ts"), "utf8");
    const apiClientSource = fs.readFileSync(path.join(WEB_SRC_DIR, "lib/api-client.ts"), "utf8");
    expect(authClientSource).toContain("getApiBaseUrl");
    expect(authClientSource).not.toContain("VITE_API_URL");
    expect(apiClientSource).toContain("getApiBaseUrl");
    expect(apiClientSource).not.toContain("VITE_API_URL");
    expect(authClient).toBeDefined();

    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValue(createJsonResponse({ bills: [] }));
    const opts = billsQueryOptions("user_1");
    expect(typeof opts.queryFn).toBe("function");
    if (typeof opts.queryFn === "function") {
      await opts.queryFn(createQueryContext(opts.queryKey));
    }
    expect(fetchSpy).toHaveBeenCalledWith(
      "http://localhost:4000/api/bills",
      expect.objectContaining({ credentials: "include" }),
    );
  });

  it("2. gates authenticated query factories with skipToken and builds hierarchical encoded keys", async () => {
    expect(billsQueryOptions(undefined).queryFn).toBe(skipToken);
    expect(billsQueryOptions(null).queryFn).toBe(skipToken);
    expect(billsQueryOptions("").queryFn).toBe(skipToken);

    expect(groupsQueryOptions(undefined).queryFn).toBe(skipToken);
    expect(groupsQueryOptions(null, "USD").queryFn).toBe(skipToken);
    expect(groupsQueryOptions("", "EUR").queryFn).toBe(skipToken);

    expect(groupQueryOptions(undefined, "tokyo~1234").queryFn).toBe(skipToken);
    expect(groupQueryOptions(null, "tokyo~1234").queryFn).toBe(skipToken);
    expect(groupQueryOptions("", "tokyo~1234").queryFn).toBe(skipToken);
    expect(groupQueryOptions("user_1", undefined).queryFn).toBe(skipToken);
    expect(groupQueryOptions("user_1", "").queryFn).toBe(skipToken);

    expect(profileQueryOptions(undefined).queryFn).toBe(skipToken);
    expect(profileQueryOptions(null).queryFn).toBe(skipToken);
    expect(profileQueryOptions("").queryFn).toBe(skipToken);

    const billsOpts = billsQueryOptions("user_1");
    const groupsOpts = groupsQueryOptions("user_1", "KRW");
    const groupOpts = groupQueryOptions("user_1", "tokyo trip/26~deadbeef", "JPY");
    const profileOpts = profileQueryOptions("user_1");

    expect(typeof billsOpts.queryFn).toBe("function");
    expect(typeof groupsOpts.queryFn).toBe("function");
    expect(typeof groupOpts.queryFn).toBe("function");
    expect(typeof profileOpts.queryFn).toBe("function");

    expect(billsOpts.queryKey).toEqual(["bills", "user_1"]);
    expect(groupsOpts.queryKey[0]).toBe("groups");
    expect(groupsOpts.queryKey).toContain("user_1");
    expect(groupsOpts.queryKey).toContain("KRW");
    expect(groupOpts.queryKey[0]).toBe("groups");
    expect(groupOpts.queryKey).toContain("user_1");
    expect(groupOpts.queryKey).toContain("tokyo trip/26~deadbeef");
    expect(groupOpts.queryKey).toContain("JPY");
    expect(profileOpts.queryKey).toEqual(["profile", "user_1"]);

    Reflect.deleteProperty(import.meta.env, "VITE_API_URL");
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValue(
      createJsonResponse({
        group: {
          id: "tokyo trip/26~deadbeef",
          name: "Tokyo Trip/26",
          billCount: 0,
          currencies: ["JPY"],
          members: ["You"],
          totalSpendDisplay: 0,
          netBalanceDisplay: 0,
          transfers: [],
        },
        bills: [],
      }),
    );

    if (typeof groupOpts.queryFn === "function") {
      await groupOpts.queryFn(createQueryContext(groupOpts.queryKey));
    }

    expect(fetchSpy).toHaveBeenCalledWith(
      "/api/groups/tokyo%20trip%2F26~deadbeef?currency=JPY",
      expect.objectContaining({ credentials: "include" }),
    );
  });

  it("3. keeps sharedBillQueryOptions session-independent and skips only when token is absent", async () => {
    expect(sharedBillQueryOptions(undefined).queryFn).toBe(skipToken);
    expect(sharedBillQueryOptions("").queryFn).toBe(skipToken);

    const sharedOpts = sharedBillQueryOptions("tok en+1");
    expect(typeof sharedOpts.queryFn).toBe("function");
    expect(sharedOpts.queryKey).toContain("tok en+1");

    Reflect.deleteProperty(import.meta.env, "VITE_API_URL");
    const summaryFixture: PublicBillSummary = {
      id: "bill_pub_1",
      title: "Ichiran Ramen",
      totalAmount: 7200,
      currency: "JPY",
      paidBy: "Asha",
      splitMode: "equal",
      splits: [
        { participant: "Asha", amount: 3600, settled: false },
        { participant: "Ravi", amount: 3600, settled: true },
      ],
      participants: ["Asha", "Ravi"],
      splitAmount: 3600,
      group: "Tokyo '26",
      category: "dining",
      items: [{ id: "item_1", name: "Tonkotsu", amount: 7200, participants: ["Asha", "Ravi"] }],
      createdAt: "2026-12-01T12:00:00.000Z",
    };

    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValue(createJsonResponse(summaryFixture));

    if (typeof sharedOpts.queryFn === "function") {
      const result = await sharedOpts.queryFn(createQueryContext(sharedOpts.queryKey));
      expect(result).toEqual(summaryFixture);
    }

    expect(fetchSpy).toHaveBeenCalledWith(
      "/api/shared/tok%20en%2B1",
      expect.objectContaining({ credentials: "include" }),
    );
  });

  it("4. fetches normalized /api URLs with credentials and returns shared DTO fixtures without reshaping", async () => {
    Reflect.deleteProperty(import.meta.env, "VITE_API_URL");

    const olderBill = {
      id: "bill_2",
      title: "Shinkansen Tickets",
      totalAmount: 28000,
      participants: ["You", "Maya"],
      splitAmount: 14000,
      currency: "JPY",
      paidBy: "Maya",
      splitMode: "equal",
      splits: [
        { participant: "You", amount: 14000, settled: false },
        { participant: "Maya", amount: 14000, settled: true },
      ],
      group: "Tokyo '26",
      shareToken: "share_tok_2",
      category: "transit",
      items: [{ id: "li_1", name: "Nozomi Seat", amount: 28000, participants: ["You", "Maya"] }],
      createdAt: "2026-12-01T08:00:00.000Z",
    } satisfies Bill;

    const newerBill = {
      id: "bill_1",
      title: "Shibuya Dinner",
      totalAmount: 9600,
      participants: ["You", "Maya"],
      splitAmount: 4800,
      currency: "JPY",
      paidBy: "You",
      splitMode: "exact",
      splits: [
        { participant: "You", amount: 4800, settled: true },
        { participant: "Maya", amount: 4800, settled: false },
      ],
      group: "Tokyo '26",
      shareToken: null,
      category: "dining",
      items: [{ id: "li_2", name: "Ramen Set", amount: 9600, participants: ["You", "Maya"] }],
      createdAt: "2026-12-03T19:30:00.000Z",
    } satisfies Bill;

    const groupSummaryFixture = {
      id: "tokyo-26~a1b2c3d4",
      name: "Tokyo '26",
      billCount: 2,
      currencies: ["JPY"],
      members: ["You", "Maya"],
      totalSpendDisplay: 37600,
      netBalanceDisplay: -9200,
      transfers: [{ currency: "JPY", from: "You", to: "Maya", amount: 9200 }],
    } satisfies GroupSummary;

    const groupDetailFixture = {
      group: groupSummaryFixture,
      bills: [olderBill, newerBill],
    } satisfies GroupDetail;

    const profileFixture = {
      userId: "user_1",
      handle: "@asha",
      defaultCurrency: "INR",
      autoSplitTaxTip: true,
      updatedAt: "2026-12-04T10:00:00.000Z",
      name: null,
      email: "asha@example.com",
    } satisfies ProfileResponse;

    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(createJsonResponse({ bills: [olderBill, newerBill] }))
      .mockResolvedValueOnce(createJsonResponse([groupSummaryFixture]))
      .mockResolvedValueOnce(createJsonResponse(groupDetailFixture))
      .mockResolvedValueOnce(createJsonResponse(profileFixture));

    const billsOpts = billsQueryOptions("user_1");
    const groupsOpts = groupsQueryOptions("user_1");
    const groupOpts = groupQueryOptions("user_1", "tokyo-26~a1b2c3d4");
    const profileOpts = profileQueryOptions("user_1");

    const billsRes =
      typeof billsOpts.queryFn === "function"
        ? await billsOpts.queryFn(createQueryContext(billsOpts.queryKey))
        : null;
    const groupsRes =
      typeof groupsOpts.queryFn === "function"
        ? await groupsOpts.queryFn(createQueryContext(groupsOpts.queryKey))
        : null;
    const groupRes =
      typeof groupOpts.queryFn === "function"
        ? await groupOpts.queryFn(createQueryContext(groupOpts.queryKey))
        : null;
    const profileRes =
      typeof profileOpts.queryFn === "function"
        ? await profileOpts.queryFn(createQueryContext(profileOpts.queryKey))
        : null;

    expect(billsRes).toEqual([olderBill, newerBill]);
    expect(groupsRes).toEqual([groupSummaryFixture]);
    expect(groupRes).toEqual(groupDetailFixture);
    expect(profileRes).toEqual(profileFixture);

    expect(fetchSpy).toHaveBeenNthCalledWith(
      1,
      "/api/bills",
      expect.objectContaining({ credentials: "include" }),
    );
    expect(fetchSpy).toHaveBeenNthCalledWith(
      2,
      "/api/groups",
      expect.objectContaining({ credentials: "include" }),
    );
    expect(fetchSpy).toHaveBeenNthCalledWith(
      3,
      "/api/groups/tokyo-26~a1b2c3d4",
      expect.objectContaining({ credentials: "include" }),
    );
    expect(fetchSpy).toHaveBeenNthCalledWith(
      4,
      "/api/profile",
      expect.objectContaining({ credentials: "include" }),
    );

    fetchSpy.mockResolvedValueOnce(createJsonResponse({ error: "Unauthorized" }, 401));
    await expect(
      typeof profileOpts.queryFn === "function"
        ? profileOpts.queryFn(createQueryContext(profileOpts.queryKey))
        : Promise.resolve(),
    ).rejects.toThrow("Unauthorized");

    fetchSpy.mockResolvedValueOnce(
      new Response("Bad Gateway", { status: 502, statusText: "Bad Gateway" }),
    );
    await expect(
      typeof billsOpts.queryFn === "function"
        ? billsOpts.queryFn(createQueryContext(billsOpts.queryKey))
        : Promise.resolve(),
    ).rejects.toThrow(/502/);
  });

  it("5. exports sole production queryClient and invalidates bills, groups, and profile on mutations", async () => {
    const secondImport = await import("../lib/api-client");
    expect(secondImport.queryClient).toBe(queryClient);
    expect(queryClient).toBeInstanceOf(QueryClient);

    const sourceFiles = fs
      .readdirSync(WEB_SRC_DIR, { recursive: true, encoding: "utf8" })
      .filter(
        (rel) =>
          (rel.endsWith(".ts") || rel.endsWith(".tsx")) &&
          !rel.includes(`test${path.sep}`) &&
          !rel.includes(`__tests__${path.sep}`),
      );

    const newClientFiles = sourceFiles.filter((rel) => {
      const content = fs.readFileSync(path.join(WEB_SRC_DIR, rel), "utf8");
      return /new\s+QueryClient\s*\(/.test(content);
    });
    expect(newClientFiles).toEqual([path.join("lib", "api-client.ts")]);

    const invalidateSpy = vi.spyOn(queryClient, "invalidateQueries");
    const createdBill: Bill = {
      id: "bill_created",
      title: "Team Lunch",
      totalAmount: 4200,
      participants: ["You", "Ravi"],
      splitAmount: 2100,
      currency: "INR",
      paidBy: "You",
      splitMode: "equal",
      splits: [
        { participant: "You", amount: 2100, settled: true },
        { participant: "Ravi", amount: 2100, settled: false },
      ],
      group: "Office",
      category: "dining",
      createdAt: "2026-12-05T10:00:00.000Z",
    };

    const settledBill: Bill = {
      ...createdBill,
      splits: [
        { participant: "You", amount: 2100, settled: true },
        { participant: "Ravi", amount: 2100, settled: true },
      ],
    };

    const sharedBill: Bill = {
      ...settledBill,
      shareToken: "share_token_1234567890",
    };

    const updatedProfile: ProfileResponse = {
      userId: "user_1",
      handle: "@ravi",
      defaultCurrency: "KRW",
      autoSplitTaxTip: false,
      updatedAt: "2026-12-05T11:00:00.000Z",
      name: "Ravi",
      email: null,
    };

    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(createJsonResponse(createdBill, 201))
      .mockResolvedValueOnce(createJsonResponse(settledBill, 200))
      .mockResolvedValueOnce(createJsonResponse(sharedBill, 200))
      .mockResolvedValueOnce(createJsonResponse(updatedProfile, 200));

    const wrapper = createQueryWrapper();
    const { result } = renderHook(
      () => ({
        createBill: useCreateBill(),
        settleBill: useSettleBill(),
        shareBill: useShareBill(),
        updateProfile: useUpdateProfile(),
      }),
      { wrapper },
    );

    const createPayload: CreateBillInput = {
      title: "Team Lunch",
      totalAmount: 4200,
      currency: "INR",
      participants: ["You", "Ravi"],
      paidBy: "You",
      splitMode: "equal",
      group: "Office",
      category: "dining",
    };

    await act(async () => {
      await result.current.createBill.mutateAsync(createPayload);
    });

    const settlePayload: SettleBillInput = { participant: "Ravi", settled: true };
    await act(async () => {
      await result.current.settleBill.mutateAsync({
        billId: "bill_created",
        ...settlePayload,
      });
    });

    const sharePayload: ShareBillInput = { enabled: true };
    await act(async () => {
      await result.current.shareBill.mutateAsync({
        billId: "bill_created",
        ...sharePayload,
      });
    });

    const profilePayload: UpdateProfileInput = {
      handle: "@ravi",
      defaultCurrency: "KRW",
      autoSplitTaxTip: false,
    };
    await act(async () => {
      await result.current.updateProfile.mutateAsync(profilePayload);
    });

    expect(fetchSpy).toHaveBeenNthCalledWith(
      1,
      "/api/bills",
      expect.objectContaining({
        method: "POST",
        credentials: "include",
        headers: expect.objectContaining({ "Content-Type": "application/json" }),
        body: JSON.stringify(createPayload),
      }),
    );
    expect(fetchSpy).toHaveBeenNthCalledWith(
      2,
      "/api/bills/bill_created/settle",
      expect.objectContaining({
        method: "PATCH",
        credentials: "include",
        headers: expect.objectContaining({ "Content-Type": "application/json" }),
        body: JSON.stringify(settlePayload),
      }),
    );
    expect(fetchSpy).toHaveBeenNthCalledWith(
      3,
      "/api/bills/bill_created/share",
      expect.objectContaining({
        method: "POST",
        credentials: "include",
        headers: expect.objectContaining({ "Content-Type": "application/json" }),
        body: JSON.stringify(sharePayload),
      }),
    );
    expect(fetchSpy).toHaveBeenNthCalledWith(
      4,
      "/api/profile",
      expect.objectContaining({
        method: "PATCH",
        credentials: "include",
        headers: expect.objectContaining({ "Content-Type": "application/json" }),
        body: JSON.stringify(profilePayload),
      }),
    );

    await waitFor(() => {
      expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ["bills"] });
      expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ["groups"] });
      expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ["profile"] });
    });
  });

  it("6. preserves default USD, all 8 supported currencies including KRW, override format, and cross-tab sync", () => {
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

    const hookA = renderHook(() => useCurrency());
    const hookB = renderHook(() => useCurrency());

    expect(hookA.result.current.currency).toBe(DEFAULT_CURRENCY);
    expect(hookA.result.current.symbol).toBe("$");
    expect(hookA.result.current.supportedCurrencies).toHaveLength(8);
    expect(hookA.result.current.format(100)).toContain("100");
    expect(hookA.result.current.format(1500, "JPY")).toBe(formatCurrency(1500, "JPY"));

    act(() => {
      hookA.result.current.setCurrency("krw");
    });

    expect(hookA.result.current.currency).toBe("KRW");
    expect(hookA.result.current.symbol).toBe("₩");
    expect(hookB.result.current.currency).toBe("KRW");
    expect(hookA.result.current.format(12480)).toBe(formatCurrency(12480, "KRW"));

    act(() => {
      localStorage.setItem(STORAGE_KEY, "GBP");
      window.dispatchEvent(new StorageEvent("storage", { key: STORAGE_KEY, newValue: "GBP" }));
    });

    expect(hookA.result.current.currency).toBe("GBP");
    expect(hookA.result.current.symbol).toBe("£");
  });

  it("7. converts and formats amounts deterministically including zero-decimal JPY/KRW and non-finite inputs", () => {
    const { result } = renderHook(() => useCurrency());

    act(() => {
      result.current.setCurrency("KRW");
    });
    expect(result.current.convert(10, "USD")).toBe(convertCurrency(10, "USD", "KRW"));
    expect(result.current.convertAndFormat(10, "USD")).toBe(
      formatCurrency(convertCurrency(10, "USD", "KRW"), "KRW"),
    );
    expect(result.current.convertAndFormat(10, "USD")).not.toContain(".");
    expect(result.current.convert(Number.NaN, "USD")).toBe(0);
    expect(result.current.convertAndFormat(Number.POSITIVE_INFINITY, "USD")).toBe(
      formatCurrency(0, "KRW"),
    );

    act(() => {
      result.current.setCurrency("JPY");
    });
    expect(result.current.convert(10, "USD")).toBe(convertCurrency(10, "USD", "JPY"));
    expect(result.current.convertAndFormat(10, "USD")).not.toContain(".");

    act(() => {
      result.current.setCurrency("EUR");
    });
    expect(result.current.convert(100, "USD")).toBe(convertCurrency(100, "USD", "EUR"));
    expect(result.current.convertAndFormat(100, "USD")).toBe(
      formatCurrency(convertCurrency(100, "USD", "EUR"), "EUR"),
    );
  });

  it("8. enforces splitly_currency precedence over profile default hydration", () => {
    const emptyHook = renderHook(() => useCurrency());
    expect(emptyHook.result.current.hasExplicitSelection).toBe(false);

    act(() => {
      emptyHook.result.current.hydrateDefaultCurrency("INVALID");
    });
    expect(emptyHook.result.current.currency).toBe(DEFAULT_CURRENCY);
    expect(localStorage.getItem(STORAGE_KEY)).toBeNull();
    expect(emptyHook.result.current.hasExplicitSelection).toBe(false);

    act(() => {
      emptyHook.result.current.hydrateDefaultCurrency("eur");
    });
    expect(emptyHook.result.current.currency).toBe("EUR");
    expect(localStorage.getItem(STORAGE_KEY)).toBe("EUR");

    localStorage.setItem(STORAGE_KEY, "JPY");
    const preselectedHook = renderHook(() => useCurrency());
    expect(preselectedHook.result.current.hasExplicitSelection).toBe(true);
    act(() => {
      preselectedHook.result.current.hydrateDefaultCurrency("GBP");
    });
    expect(preselectedHook.result.current.currency).toBe("JPY");
    expect(localStorage.getItem(STORAGE_KEY)).toBe("JPY");

    localStorage.clear();
    const newlySelectedHook = renderHook(() => useCurrency());
    expect(newlySelectedHook.result.current.hasExplicitSelection).toBe(false);
    act(() => {
      newlySelectedHook.result.current.setCurrency("KRW");
      newlySelectedHook.result.current.hydrateDefaultCurrency("EUR");
    });
    expect(newlySelectedHook.result.current.hasExplicitSelection).toBe(true);
    expect(newlySelectedHook.result.current.currency).toBe("KRW");
    expect(localStorage.getItem(STORAGE_KEY)).toBe("KRW");
  });

  it("9. formats native Intl outputs and handles ES2022 DurationFormat present/absent fallback", () => {
    const formatter = createLocaleFormatter("en-IN");

    expect(formatter.formatCurrency(12480, "INR")).toBe(formatCurrency(12480, "INR", "en-IN"));
    expect(formatter.formatCurrency(1500, "JPY")).toBe(formatCurrency(1500, "JPY", "en-IN"));
    expect(formatter.formatCurrency(1500, "KRW")).toBe(formatCurrency(1500, "KRW", "en-IN"));
    expect(formatter.formatCompact(12500)).toBe(
      new Intl.NumberFormat("en-IN", { notation: "compact", maximumFractionDigits: 1 }).format(
        12500,
      ),
    );
    expect(formatter.formatDate("2026-12-05T12:00:00.000Z")).toBe(
      new Intl.DateTimeFormat("en-IN", { dateStyle: "medium" }).format(
        new Date("2026-12-05T12:00:00.000Z"),
      ),
    );
    expect(formatter.formatDateRange("2026-12-01T00:00:00.000Z", "2026-12-05T00:00:00.000Z")).toBe(
      new Intl.DateTimeFormat("en-IN", { dateStyle: "medium" }).formatRange(
        new Date("2026-12-01T00:00:00.000Z"),
        new Date("2026-12-05T00:00:00.000Z"),
      ),
    );
    expect(formatter.formatList(["Asha", "Ravi", "Maya"])).toBe(
      new Intl.ListFormat("en-IN", { style: "long", type: "conjunction" }).format([
        "Asha",
        "Ravi",
        "Maya",
      ]),
    );
    expect(formatter.formatRelativeTime(-1, "day")).toBe(
      new Intl.RelativeTimeFormat("en-IN", { numeric: "auto" }).format(-1, "day"),
    );
    expect(formatters.formatCompact(2500)).toBe(formatter.formatCompact(2500));

    const originalDescriptor = Object.getOwnPropertyDescriptor(Intl, "DurationFormat");
    try {
      const mockFormat = vi.fn().mockReturnValue("1 hr, 30 min");
      const MockDurationFormat = vi.fn().mockImplementation(function MockDurationCtor() {
        return { format: mockFormat };
      });
      Object.defineProperty(Intl, "DurationFormat", {
        configurable: true,
        writable: true,
        value: MockDurationFormat,
      });

      expect(formatter.formatDuration({ hours: 1, minutes: 30 })).toBe("1 hr, 30 min");
      expect(MockDurationFormat).toHaveBeenCalledWith("en-IN", { style: "short" });
      expect(mockFormat).toHaveBeenCalledWith({ hours: 1, minutes: 30 });

      Object.defineProperty(Intl, "DurationFormat", {
        configurable: true,
        writable: true,
        value: undefined,
      });

      expect(formatter.formatDuration({ hours: 1, minutes: 30, seconds: 15 })).toBe("1h 30m 15s");
      expect(formatter.formatDuration({ days: 1, hours: 2 })).toBe("26h");
      expect(formatter.formatDuration({ hours: 0, minutes: 0, seconds: 0 })).toBe("0s");
      expect(formatter.formatDuration({})).toBe("0s");
      expect(formatter.formatDuration({ hours: -3, seconds: Number.NaN })).toBe("0s");
    } finally {
      if (originalDescriptor) {
        Object.defineProperty(Intl, "DurationFormat", originalDescriptor);
      } else {
        Reflect.deleteProperty(Intl, "DurationFormat");
      }
    }
  });

  it("10. runs useCurrency directly without QueryClientProvider", () => {
    const { result } = renderHook(() => useCurrency());
    expect(result.current.currency).toBe(DEFAULT_CURRENCY);
    expect(result.current.symbol).toBe("$");
  });

  it("11. narrows useCurrency().currency to SupportedCurrencyCode for direct query option calls without casts", () => {
    const { result } = renderHook(() => useCurrency());
    const currency: SupportedCurrencyCode = result.current.currency;

    const initialGroups = groupsQueryOptions("user_1", currency);
    const initialGroup = groupQueryOptions("user_1", "grp_1", currency);
    expect(initialGroups.queryKey).toContain("USD");
    expect(initialGroup.queryKey).toContain("USD");
    expect(typeof initialGroups.queryFn).toBe("function");
    expect(typeof initialGroup.queryFn).toBe("function");

    act(() => {
      result.current.setCurrency("KRW");
    });

    const krwCurrency: SupportedCurrencyCode = result.current.currency;
    const updatedGroups = groupsQueryOptions("user_1", krwCurrency);
    const updatedGroup = groupQueryOptions("user_1", "grp_1", krwCurrency);
    expect(updatedGroups.queryKey).toContain("KRW");
    expect(updatedGroup.queryKey).toContain("KRW");
  });

  it("12. coordinates auth setup state idempotently across subscribers and useAuthSetupPending", () => {
    const listener = vi.fn();
    const unsubscribe = subscribeAuthSetup(listener);
    const { result } = renderHook(() => useAuthSetupPending());

    expect(isAuthSetupPending()).toBe(false);
    expect(result.current).toBe(false);

    act(() => {
      beginAuthSetup();
    });
    expect(isAuthSetupPending()).toBe(true);
    expect(result.current).toBe(true);
    expect(listener).toHaveBeenCalledTimes(1);

    act(() => {
      beginAuthSetup();
    });
    expect(isAuthSetupPending()).toBe(true);
    expect(result.current).toBe(true);
    expect(listener).toHaveBeenCalledTimes(1);

    act(() => {
      endAuthSetup();
    });
    expect(isAuthSetupPending()).toBe(false);
    expect(result.current).toBe(false);
    expect(listener).toHaveBeenCalledTimes(2);

    act(() => {
      endAuthSetup();
      endAuthSetup();
    });
    expect(isAuthSetupPending()).toBe(false);
    expect(result.current).toBe(false);
    expect(listener).toHaveBeenCalledTimes(2);

    act(() => {
      beginAuthSetup();
    });
    expect(isAuthSetupPending()).toBe(true);
    expect(result.current).toBe(true);
    expect(listener).toHaveBeenCalledTimes(3);

    unsubscribe();
    act(() => {
      endAuthSetup();
    });
    expect(isAuthSetupPending()).toBe(false);
    expect(result.current).toBe(false);
    expect(listener).toHaveBeenCalledTimes(3);
  });
});
