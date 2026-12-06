// @vitest-environment jsdom
import fs from "node:fs";
import path from "node:path";
import type { ReactNode } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  SUPPORTED_CURRENCIES,
  computeBillSplits,
  computeItemizedSplits,
  createBillSchema,
  formatCurrency,
  isSelfParticipant,
  resolveSelfAliases,
  type CreateBillInput,
} from "@bill-splitter/core";
import { parseReceiptPreset, parseUploadedReceipt } from "../lib/receipt-parser";

const {
  mockMutateAsync,
  mockUseCreateBillState,
  mockCreatorState,
  mockNavigate,
  registeredRoutePaths,
} = vi.hoisted(() => {
  const registeredRoutePaths: string[] = [];
  return {
    mockMutateAsync: vi.fn<(input: CreateBillInput) => Promise<unknown>>(),
    mockUseCreateBillState: { isPending: false },
    mockCreatorState: {
      userName: "Maya Chen" as string | null,
      handle: "@maya" as string | null,
    },
    mockNavigate: vi.fn(),
    registeredRoutePaths,
  };
});

vi.mock("@tanstack/react-router", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@tanstack/react-router")>();
  return {
    ...actual,
    createFileRoute: (routePath: string) => {
      registeredRoutePaths.push(routePath);
      return <TConfig,>(routeConfig: TConfig): TConfig => routeConfig;
    },
    useNavigate: () => mockNavigate,
  };
});

vi.mock("../lib/api-client", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../lib/api-client")>();
  return {
    ...actual,
    useCreateBill: () => ({
      mutateAsync: mockMutateAsync,
      isPending: mockUseCreateBillState.isPending,
    }),
  };
});

vi.mock("../hooks/use-self-aliases", () => ({
  useSelfAliases: () => {
    const selfAliases = resolveSelfAliases({
      userName: mockCreatorState.userName,
      handle: mockCreatorState.handle,
    });
    const creatorName =
      mockCreatorState.userName?.trim() || mockCreatorState.handle?.trim() || "You";
    return {
      selfAliases,
      isSelf: (participant: string) => isSelfParticipant(participant, selfAliases),
      creatorName,
    };
  },
}));

import { SplitPage } from "../routes/split";
import { ScanPage } from "../routes/scan";

function createTestQueryClient(): QueryClient {
  return new QueryClient({
    defaultOptions: {
      queries: { retry: false },
    },
  });
}

function renderWithQuery(ui: ReactNode, client = createTestQueryClient()) {
  const result = render(<QueryClientProvider client={client}>{ui}</QueryClientProvider>);
  return { ...result, client };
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

describe("ST-011 SplitPage and ScanPage RTL suite", () => {
  beforeEach(() => {
    localStorage.clear();
    mockMutateAsync.mockReset().mockResolvedValue({ id: "bill-new" });
    mockUseCreateBillState.isPending = false;
    mockCreatorState.userName = "Maya Chen";
    mockCreatorState.handle = "@maya";
    mockNavigate.mockReset();
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    localStorage.clear();
  });

  it("1. renders all /split fields, 8 ISO currencies, and rounds JPY/KRW to 0 decimals and USD to 2 decimals", async () => {
    const user = userEvent.setup();
    renderWithQuery(<SplitPage />);

    expect(registeredRoutePaths).toContain("/split");
    expect(registeredRoutePaths).toContain("/scan");

    const titleInput = screen.getByLabelText(/description/i);
    const amountInput = screen.getByLabelText(/^amount$/i);
    const currencySelect = screen.getByLabelText(/currency/i);
    const paidBySelect = screen.getByLabelText(/paid by/i);
    const groupInput = screen.getByLabelText(/group/i);
    const categorySelect = screen.getByLabelText(/category/i);
    const addParticipantInput = screen.getByLabelText(/add participant/i);

    expect(titleInput).toBeInTheDocument();
    expect(amountInput).toBeInTheDocument();
    expect(paidBySelect).toBeInTheDocument();
    expect(groupInput).toBeInTheDocument();
    expect(categorySelect).toBeInTheDocument();
    expect(addParticipantInput).toBeInTheDocument();

    const optionValues = Array.from(
      within(currencySelect).getAllByRole("option"),
      (option) => (option as HTMLOptionElement).value,
    );
    expect(optionValues).toEqual(Object.keys(SUPPORTED_CURRENCIES));

    expect(screen.getByRole("button", { name: "Equal" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("button", { name: "Exact" })).toHaveAttribute("aria-pressed", "false");
    expect(screen.getByRole("button", { name: "Percent" })).toHaveAttribute(
      "aria-pressed",
      "false",
    );

    // JPY zero-decimal rounding
    await user.type(titleInput, "Ramen Night");
    await user.selectOptions(currencySelect, "JPY");
    await user.type(amountInput, "7200.49");

    const liveSummary = screen.getByLabelText(/live split/i);
    expect(within(liveSummary).getByText(formatCurrency(7200, "JPY"))).toBeInTheDocument();
    expect(within(liveSummary).getAllByText(formatCurrency(3600, "JPY"))).toHaveLength(2);

    await user.click(screen.getByRole("button", { name: /save split/i }));
    await waitFor(() => {
      expect(mockMutateAsync).toHaveBeenCalledTimes(1);
    });
    expect(mockMutateAsync.mock.calls[0]?.[0]).toMatchObject({
      title: "Ramen Night",
      currency: "JPY",
      totalAmount: 7200,
    });
    expect(createBillSchema.safeParse(mockMutateAsync.mock.calls[0]?.[0]).success).toBe(true);

    // KRW zero-decimal rounding
    mockMutateAsync.mockClear();
    await user.selectOptions(currencySelect, "KRW");
    await user.clear(amountInput);
    await user.type(amountInput, "10000.49");
    expect(within(liveSummary).getByText(formatCurrency(10000, "KRW"))).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /save split/i }));
    await waitFor(() => {
      expect(mockMutateAsync).toHaveBeenCalledTimes(1);
    });
    expect(mockMutateAsync.mock.calls[0]?.[0]).toMatchObject({
      currency: "KRW",
      totalAmount: 10000,
    });

    // USD two-decimal rounding
    mockMutateAsync.mockClear();
    await user.selectOptions(currencySelect, "USD");
    await user.clear(amountInput);
    await user.type(amountInput, "12.345");
    expect(within(liveSummary).getByText(formatCurrency(12.35, "USD"))).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /save split/i }));
    await waitFor(() => {
      expect(mockMutateAsync).toHaveBeenCalledTimes(1);
    });
    expect(mockMutateAsync.mock.calls[0]?.[0]).toMatchObject({
      currency: "USD",
      totalAmount: 12.35,
    });
  });

  it("2. updates Equal splits live via computeBillSplits, syncs reactive creatorName, handles Enter-key add and payer choice", async () => {
    const user = userEvent.setup();
    mockCreatorState.userName = null;
    mockCreatorState.handle = null;

    const client = createTestQueryClient();
    const { rerender } = renderWithQuery(<SplitPage />, client);

    // Initially seeded as "You", "Friend"
    expect(screen.getByRole("combobox", { name: /paid by/i })).toHaveValue("You");

    // Simulate asynchronous session hydration resolving creatorName -> "Maya Chen"
    mockCreatorState.userName = "Maya Chen";
    mockCreatorState.handle = "@maya";
    rerender(
      <QueryClientProvider client={client}>
        <SplitPage />
      </QueryClientProvider>,
    );

    await waitFor(() => {
      expect(screen.getByRole("combobox", { name: /paid by/i })).toHaveValue("Maya Chen");
    });

    const addInput = screen.getByLabelText(/add participant/i);
    await user.type(addInput, "Alex{enter}");
    expect(mockMutateAsync).not.toHaveBeenCalled();

    // Duplicate participant rejected explicitly
    await user.type(addInput, "Alex");
    await user.click(screen.getByRole("button", { name: /^add$/i }));
    expect(screen.getByRole("alert")).toHaveTextContent(/already/i);

    const paidBySelect = screen.getByRole("combobox", { name: /paid by/i });
    await user.selectOptions(paidBySelect, "Alex");
    expect(paidBySelect).toHaveValue("Alex");

    const amountInput = screen.getByLabelText(/^amount$/i);
    await user.type(amountInput, "100");

    const expectedSplits = computeBillSplits({
      totalAmount: 100,
      currency: "USD",
      participants: ["Maya Chen", "Friend", "Alex"],
      paidBy: "Alex",
      splitMode: "equal",
    });

    const liveSummary = screen.getByLabelText(/live split/i);
    for (const split of expectedSplits) {
      expect(within(liveSummary).getByText(split.participant)).toBeInTheDocument();
    }
    expect(within(liveSummary).getAllByText("$33.34")).toHaveLength(1);
    expect(within(liveSummary).getAllByText("$33.33")).toHaveLength(2);

    await user.clear(amountInput);
    await user.type(amountInput, "120");
    expect(within(liveSummary).getAllByText("$40.00")).toHaveLength(3);
  });

  it("keeps the hydrated creator as payer in both split flows", async () => {
    const user = userEvent.setup();
    mockCreatorState.userName = null;
    mockCreatorState.handle = null;
    const client = createTestQueryClient();

    const split = renderWithQuery(<SplitPage />, client);
    mockCreatorState.userName = "Maya Chen";
    mockCreatorState.handle = "@maya";
    split.rerender(
      <QueryClientProvider client={client}>
        <SplitPage />
      </QueryClientProvider>,
    );
    await user.type(screen.getByLabelText(/description/i), "Hydrated bill");
    await user.type(screen.getByLabelText(/^amount$/i), "20");
    await user.click(screen.getByRole("button", { name: /save split/i }));
    await waitFor(() => expect(mockMutateAsync).toHaveBeenCalledTimes(1));
    expect(mockMutateAsync.mock.calls[0]?.[0]).toMatchObject({
      paidBy: "Maya Chen",
      participants: expect.arrayContaining(["Maya Chen"]),
    });

    mockMutateAsync.mockClear();
    split.unmount();
    const scan = renderWithQuery(<ScanPage />, client);
    mockCreatorState.userName = "Maya Chen";
    mockCreatorState.handle = "@maya";
    scan.rerender(
      <QueryClientProvider client={client}>
        <ScanPage />
      </QueryClientProvider>,
    );
    await user.click(screen.getByRole("button", { name: /confirm itemized split/i }));
    await waitFor(() => expect(mockMutateAsync).toHaveBeenCalledTimes(1));
    expect(mockMutateAsync.mock.calls[0]?.[0]).toMatchObject({
      paidBy: "Maya Chen",
      participants: expect.arrayContaining(["Maya Chen"]),
    });
  });

  it("3. enforces pre-submit Exact/Percent validation without silent rounding drift and isolates mode inputs", async () => {
    const user = userEvent.setup();
    renderWithQuery(<SplitPage />);

    await user.type(screen.getByLabelText(/description/i), "Dinner");
    await user.type(screen.getByLabelText(/^amount$/i), "30");

    const saveBtn = screen.getByRole("button", { name: /save split/i });
    expect(saveBtn).toBeEnabled();

    // Exact mode: 14.99 + 14.99 != 30.00 must NOT silently drift to 15.00 + 15.00
    await user.click(screen.getByRole("button", { name: "Exact" }));
    expect(screen.getByRole("button", { name: "Exact" })).toHaveAttribute("aria-pressed", "true");

    const mayaExact = screen.getByLabelText("Maya Chen amount");
    const friendExact = screen.getByLabelText("Friend amount");
    await user.type(mayaExact, "14.99");
    await user.type(friendExact, "14.99");

    expect(screen.getByRole("alert")).toHaveTextContent(/30\.00/);
    expect(saveBtn).toBeDisabled();

    const liveSummary = screen.getByLabelText(/live split/i);
    expect(within(liveSummary).getAllByText("$14.99")).toHaveLength(2);
    expect(within(liveSummary).queryByText("$15.00")).not.toBeInTheDocument();

    // Attempting submit while invalid does not call useCreateBill
    const form = saveBtn.closest("form");
    expect(form).not.toBeNull();
    fireEvent.submit(form!);
    expect(mockMutateAsync).not.toHaveBeenCalled();

    // Fix Friend exact share -> becomes valid
    await user.clear(friendExact);
    await user.type(friendExact, "15.01");
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(saveBtn).toBeEnabled();

    // Switch to Percent mode -> inputs must start empty (isolated from exact values) and NOT default to 50%
    await user.click(screen.getByRole("button", { name: "Percent" }));
    expect(screen.getByRole("button", { name: "Percent" })).toHaveAttribute("aria-pressed", "true");

    const mayaPct = screen.getByLabelText("Maya Chen percentage") as HTMLInputElement;
    const friendPct = screen.getByLabelText("Friend percentage") as HTMLInputElement;
    expect(mayaPct.value).toBe("");
    expect(friendPct.value).toBe("");
    expect(saveBtn).toBeDisabled();
    expect(screen.getByRole("alert")).toHaveTextContent(/100%/);

    // Invalid sum 40 + 40 = 80
    await user.type(mayaPct, "40");
    await user.type(friendPct, "40");
    expect(screen.getByRole("alert")).toHaveTextContent(/80/);
    expect(saveBtn).toBeDisabled();

    // Malformed non-numeric input
    await user.clear(friendPct);
    await user.type(friendPct, "abc");
    expect(screen.getByRole("alert")).toBeInTheDocument();
    expect(saveBtn).toBeDisabled();
    fireEvent.submit(form!);
    expect(mockMutateAsync).not.toHaveBeenCalled();

    // Valid 70 / 30 percentage split
    await user.clear(mayaPct);
    await user.type(mayaPct, "70");
    await user.clear(friendPct);
    await user.type(friendPct, "30");
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(saveBtn).toBeEnabled();
    expect(within(liveSummary).getByText("$21.00")).toBeInTheDocument();
    expect(within(liveSummary).getByText("$9.00")).toBeInTheDocument();

    await user.click(saveBtn);
    await waitFor(() => {
      expect(mockMutateAsync).toHaveBeenCalledTimes(1);
    });
    const payload = mockMutateAsync.mock.calls[0]?.[0];
    expect(payload).toMatchObject({
      splitMode: "percentage",
      totalAmount: 30,
      splits: [
        { participant: "Maya Chen", amount: 21, percentage: 70, settled: false },
        { participant: "Friend", amount: 9, percentage: 30, settled: false },
      ],
    });
    expect(createBillSchema.safeParse(payload).success).toBe(true);
  });

  it("4. submits createBillSchema-valid payload once, disables pending double-submit, and surfaces mutation errors", async () => {
    const user = userEvent.setup();
    const deferred = createDeferred<{ id: string }>();
    mockMutateAsync.mockReturnValueOnce(deferred.promise);

    renderWithQuery(
      <SplitPage
        groups={[
          {
            id: "group-trip",
            name: "Seoul & Tokyo '26",
            members: ["Friend"],
            currencies: ["JPY"],
            billCount: 0,
            netBalanceDisplay: 0,
            totalSpendDisplay: 0,
            transfers: [],
          },
        ]}
      />,
    );

    await user.type(screen.getByLabelText(/description/i), "Kyoto Hotel");
    await user.selectOptions(screen.getByLabelText(/currency/i), "JPY");
    await user.type(screen.getByLabelText(/^amount$/i), "24000");
    await user.selectOptions(screen.getByLabelText(/squad selector/i), "Seoul & Tokyo '26");
    await user.selectOptions(screen.getByLabelText(/category/i), "stays");
    await user.type(screen.getByLabelText(/add participant/i), "Alex{enter}");
    await user.selectOptions(screen.getByLabelText(/paid by/i), "Alex");

    const saveBtn = screen.getByRole("button", { name: /save split/i });
    await user.click(saveBtn);

    expect(mockMutateAsync).toHaveBeenCalledTimes(1);
    expect(saveBtn).toBeDisabled();
    expect(saveBtn).toHaveTextContent(/saving/i);

    // Double-submit while pending must not trigger a second call
    await user.click(saveBtn);
    expect(mockMutateAsync).toHaveBeenCalledTimes(1);

    const payload = mockMutateAsync.mock.calls[0]?.[0];
    expect(payload).toMatchObject({
      title: "Kyoto Hotel",
      totalAmount: 24000,
      currency: "JPY",
      paidBy: "Alex",
      participants: ["Maya Chen", "Friend", "Alex"],
      splitMode: "equal",
      group: "Seoul & Tokyo '26",
      category: "stays",
    });
    expect(createBillSchema.safeParse(payload).success).toBe(true);

    deferred.resolve({ id: "bill-1" });
    await waitFor(() => {
      expect(screen.getByRole("status")).toHaveTextContent(/split saved/i);
    });

    // Mutation error visibility
    mockMutateAsync.mockRejectedValueOnce(new Error("API unavailable"));
    await user.click(screen.getByRole("button", { name: /save split/i }));
    await waitFor(() => {
      expect(screen.getByRole("alert")).toHaveTextContent("API unavailable");
    });
    expect(screen.getByRole("button", { name: /save split/i })).toBeEnabled();
  });

  it("5. renders Ichiran Shibuya preset with 4 items, ¥7,200, editable fields, display equivalents, and safe local SVG", async () => {
    const user = userEvent.setup();
    localStorage.setItem("splitly_currency", "USD");
    renderWithQuery(<ScanPage />);

    const presetSelect = screen.getByLabelText(/sample receipt/i) as HTMLSelectElement;
    expect(presetSelect.value).toBe("ichiran-shibuya");

    const merchantInput = screen.getByLabelText(/merchant/i) as HTMLInputElement;
    expect(merchantInput.value).toBe("Ichiran Shibuya");

    const preset = parseReceiptPreset("ichiran-shibuya");
    for (const item of preset.items) {
      expect(screen.getAllByDisplayValue(item.name).length).toBeGreaterThan(0);
    }
    expect(screen.getAllByText(formatCurrency(7200, "JPY")).length).toBeGreaterThan(0);
    // 7200 JPY -> 48.00 USD via deterministic FX rates
    expect(screen.getAllByText(formatCurrency(48, "USD")).length).toBeGreaterThan(0);

    const img = screen.getByRole("img", { name: /receipt preview/i }) as HTMLImageElement;
    expect(img).toBeInTheDocument();

    const svgSource = fs.readFileSync(
      path.resolve(import.meta.dirname, "../assets/receipt-preview.svg"),
      "utf8",
    );
    expect(svgSource).toContain("<svg");
    expect(svgSource).not.toMatch(/<script|base64|https?:\/\/|<(?:image|use)[^>]+href=/i);

    // Edit tax and tip -> total updates cleanly
    const taxInput = screen.getByLabelText(/^tax$/i);
    const tipInput = screen.getByLabelText(/^tip$/i);
    await user.clear(taxInput);
    await user.type(taxInput, "800");
    await user.clear(tipInput);
    await user.type(tipInput, "300");

    // 6400 subtotal + 800 + 300 = 7500 JPY (50.00 USD)
    expect(screen.getAllByText(formatCurrency(7500, "JPY")).length).toBeGreaterThan(0);
    expect(screen.getAllByText(formatCurrency(50, "USD")).length).toBeGreaterThan(0);
  });

  it("6. parses uploaded receipt deterministically with zero fetch calls and cleans up object URLs", async () => {
    const user = userEvent.setup();
    const fetchSpy = vi.spyOn(globalThis, "fetch");

    let urlCounter = 0;
    const createObjectUrlSpy = vi.fn((_blob: Blob | MediaSource) => `blob:receipt-${++urlCounter}`);
    const revokeObjectUrlSpy = vi.fn((_url: string) => {});
    Object.defineProperty(URL, "createObjectURL", {
      configurable: true,
      writable: true,
      value: createObjectUrlSpy,
    });
    Object.defineProperty(URL, "revokeObjectURL", {
      configurable: true,
      writable: true,
      value: revokeObjectUrlSpy,
    });

    const { unmount } = renderWithQuery(<ScanPage />);

    const fileInput = screen.getByLabelText(/upload receipt/i);
    const fileOne = new File(["receipt-bytes-one"], "bistro-lunch.png", { type: "image/png" });
    const parsedOne = parseUploadedReceipt(fileOne);

    await user.upload(fileInput, fileOne);

    expect(fetchSpy).not.toHaveBeenCalled();
    expect(createObjectUrlSpy).toHaveBeenCalledTimes(1);
    expect((screen.getByLabelText(/merchant/i) as HTMLInputElement).value).toBe(parsedOne.merchant);
    expect(screen.getByRole("img", { name: /uploaded receipt preview/i })).toHaveAttribute(
      "src",
      "blob:receipt-1",
    );

    // Replacing upload revokes previous URL
    const fileTwo = new File(["receipt-bytes-two-longer"], "cafe-stop.png", { type: "image/png" });
    await user.upload(fileInput, fileTwo);
    expect(revokeObjectUrlSpy).toHaveBeenCalledWith("blob:receipt-1");
    expect(screen.getByRole("img", { name: /uploaded receipt preview/i })).toHaveAttribute(
      "src",
      "blob:receipt-2",
    );

    // Re-selecting prior preset works (controlled select!) and revokes upload preview URL
    const presetSelect = screen.getByLabelText(/sample receipt/i);
    await user.selectOptions(presetSelect, "ichiran-shibuya");
    expect(revokeObjectUrlSpy).toHaveBeenCalledWith("blob:receipt-2");
    expect((screen.getByLabelText(/merchant/i) as HTMLInputElement).value).toBe("Ichiran Shibuya");

    // Upload again and verify unmount revokes the final URL
    const fileThree = new File(["receipt-bytes-three"], "bar.png", { type: "image/png" });
    await user.upload(fileInput, fileThree);
    expect(screen.getByRole("img", { name: /uploaded receipt preview/i })).toHaveAttribute(
      "src",
      "blob:receipt-3",
    );
    unmount();
    expect(revokeObjectUrlSpy).toHaveBeenCalledWith("blob:receipt-3");
  });

  it("7. manages participants, active pill, item assignment toggles, and proportional tax/tip calculation", async () => {
    const user = userEvent.setup();
    renderWithQuery(<ScanPage />);

    // Add Kenji with Enter key (should not submit)
    const addInput = screen.getByLabelText(/add participant/i);
    await user.type(addInput, "Kenji{enter}");
    expect(mockMutateAsync).not.toHaveBeenCalled();

    const activeGroup = screen.getByRole("group", { name: /active participant/i });
    const mayaPill = within(activeGroup).getByRole("button", { name: "Maya Chen" });
    const kenjiPill = within(activeGroup).getByRole("button", { name: "Kenji" });
    expect(mayaPill).toHaveAttribute("aria-pressed", "true");
    expect(kenjiPill).toHaveAttribute("aria-pressed", "false");

    // Remove Friend -> prunes Friend from assignments & paidBy
    await user.click(screen.getByRole("button", { name: "Remove Friend" }));
    expect(within(activeGroup).queryByRole("button", { name: "Friend" })).not.toBeInTheDocument();

    // Assign item-1 & item-2 to Maya only, item-3 & item-4 to Kenji only
    // Select Kenji as active pill and assign item-3 (Gyoza, 2000) & item-4 (Edamame, 2000) to Kenji
    await user.click(kenjiPill);
    expect(kenjiPill).toHaveAttribute("aria-pressed", "true");

    const toggleButtons = screen.getAllByRole("button", { name: /toggle .* assignment/i });
    expect(toggleButtons).toHaveLength(4);
    // Toggle Kenji ON for item-3 (index 2) and item-4 (index 3)
    await user.click(toggleButtons[2]!);
    await user.click(toggleButtons[3]!);

    // Switch to Maya Chen and toggle Maya OFF for item-3 and item-4
    await user.click(mayaPill);
    await user.click(toggleButtons[2]!);
    await user.click(toggleButtons[3]!);

    // Now Maya has item-1 (1200) + item-2 (1200) = 2400/6400 of subtotal -> 2700 of 7200 JPY (includes proportional tax/tip!)
    const expected = computeItemizedSplits({
      totalAmount: 7200,
      currency: "JPY",
      items: [
        { id: "item-1", name: "Tonkotsu Ramen", amount: 1200, participants: ["Maya Chen"] },
        { id: "item-2", name: "Tonkotsu Ramen", amount: 1200, participants: ["Maya Chen"] },
        { id: "item-3", name: "Gyoza", amount: 2000, participants: ["Kenji"] },
        { id: "item-4", name: "Edamame", amount: 2000, participants: ["Kenji"] },
      ],
    });
    const mayaExpected = expected.splits.find((s) => s.participant === "Maya Chen")?.amount ?? 0;
    const kenjiExpected = expected.splits.find((s) => s.participant === "Kenji")?.amount ?? 0;
    expect(mayaExpected).toBe(2700);
    expect(kenjiExpected).toBe(4500);

    const yourShareSection = screen.getByLabelText(/your share/i);
    expect(within(yourShareSection).getByText(formatCurrency(2700, "JPY"))).toBeInTheDocument();
    const sharesList = screen.getByLabelText(/per-person shares/i);
    expect(within(sharesList).getByText(formatCurrency(2700, "JPY"))).toBeInTheDocument();
    expect(within(sharesList).getByText(formatCurrency(4500, "JPY"))).toBeInTheDocument();
  });

  it("8. blocks unassigned items/missing participants and submits createBillSchema-valid itemized payloads for USD, JPY, and KRW", async () => {
    const user = userEvent.setup();
    renderWithQuery(<ScanPage />);

    const saveBtn = screen.getByRole("button", { name: /confirm itemized split/i });

    // Unassign item-1 for both Maya Chen and Friend -> blocks submit
    const activeGroup = screen.getByRole("group", { name: /active participant/i });
    const toggleButtons = screen.getAllByRole("button", { name: /toggle .* assignment/i });
    await user.click(toggleButtons[0]!); // remove Maya Chen
    await user.click(within(activeGroup).getByRole("button", { name: "Friend" }));
    await user.click(toggleButtons[0]!); // remove Friend

    expect(screen.getByRole("alert")).toHaveTextContent(/assign every item/i);
    expect(saveBtn).toBeDisabled();
    fireEvent.submit(saveBtn.closest("form")!);
    expect(mockMutateAsync).not.toHaveBeenCalled();

    // Remove all participants -> missing participants blocks submit
    await user.click(screen.getByRole("button", { name: "Remove Maya Chen" }));
    await user.click(screen.getByRole("button", { name: "Remove Friend" }));
    expect(screen.getByRole("alert")).toHaveTextContent(/participant/i);
    expect(saveBtn).toBeDisabled();

    // Re-add Maya Chen and Observer; assign all items ONLY to Maya Chen (Observer has $0 share!)
    const addInput = screen.getByLabelText(/add participant/i);
    await user.type(addInput, "Maya Chen{enter}");
    await user.type(addInput, "Observer{enter}");

    // Assign all 4 items to Maya Chen
    const updatedToggles = screen.getAllByRole("button", { name: /toggle .* assignment/i });
    for (const btn of updatedToggles) {
      await user.click(btn);
    }

    await user.selectOptions(screen.getByLabelText(/paid by/i), "Maya Chen");
    await user.selectOptions(screen.getByLabelText(/category/i), "meal");
    await user.type(screen.getByLabelText(/group/i), "  Tokyo  ");

    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(saveBtn).toBeEnabled();
    await user.click(saveBtn);

    await waitFor(() => {
      expect(mockMutateAsync).toHaveBeenCalledTimes(1);
    });
    const jpyPayload = mockMutateAsync.mock.calls[0]?.[0];
    expect(jpyPayload).toMatchObject({
      title: "Ichiran Shibuya",
      totalAmount: 7200,
      currency: "JPY",
      paidBy: "Maya Chen",
      participants: ["Maya Chen", "Observer"],
      splitMode: "exact",
      category: "meal",
      group: "Tokyo",
      splits: [
        { participant: "Maya Chen", amount: 7200, settled: false },
        { participant: "Observer", amount: 0, settled: false },
      ],
    });
    expect(jpyPayload?.items).toHaveLength(4);
    expect(createBillSchema.safeParse(jpyPayload).success).toBe(true);

    // USD preset submit
    mockMutateAsync.mockClear();
    await user.selectOptions(screen.getByLabelText(/sample receipt/i), "subway-usd");
    await user.click(screen.getByRole("button", { name: /confirm itemized split/i }));
    await waitFor(() => {
      expect(mockMutateAsync).toHaveBeenCalledTimes(1);
    });
    const usdPayload = mockMutateAsync.mock.calls[0]?.[0];
    expect(usdPayload).toMatchObject({
      title: "Subway",
      totalAmount: 30,
      currency: "USD",
      splitMode: "exact",
    });
    expect(createBillSchema.safeParse(usdPayload).success).toBe(true);

    // KRW preset submit
    mockMutateAsync.mockClear();
    await user.selectOptions(screen.getByLabelText(/sample receipt/i), "cafe-krw");
    await user.click(screen.getByRole("button", { name: /confirm itemized split/i }));
    await waitFor(() => {
      expect(mockMutateAsync).toHaveBeenCalledTimes(1);
    });
    const krwPayload = mockMutateAsync.mock.calls[0]?.[0];
    expect(krwPayload).toMatchObject({
      title: "Seoul Cafe",
      totalAmount: 50000,
      currency: "KRW",
      splitMode: "exact",
    });
    expect(createBillSchema.safeParse(krwPayload).success).toBe(true);
  });
});
