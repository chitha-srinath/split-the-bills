import type { NotificationsResponse } from "@bill-splitter/core";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { NotificationBell } from "../components/notification-bell";

vi.mock("../lib/auth-client", () => ({
  authClient: { useSession: () => ({ data: { user: { id: "user-1", name: "Bob" } } }) },
}));
vi.mock("@tanstack/react-router", () => ({ useNavigate: () => vi.fn() }));

const minutesAgo = (n: number) => new Date(Date.now() - n * 60_000).toISOString();
const RESPONSE: NotificationsResponse = {
  unreadCount: 2,
  notifications: [
    {
      id: "n1",
      type: "bill_added",
      data: { fromName: "Alice", groupName: "Goa Trip", groupId: "s-1", billTitle: "Dinner" },
      read: false,
      createdAt: minutesAgo(2),
    },
    {
      id: "n2",
      type: "added_to_group",
      data: { fromName: "Alice", groupName: "Goa Trip", groupId: "s-1" },
      read: false,
      createdAt: minutesAgo(90),
    },
    {
      id: "n3",
      type: "friend_request",
      data: { fromName: "Cy", friendshipId: "f-1" },
      read: true,
      createdAt: minutesAgo(3000),
    },
  ],
};

afterEach(() => vi.restoreAllMocks());

describe("NotificationBell", () => {
  it("opens without crashing, lists notifications, and marks what was seen read on close", async () => {
    const user = userEvent.setup();
    const posts: unknown[] = [];
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const request = input instanceof Request ? input : new Request(String(input), init);
      if (request.method === "POST") {
        posts.push(await request.json());
        return new Response(null, { status: 204 });
      }
      const body = request.url.includes("/api/friends")
        ? {
            friends: [],
            incoming: [{ id: "f-1", userId: "u-cy", name: "Cy", handle: null }],
            outgoing: [],
            invited: [],
          }
        : RESPONSE;
      return new Response(JSON.stringify(body), {
        headers: { "Content-Type": "application/json" },
      });
    });
    render(
      <QueryClientProvider
        client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
      >
        <NotificationBell />
      </QueryClientProvider>,
    );

    const bell = await screen.findByRole("button", { name: "Notifications, 2 unread" });
    await user.click(bell);
    expect(
      await screen.findByRole("button", { name: /New bill in Goa Trip: Dinner/ }),
    ).toBeVisible();
    expect(screen.getByRole("button", { name: /Alice added you to Goa Trip/ })).toBeVisible();
    expect(screen.getByRole("button", { name: /Cy sent you a friend request/ })).toBeVisible();
    // A still-pending request can be answered right from the list.
    expect(await screen.findByRole("button", { name: "Accept" })).toBeVisible();
    expect(screen.getByText("2 unread")).toBeVisible();

    await user.keyboard("{Escape}");
    await vi.waitFor(() =>
      expect(posts).toEqual([{ before: RESPONSE.notifications[0]!.createdAt }]),
    );
  });
});
