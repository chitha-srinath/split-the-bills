import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ComponentType, ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Route as NewGroupRoute } from "../routes/groups.new";
import { toRequest } from "./fetch-call";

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
      const request = toRequest(input, init);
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
      const request = toRequest(input, init);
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

  it("links a friend typed in any case or by @handle, and explains what stops a create", async () => {
    const posted: { members: string[]; memberLinks: object[] }[] = [];
    let failing = true;
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const request = toRequest(input, init);
      const path = new URL(request.url).pathname;
      if (path === "/api/friends")
        return failing
          ? json({ error: "down" }, 500)
          : json({
              friends: [
                // Named after someone else's @handle: typing that handle must not pick them.
                { id: "f0", userId: "u-fake", name: "@bob_b", handle: "@fake" },
                { id: "f1", userId: "u-cara", name: "Cara", handle: "@cara_c" },
                { id: "f2", userId: "u-bob", name: "Bob", handle: "@bob_b" },
              ],
              incoming: [],
              outgoing: [],
              invited: [],
            });
      if (path === "/api/groups" && request.method === "POST") {
        posted.push(await request.json());
        return json({ error: "A group with that name already exists." }, 409);
      }
      return path === "/api/groups" ? json([]) : json({ handle: null, defaultCurrency: "USD" });
    });
    const Page = (NewGroupRoute as unknown as { component: ComponentType }).component;
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={client}>
        <Page />
      </QueryClientProvider>,
    );
    const create = () =>
      userEvent.click(screen.getAllByRole("button", { name: "Create group" })[0]!);
    const field = screen.getByLabelText("Member name");
    failing = false;
    await userEvent.click(await screen.findByRole("button", { name: "Try again" }));
    await screen.findByRole("button", { name: "Add Cara (@cara_c)" });

    await userEvent.type(field, "cara{Enter}@BOB_B{Enter}you{Enter}");
    expect(screen.getByRole("alert")).toHaveTextContent("You're already added.");
    await userEvent.clear(field);
    expect(screen.queryByRole("alert")).toBeNull();

    await userEvent.type(screen.getByLabelText("Group name"), "Trip");
    await userEvent.type(field, "Zo");
    await create();
    expect(screen.getByRole("alert")).toHaveTextContent('Add "Zo" to the group');
    expect(posted).toHaveLength(0);
    await userEvent.clear(field);
    await create();
    await screen.findAllByText("A group with that name already exists.");
    expect(posted[0]).toMatchObject({
      members: ["Maya", "Cara", "Bob"],
      memberLinks: [
        { name: "Cara", userId: "u-cara" },
        { name: "Bob", userId: "u-bob" },
      ],
    });
  });

  it("clears the search when a suggested friend is added, and closes a removed member's link box", async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) =>
      json(
        new URL(toRequest(input, init).url).pathname === "/api/friends"
          ? {
              friends: [
                { id: "f1", userId: "u-cara", name: "Cara", handle: null },
                { id: "f2", userId: "u-bob", name: "Bob", handle: null },
              ],
              incoming: [],
              outgoing: [],
              invited: [],
            }
          : [],
      ),
    );
    const Page = (NewGroupRoute as unknown as { component: ComponentType }).component;
    render(
      <QueryClientProvider client={new QueryClient()}>
        <Page />
      </QueryClientProvider>,
    );
    const field = screen.getByLabelText("Member name");
    await userEvent.type(field, "ca");
    await userEvent.click(await screen.findByRole("button", { name: "Add Cara" }));
    expect(field).toHaveValue("");
    await userEvent.type(field, "Robert{Enter}");
    await userEvent.click(screen.getByRole("button", { name: "Link Robert to a friend" }));
    expect(screen.getByText(/Link Robert to friend/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Remove Robert" }));
    expect(screen.queryByText(/Link Robert to friend/)).toBeNull();
  });

  it("sends one request when create is clicked twice before it returns", async () => {
    const { singleFlight } = await import("@bill-splitter/core/api-client");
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

  it("sends a different request made while the first is on its way", async () => {
    const { singleFlight } = await import("@bill-splitter/core/api-client");
    const sent: string[] = [];
    const finish: (() => void)[] = [];
    const save = singleFlight(({ title }: { title: string }) => {
      sent.push(title);
      return new Promise<string>((resolve) => finish.push(() => resolve(title)));
    });
    const replies = [save({ title: "Dinner" }), save({ title: "Taxi" }), save({ title: "Dinner" })];
    finish.forEach((reply) => reply());
    expect(await Promise.all(replies)).toEqual(["Dinner", "Taxi", "Dinner"]);
    expect(sent).toEqual(["Dinner", "Taxi"]);
  });
});
