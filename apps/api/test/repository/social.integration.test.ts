// Real-Mongo checks for the friends, shared-group and directory queries ($ne-guarded upserts,
// partial unique indexes, dotted array queries, better-auth's ObjectId user ids).
// Skipped unless MONGODB_URI_TEST is set (CI sets it).
import { randomBytes } from "node:crypto";
import mongoose from "mongoose";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  FriendshipModel,
  INVITE_MAX_AGE_MS,
  MongooseFriendRepository,
  removeDuplicateInvites,
} from "../../src/repositories/friend-repository.js";
import {
  EmailDayModel,
  MongooseEmailQuotaRepository,
} from "../../src/repositories/email-quota-repository.js";
import { GroupModel, MongooseGroupRepository } from "../../src/repositories/group-repository.js";
import {
  MAX_NOTIFICATIONS,
  MongooseNotificationRepository,
  NotificationModel,
} from "../../src/repositories/notification-repository.js";
import { MongoUserDirectory } from "../../src/repositories/user-directory.js";
import { ProfileModel } from "../../src/models/profile.js";
import {
  HandleTakenError,
  MongooseProfileRepository,
} from "../../src/repositories/profile-repository.js";

const uri = process.env.MONGODB_URI_TEST;

describe.skipIf(!uri)("social repositories against a real MongoDB", () => {
  const friends = new MongooseFriendRepository();
  const groups = new MongooseGroupRepository();
  const notifications = new MongooseNotificationRepository();

  beforeAll(async () => {
    await mongoose.connect(uri!, {
      dbName: `bill-splitter-test-${randomBytes(4).toString("hex")}`,
    });
    await Promise.all(
      [EmailDayModel, FriendshipModel, GroupModel, ProfileModel].map((model) => model.init()),
    );
  });

  afterAll(async () => {
    await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
  });

  it("requests, accepts, lists and removes a friendship", async () => {
    const row = (await friends.request("a", "b"))!;
    expect(await friends.request("a", "b")).toBeNull(); // double click
    expect(await friends.request("b", "a")).toBeNull(); // both asked at once
    expect(await friends.accept(row.id, "a")).toBeNull(); // only the addressee accepts
    expect(await friends.accept(row.id, "b")).toMatchObject({ status: "accepted" });
    expect(await friends.between("b", "a")).toMatchObject({ id: row.id });
    expect(await friends.friendIds("b")).toEqual(["a"]);
    expect(await friends.accept("not-an-id", "b")).toBeNull();
    expect(await friends.remove(row.id, "z")).toBeNull();
    expect(await friends.remove(row.id, "b")).toMatchObject({ requesterId: "a", addresseeId: "b" });
  });

  it("keeps only each person's newest notifications", async () => {
    const old = (userId: string, i: number) => ({
      userId,
      type: "bill_added",
      data: { fromName: "A", billTitle: `old ${i}` },
      createdAt: new Date(Date.now() - (i + 1) * 1000),
    });
    await NotificationModel.insertMany([
      ...Array.from({ length: MAX_NOTIFICATIONS + 5 }, (_, i) => old("full", i)),
      ...Array.from({ length: 3 }, (_, i) => old("few", i)),
    ]);
    await notifications.create(
      ["full", "few"].map((userId) => ({ userId, data: { fromName: "A", billTitle: "new" } })),
      "bill_added",
    );
    expect(await NotificationModel.countDocuments({ userId: "full" })).toBe(MAX_NOTIFICATIONS);
    expect(await NotificationModel.countDocuments({ userId: "few" })).toBe(4);
    expect((await notifications.list("full")).notifications[0]!.data.billTitle).toBe("new");
  });

  it("replaces a recipient's earlier notification with the same key, and no other", async () => {
    const titles = async (userId: string) =>
      (await notifications.list(userId)).notifications.map((n) => n.data.billTitle);
    const add = (userIds: string[], billTitle: string, key?: string) =>
      notifications.create(
        userIds.map((userId) => ({ userId, data: { fromName: "A", billTitle }, key })),
        "bill_settled",
      );
    await add(["k1", "k2"], "old", "share-1");
    await add(["k1"], "other share", "share-2");
    await add(["k1"], "no key");
    // One write can replace different keys for different people.
    await notifications.create(
      [
        { userId: "k1", data: { fromName: "A", billTitle: "new" }, key: "share-1" },
        { userId: "k2", data: { fromName: "A", billTitle: "unrelated" }, key: "share-2" },
      ],
      "bill_settled",
    );
    expect([...(await titles("k1"))].sort()).toEqual(["new", "no key", "other share"]);
    expect([...(await titles("k2"))].sort()).toEqual(["old", "unrelated"]);
  });

  it("counts emails per sender and day in one shared place, even when sent at the same time", async () => {
    const quota = new MongooseEmailQuotaRepository();
    expect(await quota.sentToday("q-ana")).toBe(0);
    const totals = await Promise.all(Array.from({ length: 10 }, () => quota.add("q-ana", 3)));
    expect(totals.sort((a, b) => a - b)).toEqual(Array.from({ length: 10 }, (_, i) => (i + 1) * 3));
    // A second instance (or a restart) sees the same count.
    expect(await new MongooseEmailQuotaRepository().sentToday("q-ana")).toBe(30);
    expect(await quota.sentToday("q-bo")).toBe(0);
  });

  it("keeps one invite per email when two are sent at once", async () => {
    await Promise.all(Array.from({ length: 5 }, () => friends.invite("eager", "pal@example.com")));
    expect(await FriendshipModel.countDocuments({ requesterId: "eager" })).toBe(1);
  });

  it("clears duplicates from before the unique index, keeping the newest, then builds it", async () => {
    const name = "requesterId_1_inviteEmail_1";
    await FriendshipModel.collection.dropIndex(name);
    const row = (inviteEmail: string, addresseeId: string | null, day: number) => ({
      requesterId: "dup",
      addresseeId,
      inviteEmail,
      status: "pending" as const,
      updatedAt: new Date(Date.UTC(2026, 0, day)),
    });
    await FriendshipModel.collection.insertMany([
      row("a@example.com", null, 1),
      row("a@example.com", null, 3),
      row("a@example.com", null, 2),
      row("a@example.com", "claimed", 1),
      row("b@example.com", null, 1),
    ] as never);
    await removeDuplicateInvites();
    await removeDuplicateInvites();
    const left = await FriendshipModel.find({ requesterId: "dup" }).sort({ updatedAt: 1 }).lean();
    expect(
      left
        .map(
          (r) =>
            `${r.inviteEmail} ${r.addresseeId} ${(r as never as { updatedAt: Date }).updatedAt.getUTCDate()}`,
        )
        .sort(),
    ).toEqual(["a@example.com claimed 1", "a@example.com null 3", "b@example.com null 1"]);
    expect(await FriendshipModel.collection.indexExists(name)).toBe(true);
    await FriendshipModel.deleteMany({ requesterId: "dup" });
  });

  it("stores only a token hash and refreshes a repeated invite", async () => {
    const first = await friends.invite("inviter", "Pal@Example.com");
    const second = await friends.invite("inviter", "pal@example.com");
    const rows = await FriendshipModel.find({ requesterId: "inviter" }).lean();
    expect(rows).toHaveLength(1);
    expect(JSON.stringify(rows)).not.toContain(second);
    expect(await friends.claimInvite(first, "pal")).toBeNull(); // replaced by the second
    expect(await friends.findInvite(second, "inviter")).toBeNull(); // not your own invite
    expect(await friends.findInvite(second, "pal")).toMatchObject({ requesterId: "inviter" });
    expect(await friends.claimInvite(second, "pal")).toMatchObject({
      addresseeId: "pal",
      status: "accepted",
    });
    expect(await friends.claimInvite(second, "other")).toBeNull();
    // Claiming an invite from someone you're already connected to spends it, no second row.
    const again = await friends.invite("inviter", "pal2@example.com");
    expect(await friends.claimInvite(again, "pal")).toBeNull();
    expect(await FriendshipModel.countDocuments({ requesterId: "inviter" })).toBe(1);
  });

  it("keeps the typed email on a request, and drops only that person's open invite", async () => {
    expect(await friends.request("host", "guest", "guest@example.com")).toMatchObject({
      inviteEmail: "guest@example.com",
    });
    await friends.invite("host", "guest@example.com");
    await friends.invite("host", "other@example.com");
    await friends.dropInvite("host", "Guest@example.com");
    const left = await friends.list("host");
    expect(left.map((row) => [row.addresseeId, row.inviteEmail])).toEqual([
      ["guest", "guest@example.com"],
      [null, "other@example.com"],
    ]);
  });

  it("shows or cancels only a request that was sent by email", async () => {
    const sent = await friends.request("asker", "one", "one@example.com");
    await friends.request("asker", "two", "two@example.com");
    expect(await friends.showRequest(sent!.id)).toMatchObject({ inviteEmail: null });
    await friends.dropHiddenRequest("asker", "one@example.com");
    await friends.dropHiddenRequest("asker", "two@example.com");
    expect((await friends.list("asker")).map((row) => row.addresseeId)).toEqual(["one"]);
  });

  it("stops accepting an invite link once it is older than the limit", async () => {
    const token = await friends.invite("old-inviter", "late@example.com");
    const sentAt = new Date(Date.now() - INVITE_MAX_AGE_MS - 60_000);
    await FriendshipModel.updateOne(
      { requesterId: "old-inviter" },
      { $set: { updatedAt: sentAt } },
      { timestamps: false },
    );
    expect(await friends.findInvite(token, "late")).toBeNull();
    expect(await friends.claimInvite(token, "late")).toBeNull();
    // Inviting again sends a fresh link that works.
    const fresh = await friends.invite("old-inviter", "late@example.com");
    expect(await friends.claimInvite(fresh, "late")).toMatchObject({ status: "accepted" });
  });

  it("links friends once, shares by membership, and unlinks", async () => {
    // A group that so far exists only as a bill's group name gets created by the link.
    const created = await groups.linkMember("owner", "Trip", { name: "Bob", userId: "u-bob" });
    expect(created).toMatchObject({ ownerId: "owner", category: "Friends", members: ["Bob"] });
    expect(await groups.linkMember("owner", "Trip", { name: "Bobby", userId: "u-bob" })).toBeNull();
    expect(await groups.linkMember("owner", "Trip", { name: "Bob", userId: "u-cy" })).toBeNull();
    const both = await groups.linkMember("owner", "Trip", { name: "Cy", userId: "u-cy" });
    expect(both!.memberLinks).toEqual([
      { name: "Bob", userId: "u-bob" },
      { name: "Cy", userId: "u-cy" },
    ]);

    expect((await groups.listShared("u-bob")).map((g) => g.name)).toEqual(["Trip"]);
    expect(await groups.findShared(created!.id, "u-bob")).not.toBeNull();
    expect(await groups.findShared(created!.id, "stranger")).toBeNull();
    expect(await groups.findShared("bad", "u-bob")).toBeNull();

    expect(await groups.unlinkMember(created!.id, "u-bob")).toBe(true);
    expect(await groups.unlinkMember(created!.id, "u-bob")).toBe(false);
    expect(await groups.listShared("u-bob")).toEqual([]);
  });

  it("unlinks two ex-friends from each other's groups only", async () => {
    await groups.linkMember("p", "A", { name: "Q", userId: "q" });
    await groups.linkMember("p", "B", { name: "Q", userId: "q" });
    await groups.linkMember("p", "B", { name: "R", userId: "r" });
    await groups.linkMember("q", "C", { name: "P", userId: "p" });
    await groups.unlinkBetween("q", "p");
    expect(await groups.listShared("q")).toEqual([]);
    expect(await groups.listShared("p")).toEqual([]);
    expect((await groups.listShared("r")).map((g) => g.name)).toEqual(["B"]);
  });

  it("stores new profiles with every schema default filled in", async () => {
    const profiles = new MongooseProfileRepository();
    await profiles.getOrCreateDefault("fresh-a");
    await profiles.getOrCreateDefault("fresh-c", "GBP");
    // Only the creating call sets it; later visits from another country change nothing.
    await profiles.getOrCreateDefault("fresh-c", "JPY");
    await profiles.updateProfile("fresh-b", { defaultCurrency: "KRW" });
    const stored = await ProfileModel.find({ userId: /^fresh-/ })
      .sort({ userId: 1 })
      .lean();
    const defaults = { handle: null, emailNotifications: true };
    expect(stored).toMatchObject([
      { userId: "fresh-a", defaultCurrency: "INR", ...defaults },
      { userId: "fresh-b", defaultCurrency: "KRW", ...defaults },
      { userId: "fresh-c", defaultCurrency: "GBP", ...defaults },
    ]);
  });

  it("refuses a handle another profile holds in any letter case", async () => {
    const profiles = new MongooseProfileRepository();
    await profiles.updateProfile("case-a", { handle: "Sam" });
    await expect(profiles.updateProfile("case-b", { handle: "@sAM" })).rejects.toBeInstanceOf(
      HandleTakenError,
    );
    // Clearing a handle stores null, which the partial index skips, so many profiles can have none.
    await profiles.updateProfile("case-b", { handle: null });
    await profiles.updateProfile("case-c", { handle: null });
    expect(await ProfileModel.countDocuments({ handle: /^@sam$/i })).toBe(1);
  });

  it("batches: one write notifies many, opt-outs come in one read, find checks membership", async () => {
    await notifications.create(
      ["batch-1", "batch-2"].map((userId) => ({ userId, data: { fromName: "A" } })),
      "bill_added",
    );
    expect((await notifications.list("batch-1")).unreadCount).toBe(1);
    expect((await notifications.list("batch-2")).unreadCount).toBe(1);
    await notifications.create([], "bill_added"); // no-op, no error

    const profiles = new MongooseProfileRepository();
    await profiles.updateProfile("opt-out", { emailNotifications: false });
    await profiles.updateProfile("opt-in", { emailNotifications: true });
    expect(await profiles.emailOptOuts(["opt-out", "opt-in", "no-profile"])).toEqual(
      new Set(["opt-out"]),
    );

    const row = (await friends.request("find-a", "find-b"))!;
    expect(await friends.find(row.id, "find-b")).toMatchObject({ requesterId: "find-a" });
    expect(await friends.find(row.id, "stranger")).toBeNull();
    expect(await friends.find("not-an-id", "find-a")).toBeNull();
  });

  it("lists newest notifications first and marks them read", async () => {
    await notifications.create([{ userId: "n", data: { fromName: "A" } }], "friend_request");
    await notifications.create(
      [{ userId: "n", data: { fromName: "B", billTitle: "Tea" } }],
      "bill_added",
    );
    const { notifications: list, unreadCount } = await notifications.list("n");
    expect(unreadCount).toBe(2);
    await notifications.markRead("n", [list[0]!.id, "junk"]);
    expect((await notifications.list("n")).unreadCount).toBe(1);
    await notifications.markRead("n", undefined, new Date(0));
    expect((await notifications.list("n")).unreadCount).toBe(1);
    await notifications.markRead("n");
    expect((await notifications.list("n")).unreadCount).toBe(0);
  });

  it("finds better-auth users by email and handle", async () => {
    const db = mongoose.connection.db!;
    const { insertedId } = await db.collection("user").insertOne({
      name: "Dana",
      email: "dana@example.com",
      emailVerified: true,
      image: "https://lh3.googleusercontent.com/a/dana",
    });
    await db.collection("user").insertOne({ name: "Squatter", email: "taken@example.com" });
    await ProfileModel.create({ userId: String(insertedId), handle: "Dana_K" });
    const directory = new MongoUserDirectory(db);

    const expected = {
      userId: String(insertedId),
      name: "Dana",
      handle: "@Dana_K",
      email: "dana@example.com",
      emailVerified: true,
      avatar: "https://lh3.googleusercontent.com/a/dana",
    };
    expect(await directory.findByEmail(" DANA@example.com")).toEqual(expected);
    expect(await directory.findByEmail("taken@example.com")).toBeNull(); // unverified email
    expect(await directory.findByHandle("dana_k")).toEqual(expected);
    expect(await directory.findByHandle("@dana.k")).toBeNull(); // regex characters are literal
    expect((await directory.describe([String(insertedId), "missing"])).size).toBe(1);
    // Users can set any image on their account; only Google's are shown to others.
    for (const image of [
      "https://evil.test/x.googleusercontent.com/",
      "http://lh3.googleusercontent.com/a/dana",
      "https://images1-focus-opensocial.googleusercontent.com/gadgets/proxy?url=https://evil.test/x",
    ]) {
      await db.collection("user").updateOne({ _id: insertedId }, { $set: { image } });
      expect((await directory.findByHandle("dana_k"))?.avatar).toBeNull();
    }
    // An uploaded photo wins over the Google one.
    const avatar = "data:image/png;base64,AA==";
    await ProfileModel.updateOne({ userId: String(insertedId) }, { avatar });
    expect(await directory.findByHandle("dana_k")).toEqual({ ...expected, avatar });
    // Handles are unique ignoring case; null handles never collide.
    await expect(ProfileModel.create({ userId: "other", handle: "dana_k" })).rejects.toMatchObject({
      code: 11000,
    });
    await ProfileModel.create({ userId: "no-handle-1", handle: null });
    await ProfileModel.create({ userId: "no-handle-2", handle: null });
  });
});
