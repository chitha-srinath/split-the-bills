// @vitest-environment jsdom
import type { ReactNode } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  SUPPORTED_CURRENCIES,
  computeBillSplits,
  createBillSchema,
  formatCurrency,
  isSelfParticipant,
  resolveSelfAliases,
  type Bill,
  type CreateBillInput,
} from "@bill-splitter/core";

type LeaveGuard = {
  shouldBlockFn: (move: { next: { pathname: string } }) => boolean;
  enableBeforeUnload: () => boolean;
};
const leaveGuard = vi.hoisted(() => ({ current: null as unknown })) as { current: LeaveGuard };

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
    useBlocker: (options: LeaveGuard) => void (leaveGuard.current = options),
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

const mockGoBack = vi.hoisted(() => vi.fn());
vi.mock("../hooks/use-go-back", () => ({ useGoBack: () => mockGoBack }));

// jsdom can't decode images.
vi.mock("../lib/image", () => ({
  imageFileToDataUrl: async () => "data:image/jpeg;base64,AAAA",
}));

import { SplitPage } from "../routes/split";
import { toRequest } from "./fetch-call";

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

const payerGroup = () => screen.getByRole("group", { name: "Paid by" });
const payer = () => within(payerGroup()).getByRole("button", { pressed: true });
/** The Members card: each person with their share. */
const membersCard = () =>
  screen.getByRole("heading", { name: /^Members/ }).closest<HTMLElement>("section")!;

describe("ST-011 SplitPage RTL suite", () => {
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
    expect(registeredRoutePaths).not.toContain("/scan");

    const titleInput = screen.getByLabelText(/description/i);
    const amountInput = screen.getByLabelText(/^amount$/i);
    const currencySelect = screen.getByLabelText(/currency/i);
    const groupInput = screen.getByLabelText(/group/i);
    const categorySelect = screen.getByLabelText(/category/i);
    const addParticipantInput = screen.getByLabelText(/add participant/i);

    expect(titleInput).toBeInTheDocument();
    expect(amountInput).toBeInTheDocument();
    expect(payerGroup()).toBeInTheDocument();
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

    const liveSummary = membersCard();
    expect(screen.getByText(`Matches ${formatCurrency(7200, "JPY")} · 100%`)).toBeInTheDocument();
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
    await user.type(titleInput, "Ramen Night"); // a saved bill clears the form
    await user.selectOptions(currencySelect, "KRW");
    await user.clear(amountInput);
    await user.type(amountInput, "10000.49");
    expect(screen.getByText(`Matches ${formatCurrency(10000, "KRW")} · 100%`)).toBeInTheDocument();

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
    await user.type(titleInput, "Ramen Night");
    await user.selectOptions(currencySelect, "USD");
    await user.clear(amountInput);
    await user.type(amountInput, "12.345");
    expect(screen.getByText(`Matches ${formatCurrency(12.35, "USD")} · 100%`)).toBeInTheDocument();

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
    expect(payer()).toHaveTextContent("You");

    // Simulate asynchronous session hydration resolving creatorName -> "Maya Chen"
    mockCreatorState.userName = "Maya Chen";
    mockCreatorState.handle = "@maya";
    rerender(
      <QueryClientProvider client={client}>
        <SplitPage />
      </QueryClientProvider>,
    );

    await waitFor(() => {
      expect(payer()).toHaveTextContent("Maya Chen");
    });

    const addInput = screen.getByLabelText(/add participant/i);
    await user.type(addInput, "Alex{enter}");
    expect(mockMutateAsync).not.toHaveBeenCalled();

    // Duplicate participant rejected explicitly
    await user.type(addInput, "Alex");
    await user.click(screen.getByRole("button", { name: /^add$/i }));
    expect(screen.getByRole("alert")).toHaveTextContent(/already/i);

    await user.click(within(payerGroup()).getByRole("button", { name: "Alex" }));
    expect(payer()).toHaveTextContent("Alex");

    const amountInput = screen.getByLabelText(/^amount$/i);
    await user.type(amountInput, "100");

    const expectedSplits = computeBillSplits({
      totalAmount: 100,
      currency: "USD",
      participants: ["Maya Chen", "Friend", "Alex"],
      paidBy: "Alex",
      splitMode: "equal",
    });

    const liveSummary = membersCard();
    for (const split of expectedSplits) {
      expect(within(liveSummary).getByText(split.participant)).toBeInTheDocument();
    }
    expect(within(liveSummary).getAllByText("$33.34")).toHaveLength(1);
    expect(within(liveSummary).getAllByText("$33.33")).toHaveLength(2);

    await user.clear(amountInput);
    await user.type(amountInput, "120");
    expect(within(liveSummary).getAllByText("$40.00")).toHaveLength(3);
  });

  it("keeps the hydrated creator as payer", async () => {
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

    const liveSummary = membersCard();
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

    // Switch to Percent mode -> typed amounts carry over as percentages that still add up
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
    await user.click(within(payerGroup()).getByRole("button", { name: "Alex" }));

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
    expect(await screen.findByRole("button", { name: "Share bill" })).toBeInTheDocument();

    // Mutation error visibility, on a next bill: the saved one is cleared from the form.
    await user.type(screen.getByLabelText(/description/i), "Ryokan");
    await user.type(screen.getByLabelText(/^amount$/i), "9000");
    mockMutateAsync.mockRejectedValueOnce(new Error("API unavailable"));
    await user.click(screen.getByRole("button", { name: /save bill/i }));
    await waitFor(() => {
      expect(screen.getByRole("alert")).toHaveTextContent("API unavailable");
    });
    expect(screen.getByRole("button", { name: /save bill/i })).toBeEnabled();
  });

  it("4a. clears a saved new bill from the form, so a second press can't add it twice", async () => {
    const user = userEvent.setup();
    renderWithQuery(<SplitPage />);
    await user.type(screen.getByLabelText(/description/i), "Dinner");
    await user.type(screen.getByLabelText(/^amount$/i), "40");
    await user.click(screen.getByRole("button", { name: "Unequal" }));
    await user.type(screen.getByLabelText("Maya Chen amount"), "10");
    await user.type(screen.getByLabelText("Friend amount"), "30");
    const save = screen.getByRole("button", { name: /save bill/i });
    await user.click(save);

    expect(await screen.findByRole("button", { name: "Share bill" })).toBeInTheDocument();
    expect(screen.getByLabelText(/description/i)).toHaveValue("");
    expect(screen.getByLabelText(/^amount$/i)).toHaveValue("");
    expect(screen.getByLabelText("Friend amount")).toHaveValue("");
    expect(save).toBeDisabled();
    await user.click(save);
    expect(mockMutateAsync).toHaveBeenCalledTimes(1);
  });

  it("4c. saving again after a lost reply repeats the request id; the next bill gets a new one", async () => {
    const user = userEvent.setup();
    renderWithQuery(<SplitPage />);
    const saveDinner = async () => {
      await user.click(screen.getByRole("button", { name: /save bill/i }));
    };
    await user.type(screen.getByLabelText(/description/i), "Dinner");
    await user.type(screen.getByLabelText(/^amount$/i), "40");
    mockMutateAsync.mockRejectedValueOnce(new Error("Could not reach Splinzu"));
    await saveDinner();
    expect(await screen.findByRole("alert")).toHaveTextContent("Could not reach");
    await saveDinner();
    await screen.findByRole("button", { name: "Share bill" });
    await user.type(screen.getByLabelText(/description/i), "Taxi");
    await user.type(screen.getByLabelText(/^amount$/i), "10");
    await saveDinner();
    await waitFor(() => expect(mockMutateAsync).toHaveBeenCalledTimes(3));
    const [lost, again, next] = mockMutateAsync.mock.calls.map(([input]) => input.requestId);
    expect(lost).toMatch(/^[\w-]{8,64}$/);
    expect(again).toBe(lost);
    expect(next).not.toBe(lost);
  });

  it("4d. asks before leaving with a typed bill, but not when empty, saved or signed out", async () => {
    const user = userEvent.setup();
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
    const blocks = (pathname = "/groups") =>
      leaveGuard.current.shouldBlockFn({ next: { pathname } });
    renderWithQuery(<SplitPage />);
    expect(blocks()).toBe(false);
    expect(leaveGuard.current.enableBeforeUnload()).toBe(false);

    await user.type(screen.getByLabelText(/description/i), "Dinner");
    await user.type(screen.getByLabelText(/^amount$/i), "40");
    expect(blocks()).toBe(true);
    expect(leaveGuard.current.enableBeforeUnload()).toBe(true);
    expect(blocks("/auth")).toBe(false);
    confirm.mockReturnValue(true);
    expect(blocks()).toBe(false);

    confirm.mockReturnValue(false);
    await user.click(screen.getByRole("button", { name: /save bill/i }));
    await screen.findByRole("button", { name: "Share bill" });
    expect(blocks()).toBe(false);
  });

  it("4e. asks before leaving a changed bill, but not once it is saved or deleted", async () => {
    const user = userEvent.setup();
    const confirm = vi.spyOn(window, "confirm");
    const blocks = () => {
      confirm.mockReturnValue(false);
      return leaveGuard.current.shouldBlockFn({ next: { pathname: "/groups" } });
    };
    const bill: Bill = {
      id: "b1",
      title: "Dinner",
      totalAmount: 40,
      currency: "USD",
      paidBy: "Maya Chen",
      participants: ["Maya Chen", "Friend"],
      splitMode: "equal",
      splits: [
        { participant: "Maya Chen", amount: 20, settled: true },
        { participant: "Friend", amount: 20, settled: false },
      ],
      createdAt: "2026-12-01T00:00:00.000Z",
    } as Bill;
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) =>
      toRequest(input, init).method === "DELETE"
        ? new Response(null, { status: 204 })
        : Response.json({ ...bill, title: "Late dinner" }),
    );
    renderWithQuery(<SplitPage editing={bill} />);
    expect(blocks()).toBe(false);

    const title = screen.getByLabelText(/description/i);
    await user.clear(title);
    await user.type(title, "Late dinner");
    expect(blocks()).toBe(true);
    await user.click(screen.getByRole("button", { name: /save changes/i }));
    await waitFor(() => expect(blocks()).toBe(false));

    await user.type(title, "!");
    expect(blocks()).toBe(true);
    // Deleting goes back by itself, which must not ask about the typed change.
    let blockedOnDelete: boolean | undefined;
    mockGoBack.mockImplementationOnce(() => (blockedOnDelete = blocks()));
    confirm.mockReturnValue(true);
    await user.click(screen.getByRole("button", { name: /delete bill/i }));
    await waitFor(() => expect(blockedOnDelete).toBe(false));
  });

  it("4b. saving again after a photo failed updates the bill instead of adding it twice", async () => {
    const user = userEvent.setup();
    const calls: string[] = [];
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const request = toRequest(input, init);
      const call = `${request.method} ${new URL(request.url).pathname}`;
      const firstUpload = call.endsWith("/photos/upload") && !calls.includes(call);
      calls.push(call);
      if (firstUpload) return Response.json({ error: "Storage is down" }, { status: 500 });
      return Response.json(
        call.endsWith("/photos/upload") ? { upload: null } : { id: "bill-new", photos: [] },
      );
    });
    renderWithQuery(<SplitPage />);
    await user.type(screen.getByLabelText(/description/i), "Dinner");
    await user.type(screen.getByLabelText(/^amount$/i), "40");
    await user.upload(
      screen.getByLabelText(/upload bill images/i),
      new File(["x"], "receipt.jpg", { type: "image/jpeg" }),
    );
    await screen.findByRole("img", { name: "New receipt photo 1" });

    await user.click(screen.getByRole("button", { name: /save bill/i }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Storage is down");
    await user.click(screen.getByRole("button", { name: /save bill/i }));
    await waitFor(() => expect(calls).toContain("POST /api/bills/bill-new/photos"));

    expect(mockMutateAsync).toHaveBeenCalledTimes(1);
    expect(calls).toContain("PUT /api/bills/bill-new");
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

  it("6c-2. /split won't add you twice under your @handle or as You", async () => {
    const user = userEvent.setup();
    renderWithQuery(<SplitPage />);
    await user.type(screen.getByLabelText(/description/i), "Dinner");
    await user.type(screen.getByLabelText(/^amount$/i), "30");
    for (const alias of ["@maya", "You"]) {
      await user.type(screen.getByLabelText(/add participant/i), `${alias}{enter}`);
      expect(screen.getByText("You're already added.")).toBeInTheDocument();
    }
    // Removed and added back by handle, you go on the bill by your name.
    await user.click(screen.getByRole("button", { name: "Remove Maya Chen" }));
    await user.type(screen.getByLabelText(/add participant/i), "@maya{enter}");
    await user.click(screen.getByRole("button", { name: /save bill/i }));
    await waitFor(() => expect(mockMutateAsync).toHaveBeenCalledTimes(1));
    expect(mockMutateAsync.mock.calls[0]?.[0].participants).toEqual(["Friend", "Maya Chen"]);
  });

  it("6c-3. /split adds you back to your own group under the name it lists you by", async () => {
    const user = userEvent.setup();
    const group = {
      id: "Flat",
      name: "Flat",
      members: ["Friend", "@maya"],
      currencies: [],
      billCount: 0,
      netBalanceDisplay: 0,
      totalSpendDisplay: 0,
      transfers: [],
      role: "owner" as const,
    };
    renderWithQuery(<SplitPage groups={[group]} />);
    await user.selectOptions(screen.getByLabelText(/squad selector/i), "Flat");
    await user.type(screen.getByLabelText(/description/i), "Rent");
    await user.type(screen.getByLabelText(/^amount$/i), "30");
    await user.click(screen.getByRole("button", { name: "Remove @maya" }));
    await user.type(screen.getByLabelText(/add participant/i), "You{enter}");
    await user.click(screen.getByRole("button", { name: /save bill/i }));
    await waitFor(() => expect(mockMutateAsync).toHaveBeenCalledTimes(1));
    expect(mockMutateAsync.mock.calls[0]?.[0].participants).toEqual(["Friend", "@maya"]);
  });

  it("6d. /split files a bill in a shared group by id, as the member name you're linked to", async () => {
    const user = userEvent.setup();
    const group = (name: string, role: "owner" | "member") => ({
      id: role === "member" ? "s-0123456789abcdef01234567" : name,
      name,
      members: ["Friend", "Mayu"],
      ...(role === "member" ? { ownerName: "Ravi", selfName: "Mayu" } : {}),
      currencies: [],
      billCount: 0,
      netBalanceDisplay: 0,
      totalSpendDisplay: 0,
      transfers: [],
      role,
    });
    renderWithQuery(
      <SplitPage groups={[group("Goa Trip", "owner"), group("Goa Trip", "member")]} />,
    );
    const options = within(screen.getByLabelText(/squad selector/i)).getAllByRole("option");
    expect(options.map((option) => option.textContent)).toEqual([
      "No group",
      "Goa Trip",
      "Goa Trip (Ravi)",
    ]);
    await user.selectOptions(screen.getByLabelText(/squad selector/i), "Goa Trip (Ravi)");
    await user.type(screen.getByLabelText("Amount"), "30");
    await user.type(screen.getByLabelText("Description"), "Taxi");
    await user.click(screen.getByRole("button", { name: /save bill/i }));
    await waitFor(() => expect(mockMutateAsync).toHaveBeenCalledTimes(1));
    expect(mockMutateAsync.mock.calls[0]?.[0]).toMatchObject({
      group: "Goa Trip",
      sharedGroupId: "s-0123456789abcdef01234567",
      participants: ["Mayu", "Friend"],
      paidBy: "Mayu",
    });
  });

  it("6d2. /split won't save into a shared group you lost while the form was open", async () => {
    const user = userEvent.setup();
    const shared = {
      id: "s-0123456789abcdef01234567",
      name: "Goa Trip",
      members: ["Friend", "Mayu"],
      ownerName: "Ravi",
      selfName: "Mayu",
      currencies: [],
      billCount: 0,
      netBalanceDisplay: 0,
      totalSpendDisplay: 0,
      transfers: [],
      role: "member" as const,
    };
    const page = (groups: (typeof shared)[]) => (
      <QueryClientProvider client={client}>
        <SplitPage groups={groups} />
      </QueryClientProvider>
    );
    const client = new QueryClient();
    const { rerender } = render(page([shared]));
    const picker = screen.getByLabelText(/squad selector/i);
    await user.selectOptions(picker, "Goa Trip (Ravi)");
    await user.type(screen.getByLabelText("Amount"), "30");
    await user.type(screen.getByLabelText("Description"), "Taxi");
    rerender(page([]));
    expect(picker).toHaveDisplayValue("Unavailable group");
    await user.click(screen.getByRole("button", { name: /save bill/i }));
    expect(screen.getByText(/That group isn't available/)).toBeInTheDocument();
    expect(mockMutateAsync).not.toHaveBeenCalled();
    await user.selectOptions(picker, "No group");
    await user.click(screen.getByRole("button", { name: /save bill/i }));
    await waitFor(() => expect(mockMutateAsync).toHaveBeenCalledOnce());
    expect(mockMutateAsync.mock.calls[0]![0]).toMatchObject({ group: null });
  });

  it("6e. /split keeps one self entry when a group lists you under other aliases", async () => {
    const user = userEvent.setup();
    const flat = {
      id: "flat",
      name: "Flat 4B",
      members: ["@maya", "Rohan", "Maya Chen"],
      currencies: [],
      billCount: 0,
      netBalanceDisplay: 0,
      totalSpendDisplay: 0,
      transfers: [],
      role: "owner" as const,
    };
    renderWithQuery(<SplitPage groups={[flat]} />);
    await user.selectOptions(screen.getByLabelText(/squad selector/i), "Flat 4B");
    const payers = within(payerGroup()).getAllByRole("button");
    expect(payers.map((payer) => payer.textContent)).toEqual(["@maya", "Rohan"]);
    expect(payers[0]).toHaveAttribute("aria-pressed", "true");
  });

  it("6g. /split reads a decimal comma in the amount and shares, but never guesses at 1,234", async () => {
    const user = userEvent.setup();
    renderWithQuery(<SplitPage />);
    await user.type(screen.getByLabelText("Description"), "Lunch");
    const amount = screen.getByLabelText("Amount");
    const save = screen.getByRole("button", { name: "Save bill" });
    await user.type(amount, "1,234");
    expect(save).toBeDisabled();
    // Beside the save button, where it can be seen without scrolling.
    expect(save.closest("footer")).toHaveTextContent("Enter the amount as a plain number");
    await user.clear(amount);
    await user.type(amount, "12,50");
    await user.click(screen.getByRole("button", { name: "Unequal" }));
    await user.type(screen.getByLabelText("Maya Chen amount"), "10,25");
    await user.type(screen.getByLabelText("Friend amount"), "2,25");
    await user.click(save);
    await waitFor(() => expect(mockMutateAsync).toHaveBeenCalledOnce());
    const input = mockMutateAsync.mock.calls[0]![0];
    expect(input.totalAmount).toBe(12.5);
    expect(input.splits?.map((split) => split.amount)).toEqual([10.25, 2.25]);
  });

  it("6g. /split never turns a zero share negative when switching to percent", async () => {
    const user = userEvent.setup();
    renderWithQuery(<SplitPage />);
    await user.type(screen.getByLabelText(/^amount$/i), "60");
    for (const name of ["C", "D", "E", "F", "Zero"])
      await user.type(screen.getByLabelText("Add participant"), `${name}{Enter}`);
    await user.click(screen.getByRole("button", { name: "Unequal" }));
    for (const name of ["Maya Chen", "Friend", "C", "D", "E", "F", "Zero"])
      await user.type(screen.getByLabelText(`${name} amount`), name === "Zero" ? "0" : "10");
    await user.click(screen.getByRole("button", { name: "Percentage (%)" }));
    expect(screen.getByLabelText("Zero percentage")).toHaveValue("0");
    expect(screen.getByText("0% left")).toBeInTheDocument();
  });

  it("6f. /split previews typed unequal shares, percent as money, while they don't add up", async () => {
    const user = userEvent.setup();
    renderWithQuery(<SplitPage />);
    await user.type(screen.getByLabelText("Amount"), "200");
    await user.click(screen.getByRole("button", { name: "Unequal" }));
    await user.click(screen.getByRole("button", { name: /Percentage/ }));
    await user.type(screen.getByLabelText("Friend percentage"), "40");
    expect(screen.getByText(formatCurrency(80, "USD"))).toBeInTheDocument();
    expect(screen.getByText(formatCurrency(0, "USD"))).toBeInTheDocument();
  });
});
