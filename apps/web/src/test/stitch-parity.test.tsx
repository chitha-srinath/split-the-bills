import type { ReactNode } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Bill } from "@bill-splitter/core";
import { agoLabel, dayLabel, shortAge } from "../lib/time";
import { ConnectionToasts } from "../components/state-views";

vi.mock("@tanstack/react-router", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@tanstack/react-router")>();
  return {
    ...actual,
    createFileRoute: () => (config: object) => config,
    useNavigate: () => vi.fn(),
    Link: ({ children, to }: { children: ReactNode; to: string }) => <a href={to}>{children}</a>,
  };
});
vi.mock("../hooks/use-self-aliases", () => ({
  useSelfAliases: () => ({
    selfAliases: ["you", "maya"],
    isSelf: (name: string) => ["you", "maya"].includes(name.toLowerCase()),
    creatorName: "Maya",
  }),
}));

import { SplitPage } from "../routes/split";

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

function renderWithQuery(ui: ReactNode, client = new QueryClient()) {
  render(<QueryClientProvider client={client}>{ui}</QueryClientProvider>);
  return client;
}

afterEach(() => vi.restoreAllMocks());

describe("time labels from the Stitch screens", () => {
  const now = new Date(2026, 11, 15, 18, 0);
  const at = (...parts: [number, number, number, number?]) =>
    new Date(2026, parts[0], parts[1], parts[2], parts[3] ?? 0).toISOString();

  it("group cards: 2h, 3d, 2w", () => {
    expect(shortAge(at(11, 15, 16), now)).toBe("2h");
    expect(shortAge(at(11, 12, 18), now)).toBe("3d");
    expect(shortAge(at(11, 1, 12), now)).toBe("2w");
    expect(shortAge(at(11, 15, 17, 59), now)).toBe("1m");
  });

  it("owner ledger: Today, Yesterday, then month and day", () => {
    expect(dayLabel(at(11, 15, 9), now)).toBe("Today");
    expect(dayLabel(at(11, 14, 23), now)).toBe("Yesterday");
    expect(dayLabel(at(10, 24, 12), now)).toMatch(/Nov/);
  });

  it("member view: 3h ago, Yesterday, 2d ago", () => {
    expect(agoLabel(at(11, 15, 15), now)).toBe("3h ago");
    expect(agoLabel(at(11, 14, 10), now)).toBe("Yesterday");
    expect(agoLabel(at(11, 13, 10), now)).toBe("2d ago");
  });
});

describe("connection toasts", () => {
  it("shows offline mode, then confirms the sync when the connection returns", async () => {
    const client = renderWithQuery(<ConnectionToasts />);
    client.setQueryData(["groups", "list", "u1", null], [{ id: "a" }, { id: "b" }]);
    act(() => void window.dispatchEvent(new Event("offline")));
    expect(screen.getByRole("status")).toHaveTextContent("Offline mode");
    act(() => void window.dispatchEvent(new Event("online")));
    expect(await screen.findByText("Balances synced across 2 groups")).toBeInTheDocument();
  });
});

describe("editing a bill", () => {
  const bill: Bill = {
    id: "bill-1",
    title: "Beach dinner",
    totalAmount: 90,
    currency: "USD",
    participants: ["Maya", "Ravi", "Zoya"],
    splitAmount: 30,
    paidBy: "Maya",
    splitMode: "exact",
    splits: [
      { participant: "Maya", amount: 30, settled: false },
      { participant: "Ravi", amount: 40, settled: false },
      { participant: "Zoya", amount: 20, settled: true },
    ],
    group: "Goa Trip",
    category: "groceries",
    photos: [],
    createdAt: new Date().toISOString(),
  };

  it("starts from the saved bill and saves it with PUT", async () => {
    const sent: { method: string; path: string; body: unknown }[] = [];
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const request = input instanceof Request ? input : new Request(String(input), init);
      const path = new URL(request.url).pathname;
      const body = request.method === "GET" ? undefined : await request.json();
      sent.push({ method: request.method, path, body });
      return json({ ...bill, ...(body as object) });
    });
    renderWithQuery(<SplitPage editing={bill} />);

    expect(screen.getByRole("heading", { name: "Edit bill" })).toBeInTheDocument();
    expect(screen.getByLabelText("Description")).toHaveValue("Beach dinner");
    expect(screen.getByLabelText("Amount")).toHaveValue("90");
    expect(screen.getByLabelText("Category")).toHaveValue("groceries");
    expect(screen.getByLabelText("Ravi amount")).toHaveValue("40");

    await userEvent.clear(screen.getByLabelText("Description"));
    await userEvent.type(screen.getByLabelText("Description"), "Beach shack dinner");
    await userEvent.click(screen.getByRole("button", { name: "Save changes" }));

    await waitFor(() => expect(sent.some((r) => r.method === "PUT")).toBe(true));
    const put = sent.find((r) => r.method === "PUT")!;
    expect(put.path).toBe("/api/bills/bill-1");
    expect(put.body).toMatchObject({
      title: "Beach shack dinner",
      totalAmount: 90,
      splitMode: "exact",
      group: "Goa Trip",
    });
    expect(await screen.findByRole("button", { name: "Share bill" })).toBeInTheDocument();
  });

  it("settles and reopens anyone's share, for debts you're not part of too", async () => {
    vi.spyOn(window, "confirm").mockReturnValue(true);
    const sent: unknown[] = [];
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const request = input instanceof Request ? input : new Request(String(input), init);
      if (request.method === "PATCH") sent.push(await request.json());
      return json(bill);
    });
    renderWithQuery(<SplitPage editing={{ ...bill, paidBy: "Ravi" }} />);
    expect(screen.queryByRole("button", { name: "Mark as paid: Ravi" })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Mark as paid: Maya" }));
    await userEvent.click(screen.getByRole("button", { name: "Reopen: Zoya" }));
    await waitFor(() =>
      expect(sent).toEqual([
        { participant: "Maya", amount: 30, currency: "USD", paidBy: "Ravi", settled: true },
        { participant: "Zoya", amount: 20, currency: "USD", paidBy: "Ravi", settled: false },
      ]),
    );
  });

  it("asks before saving an edit that makes a paid share unpaid again", async () => {
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
    let puts = 0;
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const request = input instanceof Request ? input : new Request(String(input), init);
      if (request.method === "PUT") puts++;
      return json(bill);
    });
    renderWithQuery(<SplitPage editing={bill} />);
    const save = screen.getByRole("button", { name: "Save changes" });
    // Zoya paid 20. Moving 5 from Ravi to Maya leaves that alone; changing the currency doesn't.
    for (const [name, value] of [
      ["Maya amount", "35"],
      ["Ravi amount", "35"],
    ] as const) {
      await userEvent.clear(screen.getByLabelText(name));
      await userEvent.type(screen.getByLabelText(name), value);
    }
    await userEvent.click(save);
    await waitFor(() => expect(puts).toBe(1));
    expect(confirm).not.toHaveBeenCalled();

    await waitFor(() => expect(save).toBeEnabled());
    await userEvent.selectOptions(screen.getByLabelText("Currency"), "EUR");
    await userEvent.click(save);
    expect(confirm).toHaveBeenCalledWith(expect.stringContaining("unpaid again: Zoya."));
    expect(puts).toBe(1);
  });

  it("offers the optional bill photo upload", () => {
    renderWithQuery(<SplitPage />);
    expect(screen.getByRole("heading", { name: "Bill photos" })).toBeInTheDocument();
    expect(screen.getByLabelText("Upload bill images")).toHaveAttribute("accept", "image/*");
  });
});
