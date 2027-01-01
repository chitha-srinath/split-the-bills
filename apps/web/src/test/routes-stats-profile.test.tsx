// @vitest-environment jsdom
import fs from "node:fs";
import path from "node:path";
import type { ReactNode } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi, onTestFinished } from "vitest";
import {
  computeSpendAnalytics,
  formatCurrency,
  resolveSelfAliases,
  SUPPORTED_CURRENCIES,
  type Bill,
  type ProfileResponse,
  type PublicBillSummary,
  type UpdateProfileInput,
  buildCategoryTotals,
  profileInitials,
  categoryPeriodLabel,
  analyticsRangeLabel,
} from "@bill-splitter/core";

const {
  mockUseSession,
  mockSignOut,
  mockSendVerificationEmail,
  mockNavigate,
  mockUseParams,
  mockUseSearch,
  registeredRoutePaths,
} = vi.hoisted(() => {
  const registeredRoutePaths: string[] = [];
  return {
    mockUseSession: vi.fn(),
    mockSignOut: vi.fn().mockResolvedValue({}),
    mockSendVerificationEmail: vi.fn().mockResolvedValue({ data: { status: true }, error: null }),
    mockNavigate: vi.fn(),
    mockUseParams: vi.fn<() => Record<string, string | undefined>>(() => ({})),
    mockUseSearch: vi.fn<() => { error?: string }>(() => ({})),
    registeredRoutePaths,
  };
});

vi.mock("../lib/auth-client", () => ({
  authClient: {
    useSession: () => mockUseSession(),
    signOut: () => mockSignOut(),
    listSessions: async () => ({ data: [], error: null }),
    sendVerificationEmail: (input: unknown) => mockSendVerificationEmail(input),
  },
  useAuthSetupPending: () => false,
}));

vi.mock("@tanstack/react-router", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@tanstack/react-router")>();
  return {
    ...actual,
    createFileRoute: (routePath: string) => {
      registeredRoutePaths.push(routePath);
      return <TConfig,>(routeConfig: TConfig) => ({ ...routeConfig, useSearch: mockUseSearch });
    },
    useParams: () => mockUseParams(),
    useNavigate: () => mockNavigate,
    Link: ({
      children,
      to,
      ...props
    }: React.AnchorHTMLAttributes<HTMLAnchorElement> & {
      to?: string;
      children?: ReactNode;
    }) => (
      <a href={to ?? "#"} {...props}>
        {children}
      </a>
    ),
  };
});

import { showToast, useToastStore } from "../lib/toast";
import { ProfilePage } from "../routes/profile";
import { SharedBillPage } from "../routes/shared.$token";
import { StatsPage } from "../routes/stats";
import { useThemeStore } from "../stores/theme-store";
import { toFetchCall } from "./fetch-call";

const FIXED_NOW = new Date("2026-12-05T12:00:00.000Z");
const CURRENCY_STORAGE_KEY = "splitly_currency";
const DEFAULT_CURRENCY_KEY = "splitly_default_currency";
const THEME_STORAGE_KEY = "splitly-theme";
const LEGACY_THEME_KEY = "bill-splitter-theme";

const MOCK_PROFILE = {
  userId: "user-1",
  handle: "@maya",
  defaultCurrency: "EUR",
  emailNotifications: true,
  avatar: null,
  updatedAt: "2026-12-01T10:00:00.000Z",
  name: "Maya Chen",
  email: "maya@example.com",
} satisfies ProfileResponse;

const NULLABLE_IDENTITY_PROFILE = {
  ...MOCK_PROFILE,
  name: null,
  email: null,
  handle: "@maya",
} satisfies ProfileResponse;

const MOCK_BILLS: Bill[] = [
  {
    id: "bill-1",
    title: "Sushi Dinner",
    totalAmount: 100,
    currency: "USD",
    paidBy: "You",
    participants: ["You", "Alex"],
    splitMode: "equal",
    splits: [
      { participant: "You", amount: 50, settled: true },
      { participant: "Alex", amount: 50, settled: false },
    ],
    category: "dining",
    createdAt: "2026-12-02T10:00:00.000Z",
  },
  {
    id: "bill-2",
    title: "Eurostar Train",
    totalAmount: 92,
    currency: "EUR",
    paidBy: "Alex",
    participants: ["Alex", "@maya"],
    splitMode: "equal",
    splits: [
      { participant: "Alex", amount: 46, settled: false },
      { participant: "@maya", amount: 46, settled: false },
    ],
    category: "transit",
    createdAt: "2026-12-03T10:00:00.000Z",
  },
  {
    id: "bill-3",
    title: "Cabin Stay",
    totalAmount: 200,
    currency: "USD",
    paidBy: "Maya Chen",
    participants: ["Maya Chen", "Sam"],
    splitMode: "equal",
    splits: [
      { participant: "Maya Chen", amount: 100, settled: true },
      { participant: "Sam", amount: 100, settled: false },
    ],
    category: "stays",
    createdAt: "2026-12-04T10:00:00.000Z",
  },
  {
    id: "bill-4",
    title: "Tokyo Ramen",
    totalAmount: 15000,
    currency: "JPY",
    paidBy: "Alex",
    participants: ["Alex", "You"],
    splitMode: "equal",
    splits: [
      { participant: "Alex", amount: 7500, settled: false },
      { participant: "You", amount: 7500, settled: false },
    ],
    category: "meal",
    createdAt: "2026-10-15T10:00:00.000Z",
  },
  {
    id: "bill-5",
    title: "London Museum",
    totalAmount: 79,
    currency: "GBP",
    paidBy: "Sam",
    participants: ["Sam", "You"],
    splitMode: "equal",
    splits: [
      { participant: "Sam", amount: 39.5, settled: true },
      { participant: "You", amount: 39.5, settled: false },
    ],
    category: "other",
    createdAt: "2026-07-01T10:00:00.000Z",
  },
];

const MOCK_PUBLIC_BILL = {
  id: "bill-pub-1",
  title: "Kyoto Ryokan",
  totalAmount: 24000,
  currency: "JPY",
  paidBy: "Kenji",
  splitMode: "equal",
  splits: [
    { participant: "Kenji", amount: 12000, settled: false },
    { participant: "Maya", amount: 12000, settled: false },
  ],
  participants: ["Kenji", "Maya"],
  group: "Japan Autumn",
  createdAt: "2026-12-01T00:00:00.000Z",
} satisfies PublicBillSummary;

function createJsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function createTestQueryClient(): QueryClient {
  return new QueryClient({
    defaultOptions: {
      queries: {
        retry: false,
      },
    },
  });
}

function renderWithQueryClient(ui: ReactNode, client = createTestQueryClient()) {
  const result = render(<QueryClientProvider client={client}>{ui}</QueryClientProvider>);
  return {
    ...result,
    client,
  };
}

function createDeferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function source(name: string): string {
  return fs.readFileSync(path.resolve(import.meta.dirname, `../routes/${name}`), "utf8");
}

describe("ST-012 Stitch analytics, profile, and public-share routes", () => {
  beforeEach(() => {
    localStorage.clear();
    useThemeStore.setState({ theme: "light" });
    mockSignOut.mockReset().mockResolvedValue({});
    mockNavigate.mockReset();
    mockUseParams.mockReset().mockReturnValue({});
    mockUseSession.mockReset().mockReturnValue({
      data: {
        session: { token: "token-1" },
        user: {
          id: "user-1",
          name: "Maya Chen",
          email: "maya@example.com",
        },
      },
      isPending: false,
    });
  });

  afterEach(() => {
    vi.useRealTimers();
    cleanup();
    vi.restoreAllMocks();
    localStorage.clear();
  });

  it("1. renders default month analytics matching computeSpendAnalytics with cross-currency bills", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(FIXED_NOW);

    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const { url } = await toFetchCall(input);
      if (url.endsWith("/api/bills?include=shared")) {
        return createJsonResponse({ bills: MOCK_BILLS });
      }
      if (url.includes("/api/profile")) {
        return createJsonResponse(MOCK_PROFILE);
      }
      return createJsonResponse({ error: "Unexpected route" }, 404);
    });

    const aliases = resolveSelfAliases({
      userName: "Maya Chen",
      handle: MOCK_PROFILE.handle,
    });
    const expected = computeSpendAnalytics(MOCK_BILLS, "month", aliases, "USD", FIXED_NOW);

    renderWithQueryClient(<StatsPage />);

    await waitFor(() => {
      const summarySection = screen.getByLabelText("Spend summary");
      expect(
        within(summarySection).getByText(formatCurrency(expected.yourShare, "USD")),
      ).toBeInTheDocument();
    });

    const monthBtn = screen.getByRole("button", { name: "This month" });
    const quarterBtn = screen.getByRole("button", { name: "3 months" });
    const yearBtn = screen.getByRole("button", { name: analyticsRangeLabel("year") });
    expect(monthBtn).toHaveAttribute("aria-pressed", "true");
    expect(quarterBtn).toHaveAttribute("aria-pressed", "false");
    expect(yearBtn).toHaveAttribute("aria-pressed", "false");

    const summarySection = screen.getByLabelText("Spend summary");
    expect(within(summarySection).getByText("Total split")).toBeInTheDocument();
    expect(
      within(summarySection).getByText(formatCurrency(expected.totalSplit, "USD")),
    ).toBeInTheDocument();
    expect(within(summarySection).getByText("Your share")).toBeInTheDocument();
    expect(
      within(summarySection).getByText(formatCurrency(expected.yourShare, "USD")),
    ).toBeInTheDocument();
    expect(within(summarySection).getByText(String(expected.billCount))).toBeInTheDocument();
    expect(within(summarySection).getByText(String(expected.groupCount))).toBeInTheDocument();
    expect(screen.getAllByText(/Dining & Boba:/i).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/Transit & Rail:/i).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/Stays, bills & other:/i).length).toBeGreaterThan(0);
    expect(screen.getByText("Alex").parentElement).toHaveTextContent(/2 bills/);
  });

  it("1b. counts a bill you added to someone else's group under your name there", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(FIXED_NOW);
    const shared: Bill = {
      ...MOCK_BILLS[0]!,
      id: "bill-shared",
      paidBy: "Mayu",
      participants: ["Mayu", "Sam"],
      splits: [
        { participant: "Mayu", amount: 30, settled: false },
        { participant: "Sam", amount: 70, settled: false },
      ],
      group: "Trip",
      createdBy: "user-1",
      groupOwnerId: "sam",
    };
    const left: Bill = { ...shared, id: "bill-left", group: "Old group" };
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const { url } = await toFetchCall(input);
      if (url.includes("/api/bills"))
        return createJsonResponse({ bills: [MOCK_BILLS[0], shared, left] });
      if (url.includes("/api/groups"))
        return createJsonResponse([
          {
            id: "s-1",
            name: "Trip",
            role: "member",
            ownerId: "sam",
            selfName: "Mayu",
            members: ["Sam", "Mayu"],
          },
        ]);
      return createJsonResponse({ ...MOCK_PROFILE, defaultCurrency: "USD" });
    });

    renderWithQueryClient(<StatsPage />);

    const summary = await screen.findByLabelText("Spend summary");
    expect(within(summary).getByText("$200.00")).toBeInTheDocument();
    expect(within(summary).getByText("$80.00")).toBeInTheDocument();
  });

  it("1c. shows the top partner's photo, but not when two people share the name", async () => {
    const trip = { ...MOCK_BILLS[0]!, id: "trip", group: "Trip" };
    const home = { ...trip, id: "home", group: "Home" };
    let bills = [trip];
    let groupLoads = 0;
    const group = (name: string, photo: string) => ({
      id: name,
      name,
      role: "owner",
      members: ["You", "Alex"],
      memberPhotos: [null, photo],
    });
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const { url } = await toFetchCall(input);
      if (url.includes("/api/bills")) return createJsonResponse({ bills });
      if (url.includes("/api/groups")) {
        groupLoads += 1;
        return createJsonResponse([
          group("Trip", "https://photos.test/alex-a"),
          group("Home", "https://photos.test/alex-b"),
        ]);
      }
      return createJsonResponse({ ...MOCK_PROFILE, defaultCurrency: "USD" });
    });
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(FIXED_NOW);
    const partnerImage = () =>
      screen.getByText("Top split partner").closest("section")!.querySelector("img");

    const first = renderWithQueryClient(<StatsPage />);
    await screen.findByText("Top split partner");
    await waitFor(() =>
      expect(partnerImage()).toHaveAttribute("src", "https://photos.test/alex-a"),
    );
    first.unmount();

    bills = [trip, home];
    renderWithQueryClient(<StatsPage />);
    await screen.findByText(/2 bills/);
    // Give the photos time to arrive, or this would pass before they load.
    await waitFor(() => expect(groupLoads).toBe(2));
    await act(() => new Promise((resolve) => setTimeout(resolve, 50)));
    expect(partnerImage()).toBeNull();
  });

  it("2. switches between This month, 3 months, the year, and All time and updates active pills and totals", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(FIXED_NOW);

    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const { url } = await toFetchCall(input);
      if (url.endsWith("/api/bills?include=shared")) {
        return createJsonResponse({
          bills: [
            ...MOCK_BILLS,
            { ...MOCK_BILLS[0], id: "last-year", createdAt: "2025-06-01T10:00:00.000Z" },
          ],
        });
      }
      if (url.includes("/api/profile")) {
        return createJsonResponse(MOCK_PROFILE);
      }
      return createJsonResponse({ error: "Unexpected route" }, 404);
    });

    const aliases = resolveSelfAliases({
      userName: "Maya Chen",
      handle: MOCK_PROFILE.handle,
    });
    const monthExpected = computeSpendAnalytics(MOCK_BILLS, "month", aliases, "USD", FIXED_NOW);
    const quarterExpected = computeSpendAnalytics(MOCK_BILLS, "quarter", aliases, "USD", FIXED_NOW);
    const yearExpected = computeSpendAnalytics(MOCK_BILLS, "year", aliases, "USD", FIXED_NOW);

    renderWithQueryClient(<StatsPage />);

    await waitFor(() => {
      const summarySection = screen.getByLabelText("Spend summary");
      expect(
        within(summarySection).getByText(formatCurrency(monthExpected.yourShare, "USD")),
      ).toBeInTheDocument();
    });

    const monthBtn = screen.getByRole("button", { name: "This month" });
    const quarterBtn = screen.getByRole("button", { name: "3 months" });
    const yearBtn = screen.getByRole("button", { name: String(FIXED_NOW.getFullYear()) });
    const summarySection = screen.getByLabelText("Spend summary");

    fireEvent.click(quarterBtn);
    expect(quarterBtn).toHaveAttribute("aria-pressed", "true");
    expect(monthBtn).toHaveAttribute("aria-pressed", "false");
    expect(
      within(summarySection).getByText(formatCurrency(quarterExpected.totalSplit, "USD")),
    ).toBeInTheDocument();
    expect(
      within(summarySection).getByText(formatCurrency(quarterExpected.yourShare, "USD")),
    ).toBeInTheDocument();
    expect(screen.getByText("Alex").parentElement).toHaveTextContent(/3 bills/);

    fireEvent.click(yearBtn);
    expect(yearBtn).toHaveAttribute("aria-pressed", "true");
    expect(quarterBtn).toHaveAttribute("aria-pressed", "false");
    expect(
      within(summarySection).getByText(formatCurrency(yearExpected.totalSplit, "USD")),
    ).toBeInTheDocument();
    expect(
      within(summarySection).getByText(formatCurrency(yearExpected.yourShare, "USD")),
    ).toBeInTheDocument();
    expect(within(summarySection).getByText(String(yearExpected.billCount))).toBeInTheDocument();
    expect(within(summarySection).getByText(String(yearExpected.groupCount))).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "All time" }));
    expect(within(summarySection).getByText(String(MOCK_BILLS.length + 1))).toBeInTheDocument();

    fireEvent.click(monthBtn);
    expect(monthBtn).toHaveAttribute("aria-pressed", "true");
    expect(
      within(summarySection).getByText(formatCurrency(monthExpected.totalSplit, "USD")),
    ).toBeInTheDocument();
  });

  it("2b. calls totals approximate only when the chosen timeframe has another currency", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(FIXED_NOW);
    // Dollars this month, pounds in July.
    const bills = [MOCK_BILLS[0], MOCK_BILLS[4]];
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const { url } = await toFetchCall(input);
      return createJsonResponse(url.includes("/api/bills") ? { bills } : MOCK_PROFILE);
    });
    renderWithQueryClient(<StatsPage />);

    await screen.findByLabelText("Spend summary");
    expect(screen.queryByText(/Totals are approx/)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: String(FIXED_NOW.getFullYear()) }));
    expect(screen.getByText(/Totals are approx/)).toBeInTheDocument();
  });

  it("3. displays USD with 2 decimals and JPY/KRW with 0 decimals when switching display currency", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(FIXED_NOW);

    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const { url } = await toFetchCall(input);
      if (url.endsWith("/api/bills?include=shared")) {
        return createJsonResponse({ bills: MOCK_BILLS });
      }
      if (url.includes("/api/profile")) {
        return createJsonResponse(MOCK_PROFILE);
      }
      return createJsonResponse({ error: "Unexpected route" }, 404);
    });

    const aliases = resolveSelfAliases({
      userName: "Maya Chen",
      handle: MOCK_PROFILE.handle,
    });
    const usdExpected = computeSpendAnalytics(MOCK_BILLS, "month", aliases, "USD", FIXED_NOW);
    const jpyExpected = computeSpendAnalytics(MOCK_BILLS, "month", aliases, "JPY", FIXED_NOW);
    const krwExpected = computeSpendAnalytics(MOCK_BILLS, "month", aliases, "KRW", FIXED_NOW);

    renderWithQueryClient(<StatsPage />);

    await waitFor(() => {
      const summarySection = screen.getByLabelText("Spend summary");
      expect(
        within(summarySection).getByText(formatCurrency(usdExpected.yourShare, "USD")),
      ).toBeInTheDocument();
    });

    const summarySection = screen.getByLabelText("Spend summary");
    const usdTotal = formatCurrency(usdExpected.totalSplit, "USD");
    expect(usdTotal).toMatch(/\.\d{2}$/);
    expect(within(summarySection).getByText(usdTotal)).toBeInTheDocument();

    const currencySelect = screen.getByLabelText(/display currency/i);

    fireEvent.change(currencySelect, { target: { value: "JPY" } });
    const jpyTotal = formatCurrency(jpyExpected.totalSplit, "JPY");
    const jpyShare = formatCurrency(jpyExpected.yourShare, "JPY");
    expect(jpyTotal).not.toContain(".");
    expect(jpyShare).not.toContain(".");
    expect(within(summarySection).getByText(jpyTotal)).toBeInTheDocument();
    expect(within(summarySection).getByText(jpyShare)).toBeInTheDocument();

    fireEvent.change(currencySelect, { target: { value: "KRW" } });
    const krwTotal = formatCurrency(krwExpected.totalSplit, "KRW");
    const krwShare = formatCurrency(krwExpected.yourShare, "KRW");
    expect(krwTotal).not.toContain(".");
    expect(krwShare).not.toContain(".");
    expect(within(summarySection).getByText(krwTotal)).toBeInTheDocument();
    expect(within(summarySection).getByText(krwShare)).toBeInTheDocument();
  });

  it("4. renders accessible loading, fetch-error, empty-bills, and unauthenticated states on /stats", async () => {
    const billsDeferred = createDeferred<Response>();
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const { url } = await toFetchCall(input);
      if (url.includes("/api/profile")) {
        return createJsonResponse(MOCK_PROFILE);
      }
      return billsDeferred.promise;
    });

    const firstRender = renderWithQueryClient(<StatsPage />);
    expect(screen.getByLabelText(/loading spend analytics/i)).toHaveAttribute("aria-busy", "true");
    firstRender.unmount();

    fetchSpy.mockImplementation(async (input) => {
      const { url } = await toFetchCall(input);
      if (url.includes("/api/profile")) {
        return createJsonResponse(MOCK_PROFILE);
      }
      return createJsonResponse({ error: "Server exploded" }, 500);
    });
    const errorRender = renderWithQueryClient(<StatsPage />);
    await waitFor(() => {
      expect(screen.getByRole("alert")).toHaveTextContent(/couldn’t load|could not load/i);
    });
    errorRender.unmount();

    fetchSpy.mockImplementation(async (input) => {
      const { url } = await toFetchCall(input);
      if (url.includes("/api/profile")) {
        return createJsonResponse(MOCK_PROFILE);
      }
      return createJsonResponse({ bills: [] });
    });
    const emptyRender = renderWithQueryClient(<StatsPage />);
    await waitFor(() => {
      expect(screen.getByText(/no bills yet/i)).toBeInTheDocument();
    });
    emptyRender.unmount();

    mockUseSession.mockReturnValue({ data: null, isPending: false });
    renderWithQueryClient(<StatsPage />);
    expect(screen.getByText(/sign in/i)).toBeInTheDocument();
  });

  it("4b. retries a failed load, and keeps loaded numbers when a refresh fails", async () => {
    const user = userEvent.setup();
    let failing = true;
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const { url } = await toFetchCall(input);
      if (!url.includes("/api/bills")) return createJsonResponse(MOCK_PROFILE);
      return failing
        ? createJsonResponse({ error: "Server exploded" }, 500)
        : createJsonResponse({ bills: MOCK_BILLS });
    });
    const client = createTestQueryClient();
    renderWithQueryClient(<StatsPage />, client);
    await screen.findByRole("alert");
    failing = false;
    await user.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByLabelText("Spend summary")).toBeInTheDocument();

    failing = true;
    await client.refetchQueries({ queryKey: ["bills"] });
    expect(screen.getByLabelText("Spend summary")).toBeInTheDocument();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("5. loads ProfileResponse identity and enforces splitly_currency precedence rules", async () => {
    mockUseSession.mockReturnValue({
      data: {
        session: { token: "token-1" },
        user: {
          id: "user-1",
          name: "Session Alias Should Not Overwrite",
          email: "session@example.com",
        },
      },
      isPending: false,
    });

    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const { url } = await toFetchCall(input);
      if (url.includes("/api/profile")) {
        return createJsonResponse(MOCK_PROFILE);
      }
      return createJsonResponse({ error: "Not found" }, 404);
    });

    const firstRender = renderWithQueryClient(<ProfilePage />);
    await waitFor(() => {
      expect(screen.getByRole("heading", { name: "Maya Chen" })).toBeInTheDocument();
    });
    expect(screen.getByText("MC")).toBeInTheDocument();
    // The identity subtitle is the bare @handle; currency lives in the form below.
    expect(screen.getByText("@maya")).toBeInTheDocument();
    expect(screen.getByText("maya@example.com")).toBeInTheDocument();
    expect(screen.queryByText("Session Alias Should Not Overwrite")).not.toBeInTheDocument();
    expect(localStorage.getItem(DEFAULT_CURRENCY_KEY)).toBe("EUR");
    firstRender.unmount();

    localStorage.setItem(CURRENCY_STORAGE_KEY, "KRW");
    const secondRender = renderWithQueryClient(<ProfilePage />);
    await waitFor(() => {
      expect(screen.getByRole("heading", { name: "Maya Chen" })).toBeInTheDocument();
    });
    expect(localStorage.getItem(CURRENCY_STORAGE_KEY)).toBe("KRW");
    secondRender.unmount();

    vi.spyOn(globalThis, "fetch").mockResolvedValue(createJsonResponse(NULLABLE_IDENTITY_PROFILE));
    renderWithQueryClient(<ProfilePage />);
    await waitFor(() => {
      expect(screen.getByRole("heading", { name: "@maya" })).toBeInTheDocument();
    });
    expect(screen.getByText("M")).toBeInTheDocument();
    expect(screen.getByText("Email unavailable")).toBeInTheDocument();
  });

  it("6. normalizes handle on profile update, updates splitly_currency only on resolve, and surfaces errors", async () => {
    const user = userEvent.setup();
    const patchDeferred = createDeferred<Response>();
    const patchPayloads: UpdateProfileInput[] = [];
    let currentProfile: ProfileResponse = MOCK_PROFILE;

    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const { url, method, body } = await toFetchCall(input, init);
      if (url.includes("/api/profile") && method === "GET") {
        return createJsonResponse(currentProfile);
      }
      if (url.includes("/api/profile") && method === "PATCH") {
        const parsed = JSON.parse(body ?? "{}") as UpdateProfileInput;
        patchPayloads.push(parsed);
        return patchDeferred.promise;
      }
      return createJsonResponse({ error: "Not found" }, 404);
    });

    renderWithQueryClient(<ProfilePage />);

    const handleInput = await screen.findByLabelText(/handle/i);
    const currencySelect = screen.getByLabelText(/currency/i);
    const optionValues = Array.from(
      within(currencySelect).getAllByRole("option"),
      (option) => (option as HTMLOptionElement).value,
    );
    expect(optionValues).toEqual(Object.keys(SUPPORTED_CURRENCIES));
    expect(localStorage.getItem(DEFAULT_CURRENCY_KEY)).toBe("EUR");

    await user.clear(handleInput);
    await user.type(handleInput, "  new_handle  ");
    await user.selectOptions(currencySelect, "JPY");

    await user.click(screen.getByRole("button", { name: /save profile/i }));

    await waitFor(() => {
      expect(patchPayloads).toHaveLength(1);
    });
    expect(patchPayloads[0]).toEqual({
      handle: "new_handle", // the API adds the "@"
      defaultCurrency: "JPY",
    });
    expect(localStorage.getItem(CURRENCY_STORAGE_KEY)).toBeNull(); // only a resolved save picks

    currentProfile = {
      ...MOCK_PROFILE,
      handle: "@new_handle",
      defaultCurrency: "JPY",
    };
    patchDeferred.resolve(createJsonResponse(currentProfile));

    await waitFor(() => {
      expect(screen.getByRole("status")).toHaveTextContent(/profile saved/i);
    });
    expect(localStorage.getItem(CURRENCY_STORAGE_KEY)).toBe("JPY");

    await user.clear(handleInput);
    await user.type(handleInput, "bad handle!");
    await user.click(screen.getByRole("button", { name: /save profile/i }));
    expect(screen.getByRole("alert")).toHaveTextContent(/handle/i);
    expect(patchPayloads).toHaveLength(1);
    expect(localStorage.getItem(CURRENCY_STORAGE_KEY)).toBe("JPY");

    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const { url, method } = await toFetchCall(input, init);
      if (url.includes("/api/profile") && method === "PATCH") {
        return createJsonResponse({ error: "Handle already taken" }, 409);
      }
      return createJsonResponse(currentProfile);
    });

    await user.clear(handleInput);
    await user.type(handleInput, "taken_handle");
    await user.selectOptions(currencySelect, "GBP");
    await user.click(screen.getByRole("button", { name: /save profile/i }));

    await waitFor(() => {
      expect(screen.getByRole("alert")).toHaveTextContent("Handle already taken");
    });
    expect(localStorage.getItem(CURRENCY_STORAGE_KEY)).toBe("JPY");
  });

  it("6b. clears old form messages on the next edit and won't remove a claimed handle", async () => {
    const user = userEvent.setup();
    const patches: unknown[] = [];
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const { method, body } = await toFetchCall(input, init);
      if (method === "PATCH") patches.push(JSON.parse(body ?? "{}"));
      return createJsonResponse(MOCK_PROFILE);
    });
    renderWithQueryClient(<ProfilePage />);
    const save = await screen.findByRole("button", { name: /save profile/i });
    const handleInput = screen.getByLabelText(/handle/i);

    await user.click(save);
    expect(await screen.findByText("Profile saved")).toBeInTheDocument();
    await user.clear(handleInput);
    expect(screen.queryByText("Profile saved")).toBeNull();

    await user.click(save);
    expect(screen.getByRole("alert")).toHaveTextContent("Your @handle can't be empty");
    expect(patches).toHaveLength(1);
    await user.type(handleInput, "maya");
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("6c. shows a failed setting beside its switch, not in the form", async () => {
    const user = userEvent.setup();
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const { method } = await toFetchCall(input, init);
      return method === "PATCH"
        ? createJsonResponse({ error: "Server exploded" }, 500)
        : createJsonResponse(MOCK_PROFILE);
    });
    renderWithQueryClient(<ProfilePage />);
    const toggle = await screen.findByRole("checkbox", { name: /email notifications/i });
    await user.click(toggle);
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("Server exploded");
    expect(alert.closest("form")).toBeNull();
    expect(toggle).toBeChecked();
  });

  it("6d. offers a retry and Sign out when the profile doesn't load", async () => {
    const user = userEvent.setup();
    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockImplementation(async () => createJsonResponse({ error: "Server exploded" }, 500));
    renderWithQueryClient(<ProfilePage />);
    expect(await screen.findByRole("alert")).toHaveTextContent("Could not load your profile");
    expect(screen.getByRole("button", { name: "Sign out" })).toBeInTheDocument();
    fetchSpy.mockImplementation(async () => createJsonResponse(MOCK_PROFILE));
    await user.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByRole("button", { name: /save profile/i })).toBeInTheDocument();
  });

  it("7. picks light, dark or system via splitly-theme without creating the legacy theme key", async () => {
    const user = userEvent.setup();
    vi.spyOn(globalThis, "fetch").mockResolvedValue(createJsonResponse(MOCK_PROFILE));

    renderWithQueryClient(<ProfilePage />);

    const picker = await screen.findByRole("radiogroup", { name: "Appearance" });
    expect(within(picker).getByRole("radio", { name: "Light" })).toBeChecked();
    for (const name of ["Dark", "System", "Light"]) {
      await user.click(within(picker).getByRole("radio", { name }));
      expect(within(picker).getByRole("radio", { name })).toBeChecked();
      expect(JSON.parse(localStorage.getItem(THEME_STORAGE_KEY) ?? "{}").state?.theme).toBe(
        name.toLowerCase(),
      );
    }
    expect(localStorage.getItem(LEGACY_THEME_KEY)).toBeNull();
  });

  it("8. shares the profile as a QR code that opens Add friend with the @handle", async () => {
    const user = userEvent.setup();
    vi.spyOn(globalThis, "fetch").mockResolvedValue(createJsonResponse(MOCK_PROFILE));

    renderWithQueryClient(<ProfilePage />);

    await user.click(await screen.findByRole("button", { name: "Share" }));
    const link = `${window.location.origin}/friends?add=${encodeURIComponent(MOCK_PROFILE.handle!)}`;
    expect(await screen.findByRole("img", { name: `QR code for ${link}` })).toBeInTheDocument();
  });

  it("8b. offers an unverified user a verification link, which email invites need", async () => {
    const user = userEvent.setup();
    mockUseSession.mockReturnValue({
      data: {
        session: { token: "token-1" },
        user: { id: "user-1", name: "Maya Chen", email: "maya@example.com", emailVerified: false },
      },
      isPending: false,
    });
    vi.spyOn(globalThis, "fetch").mockResolvedValue(createJsonResponse(MOCK_PROFILE));
    mockUseSearch.mockReturnValue({ error: "TOKEN_EXPIRED" });
    onTestFinished(() => void mockUseSearch.mockReturnValue({}));
    renderWithQueryClient(<ProfilePage />);

    expect(await screen.findByText(/That link has expired/)).toBeInTheDocument();
    await user.click(await screen.findByRole("button", { name: /send verification link/i }));
    expect(mockSendVerificationEmail).toHaveBeenCalledWith({
      email: "maya@example.com",
      callbackURL: `${window.location.origin}/profile`,
    });
    expect(await screen.findByText(/check your inbox/i)).toBeInTheDocument();
  });

  it("8c. shows no verification prompt once the email is verified", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(createJsonResponse(MOCK_PROFILE));
    renderWithQueryClient(<ProfilePage />);
    await screen.findByRole("button", { name: /save profile/i });
    expect(screen.queryByRole("button", { name: /send verification link/i })).toBeNull();
  });

  it("9. shows no dead payout rails and invokes signOut", async () => {
    const user = userEvent.setup();
    vi.spyOn(globalThis, "fetch").mockResolvedValue(createJsonResponse(MOCK_PROFILE));

    const client = createTestQueryClient();
    client.setQueryData(["bills", "user-1"], "private");
    showToast("Could not settle this bill.", undefined, "Settle failed");
    renderWithQueryClient(<ProfilePage />, client);

    await screen.findByRole("button", { name: /save profile/i });
    expect(screen.queryByRole("region", { name: /payout rails/i })).toBeNull();

    // One Sign out below the settings (mobile/tablet), one in the identity card (desktop); CSS shows one.
    const signOutButtons = screen.getAllByRole("button", { name: /^sign out$/i });
    expect(signOutButtons).toHaveLength(2);
    expect(signOutButtons[0]).toHaveClass("max-lg:hidden");
    expect(signOutButtons[1]).toHaveClass("lg:hidden");
    await user.click(signOutButtons[1]);
    expect(mockSignOut).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(client.getQueryData(["bills", "user-1"])).toBeUndefined());
    expect(useToastStore.getState().toast).toBeNull();
  });

  it("10. renders public /shared/$token without session and omits private fields or mutation controls", async () => {
    mockUseSession.mockReturnValue({ data: null, isPending: false });
    mockUseParams.mockReturnValue({ token: "share-tok-123456" });

    const requestedUrls: string[] = [];
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const { url } = await toFetchCall(input);
      requestedUrls.push(url);
      if (url.endsWith("/api/shared/share-tok-123456")) {
        return createJsonResponse(MOCK_PUBLIC_BILL);
      }
      return createJsonResponse({ error: "Unexpected call" }, 500);
    });

    const { container } = renderWithQueryClient(<SharedBillPage />);

    await waitFor(() => {
      expect(screen.getByRole("heading", { name: "Kyoto Ryokan" })).toBeInTheDocument();
    });

    expect(requestedUrls).toEqual(["/api/shared/share-tok-123456"]);
    expect(screen.getByText(/JPY/i)).toBeInTheDocument();
    expect(screen.getByText(formatCurrency(24000, "JPY"))).toBeInTheDocument();
    expect(screen.getByText(/Paid by Kenji/i)).toBeInTheDocument();
    expect(screen.getByText("Japan Autumn")).toBeInTheDocument();
    expect(screen.getByText("Maya")).toBeInTheDocument();
    expect(screen.getAllByText(formatCurrency(12000, "JPY"))).toHaveLength(2);
    // The payer reads "Paid" even though their own share is not marked settled.
    expect(screen.getByText("Paid")).toBeInTheDocument();
    expect(screen.getByText(/Unsettled/)).toBeInTheDocument();

    expect(screen.queryByRole("button", { name: /edit|delete|settle|profile|sign/i })).toBeNull();
    expect(screen.queryByRole("link", { name: /profile|sign/i })).toBeNull();
    expect(container.textContent).not.toContain("userId");
    expect(container.textContent).not.toContain("shareToken");
    expect(container.textContent).not.toContain("share-tok-123456");
    expect(mockNavigate).not.toHaveBeenCalled();
  });

  it("11. handles missing/invalid token, loading, 404/error, and success states without auth redirect", async () => {
    mockUseSession.mockReturnValue({ data: null, isPending: false });
    const fetchSpy = vi.spyOn(globalThis, "fetch");

    mockUseParams.mockReturnValue({});
    const missingRender = renderWithQueryClient(<SharedBillPage />);
    expect(screen.getByRole("alert")).toHaveTextContent(/invalid/i);
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(mockNavigate).not.toHaveBeenCalled();
    missingRender.unmount();

    mockUseParams.mockReturnValue({ token: "   " });
    const blankRender = renderWithQueryClient(<SharedBillPage />);
    expect(screen.getByRole("alert")).toHaveTextContent(/invalid/i);
    expect(fetchSpy).not.toHaveBeenCalled();
    blankRender.unmount();

    mockUseParams.mockReturnValue({ token: "bad token!" });
    const malformedRender = renderWithQueryClient(<SharedBillPage />);
    expect(screen.getByRole("alert")).toHaveTextContent(/invalid/i);
    expect(fetchSpy).not.toHaveBeenCalled();
    malformedRender.unmount();

    mockUseParams.mockReturnValue({ token: "valid-token-001" });
    const deferred = createDeferred<Response>();
    fetchSpy.mockReturnValueOnce(deferred.promise);
    const loadingRender = renderWithQueryClient(<SharedBillPage />);
    expect(screen.getByLabelText(/loading shared bill/i)).toHaveAttribute("aria-busy", "true");
    expect(mockNavigate).not.toHaveBeenCalled();
    loadingRender.unmount();

    fetchSpy.mockResolvedValueOnce(createJsonResponse({ error: "Not found" }, 404));
    const notFoundRender = renderWithQueryClient(<SharedBillPage />);
    await waitFor(() => {
      expect(screen.getByRole("alert")).toHaveTextContent(/not found/i);
    });
    expect(mockNavigate).not.toHaveBeenCalled();
    notFoundRender.unmount();

    // A server that is down says nothing about the link: keep it alive and offer a retry.
    fetchSpy.mockResolvedValueOnce(createJsonResponse({ error: "Bad gateway" }, 502));
    renderWithQueryClient(<SharedBillPage />);
    const retry = await screen.findByRole("button", { name: "Try again" });
    expect(screen.getByRole("alert")).not.toHaveTextContent(/not found|no longer/i);

    fetchSpy.mockResolvedValueOnce(createJsonResponse(MOCK_PUBLIC_BILL));
    fireEvent.click(retry);
    await waitFor(() => {
      expect(screen.getByRole("heading", { name: "Kyoto Ryokan" })).toBeInTheDocument();
    });
    expect(mockNavigate).not.toHaveBeenCalled();
  });

  it("12. enforces route/static contracts and helper functions across all three routes", () => {
    expect(analyticsRangeLabel("month")).toBe("This month");
    expect(analyticsRangeLabel("quarter")).toBe("3 months");
    expect(analyticsRangeLabel("all")).toBe("All time");
    expect(categoryPeriodLabel("month", new Date(2026, 10, 15))).toBe("Nov 2026");
    expect(categoryPeriodLabel("quarter")).toBe("3 months");
    expect(
      buildCategoryTotals([
        { category: "dining", amount: 40, percentage: 40 },
        { category: "meal", amount: 10, percentage: 10 },
        { category: "transit", amount: 20, percentage: 20 },
        { category: "stays", amount: 25, percentage: 25 },
        { category: "other", amount: 5, percentage: 5 },
        { category: "groceries", amount: 7, percentage: 7 },
      ]),
    ).toEqual({ dining: 57, transit: 20, staysOther: 30 });

    expect(profileInitials({ name: "Maya Chen", email: null, handle: "@maya" })).toBe("MC");
    expect(profileInitials({ name: null, email: "alex@example.com", handle: null })).toBe("A");
    expect(profileInitials({ name: null, email: null, handle: "@maya" })).toBe("M");
    expect(profileInitials({ name: null, email: null, handle: null })).toBe("S");

    expect(registeredRoutePaths).toContain("/profile");
    expect(registeredRoutePaths).toContain("/stats");
    expect(registeredRoutePaths).toContain("/shared/$token");

    const stats = source("stats.tsx");
    const profile = source("profile.tsx");
    const shared = source("shared.$token.tsx");

    expect(stats).toContain('createFileRoute("/stats")');
    expect(stats).toContain("billsQueryOptions(session?.user?.id, { includeShared: true })");
    expect(stats).toContain("computeSpendAnalytics");
    expect(stats).toContain("useSelfAliases");
    expect(stats).toContain("useCurrency");
    expect(stats).toContain("AmountText");
    expect(stats).toContain("CategoryDonut");

    expect(profile).toContain('createFileRoute("/profile")');
    expect(profile).toContain("profileQueryOptions(session?.user?.id)");
    expect(profile).toContain("useUpdateProfile");
    expect(profile).toContain("useCurrency");
    expect(profile).toContain("useThemeStore");
    expect(profile).not.toContain("QrCodeSvg");
    expect(profile).toContain("SUPPORTED_CURRENCIES");
    expect(profile).toContain("ProfileResponse");
    expect(profile).not.toMatch(/\b(?:interface|type)\s+Profile\b/);
    expect(profile).not.toContain("bill-splitter-theme");

    expect(shared).toContain('createFileRoute("/shared/$token")');
    expect(shared).toContain("sharedBillQueryOptions(token)");
    expect(shared).not.toContain("authClient");
    expect(shared).not.toContain("billsQueryOptions");
    expect(shared).not.toContain("profileQueryOptions");
    expect(shared).not.toMatch(/\b(edit|delete|settle)\b/i);

    expect(`${stats}${profile}${shared}`).not.toMatch(/\bfetch\(/);
    expect(`${stats}${profile}${shared}`).not.toMatch(/\benabled\s*:/);
  });
});
