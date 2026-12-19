import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { toGroupId } from "@bill-splitter/core";
import { buildApp } from "../../src/app.js";
import {
  InMemoryBillRepository,
  InMemoryGroupRepository,
  socialDeps,
  InMemoryProfileRepository,
} from "../support/in-memory.js";

const authenticatedSession = async () => ({
  user: { id: "user-1", name: "Alex Rivera", email: "alex@example.com" },
});

describe("ST-009 groups/profile composition", () => {
  it("keeps app.ts independent from environment/auth composition modules", () => {
    const source = fs.readFileSync(path.resolve(import.meta.dirname, "../../src/app.ts"), "utf8");
    expect(source).not.toMatch(/from ["']\.\/(?:config|auth|database)\.js["']/);
    expect(source).not.toMatch(/from ["']\.\/routes\/auth\.js["']/);
  });

  // 30s: the 5s default times out when every package tests at once (pre-push).
  it("composes health, public auth plugin, and authenticated boundaries", async () => {
    let authMounts = 0;
    const app = await buildApp({
      groupRepository: new InMemoryGroupRepository(),
      ...socialDeps(),
      corsOrigin: "http://localhost:5173",
      billRepository: new InMemoryBillRepository(),
      profileRepository: new InMemoryProfileRepository(),
      getSession: async () => null,
      authPlugin: async (instance) => {
        authMounts += 1;
        instance.get("/api/auth/sentinel", async () => ({ ok: true }));
      },
    });

    expect((await app.inject({ method: "GET", url: "/api/health" })).statusCode).toBe(200);
    expect((await app.inject({ method: "GET", url: "/api/auth/sentinel" })).statusCode).toBe(200);
    expect((await app.inject({ method: "GET", url: "/api/groups" })).statusCode).toBe(401);
    expect((await app.inject({ method: "GET", url: "/api/profile" })).statusCode).toBe(401);
    expect(authMounts).toBe(1);
    await app.close();
  }, 30_000);

  it("starts a new profile in the caller's currency, else rupees, and never changes it later", async () => {
    const start = async (...urls: string[]) => {
      const app = await buildApp({
        groupRepository: new InMemoryGroupRepository(),
        ...socialDeps(),
        corsOrigin: false,
        billRepository: new InMemoryBillRepository(),
        profileRepository: new InMemoryProfileRepository(),
        getSession: authenticatedSession,
      });
      for (const url of urls) await app.inject({ method: "GET", url });
      const { defaultCurrency } = (await app.inject({ method: "GET", url: "/api/profile" })).json();
      await app.close();
      return defaultCurrency;
    };
    expect(await start()).toBe("INR");
    expect(await start("/api/profile?currency=XXX")).toBe("INR");
    expect(await start("/api/profile?currency=GBP", "/api/profile?currency=JPY")).toBe("GBP");
    expect(await start("/api/groups?currency=EUR")).toBe("EUR");
  });

  it("provisions and updates an exact identity-composed profile", async () => {
    const profiles = new InMemoryProfileRepository();
    const app = await buildApp({
      groupRepository: new InMemoryGroupRepository(),
      ...socialDeps(),
      corsOrigin: false,
      billRepository: new InMemoryBillRepository(),
      profileRepository: profiles,
      getSession: authenticatedSession,
    });

    const initial = await app.inject({ method: "GET", url: "/api/profile" });
    expect(initial.statusCode).toBe(200);
    expect(initial.json()).toMatchObject({
      userId: "user-1",
      name: "Alex Rivera",
      email: "alex@example.com",
    });

    const updated = await app.inject({
      method: "PATCH",
      url: "/api/profile",
      payload: { handle: "alex", defaultCurrency: "INR", autoSplitTaxTip: true },
    });
    expect(updated.statusCode).toBe(200);
    expect(updated.json()).toMatchObject({
      handle: "@alex",
      defaultCurrency: "INR",
      autoSplitTaxTip: true,
    });
    expect(
      (
        await app.inject({
          method: "PATCH",
          url: "/api/profile",
          payload: { defaultCurrency: "XYZ" },
        })
      ).statusCode,
    ).toBe(400);
    for (const payload of [{ unknownKey: "x" }, { name: "Spoof" }, [], { handle: "bad handle!" }]) {
      expect((await app.inject({ method: "PATCH", url: "/api/profile", payload })).statusCode).toBe(
        400,
      );
    }
    await app.close();
  });

  it("creates empty groups with selected members and isolates groups by owner", async () => {
    let userId = "user-1";
    const app = await buildApp({
      profileRepository: new InMemoryProfileRepository(),
      groupRepository: new InMemoryGroupRepository(),
      ...socialDeps(),
      billRepository: new InMemoryBillRepository(),
      getSession: async () => ({ user: { id: userId, name: "Alex" } }),
    });
    const payload = { name: "Flat 4B", category: "Home", members: ["Alex", "Maya"] };
    const create = () => app.inject({ method: "POST", url: "/api/groups", payload });
    try {
      const response = await create();
      expect(response.statusCode).toBe(201);
      const id = response.json().id;
      expect((await create()).statusCode).toBe(409);
      expect((await app.inject({ method: "GET", url: "/api/groups" })).json()).toMatchObject([
        payload,
      ]);
      expect((await app.inject({ method: "GET", url: `/api/groups/${id}` })).json()).toMatchObject({
        group: { ...payload, billCount: 0 },
        bills: [],
      });
      userId = "user-2";
      expect((await app.inject({ method: "GET", url: `/api/groups/${id}` })).statusCode).toBe(404);
      expect((await create()).statusCode).toBe(201);
    } finally {
      await app.close();
    }
  });

  it("returns canonical group detail and rejects display-name lookup", async () => {
    const bills = new InMemoryBillRepository();
    const profiles = new InMemoryProfileRepository();
    await profiles.updateProfile("user-1", { handle: "alex", defaultCurrency: "USD" });
    await bills.create("user-1", {
      title: "Tokyo dinner",
      totalAmount: 100,
      currency: "USD",
      paidBy: "You",
      participants: ["Alex Rivera", "Sam"],
      splitMode: "equal",
      splits: [
        { participant: "Alex Rivera", amount: 50, settled: true },
        { participant: "Sam", amount: 50, settled: false },
      ],
      group: "Tokyo '26",
      category: "dining",
    });
    const app = await buildApp({
      groupRepository: new InMemoryGroupRepository(),
      ...socialDeps(),
      corsOrigin: false,
      billRepository: bills,
      profileRepository: profiles,
      getSession: authenticatedSession,
    });

    const groupId = toGroupId("Tokyo '26");
    const response = await app.inject({ method: "GET", url: `/api/groups/${groupId}` });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({
      group: { id: groupId },
      bills: [{ group: "Tokyo '26" }],
    });
    expect(
      (await app.inject({ method: "GET", url: `/api/groups/${encodeURIComponent("Tokyo '26")}` }))
        .statusCode,
    ).toBe(404);
    expect((await app.inject({ method: "GET", url: "/api/groups?currency=XYZ" })).statusCode).toBe(
      400,
    );
    for (const currency of ["", "toString", "constructor"]) {
      expect(
        (await app.inject({ method: "GET", url: `/api/groups?currency=${currency}` })).statusCode,
      ).toBe(400);
    }
    await app.close();
  });
});
