import { describe, expect, it, vi } from "vitest";
import {
  MAX_BILL_PHOTOS,
  MAX_USER_BILLS,
  MAX_USER_GROUPS,
  MAX_USER_PHOTOS,
  type Bill,
  type FriendsResponse,
} from "@bill-splitter/core";
import { buildApp } from "../../src/app.js";
import { authRoute } from "../../src/routes/auth.js";
import { EMAIL_DAILY_LIMIT } from "../../src/notifier.js";
import {
  InMemoryBillRepository,
  InMemoryGroupRepository,
  InMemoryProfileRepository,
  socialDeps,
} from "../support/in-memory.js";

const people = {
  alice: { userId: "u-alice", name: "Alice", handle: "@alice", email: "alice@example.com" },
  bob: { userId: "u-bob", name: "Bob", handle: "@bob", email: "bob@example.com" },
  cy: { userId: "u-cy", name: "Cy", handle: "@cy", email: "cy@example.com" },
};
type Who = keyof typeof people;
// A 1x1 PNG.
const PNG =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";

async function setup() {
  const profileRepository = new InMemoryProfileRepository();
  const social = socialDeps(profileRepository);
  for (const person of Object.values(people))
    social.userDirectory.add({ ...person, emailVerified: true });
  const app = await buildApp({
    billRepository: new InMemoryBillRepository(),
    profileRepository,
    groupRepository: new InMemoryGroupRepository(),
    ...social,
    getSession: async (headers) => {
      const who = people[headers["x-user"] as Who];
      return who
        ? { user: { id: who.userId, name: who.name, email: who.email, emailVerified: true } }
        : null;
    },
  });
  const as = (who: Who) => {
    const send = (
      method: "GET" | "POST" | "PUT" | "DELETE" | "PATCH",
      url: string,
      payload?: object,
    ) => app.inject({ method, url, headers: { "x-user": who }, ...(payload ? { payload } : {}) });
    return {
      get: (url: string) => send("GET", url),
      post: (url: string, payload?: object) => send("POST", url, payload),
      put: (url: string, payload: object) => send("PUT", url, payload),
      patch: (url: string, payload: object) => send("PATCH", url, payload),
      delete: (url: string) => send("DELETE", url),
    };
  };
  // Alice owns "Trip" with Bob linked as a member; Cy is a stranger.
  const sent = await as("alice").post("/api/friends", { query: "@bob" });
  expect(sent.statusCode).toBe(201);
  const { incoming } = (await as("bob").get("/api/friends")).json<FriendsResponse>();
  await as("bob").post(`/api/friends/${incoming[0]!.id}/accept`);
  const group = await as("alice").post("/api/groups", {
    name: "Trip",
    category: "Friends",
    members: ["Alice", "Bob"],
    memberLinks: [{ name: "Bob", userId: people.bob.userId }],
  });
  expect(group.statusCode).toBe(201);
  const created = await as("alice").post("/api/bills", {
    title: "Dinner",
    totalAmount: 100,
    currency: "USD",
    participants: ["Alice", "Bob"],
    paidBy: "Alice",
    group: "Trip",
  });
  expect(created.statusCode).toBe(201);
  return { app, social, as, bill: created.json<Bill>() };
}

const edit = (overrides: object = {}) => ({
  title: "Dinner",
  totalAmount: 120,
  currency: "USD",
  participants: ["Alice", "Bob"],
  paidBy: "Alice",
  group: "Trip",
  ...overrides,
});

describe("bill saves when notifying the group fails", () => {
  it("still reports the bill as added, edited and settled, so nobody saves it twice", async () => {
    const { as, bill } = await setup();
    const lookup = vi
      .spyOn(InMemoryGroupRepository.prototype, "findOwned")
      .mockRejectedValue(new Error("database down"));
    try {
      expect((await as("alice").post("/api/bills", edit())).statusCode).toBe(201);
      expect((await as("alice").put(`/api/bills/${bill.id}`, edit())).statusCode).toBe(200);
      const settled = await as("alice").patch(`/api/bills/${bill.id}/settle`, {
        participant: "Bob",
        settled: true,
      });
      expect(settled.statusCode).toBe(200);
      expect(lookup).toHaveBeenCalledTimes(3);
    } finally {
      lookup.mockRestore();
    }
  });
});

describe("PUT /bills/:id", () => {
  it("updates the bill and notifies linked members with their old and new share", async () => {
    const { as, social, bill } = await setup();
    const response = await as("alice").put(
      `/api/bills/${bill.id}`,
      edit({ title: "Beach dinner" }),
    );
    expect(response.statusCode).toBe(200);
    const updated = response.json<Bill>();
    expect(updated.title).toBe("Beach dinner");
    expect(updated.splits?.find((s) => s.participant === "Bob")?.amount).toBe(60);

    const note = social.notificationRepository.items.find((n) => n.type === "bill_updated");
    expect(note).toMatchObject({
      userId: people.bob.userId,
      data: { billTitle: "Beach dinner", amount: 60, previousAmount: 50, groupName: "Trip" },
    });
    const email = social.emails.find((e) => e.subject.startsWith("Bill updated"));
    expect(email?.subject).toBe("Bill updated: Beach dinner in Trip");
    expect(email?.html).toContain("Review bill");
  });

  it("emails no one for a save that changed nothing, and only the people whose share moved", async () => {
    const { as, social, bill } = await setup();
    const updates = () =>
      social.notificationRepository.items.filter((n) => n.type === "bill_updated");
    expect(
      (await as("alice").put(`/api/bills/${bill.id}`, edit({ totalAmount: 100 }))).statusCode,
    ).toBe(200);
    expect(updates()).toHaveLength(0);
    // Same total, different split: only Bob's share moves, so only Bob hears about it.
    await as("alice").put(
      `/api/bills/${bill.id}`,
      edit({
        totalAmount: 100,
        splitMode: "exact",
        splits: [
          { participant: "Alice", amount: 70 },
          { participant: "Bob", amount: 30 },
        ],
      }),
    );
    expect(updates().map((n) => n.userId)).toEqual([people.bob.userId]);
    // Another edit replaces that notice: editing over and over can't fill Bob's list.
    await as("alice").put(`/api/bills/${bill.id}`, edit({ title: "Renamed", totalAmount: 100 }));
    expect(updates().map((n) => n.data.billTitle)).toEqual(["Renamed"]);
  });

  it("keeps one notification per share, unread and with the latest state", async () => {
    const { as, social, bill } = await setup();
    const settle = (settled: boolean) =>
      as("alice").patch(`/api/bills/${bill.id}/settle`, { participant: "Bob", settled });
    const shown = () =>
      social.notificationRepository.items
        .filter((n) => n.type === "bill_settled")
        .map((n) => [Boolean(n.data.reopened), n.read]);
    await settle(true);
    expect(shown()).toEqual([[false, false]]);
    await as("bob").post("/api/notifications/read", {});
    await settle(true); // no change, nothing new
    expect(shown()).toEqual([[false, true]]);
    await settle(false);
    expect(shown()).toEqual([[true, false]]);
    await settle(true);
    expect(shown()).toEqual([[false, false]]);
  });

  it("refuses to settle a share that isn't the amount agreed to", async () => {
    const { as, bill } = await setup();
    const settle = (amount: number) =>
      as("alice").patch(`/api/bills/${bill.id}/settle`, { participant: "Bob", amount });
    const bob = (bill as Bill).splits!.find((s) => s.participant === "Bob")!.amount;
    const refused = await settle(bob + 1);
    expect(refused.statusCode).toBe(400);
    expect(refused.json<{ error: string }>().error).toContain("Bob's share is now");
    const read = (await as("alice").get(`/api/bills/${bill.id}`)).json<Bill>();
    expect(read.splits?.some((s) => s.settled)).toBe(false);
    expect((await settle(bob)).statusCode).toBe(200);
  });

  it.each([{ currency: "EUR" }, { paidBy: "Bob" }])(
    "refuses to settle when the debt changed but not its size: %o",
    async (change) => {
      const { as, bill } = await setup();
      const agreed = { participant: "Alice", amount: 50, currency: "USD", paidBy: "Alice" };
      await as("alice").put(`/api/bills/${bill.id}`, {
        title: "Dinner",
        totalAmount: 100,
        currency: "USD",
        participants: ["Alice", "Bob"],
        paidBy: "Alice",
        group: "Trip",
        ...change,
      });
      const settle = (input: object) => as("alice").patch(`/api/bills/${bill.id}/settle`, input);
      expect((await settle(agreed)).statusCode).toBe(400);
      expect((await settle({ ...agreed, ...change })).statusCode).toBe(200);
    },
  );

  it("keeps a share settled only when its amount didn't change", async () => {
    const { as, bill } = await setup();
    await as("alice").patch(`/api/bills/${bill.id}/settle`, { participant: "Bob" });
    const same = (
      await as("alice").put(`/api/bills/${bill.id}`, edit({ totalAmount: 100 }))
    ).json<Bill>();
    expect(same.splits?.find((s) => s.participant === "Bob")?.settled).toBe(true);
    const changed = (await as("alice").put(`/api/bills/${bill.id}`, edit())).json<Bill>();
    expect(changed.splits?.find((s) => s.participant === "Bob")?.settled).toBe(false);
  });

  it.each([{ paidBy: "Bob" }, { currency: "EUR" }])(
    "reopens settled shares and tells members when the debt itself changes: %o",
    async (change) => {
      const { as, social, bill } = await setup();
      for (const participant of ["Alice", "Bob"])
        await as("alice").patch(`/api/bills/${bill.id}/settle`, { participant });
      const changed = (
        await as("alice").put(`/api/bills/${bill.id}`, edit({ totalAmount: 100, ...change }))
      ).json<Bill>();
      expect(changed.splits?.map((s) => s.settled)).toEqual([false, false]);
      expect(
        social.notificationRepository.items.filter((n) => n.type === "bill_updated"),
      ).toHaveLength(1);
    },
  );

  it("stops emailing after the sender's daily limit but keeps notifying in the app", async () => {
    const { as, social, bill } = await setup();
    for (let i = 0; i < EMAIL_DAILY_LIMIT + 2; i++)
      await as("alice").put(`/api/bills/${bill.id}`, edit({ title: `Dinner ${i}` }));
    // Everything Bob was emailed, setup()'s friend request, group and bill included, came from Alice.
    expect(social.emails.filter((e) => e.to === people.bob.email)).toHaveLength(EMAIL_DAILY_LIMIT);
    // One notice for the bill, and it tells of the last edit.
    expect(
      social.notificationRepository.items
        .filter((n) => n.type === "bill_updated")
        .map((n) => n.data.billTitle),
    ).toEqual([`Dinner ${EMAIL_DAILY_LIMIT + 1}`]);
  });

  it("rejects invalid data and other users' bills", async () => {
    const { as, bill } = await setup();
    expect(
      (await as("alice").put(`/api/bills/${bill.id}`, edit({ totalAmount: -1 }))).statusCode,
    ).toBe(400);
    expect((await as("bob").put(`/api/bills/${bill.id}`, edit())).statusCode).toBe(404);
  });
});

describe("bill photos", () => {
  it("lets the owner upload, view and delete a photo, and a linked member view it", async () => {
    const { as, bill } = await setup();
    const uploaded = await as("alice").post(`/api/bills/${bill.id}/photos`, { dataUrl: PNG });
    expect(uploaded.statusCode).toBe(201);
    const [photoId] = uploaded.json<Bill>().photos!;
    const url = `/api/bills/${bill.id}/photos/${photoId}`;

    const own = await as("alice").get(url);
    expect(own.statusCode).toBe(200);
    expect(own.headers["content-type"]).toBe("image/png");
    expect(own.rawPayload.subarray(1, 4).toString()).toBe("PNG");
    expect((await as("bob").get(url)).statusCode).toBe(200);
    expect((await as("cy").get(url)).statusCode).toBe(404);

    // A photo in photo storage is a redirect, and still only for people with access.
    const find = vi
      .spyOn(InMemoryBillRepository.prototype, "findPhoto")
      .mockResolvedValue({ url: "https://photos.example/signed" });
    expect((await as("bob").get(url)).headers.location).toBe("https://photos.example/signed");
    expect((await as("cy").get(url)).statusCode).toBe(404);
    find.mockRestore();

    expect((await as("bob").delete(url)).statusCode).toBe(404);
    const removed = await as("alice").delete(url);
    expect(removed.json<Bill>().photos ?? []).toEqual([]);
    expect((await as("alice").get(url)).statusCode).toBe(404);
  });

  it("rejects non-images, strangers and photos past the limit", async () => {
    const { as, bill } = await setup();
    const path = `/api/bills/${bill.id}/photos`;
    const svg = "data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=";
    expect((await as("alice").post(path, { dataUrl: svg })).statusCode).toBe(400);
    expect((await as("cy").post(path, { dataUrl: PNG })).statusCode).toBe(404);
    for (let i = 0; i < MAX_BILL_PHOTOS; i++)
      expect((await as("alice").post(path, { dataUrl: PNG })).statusCode).toBe(201);
    expect((await as("alice").post(path, { dataUrl: PNG })).statusCode).toBe(409);
  });

  it("refuses uploads once the account holds the most photos", async () => {
    const { as, bill } = await setup();
    const count = vi
      .spyOn(InMemoryBillRepository.prototype, "countPhotos")
      .mockResolvedValue(MAX_USER_PHOTOS);
    const response = await as("alice").post(`/api/bills/${bill.id}/photos`, { dataUrl: PNG });
    expect(response.statusCode).toBe(409);
    expect(response.json().error).toContain(String(MAX_USER_PHOTOS));
    count.mockRestore();
  });
});

describe("account limits", () => {
  it("refuses new bills and groups once the account holds the most", async () => {
    const { as } = await setup();
    const bills = vi
      .spyOn(InMemoryBillRepository.prototype, "countBills")
      .mockResolvedValue(MAX_USER_BILLS);
    const groups = vi
      .spyOn(InMemoryGroupRepository.prototype, "count")
      .mockResolvedValue(MAX_USER_GROUPS);
    const bill = await as("alice").post("/api/bills", {
      title: "One more",
      totalAmount: 10,
      currency: "USD",
      participants: ["Alice", "Bob"],
      paidBy: "Alice",
    });
    const group = await as("alice").post("/api/groups", {
      name: "One more",
      category: "Friends",
      members: ["Alice"],
    });
    expect([bill.statusCode, group.statusCode]).toEqual([409, 409]);
    expect(bill.json().error).toContain(String(MAX_USER_BILLS));
    expect(group.json().error).toContain(String(MAX_USER_GROUPS));
    bills.mockRestore();
    groups.mockRestore();
  });
});

describe("profile avatar", () => {
  it("saves and clears a photo", async () => {
    const { as } = await setup();
    const saved = await as("alice").patch("/api/profile", { avatar: PNG });
    expect(saved.statusCode).toBe(200);
    expect(saved.json().avatar).toBe(PNG);
    expect((await as("alice").get("/api/profile")).json().avatar).toBe(PNG);
    expect((await as("alice").patch("/api/profile", { avatar: null })).json().avatar).toBeNull();
    expect(
      (await as("alice").patch("/api/profile", { avatar: "javascript:alert(1)" })).statusCode,
    ).toBe(400);
  });
});

describe("password sign-in with an @handle", () => {
  async function signIn(email: string) {
    const authHandler = vi.fn(async (request: Request) => Response.json(await request.json()));
    const app = await buildApp({
      profileRepository: new InMemoryProfileRepository(),
      groupRepository: new InMemoryGroupRepository(),
      ...socialDeps(),
      billRepository: {} as never,
      getSession: vi.fn(),
      authPlugin: (instance) =>
        authRoute(instance, {
          authHandler,
          resolveHandleEmail: async (handle) =>
            handle.replace(/^@/, "") === "alice" ? "alice@example.com" : null,
        }),
    });
    const response = await app.inject({
      method: "POST",
      url: "/api/auth/sign-in/email",
      payload: { email, password: "secret123" },
    });
    return response.json<{ email: string; password: string }>();
  }

  it("swaps a handle for its account email before better-auth sees it", async () => {
    expect(await signIn("@alice")).toEqual({ email: "alice@example.com", password: "secret123" });
    expect((await signIn("alice")).email).toBe("alice@example.com");
  });

  it("sends an unknown handle to an address that can't exist, and leaves emails alone", async () => {
    expect((await signIn("@nobody")).email).toBe("no-account@handle.invalid");
    expect((await signIn("bob@example.com")).email).toBe("bob@example.com");
  });
});
