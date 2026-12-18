// @vitest-environment jsdom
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
    expect(screen.getByRole("button", { name: "Unequal" })).toHaveAttribute(
      "aria-pressed",
      "false",
    );
    // Amount ($) / Percentage (%) only appear once Unequal is chosen
    expect(screen.queryByRole("button", { name: "Percentage (%)" })).not.toBeInTheDocument();

    // JPY zero-decimal rounding
    await user.type(titleInput, "Ramen Night");
    await user.selectOptions(currencySelect, "JPY");
    await user.type(amountInput, "7200.49");

    const liveSummary = screen.getByLabelText(/live split/i);
    expect(within(liveSummary).getByText(formatCurrency(7200, "JPY"))).toBeInTheDocument();
    expect(within(liveSummary).getAllByText(formatCurrency(3600, "JPY"))).toHaveLength(2);

    await user.click(screen.getByRole("button", { name: /save bill/i }));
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

    await user.click(screen.getByRole("button", { name: /save bill/i }));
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

    await user.click(screen.getByRole("button", { name: /save bill/i }));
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
    await user.click(screen.getByRole("button", { name: /save bill/i }));
    await waitFor(() => expect(mockMutateAsync).toHaveBeenCalledTimes(1));
    expect(mockMutateAsync.mock.calls[0]?.[0]).toMatchObject({
      paidBy: "Maya Chen",
      participants: expect.arrayContaining(["Maya Chen"]),
    });

    mockMutateAsync.mockClear();
    split.unmount();
    mockCreatorState.userName = null;
    mockCreatorState.handle = null;
    const scan = renderWithQuery(<ScanPage />, client);
    mockCreatorState.userName = "Maya Chen";
    mockCreatorState.handle = "@maya";
    scan.rerender(
      <QueryClientProvider client={client}>
        <ScanPage />
      </QueryClientProvider>,
    );
    await user.type(screen.getByLabelText("Merchant"), "Hydrated receipt");
    await user.type(screen.getByLabelText("Item 1 name"), "Gyoza");
    await user.type(screen.getByLabelText("Item 1 amount"), "12");
    await user.click(screen.getByRole("button", { name: /confirm itemized split/i }));
    await waitFor(() => expect(mockMutateAsync).toHaveBeenCalledTimes(1));
    const saved = mockMutateAsync.mock.calls[0]?.[0];
    expect(saved).toMatchObject({
      paidBy: "Maya Chen",
      participants: expect.arrayContaining(["Maya Chen"]),
    });
    // The first item was assigned before the name loaded; the creator must still share it.
    expect(saved?.splits?.find((s) => s.participant === "Maya Chen")?.amount).toBe(6);
    expect(saved?.splits?.find((s) => s.participant === "Friend")?.amount).toBe(6);
  });

  it("3. enforces pre-submit Exact/Percent validation without silent rounding drift and isolates mode inputs", async () => {
    const user = userEvent.setup();
    renderWithQuery(<SplitPage />);

    await user.type(screen.getByLabelText(/description/i), "Dinner");
    await user.type(screen.getByLabelText(/^amount$/i), "30");

    const saveBtn = screen.getByRole("button", { name: /save bill/i });
    expect(saveBtn).toBeEnabled();

    // Exact mode: 14.99 + 14.99 != 30.00 must NOT silently drift to 15.00 + 15.00
    await user.click(screen.getByRole("button", { name: "Unequal" }));
    expect(screen.getByRole("button", { name: "Amount ($)" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );

    const mayaExact = screen.getByLabelText("Maya Chen amount");
    const friendExact = screen.getByLabelText("Friend amount");
    await user.type(mayaExact, "14.99");
    await user.type(friendExact, "14.99");

    expect(screen.getByRole("alert")).toHaveTextContent(/30\.00/);
    expect(screen.getByText("$0.02 left")).toBeInTheDocument();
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
    expect(screen.getByText("Matches $30.00 · 100%")).toBeInTheDocument();

    // Switch to Percent mode -> typed amounts carry over as percentages, rounding remainder on the last member
    await user.click(screen.getByRole("button", { name: "Percentage (%)" }));
    expect(screen.getByRole("button", { name: "Percentage (%)" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );

    const mayaPct = screen.getByLabelText("Maya Chen percentage") as HTMLInputElement;
    const friendPct = screen.getByLabelText("Friend percentage") as HTMLInputElement;
    expect(mayaPct.value).toBe("49.97");
    expect(friendPct.value).toBe("50.03");
    expect(saveBtn).toBeEnabled();
    await user.clear(mayaPct);
    await user.clear(friendPct);

    // Invalid sum 40 + 40 = 80
    await user.type(mayaPct, "40");
    await user.type(friendPct, "40");
    expect(screen.getByRole("alert")).toHaveTextContent(/80/);
    expect(screen.getByText("20% left")).toBeInTheDocument();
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
    // Percent -> Amount -> Percent round-trips the typed shares
    await user.click(screen.getByRole("button", { name: "Amount ($)" }));
    expect((screen.getByLabelText("Maya Chen amount") as HTMLInputElement).value).toBe("21");
    expect((screen.getByLabelText("Friend amount") as HTMLInputElement).value).toBe("9");
    await user.click(screen.getByRole("button", { name: "Percentage (%)" }));
    expect((screen.getByLabelText("Maya Chen percentage") as HTMLInputElement).value).toBe("70");
    expect((screen.getByLabelText("Friend percentage") as HTMLInputElement).value).toBe("30");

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
    const deferred = createDeferred<{ id: string; title: string; shareToken: null }>();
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

    const saveBtn = screen.getByRole("button", { name: /save bill/i });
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

    deferred.resolve({ id: "bill-1", title: "Kyoto Hotel", shareToken: null });
    await waitFor(() => {
      expect(screen.getByRole("status")).toHaveTextContent(/split saved/i);
    });
    expect(screen.getByRole("button", { name: "Share bill" })).toBeInTheDocument();

    // Mutation error visibility
    mockMutateAsync.mockRejectedValueOnce(new Error("API unavailable"));
    await user.click(screen.getByRole("button", { name: /save bill/i }));
    await waitFor(() => {
      expect(screen.getByRole("alert")).toHaveTextContent("API unavailable");
    });
    expect(screen.getByRole("button", { name: /save bill/i })).toBeEnabled();
  });

  async function fillItems(
    user: ReturnType<typeof userEvent.setup>,
    items: ReadonlyArray<readonly [string, string]>,
  ) {
    for (const [index, [name, amount]] of items.entries()) {
      if (index > 0) await user.click(screen.getByRole("button", { name: "Add item" }));
      // Paste instead of typing per character: four items typed key by key nears the 5s limit.
      await user.click(screen.getByLabelText(`Item ${index + 1} name`));
      await user.paste(name);
      await user.click(screen.getByLabelText(`Item ${index + 1} amount`));
      await user.paste(amount);
    }
  }

  const ICHIRAN = [
    ["Tonkotsu Ramen", "1200"],
    ["Tonkotsu Ramen", "1200"],
    ["Gyoza", "2000"],
    ["Edamame", "2000"],
  ] as const;

  it("5. starts empty: one blank item, the user's currency, a hint, and no samples", () => {
    localStorage.setItem("splitly_currency", "JPY");
    renderWithQuery(<ScanPage />);

    expect(screen.getByRole("heading", { name: "Itemized split" })).toBeInTheDocument();
    expect(screen.getByText("Add the first item from your receipt.")).toBeInTheDocument();
    expect((screen.getByLabelText("Currency") as HTMLSelectElement).value).toBe("JPY");
    expect((screen.getByLabelText("Merchant") as HTMLInputElement).value).toBe("");
    expect((screen.getByLabelText("Item 1 name") as HTMLInputElement).value).toBe("");
    expect((screen.getByLabelText("Item 1 amount") as HTMLInputElement).value).toBe("");
    expect(screen.queryByLabelText("Item 2 name")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^remove item/i })).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/sample receipt/i)).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/upload receipt/i)).not.toBeInTheDocument();
  });

  it("6. adds items with focus on the new name, removes them, and keeps at least one row", async () => {
    const user = userEvent.setup();
    renderWithQuery(<ScanPage />);

    await user.type(screen.getByLabelText("Item 1 name"), "Gyoza");
    expect(screen.queryByText("Add the first item from your receipt.")).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Add item" }));
    expect(screen.getByLabelText("Item 2 name")).toHaveFocus();

    expect(screen.getByRole("button", { name: "Remove Gyoza" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Remove item 2" })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Remove Gyoza" }));

    expect(screen.queryByDisplayValue("Gyoza")).not.toBeInTheDocument();
    expect(screen.getByLabelText("Item 1 name")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^remove item/i })).not.toBeInTheDocument();
  });

  it("6b. offers Share bill right after a receipt is saved", async () => {
    const user = userEvent.setup();
    mockMutateAsync.mockResolvedValueOnce({
      id: "bill-2",
      title: "Ichiran Shibuya",
      shareToken: null,
    });
    renderWithQuery(<ScanPage />);
    await user.type(screen.getByLabelText("Merchant"), "Ichiran Shibuya");
    await fillItems(user, [["Gyoza", "2000"]]);

    expect(screen.queryByRole("button", { name: "Share bill" })).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /confirm itemized split/i }));

    expect(await screen.findByRole("status")).toHaveTextContent("Receipt saved.");
    expect(screen.getByRole("button", { name: "Share bill" })).toBeInTheDocument();
  });

  it("6c. /split removes a participant and refuses a name that differs only in case", async () => {
    const user = userEvent.setup();
    renderWithQuery(<SplitPage />);
    await user.type(screen.getByLabelText(/description/i), "Dinner");
    await user.type(screen.getByLabelText(/^amount$/i), "30");
    await user.type(screen.getByLabelText(/add participant/i), "Ann{enter}");
    await user.type(screen.getByLabelText(/add participant/i), "ann{enter}");
    expect(screen.getByText("Participant already exists.")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Remove Friend" }));
    await user.click(screen.getByRole("button", { name: /save bill/i }));

    await waitFor(() => expect(mockMutateAsync).toHaveBeenCalledTimes(1));
    expect(mockMutateAsync.mock.calls[0]?.[0]).toMatchObject({
      participants: ["Maya Chen", "Ann"],
      splits: [
        { participant: "Maya Chen", amount: 15 },
        { participant: "Ann", amount: 15 },
      ],
    });
  });

  it("6d. /split only offers groups the user owns; shared groups are read-only", () => {
    const group = (name: string, role: "owner" | "member") => ({
      id: name,
      name,
      members: ["Friend"],
      currencies: [],
      billCount: 0,
      netBalanceDisplay: 0,
      totalSpendDisplay: 0,
      transfers: [],
      role,
    });
    renderWithQuery(
      <SplitPage groups={[group("Flat 4B", "owner"), group("Goa Trip", "member")]} />,
    );
    const options = within(screen.getByLabelText(/squad selector/i)).getAllByRole("option");
    expect(options.map((option) => option.textContent)).toEqual(["No group", "Flat 4B"]);
  });

  it("6e. /split keeps one self entry when a group lists you under other aliases", async () => {
    const user = userEvent.setup();
    const flat = {
      id: "flat",
      name: "Flat 4B",
      members: ["maya", "Rohan", "Maya Chen"],
      currencies: [],
      billCount: 0,
      netBalanceDisplay: 0,
      totalSpendDisplay: 0,
      transfers: [],
      role: "owner" as const,
    };
    renderWithQuery(<SplitPage groups={[flat]} />);
    await user.selectOptions(screen.getByLabelText(/squad selector/i), "Flat 4B");
    const payer = screen.getByLabelText("Paid by") as HTMLSelectElement;
    expect([...payer.options].map((option) => option.value)).toEqual(["maya", "Rohan"]);
    expect(payer.value).toBe("maya");
  });

  it("6f. /split previews typed unequal shares, percent as money, while they don't add up", async () => {
    const user = userEvent.setup();
    renderWithQuery(<SplitPage />);
    await user.type(screen.getByLabelText("Amount"), "200");
    await user.click(screen.getByRole("button", { name: "Unequal" }));
    await user.click(screen.getByRole("button", { name: /Percentage/ }));
    await user.type(screen.getByLabelText("Friend percentage"), "40");
    const live = screen.getByRole("region", { name: "Live split" });
    expect(within(live).getByText(formatCurrency(80, "USD"))).toBeInTheDocument();
    expect(within(live).getByText(formatCurrency(0, "USD"))).toBeInTheDocument();
  });

  it("7. manages participants, active pill, item assignment toggles, and proportional tax/tip calculation", async () => {
    const user = userEvent.setup();
    localStorage.setItem("splitly_currency", "JPY");
    renderWithQuery(<ScanPage />);
    await fillItems(user, ICHIRAN);
    await user.clear(screen.getByLabelText(/^tax$/i));
    await user.type(screen.getByLabelText(/^tax$/i), "640");
    await user.clear(screen.getByLabelText(/^tip$/i));
    await user.type(screen.getByLabelText(/^tip$/i), "160");
    expect(screen.getAllByText(formatCurrency(7200, "JPY")).length).toBeGreaterThan(0);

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

    // Kenji takes Gyoza and Edamame; Maya keeps only the ramen
    await user.click(kenjiPill);
    const toggleButtons = screen.getAllByRole("button", { name: /toggle .* assignment/i });
    expect(toggleButtons).toHaveLength(4);
    await user.click(toggleButtons[2]!);
    await user.click(toggleButtons[3]!);
    await user.click(mayaPill);
    await user.click(toggleButtons[2]!);
    await user.click(toggleButtons[3]!);

    // Maya: 2400/6400 of subtotal -> 2700 of 7200 JPY including proportional tax/tip
    const expected = computeItemizedSplits({
      totalAmount: 7200,
      currency: "JPY",
      items: [
        { id: "a", name: "Tonkotsu Ramen", amount: 1200, participants: ["Maya Chen"] },
        { id: "b", name: "Tonkotsu Ramen", amount: 1200, participants: ["Maya Chen"] },
        { id: "c", name: "Gyoza", amount: 2000, participants: ["Kenji"] },
        { id: "d", name: "Edamame", amount: 2000, participants: ["Kenji"] },
      ],
    });
    expect(expected.splits.find((s) => s.participant === "Maya Chen")?.amount).toBe(2700);
    expect(expected.splits.find((s) => s.participant === "Kenji")?.amount).toBe(4500);

    const yourShareSection = screen.getByLabelText(/your share/i);
    expect(within(yourShareSection).getByText(formatCurrency(2700, "JPY"))).toBeInTheDocument();
    const sharesList = screen.getByLabelText(/per-person shares/i);
    expect(within(sharesList).getByText(formatCurrency(2700, "JPY"))).toBeInTheDocument();
    expect(within(sharesList).getByText(formatCurrency(4500, "JPY"))).toBeInTheDocument();
  });

  it("8. explains each blocked save and submits schema-valid itemized payloads in USD and KRW", async () => {
    const user = userEvent.setup();
    localStorage.setItem("splitly_currency", "USD");
    renderWithQuery(<ScanPage />);
    const saveBtn = screen.getByRole("button", { name: /confirm itemized split/i });

    // Blank item -> no alert until the user tries to save
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    await user.click(saveBtn);
    expect(screen.getByRole("alert")).toHaveTextContent("Give every item a name and an amount.");

    // A name without an amount is still blocked
    await user.type(screen.getByLabelText("Item 1 name"), "Turkey sub");
    await user.click(saveBtn);
    expect(screen.getByRole("alert")).toHaveTextContent("Give every item a name and an amount.");
    await user.type(screen.getByLabelText("Item 1 amount"), "8");

    // Unassigned item
    const activeGroup = screen.getByRole("group", { name: /active participant/i });
    const toggle = screen.getByRole("button", { name: /toggle turkey sub assignment/i });
    await user.click(toggle); // remove Maya Chen
    await user.click(within(activeGroup).getByRole("button", { name: "Friend" }));
    await user.click(toggle); // remove Friend
    await user.click(saveBtn);
    expect(screen.getByRole("alert")).toHaveTextContent("Assign every item before saving.");

    // No participants
    await user.click(screen.getByRole("button", { name: "Remove Maya Chen" }));
    await user.click(screen.getByRole("button", { name: "Remove Friend" }));
    await user.click(saveBtn);
    expect(screen.getByRole("alert")).toHaveTextContent("Add at least one participant.");

    // Missing merchant
    const addInput = screen.getByLabelText(/add participant/i);
    await user.type(addInput, "Maya Chen{enter}");
    await user.type(addInput, "Observer{enter}");
    await user.click(within(activeGroup).getByRole("button", { name: "Maya Chen" }));
    await user.click(screen.getByRole("button", { name: /toggle turkey sub assignment/i }));
    await user.click(saveBtn);
    expect(screen.getByRole("alert")).toHaveTextContent("Add the merchant name.");
    expect(mockMutateAsync).not.toHaveBeenCalled();

    // Valid USD bill
    await user.type(screen.getByLabelText("Merchant"), "Subway");
    await user.click(screen.getByRole("button", { name: "Add item" }));
    await user.type(screen.getByLabelText("Item 2 name"), "Soda");
    await user.type(screen.getByLabelText("Item 2 amount"), "3");
    // New items start assigned to everyone; give the soda to Maya only.
    await user.click(within(activeGroup).getByRole("button", { name: "Observer" }));
    await user.click(screen.getByRole("button", { name: /toggle soda assignment/i }));
    await user.selectOptions(screen.getByLabelText(/paid by/i), "Maya Chen");
    await user.selectOptions(screen.getByLabelText(/category/i), "meal");
    await user.type(screen.getByLabelText(/group/i), "  Lunch  ");
    await user.click(saveBtn);

    await waitFor(() => expect(mockMutateAsync).toHaveBeenCalledTimes(1));
    const usdPayload = mockMutateAsync.mock.calls[0]?.[0];
    expect(usdPayload).toMatchObject({
      title: "Subway",
      totalAmount: 11,
      currency: "USD",
      paidBy: "Maya Chen",
      participants: ["Maya Chen", "Observer"],
      splitMode: "exact",
      category: "meal",
      group: "Lunch",
      splits: [
        { participant: "Maya Chen", amount: 11, settled: false },
        { participant: "Observer", amount: 0, settled: false },
      ],
    });
    // Items only drive the split; they are not sent with the bill.
    expect(usdPayload).not.toHaveProperty("items");
    expect(createBillSchema.safeParse(usdPayload).success).toBe(true);

    // Same items in KRW
    mockMutateAsync.mockClear();
    await user.selectOptions(screen.getByLabelText("Currency"), "KRW");
    await user.click(saveBtn);
    await waitFor(() => expect(mockMutateAsync).toHaveBeenCalledTimes(1));
    const krwPayload = mockMutateAsync.mock.calls[0]?.[0];
    expect(krwPayload).toMatchObject({ title: "Subway", totalAmount: 11, currency: "KRW" });
    expect(createBillSchema.safeParse(krwPayload).success).toBe(true);
  });
});
