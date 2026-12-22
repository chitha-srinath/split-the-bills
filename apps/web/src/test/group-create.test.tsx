import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ComponentType, ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Route as NewGroupRoute } from "../routes/groups.new";

vi.mock("../lib/auth-client", () => ({
  authClient: {
    useSession: () => ({ data: { user: { id: "u-me", name: "Maya" } }, isPending: false }),
  },
  useAuthSetupPending: () => false,
}));

vi.mock("@tanstack/react-router", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@tanstack/react-router")>();
  return {
    ...actual,
    createFileRoute: () => (config: object) => config,
    Link: ({ children, to }: { children: ReactNode; to: string }) => <a href={to}>{children}</a>,
    useNavigate: () => vi.fn(),
  };
});

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

afterEach(() => vi.restoreAllMocks());

describe("creating a group", () => {
  it("links the friend the user picked when two friends share a name", async () => {
    const posted: unknown[] = [];
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const request = input instanceof Request ? input : new Request(String(input), init);
      const path = new URL(request.url).pathname;
      if (path === "/api/friends")
        return json({
          friends: [
            { id: "f1", userId: "u-alex-1", name: "Alex Kim", handle: "@alexk" },
            { id: "f2", userId: "u-alex-2", name: "Alex Kim", handle: "@akim" },
          ],
          incoming: [],
          outgoing: [],
          invited: [],
        });
      if (path === "/api/groups" && request.method === "POST") {
        posted.push(await request.json());
        return json({ id: "trip~1", name: "Trip" }, 201);
      }
      if (path === "/api/groups") return json([]);
      if (path === "/api/profile") return json({ handle: null, defaultCurrency: "USD" });
      return json({ error: "unexpected" }, 500);
    });
    const Page = (NewGroupRoute as unknown as { component: ComponentType }).component;
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={client}>
        <Page />
      </QueryClientProvider>,
    );

    expect(await screen.findByRole("button", { name: /@akim/ })).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: /@alexk/ }));
    await userEvent.type(screen.getByLabelText("Group name"), "Trip");
    await userEvent.click(screen.getAllByRole("button", { name: "Create group" })[0]!);

    await vi.waitFor(() => expect(posted).toHaveLength(1));
    expect(posted[0]).toMatchObject({
      memberLinks: [{ userId: "u-alex-1" }],
    });
  });

  it("narrows the friend suggestions to what the member field holds", async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const request = input instanceof Request ? input : new Request(String(input), init);
      const path = new URL(request.url).pathname;
      if (path === "/api/friends")
        return json({
          friends: [
            { id: "f1", userId: "u-ana", name: "Ananya Rao", handle: "@ananya.r" },
            { id: "f2", userId: "u-rahul", name: "Rahul Mehta", handle: "@rahul_m" },
          ],
          incoming: [],
          outgoing: [],
          invited: [],
        });
      if (path === "/api/groups") return json([]);
      return json({ handle: null, defaultCurrency: "USD" });
    });
    const Page = (NewGroupRoute as unknown as { component: ComponentType }).component;
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={client}>
        <Page />
      </QueryClientProvider>,
    );

    expect(await screen.findByRole("button", { name: /Rahul Mehta/ })).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText("Member name"), "Bob{Enter}bob{Enter}");
    expect(screen.getByRole("alert")).toHaveTextContent("already added");
    await userEvent.clear(screen.getByLabelText("Member name"));
    await userEvent.type(screen.getByLabelText("Member name"), "anan");
    expect(screen.getByRole("button", { name: /Ananya Rao/ })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Rahul Mehta/ })).not.toBeInTheDocument();
    await userEvent.clear(screen.getByLabelText("Member name"));
    expect(screen.getByRole("button", { name: /Rahul Mehta/ })).toBeInTheDocument();
  });

  it("sends one request when create is clicked twice before it returns", async () => {
    const { singleFlight } = await import("../lib/api-client");
    let calls = 0;
    let finish!: (value: string) => void;
    const post = singleFlight(() => {
      calls++;
      return new Promise<string>((resolve) => (finish = resolve));
    });
    const first = post(1);
    const second = post(1);
    finish("group");
    expect(await Promise.all([first, second])).toEqual(["group", "group"]);
    expect(calls).toBe(1);
    const third = post(1);
    finish("again");
    await third;
    expect(calls).toBe(2);
  });
});
