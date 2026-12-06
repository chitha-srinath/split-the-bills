import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { toGroupId } from "@bill-splitter/core";
import { buildApp } from "../../src/app.js";
import { InMemoryBillRepository } from "../../src/repositories/bill-repository.js";
import { InMemoryProfileRepository } from "../../src/repositories/profile-repository.js";

const authenticatedSession = async () => ({
  user: { id: "user-1", name: "Alex Rivera", email: "alex@example.com" },
});

describe("ST-009 groups/profile composition", () => {
  it("keeps app.ts independent from environment/auth composition modules", () => {
    const source = fs.readFileSync(path.resolve(import.meta.dirname, "../../src/app.ts"), "utf8");
    expect(source).not.toMatch(/from ["']\.\/(?:config|auth|database)\.js["']/);
    expect(source).not.toMatch(/from ["']\.\/routes\/auth\.js["']/);
  });

  it("composes health, public auth plugin, and authenticated boundaries", async () => {
    let authMounts = 0;
    const app = await buildApp({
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
  });

  it("provisions and updates an exact identity-composed profile", async () => {
    const profiles = new InMemoryProfileRepository();
    const app = await buildApp({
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
    for (const payload of [{ unknownKey: "x" }, { name: "Spoof" }, []]) {
      expect((await app.inject({ method: "PATCH", url: "/api/profile", payload })).statusCode).toBe(
        400,
      );
    }
    await app.close();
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
