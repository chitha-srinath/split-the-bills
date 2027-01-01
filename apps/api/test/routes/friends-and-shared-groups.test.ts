import { describe, expect, it, vi, onTestFinished } from "vitest";
import {
  MAX_USER_GROUPS,
  type Bill,
  type FriendsResponse,
  type GroupDetail,
  type GroupSummary,
  type NotificationsResponse,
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

async function setup(options: { rateLimit?: boolean } = {}) {
  const profileRepository = new InMemoryProfileRepository();
  const social = socialDeps(profileRepository);
  const groupRepository = new InMemoryGroupRepository();
  const billRepository = new InMemoryBillRepository();
  for (const [key, person] of Object.entries(people))
    social.userDirectory.add({ ...person, emailVerified: !unverified.has(key as Who) });
  const app = await buildApp({
    billRepository,
    profileRepository,
    groupRepository,
    ...social,
    ...options,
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
    put: (url: string, payload: object) =>
      app.inject({ method: "PUT", url, headers: { "x-user": who }, payload }),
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
  return { app, social, profileRepository, groupRepository, billRepository, as, befriend };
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

  it("shows photos of friends and people who asked you, and emails the sender's", async () => {
    const { as, social } = await setup();
    const photo = (who: Who) => `https://photos.test/${who}`;
    for (const who of ["alice", "bob"] as const)
      social.userDirectory.add({ ...people[who], emailVerified: true, avatar: photo(who) });
    const list = async (who: Who) => (await as(who).get("/api/friends")).json<FriendsResponse>();

    await as("alice").post("/api/friends", { query: "@bob" });
    expect(social.emails[0]!.html).toContain(photo("alice"));
    const { incoming } = await list("bob");
    expect(incoming[0]!.avatar).toBe(photo("alice"));
    expect((await list("alice")).outgoing[0]!.avatar).toBe(photo("bob"));
    const found = await as("cy").get("/api/friends/lookup?q=@bob");
    expect(found.json().person.avatar).toBe(photo("bob"));

    await as("bob").post(`/api/friends/${incoming[0]!.id}/accept`);
    expect((await list("alice")).friends[0]!.avatar).toBe(photo("bob"));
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
      fromAvatar: null,
    });
    expect((await as("alice").post(`/api/friends/invites/${token}/claim`)).statusCode).toBe(404);
    expect((await as("cy").post(`/api/friends/invites/${token}/claim`)).statusCode).toBe(200);
    expect((await as("cy").post(`/api/friends/invites/${token}/claim`)).statusCode).toBe(404);
    expect((await as("alice").get("/api/friends")).json<FriendsResponse>()).toMatchObject({
      friends: [{ userId: "u-cy" }],
      invited: [],
    });
  });

  it("claiming an invite accepts a request already waiting, and tells the inviter", async () => {
    const { as, social } = await setup();
    await as("alice").post("/api/friends", { query: "new@example.com" });
    const token = decodeURIComponent(/invite=([^"&]+)/.exec(social.emails[0]!.html)![1]!);
    await as("cy").post("/api/friends", { query: "@alice" });
    expect((await as("cy").post(`/api/friends/invites/${token}/claim`)).statusCode).toBe(200);
    expect((await as("cy").get("/api/friends")).json<FriendsResponse>()).toMatchObject({
      friends: [{ userId: "u-alice" }],
      outgoing: [],
    });
    expect((await notificationsOf(as("alice"))).notifications[0]?.type).toBe("friend_accepted");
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

  it("shows an email with an account like one without until the request is accepted", async () => {
    const { as } = await setup();
    const views = async (email: string) => {
      await as("alice").post("/api/friends", { query: email });
      const list = (await as("alice").get("/api/friends")).json<FriendsResponse>();
      const lookup = await as("alice").get(`/api/friends/lookup?q=${encodeURIComponent(email)}`);
      const again = await as("alice").post("/api/friends", { query: email });
      const id = list.invited[0]!.id;
      expect((await as("alice").delete(`/api/friends/${id}`)).statusCode).toBe(204);
      return JSON.stringify([list, lookup.json(), again.statusCode, again.json()])
        .replaceAll(id, "ID")
        .replaceAll(email, "EMAIL");
    };
    expect(await views("bob@example.com")).toBe(await views("stranger@example.com"));

    // Cancelling the invite entry also took back the request behind it.
    expect((await as("bob").get("/api/friends")).json<FriendsResponse>().incoming).toEqual([]);

    await as("alice").post("/api/friends", { query: "bob@example.com" });
    const [request] = (await as("bob").get("/api/friends")).json<FriendsResponse>().incoming;
    await as("bob").post(`/api/friends/${request!.id}/accept`);
    expect((await as("alice").get("/api/friends")).json<FriendsResponse>()).toMatchObject({
      friends: [{ name: "Bob" }],
      invited: [],
    });
  });

  it("never links an email to an @handle, whichever was added first", async () => {
    const { as } = await setup();
    const lookup = async (q: string) =>
      (await as("alice").get(`/api/friends/lookup?q=${encodeURIComponent(q)}`)).json();
    const list = async () => (await as("alice").get("/api/friends")).json<FriendsResponse>();
    const add = async (query: string) => {
      const { statusCode, body } = await as("alice").post("/api/friends", { query });
      return [statusCode, JSON.parse(body).status];
    };
    const both = { outgoing: [{ handle: "@bob" }], invited: [{ email: "bob@example.com" }] };

    await add("bob@example.com");
    expect(await lookup("@bob")).toMatchObject({ status: "found" });
    expect(await add("@bob")).toEqual([201, "requested"]);
    expect(await list()).toMatchObject(both);

    const { outgoing, invited } = await list();
    for (const { id } of [...outgoing, ...invited]) await as("alice").delete(`/api/friends/${id}`);
    await add("@bob");
    expect(await lookup("bob@example.com")).toEqual({ status: "email" });
    expect(await add("bob@example.com")).toEqual([201, "invited"]);
    expect(await list()).toMatchObject(both);
    expect((await as("bob").get("/api/friends")).json<FriendsResponse>().incoming).toHaveLength(1);
  });

  it("drops an open email invite once the two become friends another way", async () => {
    const { as, social, befriend } = await setup();
    // Bob joined after Alice invited his address, without using the link.
    await social.friendRepository.invite("u-alice", "bob@example.com");
    await social.friendRepository.invite("u-alice", "stranger@example.com");
    await befriend("alice", "bob");
    expect((await as("alice").get("/api/friends")).json<FriendsResponse>().invited).toMatchObject([
      { email: "stranger@example.com" },
    ]);
  });

  it("only lets users with a verified email send invite emails", async () => {
    const { as, social } = await setup();
    const sent = await as("nova").post("/api/friends", { query: "stranger@example.com" });
    expect(sent.statusCode).toBe(403);
    expect(social.emails).toEqual([]);
    // Adding an existing account by handle sends no email to a stranger, so it stays open.
    expect((await as("nova").post("/api/friends", { query: "@alice" })).statusCode).toBe(201);
  });

  it("refuses email invites, known address or not, once the sender's daily emails are spent", async () => {
    const { as, social } = await setup();
    social.notifier.canEmail = async () => false;
    for (const query of ["stranger@example.com", "bob@example.com"])
      expect((await as("alice").post("/api/friends", { query })).statusCode).toBe(429);
    expect(social.friendRepository.rows).toEqual([]);
    expect(social.emails).toEqual([]);
  });

  it("stops emailing the same person over and over, known address or not, even after cancelling", async () => {
    const { as, social } = await setup();
    const cancelAll = async () => {
      const list = (await as("alice").get("/api/friends")).json<FriendsResponse>();
      for (const { id } of [...list.invited, ...list.outgoing])
        await as("alice").delete(`/api/friends/${id}`);
    };
    for (const query of ["stranger@example.com", "bob@example.com"]) {
      const codes = [];
      for (let i = 0; i < 4; i++) {
        codes.push((await as("alice").post("/api/friends", { query })).statusCode);
        await cancelAll();
      }
      expect(codes).toEqual([201, 201, 201, 429]);
    }
    expect(social.emails.filter((email) => email.to === "stranger@example.com")).toHaveLength(3);

    // By @handle the request still arrives in the app, but Bob had today's emails already.
    expect((await as("alice").post("/api/friends", { query: "@bob" })).statusCode).toBe(201);
    expect(social.emails).toHaveLength(6);
    expect((await as("bob").get("/api/friends")).json<FriendsResponse>().incoming).toHaveLength(1);
  });

  it("counts an email invite the same for the sender, whoever has the address", async () => {
    const { as, social, profileRepository } = await setup();
    // Bob already had today's emails by @handle, Cy turned emails off, the stranger has no account.
    for (let i = 0; i < 3; i++) await social.notifier.mayInvite("u-alice", "u-bob");
    profileRepository.emailOptOuts = async () => new Set(["u-cy"]);
    for (const [i, query] of [
      "bob@example.com",
      "cy@example.com",
      "stranger@example.com",
    ].entries()) {
      expect((await as("alice").post("/api/friends", { query })).statusCode).toBe(201);
      for (const key of ["u-alice", "everyone"])
        expect(await social.emailQuota.sentToday(key)).toBe(i + 1);
    }
    expect(social.emails.map(({ to }) => to)).toEqual(["stranger@example.com"]);
    // One that is sent counts once.
    profileRepository.emailOptOuts = async () => new Set();
    await as("cy").post("/api/friends", { query: "alice@example.com" });
    expect(social.emails.at(-1)?.to).toBe("alice@example.com");
    expect(await social.emailQuota.sentToday("u-cy")).toBe(1);
  });

  it("doesn't say accepted when the request was cancelled at the same moment", async () => {
    const { as, social } = await setup();
    await as("alice").post("/api/friends", { query: "@bob" });
    const emails = social.emails.length;
    social.friendRepository.accept = async () => null;
    expect((await as("bob").post("/api/friends", { query: "@alice" })).statusCode).toBe(409);
    expect(social.emails).toHaveLength(emails);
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

  it("keeps one notification per sender when a request is cancelled and sent again", async () => {
    const { as, social } = await setup();
    for (const query of ["@bob", "@bob", "bob@example.com", "bob@example.com"]) {
      expect((await as("alice").post("/api/friends", { query })).statusCode).toBe(201);
      for (const { id } of [...social.friendRepository.rows])
        await as("alice").delete(`/api/friends/${id}`);
      expect(social.friendRepository.rows).toEqual([]);
    }
    await as("cy").post("/api/friends", { query: "@bob" });
    const { notifications } = await notificationsOf(as("bob"));
    expect(notifications.map((n) => n.data.fromName)).toEqual(["Cy", "Alice"]);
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
      person: { userId: "u-bob", name: "Bob", handle: "@bob", avatar: null },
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

  it("ignores case when a group repeats or links a member name", async () => {
    const { as, befriend } = await setup();
    await befriend("alice", "bob");
    await befriend("alice", "cy");
    const created = await as("alice").post("/api/groups", {
      ...trip,
      members: ["Alice", "Bob", "bob"],
      memberLinks: [{ name: "bob", userId: "u-bob" }],
    });
    expect(created.statusCode).toBe(201);
    const group = created.json<GroupSummary>();
    expect(group.members).toEqual(["Alice", "Bob"]);
    expect(group.memberLinks).toEqual([{ name: "Bob", userId: "u-bob" }]);
    const again = { userId: "u-cy", name: "BOB" };
    expect((await as("alice").post(`/api/groups/${group.id}/members`, again)).statusCode).toBe(409);
  });

  it("include=shared adds other people's bills in groups shared with you, and only those", async () => {
    const { as, befriend } = await setup();
    await befriend("alice", "bob");
    await as("alice").post("/api/groups", trip);
    const bill = (await as("alice").post("/api/bills", dinner)).json<Bill>();
    await as("alice").post(`/api/bills/${bill.id}/share`, { enabled: true });
    await as("alice").post("/api/bills", { ...dinner, title: "Private", group: null });
    const billsOf = async (who: Who, url: string) =>
      (await as(who).get(url)).json<{ bills: Bill[] }>().bills;

    expect(await billsOf("bob", "/api/bills")).toEqual([]);
    expect(await billsOf("bob", "/api/bills?include=shared")).toMatchObject([
      { title: "Dinner", groupOwnerId: "u-alice", shareToken: null },
    ]);
    expect(await billsOf("cy", "/api/bills?include=shared")).toEqual([]);
  });

  it("lists groups newest activity first, shared ones included", async () => {
    const { as, befriend } = await setup();
    await befriend("alice", "bob");
    await as("alice").post("/api/groups", trip);
    vi.useFakeTimers({ toFake: ["Date"] });
    onTestFinished(() => void vi.useRealTimers());
    const add = async (who: Who, group: string, createdAt: string) => {
      const bill = { ...dinner, group, participants: ["Alice", "Bob"], paidBy: "Alice" };
      vi.setSystemTime(createdAt);
      await as(who).post("/api/bills", bill);
    };
    await as("bob").post("/api/groups", { name: "Empty", category: "Friends", members: ["Bob"] });
    await add("bob", "Old", "2026-01-01T00:00:00.000Z");
    await add("alice", "Goa Trip", "2026-02-01T00:00:00.000Z");
    await add("bob", "New", "2026-03-01T00:00:00.000Z");
    const groups = (await as("bob").get("/api/groups")).json<GroupSummary[]>();
    expect(groups.map((g) => g.name)).toEqual(["New", "Goa Trip", "Old", "Empty"]);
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

  it("sends the photos of the owner and linked members, in the order of the members", async () => {
    const { as, befriend, social } = await setup();
    const photo = (who: Who) => `https://photos.test/${who}`;
    for (const who of ["alice", "bob", "cy"] as const)
      social.userDirectory.add({ ...people[who], emailVerified: true, avatar: photo(who) });
    await befriend("alice", "bob");
    // Cy has an account, but the group only knows a name.
    await as("alice").post("/api/groups", { ...trip, members: ["Cy", "Bob", "Alice"] });
    const memberPhotos = [null, photo("bob"), photo("alice")];

    for (const who of ["alice", "bob"] as const) {
      const [listed] = (await as(who).get("/api/groups")).json<GroupSummary[]>();
      const { group } = (await as(who).get(`/api/groups/${listed!.id}`)).json<GroupDetail>();
      for (const view of [listed!, group]) {
        expect(view.members).toEqual(["Cy", "Bob", "Alice"]);
        expect(view.memberPhotos).toEqual(memberPhotos);
        expect(view.ownerPhoto).toBe(who === "bob" ? photo("alice") : undefined);
      }
    }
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
    // Members can't change a bill someone else added.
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

  it("lets members add bills that only they can change, and nobody outside the group", async () => {
    const { as, befriend } = await setup();
    await befriend("alice", "bob");
    await befriend("alice", "cy");
    const links = [...trip.memberLinks, { name: "Cy", userId: "u-cy" }];
    await as("alice").post("/api/groups", { ...trip, memberLinks: links });
    const own = (await as("alice").get("/api/groups")).json<GroupSummary[]>()[0]!;
    const shared = (await as("bob").get("/api/groups")).json<GroupSummary[]>()[0]!;
    const taxi = { ...dinner, title: "Taxi", paidBy: "Bob", sharedGroupId: shared.id };

    expect((await as("nova").post("/api/bills", taxi)).statusCode).toBe(404);
    expect(
      (await as("bob").post("/api/bills", { ...taxi, sharedGroupId: own.id })).statusCode,
    ).toBe(400);
    // The group's stored name wins over whatever was sent.
    const added = await as("bob").post("/api/bills", { ...taxi, group: "Elsewhere" });
    expect(added.statusCode).toBe(201);
    const bill = added.json<Bill>();
    expect(bill).toMatchObject({ group: "Goa Trip", createdBy: "u-bob", groupOwnerId: "u-alice" });
    const photo = { dataUrl: "data:image/png;base64,iVBORw0KGgo=" };
    const withPhoto = (await as("bob").post(`/api/bills/${bill.id}/photos`, photo)).json<Bill>();
    await as("bob").post(`/api/bills/${bill.id}/share`, { enabled: true });

    // The owner is told with their own share and a link to their view of the group.
    expect((await notificationsOf(as("alice"))).notifications[0]).toMatchObject({
      type: "bill_added",
      data: { fromName: "Bob", amount: 30, groupId: own.id },
    });

    // Everyone in the group sees it; only Bob sees its share link, and it isn't a group of his own.
    const views = [
      { who: "alice", id: own.id, net: -30 },
      { who: "bob", id: shared.id, net: 60 },
      { who: "cy", id: shared.id, net: -30 },
    ] as const;
    for (const { who, id, net } of views) {
      const { group, bills } = (
        await as(who).get(`/api/groups/${id}?currency=USD`)
      ).json<GroupDetail>();
      expect(bills.map((b) => [b.title, b.shareToken !== null])).toEqual([["Taxi", who === "bob"]]);
      expect(group.netBalanceDisplay).toBe(net);
      const image = await as(who).get(`/api/bills/${bill.id}/photos/${withPhoto.photos![0]}`);
      expect(image.statusCode).toBe(200);
    }
    expect((await as("bob").get("/api/groups")).json<GroupSummary[]>()).toHaveLength(1);
    const aliceBills = (await as("alice").get("/api/bills")).json<{ bills: Bill[] }>().bills;
    expect(aliceBills).toMatchObject([{ title: "Taxi", shareToken: null }]);

    // Not even the group's owner can change or delete it.
    for (const who of ["alice", "cy", "nova"] as const) {
      const attempts = await Promise.all([
        as(who).put(`/api/bills/${bill.id}`, { ...dinner, title: "Mine now" }),
        as(who).patch(`/api/bills/${bill.id}/settle`, { participant: "Alice", settled: true }),
        as(who).post(`/api/bills/${bill.id}/share`, { enabled: true }),
        as(who).delete(`/api/bills/${bill.id}`),
      ]);
      expect(attempts.map((r) => r.statusCode)).toEqual([404, 404, 404, 404]);
    }

    // The creator can do all of it.
    const edited = await as("bob").put(`/api/bills/${bill.id}`, { ...taxi, totalAmount: 60 });
    expect(edited.json()).toMatchObject({ totalAmount: 60, groupOwnerId: "u-alice" });
    expect((await as("bob").delete(`/api/bills/${bill.id}`)).statusCode).toBe(200);

    // Members can't change the group itself, and leaving ends adding bills to it.
    const addMember = `/api/groups/${shared.id}/members`;
    expect((await as("bob").post(addMember, { userId: "u-alice" })).statusCode).toBe(404);
    await as("bob").delete(`/api/groups/${shared.id}/members/u-bob`);
    expect((await as("bob").post("/api/bills", taxi)).statusCode).toBe(404);
  });

  it("hands a departing member's bills to the group's owner", async () => {
    const { as, befriend } = await setup();
    await befriend("alice", "bob");
    const own = (await as("alice").post("/api/groups", trip)).json<GroupSummary>();
    const join = async () =>
      (await as("bob").get("/api/groups")).json<GroupSummary[]>().find((g) => g.role === "member")!
        .id;
    const addTaxi = async (sharedGroupId: string) =>
      (
        await as("bob").post("/api/bills", { ...dinner, title: "Taxi", sharedGroupId })
      ).json<Bill>();
    const unfriend = async () => {
      const [friend] = (await as("alice").get("/api/friends")).json<FriendsResponse>().friends;
      await as("alice").delete(`/api/friends/${friend!.id}`);
    };
    const ways = [
      (id: string) => as("bob").delete(`/api/groups/${id}/members/u-bob`),
      () => as("alice").delete(`/api/groups/${own.id}/members/u-bob`),
      unfriend,
    ];
    for (const leave of ways) {
      const id = await join();
      const bill = await addTaxi(id);
      const url = `/api/bills/${bill.id}`;
      const { shareToken } = (await as("bob").post(`${url}/share`, { enabled: true })).json<Bill>();
      expect((await as("bob").get(`/api/shared/${shareToken}`)).statusCode).toBe(200);
      await leave(id);
      expect((await as("bob").get(`/api/shared/${shareToken}`)).statusCode).toBe(404);
      expect((await as("bob").delete(url)).statusCode).toBe(404);
      const edited = await as("alice").put(url, { ...dinner, title: "Taxi, fixed" });
      expect(edited.json()).toMatchObject({ title: "Taxi, fixed", createdBy: "u-alice" });
      expect((await as("alice").delete(url)).statusCode).toBe(200);
      await as("alice").post(`/api/groups/${own.id}/members`, { userId: "u-bob" });
    }
  });

  it("hands over a bill saved while its creator was being removed, and only that group's", async () => {
    const { as, befriend, groupRepository, billRepository } = await setup();
    await befriend("alice", "bob");
    await as("alice").post("/api/groups", trip);
    await as("alice").post("/api/groups", { ...trip, name: "Flat" });
    const shared = (await as("bob").get("/api/groups")).json<GroupSummary[]>();
    const idOf = (name: string) => shared.find((g) => g.name === name)!.id;
    const add = (name: string) =>
      as("bob").post("/api/bills", { ...dinner, sharedGroupId: idOf(name) });
    const flat = (await add("Flat")).json<Bill>();
    const old = (await add(trip.name)).json<Bill>();
    const removeBob = () => groupRepository.unlinkMember(idOf(trip.name).slice(2), "u-bob");

    // Removed after the access check, but before the save.
    const create = billRepository.create.bind(billRepository);
    billRepository.create = async (...args) => {
      await removeBob();
      return create(...args);
    };
    const late = await add(trip.name);
    billRepository.create = create;
    expect(late.statusCode).toBe(201);
    for (const id of [late.json<Bill>().id, old.id])
      expect((await as("alice").delete(`/api/bills/${id}`)).statusCode).toBe(200);
    // Bob is still in the other group, so that bill stays his.
    expect((await as("bob").delete(`/api/bills/${flat.id}`)).statusCode).toBe(200);
  });

  it("hands over a bill moved into, or saved during, a removal", async () => {
    const { as, befriend, groupRepository, billRepository } = await setup();
    await befriend("alice", "bob");
    await as("alice").post("/api/groups", trip);
    const { id } = (await as("bob").get("/api/groups")).json<GroupSummary[]>()[0]!;
    const taxi = { ...dinner, title: "Taxi", sharedGroupId: id };

    // Saved between the removal's handover and its unlink: Bob still has access when it's checked.
    const unlinkMember = groupRepository.unlinkMember.bind(groupRepository);
    let during!: Bill;
    groupRepository.unlinkMember = async (...args) => {
      during = (await as("bob").post("/api/bills", taxi)).json<Bill>();
      return unlinkMember(...args);
    };
    await as("bob").delete(`/api/groups/${id}/members/u-bob`);
    groupRepository.unlinkMember = unlinkMember;
    expect((await as("alice").delete(`/api/bills/${during.id}`)).statusCode).toBe(200);

    // His own bill, moved into the group as he is removed.
    const own = (await as("alice").get("/api/groups")).json<GroupSummary[]>()[0]!;
    await as("alice").post(`/api/groups/${own.id}/members`, { userId: "u-bob" });
    const moved = (await as("bob").post("/api/bills", { ...dinner, group: null })).json<Bill>();
    const update = billRepository.update.bind(billRepository);
    billRepository.update = async (...args) => {
      await unlinkMember(id.slice(2), "u-bob");
      return update(...args);
    };
    expect((await as("bob").put(`/api/bills/${moved.id}`, taxi)).statusCode).toBe(200);
    expect((await as("alice").delete(`/api/bills/${moved.id}`)).statusCode).toBe(200);
  });

  it("refuses changes to a bill whose creator lost access before it was handed over", async () => {
    const { as, befriend, groupRepository } = await setup();
    await befriend("alice", "bob");
    await as("alice").post("/api/groups", trip);
    const { id } = (await as("bob").get("/api/groups")).json<GroupSummary[]>()[0]!;
    const taxi = { ...dinner, title: "Taxi", sharedGroupId: id, requestId: "request-1" };
    const left = (await as("bob").post("/api/bills", taxi)).json<Bill>();
    await groupRepository.unlinkMember(id.slice(2), "u-bob");
    const url = `/api/bills/${left.id}`;
    const photo = { dataUrl: "data:image/png;base64,iVBORw0KGgo=" };
    const afterLeaving = await Promise.all([
      as("bob").put(url, dinner),
      as("bob").patch(`${url}/settle`, { participant: "Alice", settled: true }),
      as("bob").post(`${url}/share`, { enabled: true }),
      as("bob").post(`${url}/photos`, photo),
      as("bob").delete(url),
    ]);
    expect(afterLeaving.map((r) => r.statusCode)).toEqual([403, 403, 403, 403, 403]);
    // Nor by sending the new bill again, here to move it out of the group.
    const resent = { ...taxi, group: null, sharedGroupId: undefined };
    expect((await as("bob").post("/api/bills", resent)).statusCode).toBe(403);
  });

  it("emails settling once a day to the linked member, ignoring the name's case", async () => {
    const { as, befriend, social } = await setup();
    await befriend("alice", "bob");
    await as("alice").post("/api/groups", trip);
    const participants = ["Alice", "bob", "Cy"];
    const bill = (await as("alice").post("/api/bills", { ...dinner, participants })).json<{
      id: string;
    }>();
    expect(social.emails.at(-1)?.subject).toBe("New bill: Dinner ($30.00 your share)");
    const settle = (settled: boolean) =>
      as("alice").patch(`/api/bills/${bill.id}/settle`, { participant: "bob", settled });

    for (const settled of [true, false, true]) expect((await settle(settled)).statusCode).toBe(200);
    expect(social.emails.filter((e) => e.subject === "Alice settled $30.00 with you")).toEqual([
      expect.objectContaining({ to: "bob@example.com" }),
    ]);
    const types = (await notificationsOf(as("bob"))).notifications.map((n) => n.type);
    expect(types.filter((type) => type === "bill_settled")).toHaveLength(1);
  });

  it("tells the bill's payer whose share was paid back to them", async () => {
    const { as, befriend } = await setup();
    await befriend("alice", "bob");
    await as("alice").post("/api/groups", trip);
    const bill = (await as("alice").post("/api/bills", { ...dinner, paidBy: "Bob" })).json<{
      id: string;
    }>();
    await as("alice").patch(`/api/bills/${bill.id}/settle`, { participant: "Cy", settled: true });
    const settled = (await notificationsOf(as("bob"))).notifications.filter(
      (n) => n.type === "bill_settled",
    );
    expect(settled.map((n) => n.data)).toEqual([
      expect.objectContaining({ billTitle: "Dinner", amount: 30, paidShareOf: "Cy" }),
    ]);
  });

  it("owner links a friend to an existing bill-only group, and can unlink them", async () => {
    const { as, befriend, social, groupRepository } = await setup();
    await befriend("alice", "cy");
    await as("alice").post("/api/bills", dinner);
    const own = (await as("alice").get("/api/groups")).json<GroupSummary[]>()[0]!;

    // Linking saves the group, so it counts towards the owner's limit.
    const count = groupRepository.count.bind(groupRepository);
    groupRepository.count = async () => MAX_USER_GROUPS;
    expect(
      (await as("alice").post(`/api/groups/${own.id}/members`, { userId: "u-cy" })).statusCode,
    ).toBe(409);
    groupRepository.count = count;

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
    expect((await notificationsOf(as("cy"))).notifications[0]).toMatchObject({
      type: "removed_from_group",
      data: { fromName: "Alice", groupName: "Goa Trip" },
    });
    // It took the place of "added you", so doing both over and over can't fill Cy's list.
    expect((await notificationsOf(as("cy"))).notifications.map((n) => n.type)).not.toContain(
      "added_to_group",
    );
    expect(social.emails.at(-1)).toMatchObject({
      to: "cy@example.com",
      subject: "Alice removed you from Goa Trip",
    });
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
    const types = (await notificationsOf(as("bob"))).notifications.map((n) => n.type);
    expect(types).not.toContain("removed_from_group");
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

  it("does not cap lookups when rate limits are off, as in local development", async () => {
    const { as } = await setup({ rateLimit: false });
    for (let i = 0; i <= ADD_FRIEND_LIMIT; i++)
      expect((await as("alice").get(`/api/friends/lookup?q=@ghost${i}`)).statusCode).toBe(200);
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
