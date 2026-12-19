import { describe, expect, it } from "vitest";
import type {
  FriendsResponse,
  GroupDetail,
  GroupSummary,
  NotificationsResponse,
} from "@bill-splitter/core";
import { buildApp } from "../../src/app.js";
import { ADD_FRIEND_LIMIT } from "../../src/routes/friends.js";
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
  nova: { userId: "u-nova", name: "Nova", handle: "@nova", email: "nova@example.com" },
};
/** Signed up with a password and never confirmed the address. */
const unverified = new Set<Who>(["nova"]);
type Who = keyof typeof people;

async function setup() {
  const profileRepository = new InMemoryProfileRepository();
  const social = socialDeps(profileRepository);
  const groupRepository = new InMemoryGroupRepository();
  const billRepository = new InMemoryBillRepository();
  for (const person of Object.values(people)) social.userDirectory.add(person);
  const app = await buildApp({
    billRepository,
    profileRepository,
    groupRepository,
    ...social,
    getSession: async (headers) => {
      const who = people[headers["x-user"] as Who];
      const key = headers["x-user"] as Who;
      return who
        ? {
            user: {
              id: who.userId,
              name: who.name,
              email: who.email,
              emailVerified: !unverified.has(key),
            },
          }
        : null;
    },
  });
  const as = (who: Who) => ({
    get: (url: string) => app.inject({ method: "GET", url, headers: { "x-user": who } }),
    post: (url: string, payload?: object) =>
      app.inject({
        method: "POST",
        url,
        headers: { "x-user": who },
        ...(payload ? { payload } : {}),
      }),
    delete: (url: string) => app.inject({ method: "DELETE", url, headers: { "x-user": who } }),
    patch: (url: string, payload: object) =>
      app.inject({ method: "PATCH", url, headers: { "x-user": who }, payload }),
  });
  async function befriend(a: Who, b: Who) {
    const sent = await as(a).post("/api/friends", { query: people[b].handle });
    expect(sent.statusCode).toBe(201);
    const { incoming } = (await as(b).get("/api/friends")).json<FriendsResponse>();
    const request = incoming.find((entry) => entry.userId === people[a].userId)!;
    expect((await as(b).post(`/api/friends/${request.id}/accept`)).statusCode).toBe(200);
  }
  return { app, social, groupRepository, billRepository, as, befriend };
}

const notificationsOf = async (client: {
  get: (url: string) => Promise<{ json: () => unknown }>;
}) => (await client.get("/api/notifications")).json() as NotificationsResponse;

describe("friends", () => {
  it("requests by handle, notifies and emails, and accepts", async () => {
    const { as, social } = await setup();
    const sent = await as("alice").post("/api/friends", { query: "@BOB" });
    expect(sent.statusCode).toBe(201);
    expect(sent.json()).toMatchObject({ status: "requested", friend: { name: "Bob" } });

    const bobView = (await as("bob").get("/api/friends")).json<FriendsResponse>();
    expect(bobView.incoming).toHaveLength(1);
    // A request can come from a stranger, so emails are never part of the listing.
    expect(JSON.stringify(bobView)).not.toContain("@example.com");
    expect((await notificationsOf(as("bob"))).notifications[0]).toMatchObject({
      type: "friend_request",
      data: { fromName: "Alice" },
    });
    expect(social.emails.map((e) => [e.to, e.subject])).toEqual([
      ["bob@example.com", "Alice sent you a friend request"],
    ]);

    expect(
      (await as("alice").post(`/api/friends/${bobView.incoming[0]!.id}/accept`)).statusCode,
    ).toBe(404);
    expect(
      (await as("bob").post(`/api/friends/${bobView.incoming[0]!.id}/accept`)).statusCode,
    ).toBe(200);
    expect((await as("alice").get("/api/friends")).json<FriendsResponse>().friends).toMatchObject([
      { userId: "u-bob", name: "Bob", handle: "@bob" },
    ]);
    expect((await notificationsOf(as("alice"))).notifications[0]!.type).toBe("friend_accepted");
    expect((await as("alice").post("/api/friends", { query: "@bob" })).statusCode).toBe(409);
  });

  it("adding someone who already asked you accepts their request", async () => {
    const { as } = await setup();
    await as("alice").post("/api/friends", { query: "@bob" });
    expect(
      (await as("bob").post("/api/friends", { query: "alice@example.com" })).json(),
    ).toMatchObject({
      status: "accepted",
    });
    expect((await as("alice").get("/api/friends")).json<FriendsResponse>().friends).toHaveLength(1);
  });

  it("rejects yourself and unknown handles", async () => {
    const { as } = await setup();
    expect((await as("alice").post("/api/friends", { query: "@alice" })).statusCode).toBe(400);
    expect((await as("alice").post("/api/friends", { query: "@nobody" })).statusCode).toBe(404);
    expect((await as("alice").post("/api/friends", { query: "" })).statusCode).toBe(400);
  });

  it("invites an unknown email and connects whoever claims the link", async () => {
    const { as, social } = await setup();
    const invited = await as("alice").post("/api/friends", { query: "New@Example.com" });
    expect(invited.json()).toEqual({ status: "invited" });
    expect((await as("alice").get("/api/friends")).json<FriendsResponse>().invited).toMatchObject([
      { email: "new@example.com" },
    ]);
    const token = decodeURIComponent(/invite=([^"&]+)/.exec(social.emails[0]!.html)![1]!);
    expect(social.emails[0]!.to).toBe("new@example.com");

    expect((await as("alice").get(`/api/friends/invites/${token}`)).statusCode).toBe(404);
    expect((await as("cy").get(`/api/friends/invites/${token}`)).json()).toEqual({
      fromName: "Alice",
      fromHandle: "@alice",
    });
    expect((await as("alice").post(`/api/friends/invites/${token}/claim`)).statusCode).toBe(404);
    expect((await as("cy").post(`/api/friends/invites/${token}/claim`)).statusCode).toBe(200);
    expect((await as("cy").post(`/api/friends/invites/${token}/claim`)).statusCode).toBe(404);
    expect((await as("alice").get("/api/friends")).json<FriendsResponse>()).toMatchObject({
      friends: [{ userId: "u-cy" }],
      invited: [],
    });
  });

  it("answers an email with an account like one without, but still sends the request", async () => {
    const { as } = await setup();
    const sent = await as("alice").post("/api/friends", { query: "Bob@Example.com" });
    expect(sent.statusCode).toBe(201);
    expect(sent.json()).toEqual({ status: "invited" });
    expect((await as("bob").get("/api/friends")).json<FriendsResponse>().incoming).toMatchObject([
      { userId: "u-alice" },
    ]);
    // Unverified senders get the same 403 for both, so it can't be used to probe either.
    expect((await as("nova").post("/api/friends", { query: "bob@example.com" })).statusCode).toBe(
      403,
    );
  });

  it("only lets users with a verified email send invite emails", async () => {
    const { as, social } = await setup();
    const sent = await as("nova").post("/api/friends", { query: "stranger@example.com" });
    expect(sent.statusCode).toBe(403);
    expect(social.emails).toEqual([]);
    // Adding an existing account by handle sends no email to a stranger, so it stays open.
    expect((await as("nova").post("/api/friends", { query: "@alice" })).statusCode).toBe(201);
  });

  it("answers a repeated request with 409, not a server error", async () => {
    const { as, social } = await setup();
    // Simulate losing the race: the row appears after the route's own check.
    const realBetween = social.friendRepository.between.bind(social.friendRepository);
    social.friendRepository.between = async () => null;
    await as("alice").post("/api/friends", { query: "@bob" });
    const second = await as("bob").post("/api/friends", { query: "@alice" });
    social.friendRepository.between = realBetween;
    expect(second.statusCode).toBe(409);
    expect((await as("bob").get("/api/friends")).json<FriendsResponse>().incoming).toHaveLength(1);
  });

  it("either side can remove a friendship", async () => {
    const { as, befriend } = await setup();
    await befriend("alice", "bob");
    const [friend] = (await as("bob").get("/api/friends")).json<FriendsResponse>().friends;
    expect((await as("cy").delete(`/api/friends/${friend!.id}`)).statusCode).toBe(404);
    expect((await as("bob").delete(`/api/friends/${friend!.id}`)).statusCode).toBe(204);
    expect((await as("alice").get("/api/friends")).json<FriendsResponse>().friends).toEqual([]);
  });
});

describe("friend lookup", () => {
  it("previews by handle, but an email only reveals people you're already connected to", async () => {
    const { as, befriend } = await setup();
    const lookup = async (q: string) =>
      (await as("alice").get(`/api/friends/lookup?q=${encodeURIComponent(q)}`)).json();
    expect(await lookup("@bob")).toEqual({
      status: "found",
      person: { userId: "u-bob", name: "Bob", handle: "@bob" },
    });
    // Same answer for an email with no account and one with an unconnected account.
    expect(await lookup("stranger@example.com")).toEqual({ status: "email" });
    expect(await lookup("bob@example.com")).toEqual({ status: "email" });
    expect(await lookup("@nobody")).toEqual({ status: "not_found" });
    expect(await lookup("@alice")).toEqual({ status: "self" });
    await befriend("alice", "bob");
    expect((await lookup("bob@example.com")).status).toBe("friends");
  });
});

describe("shared groups", () => {
  const trip = {
    name: "Goa Trip",
    category: "Friends",
    members: ["Alice", "Bob", "Cy"],
    memberLinks: [{ name: "Bob", userId: "u-bob" }],
  };
  const dinner = {
    title: "Dinner",
    totalAmount: 90,
    currency: "USD",
    participants: ["Alice", "Bob", "Cy"],
    paidBy: "Alice",
    splitMode: "equal",
    group: "Goa Trip",
  };

  it("only links accepted friends who are members", async () => {
    const { as, befriend } = await setup();
    expect((await as("alice").post("/api/groups", trip)).json()).toEqual({
      error: "You can only add your friends.",
    });
    await befriend("alice", "bob");
    const badName = { ...trip, memberLinks: [{ name: "Robert", userId: "u-bob" }] };
    expect((await as("alice").post("/api/groups", badName)).statusCode).toBe(400);
    expect((await as("alice").post("/api/groups", trip)).statusCode).toBe(201);
  });

  it("unfriending ends the friend's access to the owner's groups", async () => {
    const { as, befriend } = await setup();
    await befriend("alice", "bob");
    await as("alice").post("/api/groups", trip);
    const shared = (await as("bob").get("/api/groups")).json<GroupSummary[]>()[0]!;
    expect(shared.role).toBe("member");

    const [friend] = (await as("bob").get("/api/friends")).json<FriendsResponse>().friends;
    expect((await as("bob").delete(`/api/friends/${friend!.id}`)).statusCode).toBe(204);

    expect((await as("bob").get(`/api/groups/${shared.id}`)).statusCode).toBe(404);
    expect((await as("bob").get("/api/groups")).json<GroupSummary[]>()).toEqual([]);
  });

  it("unfriending can be retried until group access is gone, even if a write fails", async () => {
    const { as, befriend, groupRepository } = await setup();
    await befriend("alice", "bob");
    await as("alice").post("/api/groups", trip);
    const shared = (await as("bob").get("/api/groups")).json<GroupSummary[]>()[0]!;
    const [friend] = (await as("bob").get("/api/friends")).json<FriendsResponse>().friends;

    const unlinkBetween = groupRepository.unlinkBetween.bind(groupRepository);
    groupRepository.unlinkBetween = async () => {
      groupRepository.unlinkBetween = unlinkBetween;
      throw new Error("database unavailable");
    };
    expect((await as("bob").delete(`/api/friends/${friend!.id}`)).statusCode).toBe(500);
    // The friendship survives the failed attempt, so the retry can finish the job.
    expect((await as("bob").delete(`/api/friends/${friend!.id}`)).statusCode).toBe(204);
    expect((await as("bob").get(`/api/groups/${shared.id}`)).statusCode).toBe(404);
  });

  it("lets a linked friend read the group from their side, and nobody else", async () => {
    const { as, befriend, social } = await setup();
    await befriend("alice", "bob");
    await as("alice").post("/api/groups", trip);
    const bill = (await as("alice").post("/api/bills", dinner)).json<{ id: string }>();
    await as("alice").post(`/api/bills/${bill.id}/share`, { enabled: true });

    const bobGroups = (await as("bob").get("/api/groups?currency=USD")).json<GroupSummary[]>();
    const shared = bobGroups.find((g) => g.role === "member")!;
    expect(shared).toMatchObject({
      name: "Goa Trip",
      ownerName: "Alice",
      selfName: "Bob",
      billCount: 1,
      netBalanceDisplay: -30,
    });
    expect(shared.id).toMatch(/^s-/);
    expect(shared.memberLinks).toBeUndefined();

    const detail = (
      await as("bob").get(`/api/groups/${shared.id}?currency=USD`)
    ).json<GroupDetail>();
    expect(detail.bills.map((b) => [b.title, b.shareToken])).toEqual([["Dinner", null]]);

    // Same id, not a member: indistinguishable from a missing group.
    expect((await as("cy").get(`/api/groups/${shared.id}`)).statusCode).toBe(404);
    expect((await as("cy").get("/api/groups")).json<GroupSummary[]>()).toEqual([]);
    // Members read only: the owner's bills stay unreachable for writes.
    expect(
      (await as("bob").patch(`/api/bills/${bill.id}/settle`, { participant: "Bob", settled: true }))
        .statusCode,
    ).toBe(404);

    const bobNotes = (await notificationsOf(as("bob"))).notifications.map((n) => n.type);
    expect(bobNotes.slice(0, 2)).toEqual(["bill_added", "added_to_group"]);
    // Both are emailed; the bill email carries Bob's own share.
    expect(social.emails.map((e) => e.subject)).toEqual(
      expect.arrayContaining([
        "Alice added you to Goa Trip",
        "New bill: Dinner ($30.00 your share)",
      ]),
    );
  });

  it("reminds and confirms settling with linked members only", async () => {
    const { as, befriend, social } = await setup();
    await befriend("alice", "bob");
    await as("alice").post("/api/groups", trip);
    const bill = (await as("alice").post("/api/bills", dinner)).json<{ id: string }>();
    const remind = (participant: string) =>
      as("alice").post(`/api/bills/${bill.id}/remind`, { participant });

    expect((await remind("Bob")).statusCode).toBe(200);
    expect(social.emails.at(-1)).toMatchObject({
      to: "bob@example.com",
      subject: "Reminder: $30.00 owed to Alice in Goa Trip",
    });
    // A second reminder the same day is refused, so the button can't flood Bob's inbox.
    const again = await remind("Bob");
    expect(again.statusCode).toBe(429);
    expect(Number(again.headers["retry-after"])).toBeGreaterThan(0);
    expect(social.emails.filter((e) => e.subject.startsWith("Reminder")).length).toBe(1);
    // Cy is only a name in the group, with no account to reach.
    expect((await remind("Cy")).statusCode).toBe(409);
    // Only the owner can remind.
    expect(
      (await as("bob").post(`/api/bills/${bill.id}/remind`, { participant: "Alice" })).statusCode,
    ).toBe(404);

    await as("alice").patch(`/api/bills/${bill.id}/settle`, { participant: "Bob", settled: true });
    expect(social.emails.at(-1)).toMatchObject({
      to: "bob@example.com",
      subject: "Alice settled $30.00 with you",
    });
    const types = (await notificationsOf(as("bob"))).notifications.map((n) => n.type);
    expect(types.slice(0, 2)).toEqual(["bill_settled", "payment_reminder"]);
    // Settled shares owe nothing, so there is nothing to remind about.
    expect((await remind("Bob")).statusCode).toBe(400);
  });

  it("matches a bill's participant to the linked member name ignoring case", async () => {
    const { as, befriend, social } = await setup();
    await befriend("alice", "bob");
    await as("alice").post("/api/groups", trip);
    const bill = (
      await as("alice").post("/api/bills", {
        ...dinner,
        participants: ["Alice", "bob", "Cy"],
      })
    ).json<{ id: string }>();
    expect(social.emails.at(-1)?.subject).toBe("New bill: Dinner ($30.00 your share)");
    const remind = (participant: string) =>
      as("alice").post(`/api/bills/${bill.id}/remind`, { participant });
    expect((await remind("bob")).statusCode).toBe(200);
    // One daily cooldown per person, however the name is spelled.
    expect((await remind("BOB")).statusCode).toBe(429);
  });

  it("owner links a friend to an existing bill-only group, and can unlink them", async () => {
    const { as, befriend } = await setup();
    await befriend("alice", "cy");
    await as("alice").post("/api/bills", dinner);
    const own = (await as("alice").get("/api/groups")).json<GroupSummary[]>()[0]!;

    const linked = await as("alice").post(`/api/groups/${own.id}/members`, { userId: "u-cy" });
    expect(linked.statusCode).toBe(201);
    expect(linked.json()).toEqual({ memberLinks: [{ name: "Cy", userId: "u-cy" }] });
    expect(
      (await as("alice").post(`/api/groups/${own.id}/members`, { userId: "u-cy" })).statusCode,
    ).toBe(409);
    expect(
      (await as("alice").post(`/api/groups/${own.id}/members`, { userId: "u-bob" })).statusCode,
    ).toBe(400);
    expect((await as("cy").get("/api/groups?currency=USD")).json<GroupSummary[]>()).toMatchObject([
      { name: "Goa Trip", netBalanceDisplay: -30, role: "member" },
    ]);

    expect((await as("alice").delete(`/api/groups/${own.id}/members/u-cy`)).statusCode).toBe(204);
    expect((await as("cy").get("/api/groups")).json<GroupSummary[]>()).toEqual([]);
  });

  it("one group's page and member changes read only that group's bills", async () => {
    const { as, befriend, billRepository } = await setup();
    await befriend("alice", "cy");
    await as("alice").post("/api/bills", dinner);
    await as("alice").post("/api/bills", { ...dinner, group: "Other", title: "Lunch" });
    const own = (await as("alice").get("/api/groups"))
      .json<GroupSummary[]>()
      .find((g) => g.name === "Goa Trip")!;
    billRepository.listByUser = async () => {
      throw new Error("reads every bill");
    };

    const detail = await as("alice").get(`/api/groups/${own.id}`);
    expect(detail.statusCode).toBe(200);
    expect(detail.json<GroupDetail>()).toMatchObject({
      group: { id: own.id, name: "Goa Trip", role: "owner", billCount: 1 },
      bills: [{ title: dinner.title }],
    });
    expect(
      (await as("alice").post(`/api/groups/${own.id}/members`, { userId: "u-cy" })).statusCode,
    ).toBe(201);
    expect((await as("alice").delete(`/api/groups/${own.id}/members/u-cy`)).statusCode).toBe(204);
    expect((await as("alice").get("/api/groups/nope~00000000")).statusCode).toBe(404);
  });

  it("a member can leave, but cannot remove others", async () => {
    const { as, befriend } = await setup();
    await befriend("alice", "bob");
    await befriend("alice", "cy");
    await as("alice").post("/api/groups", {
      ...trip,
      memberLinks: [...trip.memberLinks, { name: "Cy", userId: "u-cy" }],
    });
    const id = (await as("bob").get("/api/groups")).json<GroupSummary[]>()[0]!.id;
    expect((await as("bob").delete(`/api/groups/${id}/members/u-cy`)).statusCode).toBe(404);
    expect((await as("bob").delete(`/api/groups/${id}/members/u-bob`)).statusCode).toBe(204);
    expect((await as("bob").get(`/api/groups/${id}`)).statusCode).toBe(404);
    expect((await as("cy").get(`/api/groups/${id}`)).statusCode).toBe(200);
  });
});

describe("notifications", () => {
  it("respects the email preference and marks notifications read", async () => {
    const { as, befriend, social } = await setup();
    await as("bob").patch("/api/profile", { emailNotifications: false });
    await befriend("alice", "bob");
    expect(social.emails.filter((e) => e.to === "bob@example.com")).toEqual([]);

    const { notifications, unreadCount } = await notificationsOf(as("bob"));
    expect(unreadCount).toBe(1);
    await as("bob").post("/api/notifications/read", { ids: [notifications[0]!.id] });
    expect((await notificationsOf(as("bob"))).unreadCount).toBe(0);

    // `before` leaves notifications newer than the cutoff unread.
    await as("alice").post("/api/notifications/read", { before: "2000-01-01T00:00:00.000Z" });
    expect((await notificationsOf(as("alice"))).unreadCount).toBe(1);
    await as("alice").post("/api/notifications/read");
    expect((await notificationsOf(as("alice"))).unreadCount).toBe(0);
    expect((await as("alice").post("/api/notifications/read", { ids: "x" })).statusCode).toBe(400);
  });
});

describe("abuse limits", () => {
  it("caps how many people one user can look up and add per hour", async () => {
    const { as } = await setup();
    for (let i = 0; i < ADD_FRIEND_LIMIT; i++)
      expect((await as("alice").post("/api/friends", { query: `@ghost${i}` })).statusCode).toBe(
        404,
      );
    const blocked = await as("alice").post("/api/friends", { query: "@bob" });
    expect(blocked.statusCode).toBe(429);
    expect(Number(blocked.headers["retry-after"])).toBeGreaterThan(0);
    // Input that fails validation is not a lookup, so it does not use up the budget.
    for (let i = 0; i < ADD_FRIEND_LIMIT; i++)
      expect((await as("bob").post("/api/friends", { query: "a" })).statusCode).toBe(400);
    expect((await as("bob").post("/api/friends", { query: "@cy" })).statusCode).toBe(201);
    // The budget is per user.
    expect((await as("cy").post("/api/friends", { query: "@bob" })).statusCode).toBe(201);
  });

  it("keeps handles unique regardless of case", async () => {
    const { as } = await setup();
    expect((await as("alice").patch("/api/profile", { handle: "sam" })).statusCode).toBe(200);
    const taken = await as("bob").patch("/api/profile", { handle: "SAM" });
    expect(taken.statusCode).toBe(409);
    expect(taken.json()).toMatchObject({ error: "That handle is taken" });
    expect((await as("alice").patch("/api/profile", { handle: "Sam" })).statusCode).toBe(200);
  });
});
