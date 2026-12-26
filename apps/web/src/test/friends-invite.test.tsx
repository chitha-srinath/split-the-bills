import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ComponentType, ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PENDING_INVITE_KEY } from "../lib/pending-invite";
import { Route as FriendsRoute } from "../routes/friends";
import { toRequest } from "./fetch-call";

vi.mock("../lib/auth-client", () => ({
  authClient: {
    useSession: () => ({ data: { user: { id: "user-1", name: "Cy" } }, isPending: false }),
  },
  useAuthSetupPending: () => false,
}));

vi.mock("@tanstack/react-router", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@tanstack/react-router")>();
  return {
    ...actual,
    createFileRoute: () => (config: object) => ({ ...config, useSearch: () => ({}) }),
    Link: ({ children, to }: { children: ReactNode; to: string }) => <a href={to}>{children}</a>,
    useNavigate: () => vi.fn(),
  };
});

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

/** Records every call; the invite preview answers with `preview`. */
function mockApi(preview: Response) {
  const calls: string[] = [];
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
    const request = toRequest(input, init);
    const path = new URL(request.url).pathname;
    calls.push(`${request.method} ${path}`);
    if (path === "/api/friends")
      return json({ friends: [], incoming: [], outgoing: [], invited: [] });
    if (request.method === "GET" && path === "/api/friends/invites/tok-1") return preview.clone();
    if (path === "/api/friends/invites/tok-1/claim") return json({ status: "accepted" });
    return json({ error: "unexpected" }, 500);
  });
  return calls;
}

function renderFriends() {
  const Page = (FriendsRoute as unknown as { component: ComponentType }).component;
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <Page />
    </QueryClientProvider>,
  );
}

const claimed = (calls: string[]) => calls.includes("POST /api/friends/invites/tok-1/claim");

beforeEach(() => localStorage.setItem(PENDING_INVITE_KEY, "tok-1"));
afterEach(() => {
  vi.restoreAllMocks();
  localStorage.clear();
});

describe("an opened invite link", () => {
  it("names the sender and claims only when the user accepts", async () => {
    const calls = mockApi(json({ fromName: "Alice", fromHandle: "@alice" }));
    renderFriends();
    const invite = await screen.findByRole("region", { name: "Friend invite" });
    expect(invite).toHaveTextContent("Alice (@alice) invited you to be friends.");
    expect(claimed(calls)).toBe(false);

    await userEvent.click(screen.getByRole("button", { name: "Accept" }));
    expect(await screen.findByText("Add friends to split bills with them")).toBeInTheDocument();
    expect(claimed(calls)).toBe(true);
    expect(screen.queryByRole("region", { name: "Friend invite" })).toBeNull();
    expect(localStorage.getItem(PENDING_INVITE_KEY)).toBeNull();
  });

  it("dismissing forgets the link without connecting", async () => {
    const calls = mockApi(json({ fromName: "Alice", fromHandle: null }));
    renderFriends();
    await screen.findByRole("region", { name: "Friend invite" });
    await userEvent.click(screen.getByRole("button", { name: "Dismiss" }));
    expect(screen.queryByRole("region", { name: "Friend invite" })).toBeNull();
    expect(localStorage.getItem(PENDING_INVITE_KEY)).toBeNull();
    expect(claimed(calls)).toBe(false);
  });

  it("says so when the link has expired", async () => {
    mockApi(json({ error: "This invite has expired or was already used." }, 404));
    renderFriends();
    expect(
      await screen.findByText("This invite link has expired or was already used."),
    ).toBeInTheDocument();
  });
});

describe("the header's Add friend button", () => {
  const friend = { id: "f-1", userId: "user-2", name: "Priya", handle: "@priya" };
  const headerButton = async (friends: object[]) => {
    localStorage.clear();
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) =>
      new URL(toRequest(input).url).pathname === "/api/friends"
        ? json({ friends, incoming: [], outgoing: [], invited: [] })
        : json([]),
    );
    renderFriends();
    const heading = await screen.findByRole("heading", { name: "Friends" });
    return within(heading.closest("header")!).getByRole("button", { name: "Add friend" });
  };

  it("is hidden while the empty card offers the same action", async () => {
    expect(await headerButton([])).toHaveClass("hidden");
  });

  it("shows once there are friends", async () => {
    expect(await headerButton([friend])).not.toHaveClass("hidden");
  });
});

describe("friend photos", () => {
  it("show in the list, and fall back to initials when one can't load", async () => {
    localStorage.clear();
    const avatar = "https://photos.test/ravi";
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) =>
      new URL(toRequest(input, init).url).pathname === "/api/friends"
        ? json({
            friends: [{ id: "f1", userId: "u-ravi", name: "Ravi Kumar", handle: null, avatar }],
            incoming: [],
            outgoing: [],
            invited: [],
          })
        : json({ error: "unexpected" }, 500),
    );
    renderFriends();
    await screen.findByText("Ravi Kumar");
    const image = document.querySelector(`img[src="${avatar}"]`)!;
    expect(image).toBeInTheDocument();
    fireEvent.error(image);
    expect(screen.getByText("RK")).toBeInTheDocument();
  });
});

describe("email invites", () => {
  it("list under Invited with a Pending badge and a Resend action", async () => {
    localStorage.clear();
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const request = toRequest(input, init);
      if (new URL(request.url).pathname === "/api/friends")
        return json({
          friends: [],
          incoming: [],
          outgoing: [],
          invited: [{ id: "inv-1", email: "priya@example.com" }],
        });
      return json({ error: "unexpected" }, 500);
    });
    renderFriends();
    const heading = await screen.findByRole("heading", { name: "Invited" });
    const section = heading.closest("section")!;
    expect(section).toHaveTextContent("priya@example.com");
    expect(section).toHaveTextContent("Pending");
    expect(screen.getByRole("button", { name: "Resend" })).toBeInTheDocument();
  });
});
