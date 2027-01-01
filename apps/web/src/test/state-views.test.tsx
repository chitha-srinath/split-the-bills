import { convertCurrency, formatCurrency, type Bill } from "@bill-splitter/core";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, render, renderHook, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ComponentType, ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Toasts } from "../components/state-views";
import { useSettle } from "../hooks/use-settle";
import { dismissToast, useToastStore } from "../lib/toast";
import { Route as GroupRoute } from "../routes/groups.$groupId";
import { Route as GroupsRoute } from "../routes/groups.index";
import { Route as HomeRoute } from "../routes/index";
import { Route as SplitRoute } from "../routes/split";
import { toRequest } from "./fetch-call";

let search: { groupId?: string; billId?: string; sort?: string } = {};

vi.mock("../lib/auth-client", () => ({
  authClient: {
    useSession: () => ({ data: { user: { id: "user-1", name: "Maya" } }, isPending: false }),
  },
  useAuthSetupPending: () => false,
}));

vi.mock("@tanstack/react-router", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@tanstack/react-router")>();
  return {
    ...actual,
    createFileRoute:
      () =>
      <TConfig extends object>(config: TConfig) => ({
        ...config,
        useParams: () => ({ groupId: "trip" }),
        useSearch: () => search,
      }),
    Link: ({
      children,
      to,
      "aria-label": label,
    }: {
      children: ReactNode;
      to: string;
      "aria-label"?: string;
    }) => (
      <a href={to} aria-label={label}>
        {children}
      </a>
    ),
    useNavigate: () => vi.fn(),
    useBlocker: () => {},
  };
});

const BILL: Bill = {
  id: "bill-1",
  title: "Ichiran dinner",
  totalAmount: 40,
  currency: "USD",
  participants: ["Maya", "Ravi"],
  paidBy: "Maya",
  splitMode: "equal",
  splits: [
    { participant: "Maya", amount: 20, settled: false },
    { participant: "Ravi", amount: 20, settled: false },
  ],
  group: null,
  shareToken: null,
  createdAt: "2026-12-01T12:00:00.000Z",
};

type Reply = (url: string, method: string) => Response | Promise<Response>;
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

function mockApi(reply: Reply) {
  return vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
    const request = toRequest(input, init);
    return reply(new URL(request.url, window.location.origin).pathname, request.method);
  });
}

const profile = { userId: "user-1", handle: null, defaultCurrency: "USD" };

function renderRoute(
  route: unknown,
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } }),
) {
  const Page = (route as { component: ComponentType }).component;
  return render(
    <QueryClientProvider client={client}>
      <Page />
      <Toasts />
    </QueryClientProvider>,
  );
}

afterEach(() => {
  act(dismissToast);
  search = {};
  vi.restoreAllMocks();
});

describe("Loading, empty and error states", () => {
  it("home shows a shimmer skeleton announced as loading", () => {
    mockApi(() => new Promise<Response>(() => {}));
    renderRoute(HomeRoute);
    const status = screen.getByRole("status");
    expect(status).toHaveAttribute("aria-busy", "true");
    expect(status).toHaveTextContent("Loading your workspace…");
    expect(status.querySelectorAll(".shimmer-box").length).toBeGreaterThan(0);
  });

  it("home error offers a retry that reloads the workspace", async () => {
    const user = userEvent.setup();
    let fail = true;
    mockApi((url) => {
      if (url.startsWith("/api/bills"))
        return fail ? json({ error: "down" }, 500) : json({ bills: [] });
      return url.startsWith("/api/groups") ? json([]) : json(profile);
    });
    renderRoute(HomeRoute);
    expect(await screen.findByRole("alert")).toHaveTextContent("Could not load your workspace");
    fail = false;
    await user.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByText("No groups or bills yet")).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("a failed refresh keeps the group's bills on screen", async () => {
    const group = {
      id: "trip",
      name: "Trip",
      role: "owner",
      members: ["Maya", "Ravi"],
      billCount: 1,
      currencies: ["USD"],
      totalSpendDisplay: 40,
      netBalanceDisplay: 20,
      displayCurrency: "USD",
      transfers: [],
    };
    let fail = false;
    mockApi((url) => {
      if (url === "/api/groups/trip")
        return fail ? json({ error: "down" }, 500) : json({ group, bills: [BILL] });
      return url === "/api/friends" ? json({ friends: [] }) : json(profile);
    });
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    renderRoute(GroupRoute, client);
    expect(await screen.findByText("Ichiran dinner")).toBeInTheDocument();
    fail = true;
    await act(() => client.refetchQueries());
    expect(
      client
        .getQueryCache()
        .getAll()
        .some((query) => query.state.status === "error"),
    ).toBe(true);
    expect(screen.getByText("Ichiran dinner")).toBeInTheDocument();
  });

  it.each([
    ["a lost group", GroupRoute, {}, "Can't open this group"],
    ["a bill you can't edit", SplitRoute, { billId: "b1" }, "Can't open this bill"],
    ["adding to a lost group", SplitRoute, { groupId: "gone" }, "Can't open this group"],
  ])("%s says so and leads back to All groups", async (_case, route, params, title) => {
    search = params;
    mockApi((url) =>
      url === "/api/groups"
        ? json([])
        : url === "/api/profile"
          ? json(profile)
          : json({ error: "Not found" }, 404),
    );
    renderRoute(route);
    expect(await screen.findByRole("alert")).toHaveTextContent(title);
    expect(screen.getByRole("link", { name: "All groups" })).toHaveAttribute("href", "/groups");
    expect(screen.queryByRole("button", { name: "Try again" })).not.toBeInTheDocument();
  });

  it("a bill that fails to load for another reason still offers a retry", async () => {
    search = { billId: "b1" };
    mockApi((url) =>
      url.startsWith("/api/bills")
        ? json({ error: "down" }, 500)
        : json(url.startsWith("/api/groups") ? [] : profile),
    );
    renderRoute(SplitRoute);
    expect(await screen.findByRole("alert")).toHaveTextContent("Could not load this bill");
    expect(screen.getByRole("button", { name: "Try again" })).toBeInTheDocument();
  });

  it("a brand-new account sees one empty state with create and add-friend actions", async () => {
    mockApi((url) =>
      url.startsWith("/api/bills")
        ? json({ bills: [] })
        : url.startsWith("/api/groups")
          ? json([])
          : json(profile),
    );
    renderRoute(HomeRoute);
    const empty = (await screen.findByRole("heading", { name: "No groups or bills yet" })).closest(
      "section",
    )!;
    expect(within(empty).getByRole("link", { name: /create group/i })).toHaveAttribute(
      "href",
      "/groups/new",
    );
    expect(within(empty).getByRole("link", { name: /add friends/i })).toHaveAttribute(
      "href",
      "/friends",
    );
    // The header doesn't repeat the card's action.
    expect(screen.getAllByRole("link", { name: /create group/i })).toHaveLength(1);
    expect(screen.queryByText("Recent groups")).not.toBeInTheDocument();
    // Zeroed summary instead of the terracotta balance hero with duplicate actions.
    expect(screen.getByText("No active balances yet")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Net balance" })).toBeInTheDocument();
  });

  it("settles only after the user confirms", async () => {
    const user = userEvent.setup();
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
    const fetchSpy = mockApi((url) =>
      url.startsWith("/api/bills")
        ? json({ bills: [BILL] })
        : json(url.startsWith("/api/groups") ? [] : profile),
    );
    const patches = () =>
      fetchSpy.mock.calls.filter(([input, init]) => toRequest(input, init).method === "PATCH")
        .length;
    renderRoute(HomeRoute);
    const settle = await screen.findByRole("button", { name: /settle ichiran dinner for ravi/i });
    await user.click(settle);
    expect(confirm).toHaveBeenCalledWith(`Mark Ravi's $20.00 for "Ichiran dinner" as paid?`);
    expect(patches()).toBe(0);
    confirm.mockReturnValue(true);
    await user.click(settle);
    await waitFor(() => expect(patches()).toBe(1));
  });

  it("offers to undo a settle, and undoing reopens the same share", async () => {
    const user = userEvent.setup();
    vi.spyOn(window, "confirm").mockReturnValue(true);
    const bodies: unknown[] = [];
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const request = toRequest(input, init);
      const { pathname } = new URL(request.url, window.location.origin);
      if (request.method === "PATCH") {
        bodies.push(await request.json());
        return json(BILL);
      }
      if (pathname.startsWith("/api/bills")) return json({ bills: [BILL] });
      return json(pathname.startsWith("/api/groups") ? [] : profile);
    });
    renderRoute(HomeRoute);
    await user.click(
      await screen.findByRole("button", { name: /settle ichiran dinner for ravi/i }),
    );
    await user.click(await screen.findByRole("button", { name: "Undo" }));
    await waitFor(() =>
      expect(bodies).toEqual([
        { participant: "Ravi", amount: 20, currency: "USD", paidBy: "Maya", settled: true },
        { participant: "Ravi", amount: 20, currency: "USD", paidBy: "Maya", settled: false },
      ]),
    );
    expect(screen.queryByRole("button", { name: "Undo" })).not.toBeInTheDocument();
  });

  it("says so when an undo fails after leaving the page, and can retry it", async () => {
    const user = userEvent.setup();
    vi.spyOn(window, "confirm").mockReturnValue(true);
    let down = false;
    mockApi((url, method) =>
      method === "PATCH"
        ? down
          ? json({ error: "down" }, 500)
          : json(BILL)
        : url.startsWith("/api/bills")
          ? json({ bills: [BILL] })
          : json(url.startsWith("/api/groups") ? [] : profile),
    );
    const { unmount } = renderRoute(HomeRoute);
    await user.click(
      await screen.findByRole("button", { name: /settle ichiran dinner for ravi/i }),
    );
    await screen.findByRole("button", { name: "Undo" });
    unmount();
    render(<Toasts />);
    down = true;
    await user.click(screen.getByRole("button", { name: "Undo" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Could not reopen this bill");
    down = false;
    await user.click(screen.getByRole("button", { name: "Retry" }));
    await waitFor(() => expect(screen.queryByRole("alert")).not.toBeInTheDocument());
  });

  it("clears an old settle error once the same share is reopened from its own button", async () => {
    let down = true;
    mockApi(() => (down ? json({ error: "down" }, 500) : json(BILL)));
    const client = new QueryClient();
    const { result } = renderHook(useSettle, {
      wrapper: ({ children }) => (
        <QueryClientProvider client={client}>{children}</QueryClientProvider>
      ),
    });
    const share = { billId: "bill-1", participant: "Ravi", amount: 20, currency: "USD" as const };
    const reopen = () =>
      act(() => result.current.settle({ ...share, paidBy: "Maya", settled: false }));
    reopen();
    await waitFor(() => expect(useToastStore.getState().toast?.errorTitle).toBe("Undo failed"));
    down = false;
    reopen();
    await waitFor(() => expect(result.current.settling).toBe(false));
    expect(useToastStore.getState().toast).toBeNull();
  });

  it("lists what you owe by its value, not by the bare number", async () => {
    const owe = (id: string, title: string, currency: Bill["currency"], amount: number): Bill => ({
      ...BILL,
      id,
      title,
      currency,
      paidBy: "Ravi",
      splits: [
        { participant: "Maya", amount, settled: false },
        { participant: "Ravi", amount, settled: false },
      ],
    });
    mockApi((url) =>
      url.startsWith("/api/bills")
        ? json({ bills: [owe("yen", "Ramen", "JPY", 1000), owe("usd", "Hotel", "USD", 50)] })
        : json(url.startsWith("/api/groups") ? [] : profile),
    );
    renderRoute(HomeRoute);
    const rows = await screen.findAllByRole("button", { name: /^settle .* with ravi/i });
    expect(rows.map((row) => row.getAttribute("aria-label"))).toEqual([
      "Settle Hotel with Ravi",
      "Settle Ramen with Ravi",
    ]);
  });

  it("lists what friends owe you largest first, and only offers settling when you can", async () => {
    const owed = (id: string, title: string, amount: number): Bill => ({
      ...BILL,
      id,
      title,
      splits: [{ participant: "Ravi", amount, settled: false }],
    });
    let bills = [owed("a", "Tea", 5), owed("b", "Rent", 500)];
    mockApi((url) =>
      json(url.startsWith("/api/bills") ? { bills } : url.startsWith("/api/groups") ? [] : profile),
    );
    const first = renderRoute(HomeRoute);
    const rows = await screen.findAllByRole("button", { name: /for ravi/i });
    expect(rows.map((row) => row.getAttribute("aria-label"))).toEqual([
      "Settle Rent for Ravi",
      "Settle Tea for Ravi",
    ]);
    expect(screen.getByText("Tap to settle")).toBeInTheDocument();
    first.unmount();

    bills = bills.map((bill) => ({ ...bill, createdBy: "ravi" }));
    renderRoute(HomeRoute);
    expect(await screen.findByText("Rent")).toBeInTheDocument();
    expect(screen.queryByText("Tap to settle")).not.toBeInTheDocument();
  });

  it("home keeps its numbers through a currency change and a failed refresh", async () => {
    const user = userEvent.setup();
    let reply: "ok" | "slow" | "down" = "ok";
    const group = {
      id: "trip",
      name: "Trip",
      billCount: 1,
      currencies: ["USD"],
      members: ["Maya", "Ravi"],
      totalSpendDisplay: 40,
      netBalanceDisplay: 20,
      transfers: [],
    };
    mockApi((url) => {
      if (reply === "down") return json({ error: "down" }, 500);
      if (url.startsWith("/api/bills")) return json({ bills: [BILL] });
      if (!url.startsWith("/api/groups")) return json(profile);
      return reply === "slow" ? new Promise<Response>(() => {}) : json([group]);
    });
    localStorage.setItem("splitly_currency", "USD");
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    renderRoute(HomeRoute, client);
    const card = (await screen.findByRole("heading", { name: "Trip" })).closest("a")!;
    expect(card).toHaveTextContent("+$20.00");

    reply = "down";
    await act(() => client.refetchQueries());
    expect(card).toHaveTextContent("+$20.00");
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();

    reply = "slow";
    const select = screen.getByLabelText("Display currency");
    await user.selectOptions(select, "INR");
    expect(select).toBeInTheDocument();
    // Never the old number with the new sign.
    expect(card).toHaveTextContent(`+${formatCurrency(convertCurrency(20, "USD", "INR"), "INR")}`);
    localStorage.removeItem("splitly_currency");
  });

  it("an error replaces an earlier success, and a refused settle can't be retried", async () => {
    const user = userEvent.setup();
    vi.spyOn(window, "confirm").mockReturnValue(true);
    let refuse = false;
    mockApi((url, method) =>
      method === "PATCH"
        ? refuse
          ? json({ error: "Ravi's share is now $99.00." }, 400)
          : json(BILL)
        : url.startsWith("/api/bills")
          ? json({ bills: [BILL] })
          : json(url.startsWith("/api/groups") ? [] : profile),
    );
    renderRoute(HomeRoute);
    const settle = await screen.findByRole("button", { name: /settle ichiran dinner for ravi/i });
    await user.click(settle);
    expect(await screen.findByText("Marked as paid")).toBeInTheDocument();
    refuse = true;
    await user.click(settle);
    expect(await screen.findByRole("alert")).toHaveTextContent("Ravi's share is now $99.00.");
    expect(screen.queryByText("Marked as paid")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Retry" })).not.toBeInTheDocument();
  });

  it("a failed settle raises a toast that retries the same settle and can be dismissed", async () => {
    const user = userEvent.setup();
    vi.spyOn(window, "confirm").mockReturnValue(true);
    const fetchSpy = mockApi((url, method) =>
      method === "PATCH"
        ? json({ error: "down" }, 500)
        : url.startsWith("/api/bills")
          ? json({ bills: [BILL] })
          : url.startsWith("/api/groups")
            ? json([])
            : json(profile),
    );
    renderRoute(HomeRoute);
    await user.click(
      await screen.findByRole("button", { name: /settle ichiran dinner for ravi/i }),
    );
    const toast = await screen.findByRole("alert");
    expect(toast).toHaveTextContent("Could not settle this bill");
    expect(toast).toHaveTextContent("Settle failed");

    const patches = () =>
      fetchSpy.mock.calls.filter(([input, init]) => toRequest(input, init).method === "PATCH")
        .length;
    await user.click(within(toast).getByRole("button", { name: "Retry" }));
    await waitFor(() => expect(patches()).toBe(2));

    await user.click(
      await within(screen.getByRole("alert")).findByRole("button", { name: "Dismiss" }),
    );
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("all groups shows a skeleton, then an error with retry, then the empty state", async () => {
    const user = userEvent.setup();
    let fail = true;
    mockApi((url) =>
      fail ? json({ error: "down" }, 500) : json(url.startsWith("/api/bills") ? { bills: [] } : []),
    );
    renderRoute(GroupsRoute);
    expect(screen.getByRole("status")).toHaveTextContent("Loading your groups…");
    expect(await screen.findByRole("alert")).toHaveTextContent("Could not load your groups");
    fail = false;
    await user.click(screen.getByRole("button", { name: "Try again" }));
    const empty = (await screen.findByRole("heading", { name: "No groups yet" })).closest(
      "section",
    )!;
    expect(within(empty).getByRole("link", { name: /create group/i })).toHaveAttribute(
      "href",
      "/groups/new",
    );
  });

  it("all groups lists bills without a group, so they can still be edited, even with no groups", async () => {
    const grouped = { ...BILL, id: "bill-2", title: "Hotel", group: "Trip" };
    mockApi((url) =>
      url.startsWith("/api/bills")
        ? json({ bills: [BILL, grouped] })
        : json(url.startsWith("/api/groups") ? [] : profile),
    );
    renderRoute(GroupsRoute);
    const section = await screen.findByRole("region", { name: "No group" });
    expect(within(section).getByRole("link", { name: "Edit Ichiran dinner" })).toHaveAttribute(
      "href",
      "/split",
    );
    expect(within(section).queryByText("Hotel")).not.toBeInTheDocument();
  });

  it("all groups filters, sorts and searches groups and loose bills by the same rules", async () => {
    const user = userEvent.setup();
    const group = (name: string, netBalanceDisplay: number, extra = {}) => ({
      id: name,
      name,
      billCount: 1,
      members: ["Maya", "A", "B", "C", "D", "E"],
      currencies: ["USD"],
      transfers: [],
      totalSpendDisplay: 0,
      netBalanceDisplay,
      ...extra,
    });
    mockApi((url) =>
      url.startsWith("/api/bills")
        ? json({ bills: [BILL] })
        : json(
            url.startsWith("/api/groups")
              ? [
                  group("Trip 10", -10),
                  group("Trip 2", -3000),
                  group("Paid", 0),
                  group("Even", 0, { hasOpenDebts: true }),
                  group("New", 0, { billCount: 0 }),
                  group("Shared", 0, { role: "member", ownerName: "Ravi" }),
                ]
              : profile,
          ),
    );
    search = { sort: "name" };
    try {
      renderRoute(GroupsRoute);
      await screen.findByText("Ichiran dinner");
    } finally {
      search = {};
    }
    const titles = () => screen.getAllByRole("heading", { level: 3 }).map((h) => h.textContent);
    // The sort came from the address, as it does after Back.
    expect(titles()).toEqual([
      "Even",
      "New",
      "Paid",
      "Trip 2",
      "Trip 10",
      "Shared",
      "Ichiran dinner",
    ]);
    expect(screen.getByText(/4 active groups/)).toBeInTheDocument();
    expect(screen.getAllByText("+3")).toHaveLength(6);

    await user.click(screen.getByRole("button", { name: "Settled" }));
    expect(titles()).toEqual(["Paid", "Shared"]);
    await user.click(screen.getByRole("button", { name: "You owe" }));
    await user.selectOptions(screen.getByRole("combobox"), "balance");
    expect(titles()).toEqual(["Trip 2", "Trip 10"]);

    await user.click(screen.getByRole("button", { name: /^All/ }));
    await user.type(screen.getByRole("searchbox"), "ichiran");
    expect(titles()).toEqual(["Ichiran dinner"]);
    expect(screen.queryByText(/Nothing matches/)).toBeNull();
    await user.type(screen.getByRole("searchbox"), "zz");
    expect(screen.getByText("Nothing matches your search or filter.")).toBeInTheDocument();
  });

  it("all groups ignores bad values in the address", () => {
    const { validateSearch } = GroupsRoute as unknown as {
      validateSearch: (search: object) => object;
    };
    // Keys must be present: the router keeps the raw value of a key left out.
    expect(Object.entries(validateSearch({ q: [3], show: "zz", sort: 1 }))).toEqual([
      ["q", undefined],
      ["show", undefined],
      ["sort", undefined],
    ]);
  });
});
