import { toGroupId, type Bill } from "@bill-splitter/core";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ComponentType, ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Route as GroupRoute } from "../routes/groups.$groupId";
import { Route as GroupsRoute } from "../routes/groups.index";
import { Route as HomeRoute } from "../routes/index";
import { toFetchCall } from "./fetch-call";

const GROUP_ID = toGroupId("Trip");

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
        useParams: () => ({ groupId: GROUP_ID }),
        useSearch: () => ({}),
      }),
    Link: ({ children }: { children: ReactNode }) => <a href="#test">{children}</a>,
    useNavigate: () => vi.fn(),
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
  group: "Trip",
  shareToken: null,
  createdAt: "2026-12-01T12:00:00.000Z",
};

const GROUP = {
  id: GROUP_ID,
  name: "Trip",
  billCount: 1,
  totalSpendDisplay: 40,
  netBalanceDisplay: 20,
  currencies: ["USD"],
  members: ["Maya", "Ravi"],
  // What the API sends for BILL: Ravi owes Maya his share.
  transfers: [{ currency: "USD", from: "Ravi", to: "Maya", amount: 20 }],
};

function mockApi(group: object = GROUP, groups: object[] = [GROUP], bill: object = BILL) {
  const bills = Array.isArray(bill) ? bill : [bill];
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
    const { url } = await toFetchCall(input);
    const body = url.includes("/api/bills")
      ? { bills }
      : url.includes(`/api/groups/${encodeURIComponent(GROUP_ID)}`)
        ? { group, bills }
        : url.includes("/api/groups")
          ? groups
          : { userId: "user-1", handle: null, defaultCurrency: "USD" };
    return new Response(JSON.stringify(body), { headers: { "Content-Type": "application/json" } });
  });
}

// The mocked createFileRoute spreads the route config, so `component` sits on the route itself.
function renderRoute(route: unknown) {
  const Page = (route as { component: ComponentType }).component;
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <Page />
    </QueryClientProvider>,
  );
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe("Share bill triggers", () => {
  it("home rows offer Settle but no share or remind, as in Stitch", async () => {
    mockApi();
    renderRoute(HomeRoute);

    expect(
      await screen.findByRole("button", { name: /settle ichiran dinner for ravi/i }),
    ).toBeVisible();
    expect(screen.queryByRole("button", { name: "Share Ichiran dinner" })).toBeNull();
    expect(screen.queryByRole("button", { name: /^remind/i })).toBeNull();
  });

  it("home rows show the photo of whoever owes you", async () => {
    mockApi(GROUP, [{ ...GROUP, memberPhotos: [null, "https://photos.test/ravi"] }]);
    renderRoute(HomeRoute);
    const row = (await screen.findByRole("heading", { name: "Ichiran dinner" })).closest(
      "article",
    )!;
    expect(row.querySelector("img")).toHaveAttribute("src", "https://photos.test/ravi");
  });

  it("home counts what you owe in groups shared with you", async () => {
    // One group, both ways: netting it would hide what you owe.
    const split = (participant: string, amount: number) => ({
      participant,
      amount,
      settled: false,
    });
    const shared = { ...BILL, participants: ["Olga", "May"], groupOwnerId: "olga" };
    mockApi(
      GROUP,
      [{ ...GROUP, role: "member", ownerId: "olga", selfName: "May" }],
      [
        { ...shared, id: "s-1", title: "Taxi", paidBy: "May", splits: [split("Olga", 20)] },
        { ...shared, id: "s-2", title: "Hotel", paidBy: "Olga", splits: [split("May", 50)] },
      ],
    );
    renderRoute(HomeRoute);

    expect(await screen.findByText(/Friends owe you/)).toHaveTextContent(
      "Friends owe you $20.00 · You owe $50.00",
    );
    expect(screen.getByText("-$30.00")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Hotel" })).toBeInTheDocument();
    expect(screen.getByText(/You owe Olga/)).toBeInTheDocument();
  });

  it("home shows what to pay in the bill's own currency, and totals as approximate", async () => {
    mockApi(GROUP, [GROUP], { ...BILL, currency: "EUR", paidBy: "Ravi" });
    renderRoute(HomeRoute);
    expect(await screen.findByRole("button", { name: /with Ravi/ })).toHaveTextContent(
      "Pay €20.00",
    );
    expect(screen.getByText(/Totals are approx/)).toBeInTheDocument();
  });

  it("home and All groups call totals approximate only while a foreign debt is open", async () => {
    const settled = BILL.splits!.map((split) => ({ ...split, settled: true }));
    const foreign = {
      ...GROUP,
      currencies: ["EUR"],
      role: "member",
      ownerId: "olga",
      selfName: "Maya",
    };
    const bill = { ...BILL, currency: "EUR", groupOwnerId: "olga" };
    const paidOff = { ...foreign, netBalanceDisplay: 0, transfers: [] };
    const owing = { ...foreign, transfers: [{ ...GROUP.transfers[0], currency: "EUR" }] };
    for (const [group, shown, splits] of [
      [paidOff, 0, settled],
      [owing, 1, BILL.splits],
    ] as const)
      for (const [route, ready] of [
        [HomeRoute, /Friends owe you/],
        [GroupsRoute, /^Shared with you/],
      ] as const) {
        mockApi(group, [group], { ...bill, splits });
        const { unmount } = renderRoute(route);
        await screen.findByText(ready);
        expect(screen.queryAllByText(/Totals are approx/)).toHaveLength(shown);
        unmount();
      }
  });

  it("group bill rows offer a full Share bill button", async () => {
    const user = userEvent.setup();
    mockApi();
    renderRoute(GroupRoute);

    await user.click(await screen.findByRole("button", { name: "Share bill" }));
    const sheet = await screen.findByRole("dialog");
    expect(within(sheet).getByRole("heading", { name: "Ichiran dinner" })).toBeInTheDocument();
  });

  it("the group's creator can add a friend to it, as someone already in it", async () => {
    const user = userEvent.setup();
    const posted: unknown[] = [];
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const { url, method, body } = await toFetchCall(input, init);
      if (method === "POST") posted.push({ url, ...JSON.parse(body ?? "{}") });
      const reply = url.includes("/api/friends")
        ? { friends: [{ id: "f1", userId: "u-ravi", name: "ravi", handle: "@ravi" }] }
        : url.includes("/api/groups")
          ? { group: { ...GROUP, role: "owner" }, bills: [BILL] }
          : { userId: "user-1", handle: null, defaultCurrency: "USD" };
      return new Response(JSON.stringify(reply), {
        headers: { "Content-Type": "application/json" },
      });
    });
    renderRoute(GroupRoute);

    await user.click(await screen.findByRole("button", { name: "Add friend to group" }));
    await user.selectOptions(await screen.findByLabelText("Friend"), "u-ravi");
    // The bills' "Ravi" is suggested; your own name never is.
    const who = screen.getByLabelText("Who are they in this group?");
    expect(who).toHaveValue("Ravi");
    expect(within(who).queryByRole("option", { name: "Maya" })).toBeNull();
    await user.click(screen.getByRole("button", { name: "Add to group" }));

    await vi.waitFor(() => expect(posted).toHaveLength(1));
    expect(posted[0]).toMatchObject({ userId: "u-ravi", name: "Ravi" });
    await vi.waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  });

  it("the group's creator can remove a friend from it, after confirming", async () => {
    const user = userEvent.setup();
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
    const deleted: string[] = [];
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const { url, method } = await toFetchCall(input, init);
      if (method === "DELETE") {
        deleted.push(url);
        return new Response(null, { status: 204 });
      }
      const memberLinks = deleted.length ? [] : [{ name: "Ravi", userId: "u-ravi" }];
      const reply = url.includes("/api/friends")
        ? { friends: [{ id: "f1", userId: "u-ravi", name: "Ravi", handle: "@ravi" }] }
        : url.includes("/api/groups")
          ? { group: { ...GROUP, role: "owner", memberLinks }, bills: [BILL] }
          : { userId: "user-1", handle: null, defaultCurrency: "USD" };
      return new Response(JSON.stringify(reply), {
        headers: { "Content-Type": "application/json" },
      });
    });
    renderRoute(GroupRoute);

    await user.click(await screen.findByRole("button", { name: "Add friend to group" }));
    const remove = await screen.findByRole("button", { name: "Remove from group: Ravi" });
    await user.click(remove);
    expect(deleted).toEqual([]);
    confirm.mockReturnValue(true);
    await user.click(remove);
    await vi.waitFor(() => expect(remove).not.toBeInTheDocument());
    expect(deleted).toEqual([
      expect.stringContaining(`/api/groups/${encodeURIComponent(GROUP_ID)}/members/u-ravi`),
    ]);
  });

  const SHARED = { ...GROUP, netBalanceDisplay: -20, role: "member", ownerName: "Maya" };

  it("a group shared with you offers Add bill, but no edits on others' bills", async () => {
    mockApi({ ...SHARED, selfName: "Ravi" }, [GROUP], { ...BILL, createdBy: "owner" });
    renderRoute(GroupRoute);

    expect(await screen.findByText(/manages this group/)).toHaveTextContent(
      "Maya manages this group",
    );
    expect(screen.getByText(/You owe Maya/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Group options" }));
    expect(await screen.findByRole("menuitem", { name: "Leave group" })).toBeVisible();
    expect(screen.queryByRole("button", { name: "Share bill" })).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /^edit/i })).not.toBeInTheDocument();
    expect(screen.getAllByText("Add bill").length).toBeGreaterThan(0);
    expect(screen.queryByRole("button", { name: "Add friend to group" })).toBeNull();
  });

  it("knows you in a shared group whatever the letter case of your name on a bill", async () => {
    mockApi({ ...SHARED, selfName: "maya" }, [GROUP], { ...BILL, createdBy: "owner" });
    renderRoute(GroupRoute);
    expect(await screen.findByText(/^You paid/)).toBeInTheDocument();
    expect(screen.queryByText(/Totals are approx/)).toBeNull();
  });

  it("the person who added a bill to a shared group can change it there", async () => {
    mockApi({ ...SHARED, selfName: "Ravi" }, [GROUP], { ...BILL, createdBy: "user-1" });
    renderRoute(GroupRoute);
    expect(await screen.findByRole("button", { name: "Share bill" })).toBeVisible();
  });

  it("home shows a bill a member added to your group, without Settle", async () => {
    mockApi(GROUP, [GROUP], { ...BILL, createdBy: "ravi", groupOwnerId: "user-1" });
    renderRoute(HomeRoute);
    expect(await screen.findByText(/Ravi owes you/)).toBeVisible();
    expect(screen.queryByRole("button", { name: /settle ichiran/i })).toBeNull();
  });

  it("home lets you settle a bill you added to a shared group, counting it once", async () => {
    mockApi(
      GROUP,
      [{ ...SHARED, name: BILL.group, ownerId: "ravi", selfName: "Maya", netBalanceDisplay: 20 }],
      { ...BILL, createdBy: "user-1", groupOwnerId: "ravi" },
    );
    renderRoute(HomeRoute);
    expect(
      await screen.findByRole("button", { name: /settle ichiran dinner for ravi/i }),
    ).toBeVisible();
    expect(screen.getByText(/Friends owe you/)).toHaveTextContent("Friends owe you $20.00");
  });
});
