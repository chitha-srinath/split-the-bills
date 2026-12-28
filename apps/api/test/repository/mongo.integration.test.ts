// Runs the real Mongoose repository against MongoDB, so query shapes ($ positional updates,
// $not/$type filters, the partial unique index) are proven, not mocked. Each run uses its own
// throwaway database and drops it afterwards. Skipped unless MONGODB_URI_TEST is set (CI sets it).
import { randomBytes } from "node:crypto";
import mongoose from "mongoose";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { CreateBillInput } from "@bill-splitter/core";
import { BillModel } from "../../src/models/bill.js";
import { MongooseBillRepository } from "../../src/repositories/bill-repository.js";

const uri = process.env.MONGODB_URI_TEST;

const dinner: CreateBillInput = {
  title: "Dinner",
  totalAmount: 90,
  currency: "USD",
  participants: ["You", "Bob", "Cy"],
  paidBy: "You",
  splitMode: "equal",
  group: null,
};

describe.skipIf(!uri)("MongooseBillRepository against a real MongoDB", () => {
  const repo = new MongooseBillRepository();

  beforeAll(async () => {
    await mongoose.connect(uri!, {
      dbName: `bill-splitter-test-${randomBytes(4).toString("hex")}`,
    });
    await BillModel.init(); // builds the indexes, including the unique share-token index
  });

  afterAll(async () => {
    await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
  });

  it("adds one bill when the same request arrives twice, at once or later", async () => {
    const sent = { ...dinner, requestId: "request-1" };
    const [one, two] = await Promise.all([repo.create("twice", sent), repo.create("twice", sent)]);
    expect(two.id).toBe(one.id);
    expect(await repo.countBills("twice")).toBe(1);
    expect(await repo.findIdByRequest("twice", "request-1")).toBe(one.id);
    // Another user's equal id, and bills without one, are separate.
    expect(await repo.findIdByRequest("other", "request-1")).toBeNull();
    await repo.create("other", sent);
    await repo.create("twice", dinner);
    await repo.create("twice", dinner);
    expect(await repo.countBills("twice")).toBe(3);
  });

  it("reads bill lists through indexes, never every bill in the database", async () => {
    const find = vi.spyOn(BillModel, "find");
    await repo.listByUser("u1");
    await repo.listGroups([{ ownerId: "u1", name: "Goa" }]);
    const filters = find.mock.calls.map(([filter]) => filter!);
    find.mockRestore();
    expect(filters).toHaveLength(2);
    for (const filter of filters) {
      const plan = JSON.stringify(
        await BillModel.find(filter).sort({ createdAt: -1 }).explain("queryPlanner"),
      );
      expect(plan).toContain("IXSCAN");
      expect(plan).not.toContain('"COLLSCAN"');
    }
  });

  it("settles two people at once without losing either change", async () => {
    const bill = await repo.create("u1", dinner);

    await Promise.all([
      repo.toggleSettle(bill.id, "u1", { participant: "Bob", settled: true }),
      repo.toggleSettle(bill.id, "u1", { participant: "Cy", settled: true }),
    ]);

    const stored = await repo.findOwnedById(bill.id, "u1");
    expect(stored?.splits?.map((s) => [s.participant, s.settled])).toEqual([
      ["You", false],
      ["Bob", true],
      ["Cy", true],
    ]);
    expect(
      await repo.toggleSettle(bill.id, "someone-else", { participant: "Bob", settled: false }),
    ).toBeNull();
  });

  it("settles only the agreed amount, even if an edit lands in between", async () => {
    const bill = await repo.create("u1", dinner);
    const amount = bill.splits!.find((s) => s.participant === "Bob")!.amount;
    const bobSettled = async () =>
      (await repo.findOwnedById(bill.id, "u1"))?.splits?.find((s) => s.participant === "Bob")
        ?.settled;
    const settle = (agreed: number) =>
      repo.toggleSettle(bill.id, "u1", { participant: "Bob", settled: true, amount: agreed });
    await settle(amount);
    expect(await bobSettled()).toBe(true);
    await repo.update(bill.id, "u1", { ...dinner, totalAmount: dinner.totalAmount * 2 });
    await expect(settle(amount)).rejects.toThrow("Bob's share is now");
    expect(await bobSettled()).toBe(false);
    const agreed = { participant: "Bob", settled: true, amount: amount * 2, paidBy: "You" };
    await expect(repo.toggleSettle(bill.id, "u1", { ...agreed, currency: "EUR" })).rejects.toThrow(
      "Bob's share is now",
    );
    await repo.toggleSettle(bill.id, "u1", { ...agreed, currency: "USD" });
    expect(await bobSettled()).toBe(true);
  });

  it("keeps a share settled while the bill was being edited", async () => {
    const bill = await repo.create("u1", dinner);
    const inner = repo as unknown as { replaceUnchanged: (...args: unknown[]) => unknown };
    const write = inner.replaceUnchanged.bind(repo);
    // The settle lands after the edit has read the bill and before it writes.
    const spy = vi.spyOn(inner, "replaceUnchanged").mockImplementationOnce(async (...args) => {
      await repo.toggleSettle(bill.id, "u1", { participant: "Bob", settled: true });
      return write(...args);
    });
    try {
      const updated = await repo.update(bill.id, "u1", { ...dinner, title: "Late dinner" });
      expect(spy).toHaveBeenCalledTimes(2);
      expect(updated?.after.title).toBe("Late dinner");
      expect(updated?.after.splits?.find((s) => s.participant === "Bob")?.settled).toBe(true);
    } finally {
      spy.mockRestore();
    }
  });

  it("stores computed splits once when settling a legacy bill that has none", async () => {
    const { insertedId } = await BillModel.collection.insertOne({
      userId: "u1",
      title: "Old bill",
      totalAmount: 30,
      participants: ["You", "Bob"],
      createdAt: new Date(),
      updatedAt: new Date(),
    });
    const id = insertedId.toString();

    await Promise.all([
      repo.toggleSettle(id, "u1", { participant: "Bob", settled: true }),
      repo.toggleSettle(id, "u1", { participant: "You", settled: true }),
    ]);

    const raw = await BillModel.collection.findOne({ _id: insertedId });
    expect(raw?.splits).toEqual([
      { participant: "You", amount: 15, settled: true },
      { participant: "Bob", amount: 15, settled: true },
    ]);
  });

  it("settles a legacy bill whose splits are null without looping", async () => {
    const { insertedId } = await BillModel.collection.insertOne({
      userId: "u1",
      title: "Null splits",
      totalAmount: 20,
      participants: ["You", "Bob"],
      splits: null,
      createdAt: new Date(),
      updatedAt: new Date(),
    });

    const bill = await repo.toggleSettle(insertedId.toString(), "u1", {
      participant: "Bob",
      settled: true,
    });

    expect(bill?.splits?.find((s) => s.participant === "Bob")?.settled).toBe(true);
    const raw = await BillModel.collection.findOne({ _id: insertedId });
    expect(raw?.splits).toEqual([
      { participant: "You", amount: 10, settled: false },
      { participant: "Bob", amount: 10, settled: true },
    ]);
  });

  it("lists several groups' bills in one call, each only from its own owner", async () => {
    const add = (userId: string, title: string, group: string) =>
      repo.create(userId, { ...dinner, title, group });
    await add("g-owner1", "Old trip", "Trip");
    await new Promise((resolve) => setTimeout(resolve, 5)); // distinct createdAt for the order check
    await add("g-owner1", "New trip", "Trip");
    await add("g-owner1", "Rent", "Flat");
    await add("g-owner2", "Other Trip", "Trip"); // same group name, different owner

    const [trip, flat, otherTrip, none] = await repo.listGroups([
      { ownerId: "g-owner1", name: " Trip " },
      { ownerId: "g-owner1", name: "Flat" },
      { ownerId: "g-owner2", name: "Trip" },
      { ownerId: "g-owner1", name: "Nope" },
    ]);
    expect(trip?.map((b) => b.title)).toEqual(["New trip", "Old trip"]);
    expect(flat?.map((b) => b.title)).toEqual(["Rent"]);
    expect(otherTrip?.map((b) => b.title)).toEqual(["Other Trip"]);
    expect(none).toEqual([]);
    expect(await repo.listGroups([])).toEqual([]);
  });

  it("files a member's bill under the group's owner, and only the member can change it", async () => {
    const taxi = { ...dinner, title: "Taxi", group: "Villa" };
    const bill = await repo.create("m-bob", taxi, "m-alice");
    await repo.create("m-bob", { ...taxi, title: "Own" }); // Bob's own group with the same name

    const titles = (bills: { title: string }[] = []) => bills.map((b) => b.title).sort();
    const [alices, bobs] = await repo.listGroups([
      { ownerId: "m-alice", name: "Villa" },
      { ownerId: "m-bob", name: "Villa" },
    ]);
    expect(titles(alices)).toEqual(["Taxi"]);
    expect(titles(bobs)).toEqual(["Own"]);
    expect(titles(await repo.listByUser("m-alice"))).toEqual(["Taxi"]);
    expect(titles(await repo.listByUser("m-bob"))).toEqual(["Own", "Taxi"]);
    expect(await repo.hasGroup("m-alice", "Villa")).toBe(false);

    expect(await repo.update(bill.id, "m-alice", taxi)).toBeNull();
    expect(await repo.deleteOwned(bill.id, "m-alice")).toBe(false);
    const moved = await repo.update(bill.id, "m-bob", { ...taxi, group: "Solo" });
    expect(moved?.after.groupOwnerId).toBeUndefined();
    expect((await repo.groupNames("m-bob")).sort()).toEqual(["Solo", "Villa"]);
  });

  it("hands over bills whose request ids repeat, so nobody can block their own removal", async () => {
    for (const member of ["r-bob", "r-cy"])
      await repo.create(member, { ...dinner, group: "Villa", requestId: "same" }, "r-alice");
    await repo.handOver("r-bob", "r-alice", "Villa");
    await repo.handOver("r-cy", "r-alice", "Villa");
    expect(await repo.findIdByRequest("r-alice", "same")).toBeNull();
    expect(await BillModel.countDocuments({ userId: "r-alice", handedOver: true })).toBe(2);
  });

  it("hands a member's bills in one group over to its owner, photos included", async () => {
    const add = (group: string) => repo.create("h-bob", { ...dinner, group }, "h-alice");
    const bill = await add("Villa");
    const other = await add("Flat");
    await repo.addPhoto(bill.id, "h-bob", { mime: "image/png", data: Buffer.from("x") });

    const shared = await repo.setShareToken(bill.id, "h-bob", { enabled: true });

    await repo.handOver("h-bob", "h-alice", "Villa");
    expect(await repo.findByShareToken(shared!.shareToken!)).toBeNull();
    const mine = await repo.findOwnedById(bill.id, "h-alice");
    expect(mine).toMatchObject({ createdBy: "h-alice", group: "Villa" });
    expect(mine?.groupOwnerId).toBeUndefined();
    expect([await repo.countPhotos("h-bob"), await repo.countPhotos("h-alice")]).toEqual([0, 0]);
    // Her own photo on that bill does count.
    await repo.addPhoto(bill.id, "h-alice", { mime: "image/png", data: Buffer.from("y") });
    expect(await repo.countPhotos("h-alice")).toBe(1);
    expect(await repo.findOwnedById(other.id, "h-bob")).not.toBeNull();

    await repo.handOver("h-bob", "h-alice");
    // Bills she never added don't use up her limit, even once she edits them.
    await repo.update(other.id, "h-alice", { ...dinner, group: "Flat" });
    expect([await repo.countBills("h-bob"), await repo.countBills("h-alice")]).toEqual([0, 0]);
    await repo.create("h-alice", dinner);
    expect(await repo.countBills("h-alice")).toBe(1);
    expect(await repo.findOwnedById(other.id, "h-alice")).not.toBeNull();
    expect(await repo.deleteOwned(bill.id, "h-alice")).toBe(true);
  });

  it("keeps and stops a share link", async () => {
    const bill = await repo.create("u1", dinner);

    const first = await repo.setShareToken(bill.id, "u1", { enabled: true });
    const again = await repo.setShareToken(bill.id, "u1", { enabled: true });
    expect(first?.shareToken).toMatch(/^[A-Za-z0-9_-]{32}$/);
    expect(again?.shareToken).toBe(first?.shareToken);

    expect((await repo.findByShareToken(first!.shareToken!))?.title).toBe("Dinner");

    const stopped = await repo.setShareToken(bill.id, "u1", { enabled: false });
    expect(stopped?.shareToken).toBeNull();
    expect(await repo.findByShareToken(first!.shareToken!)).toBeNull();
  });

  it("refuses a duplicate share token but allows many bills without one", async () => {
    await BillModel.create({ ...dinner, userId: "u2", shareToken: null });
    await BillModel.create({ ...dinner, userId: "u2", shareToken: null });
    await BillModel.create({
      ...dinner,
      userId: "u2",
      shareToken: "same-token-1234567",
    });

    await expect(
      BillModel.create({
        ...dinner,
        userId: "u2",
        shareToken: "same-token-1234567",
      }),
    ).rejects.toMatchObject({ code: 11000 });
  });

  it("lists only the user's own bills, newest first", async () => {
    const older = await repo.create("u3", { ...dinner, title: "Older" });
    const newer = await repo.create("u3", { ...dinner, title: "Newer" });
    // Two quick inserts can share a millisecond; make the order certain.
    await BillModel.collection.updateOne(
      { _id: new mongoose.Types.ObjectId(older.id) },
      { $set: { createdAt: new Date(Date.now() - 60_000) } },
    );
    await repo.create("u4", { ...dinner, title: "Not mine" });

    expect((await repo.listByUser("u3")).map((b) => b.id)).toEqual([newer.id, older.id]);
  });

  it("finds a group name only among the user's own bills", async () => {
    await repo.create("u5", { ...dinner, group: "Trip" });

    expect(await repo.hasGroup("u5", "Trip")).toBe(true);
    expect(await repo.hasGroup("u5", " Trip ")).toBe(true);
    expect(await repo.hasGroup("u5", "trip")).toBe(false); // group names are case-sensitive
    expect(await repo.hasGroup("u6", "Trip")).toBe(false);
  });
});
