import { beforeEach, describe, expect, it, vi } from "vitest";
import type { IncomingHttpHeaders } from "node:http";
import { createBillSchema } from "@bill-splitter/core";
import {
  InMemoryBillRepository,
  InMemoryGroupRepository,
  socialDeps,
  InMemoryProfileRepository,
} from "../support/in-memory.js";
import { buildApp } from "../../src/app.js";

describe("billsRoute authentication guard", () => {
  it("returns 401 Unauthorized for unauthenticated GET /api/bills", async () => {
    const sessionResolver = vi.fn().mockImplementation(async (headers: IncomingHttpHeaders) => {
      return headers["x-test-user"] ? { user: { id: String(headers["x-test-user"]) } } : null;
    });

    const app = await buildApp({
      profileRepository: new InMemoryProfileRepository(),
      groupRepository: new InMemoryGroupRepository(),
      ...socialDeps(),
      billRepository: new InMemoryBillRepository(),
      getSession: sessionResolver,
      logger: false,
    });

    const response = await app.inject({
      method: "GET",
      url: "/api/bills",
    });

    expect(response.statusCode).toBe(401);
    expect(JSON.parse(response.body)).toEqual({ error: "Unauthorized" });
  });

  it("returns 401 Unauthorized for unauthenticated POST /api/bills", async () => {
    const sessionResolver = vi.fn().mockResolvedValue(null);

    const app = await buildApp({
      profileRepository: new InMemoryProfileRepository(),
      groupRepository: new InMemoryGroupRepository(),
      ...socialDeps(),
      billRepository: new InMemoryBillRepository(),
      getSession: sessionResolver,
      logger: false,
    });

    const response = await app.inject({
      method: "POST",
      url: "/api/bills",
      payload: {
        title: "Test",
        totalAmount: 100,
        participants: ["Alice", "Bob"],
        paidBy: "Alice",
      },
    });

    expect(response.statusCode).toBe(401);
    expect(JSON.parse(response.body)).toEqual({ error: "Unauthorized" });
  });

  it("returns 401 Unauthorized for unauthenticated GET /api/bills/:id", async () => {
    const sessionResolver = vi.fn().mockResolvedValue(null);

    const app = await buildApp({
      profileRepository: new InMemoryProfileRepository(),
      groupRepository: new InMemoryGroupRepository(),
      ...socialDeps(),
      billRepository: new InMemoryBillRepository(),
      getSession: sessionResolver,
      logger: false,
    });

    const response = await app.inject({
      method: "GET",
      url: "/api/bills/507f1f77bcf86cd799439011",
    });

    expect(response.statusCode).toBe(401);
  });

  it("returns 401 Unauthorized for unauthenticated PATCH /api/bills/:id/settle", async () => {
    const sessionResolver = vi.fn().mockResolvedValue(null);

    const app = await buildApp({
      profileRepository: new InMemoryProfileRepository(),
      groupRepository: new InMemoryGroupRepository(),
      ...socialDeps(),
      billRepository: new InMemoryBillRepository(),
      getSession: sessionResolver,
      logger: false,
    });

    const response = await app.inject({
      method: "PATCH",
      url: "/api/bills/507f1f77bcf86cd799439011/settle",
      payload: { participant: "Alice", settled: true },
    });

    expect(response.statusCode).toBe(401);
  });

  it("returns 401 Unauthorized for unauthenticated POST /api/bills/:id/share", async () => {
    const sessionResolver = vi.fn().mockResolvedValue(null);

    const app = await buildApp({
      profileRepository: new InMemoryProfileRepository(),
      groupRepository: new InMemoryGroupRepository(),
      ...socialDeps(),
      billRepository: new InMemoryBillRepository(),
      getSession: sessionResolver,
      logger: false,
    });

    const response = await app.inject({
      method: "POST",
      url: "/api/bills/507f1f77bcf86cd799439011/share",
      payload: { enabled: true },
    });

    expect(response.statusCode).toBe(401);
  });

  it("returns 401 Unauthorized for unauthenticated DELETE /api/bills/:id", async () => {
    const sessionResolver = vi.fn().mockResolvedValue(null);

    const app = await buildApp({
      profileRepository: new InMemoryProfileRepository(),
      groupRepository: new InMemoryGroupRepository(),
      ...socialDeps(),
      billRepository: new InMemoryBillRepository(),
      getSession: sessionResolver,
      logger: false,
    });

    const response = await app.inject({
      method: "DELETE",
      url: "/api/bills/507f1f77bcf86cd799439011",
    });

    expect(response.statusCode).toBe(401);
  });
});

describe("POST /api/bills", () => {
  let app: Awaited<ReturnType<typeof buildApp>>;
  let billRepo: InMemoryBillRepository;

  beforeEach(async () => {
    billRepo = new InMemoryBillRepository();
    const sessionResolver = vi.fn().mockImplementation(async (headers: IncomingHttpHeaders) => {
      return headers["x-test-user"] ? { user: { id: String(headers["x-test-user"]) } } : null;
    });

    app = await buildApp({
      profileRepository: new InMemoryProfileRepository(),
      groupRepository: new InMemoryGroupRepository(),
      ...socialDeps(),
      billRepository: billRepo,
      getSession: sessionResolver,
      logger: false,
    });
  });

  it("creates equal split USD bill with 3 participants returning 201", async () => {
    const response = await app.inject({
      method: "POST",
      url: "/api/bills",
      headers: { "x-test-user": "user-1" },
      payload: {
        title: "Dinner",
        totalAmount: 100,
        currency: "USD",
        participants: ["Alice", "Bob", "Charlie"],
        paidBy: "Alice",
        splitMode: "equal",
      },
    });

    expect(response.statusCode).toBe(201);
    const body = JSON.parse(response.body);
    expect(body.id).toBeDefined();
    expect(body.title).toBe("Dinner");
    expect(body.totalAmount).toBe(100);
    expect(body.currency).toBe("USD");
    expect(body.splitMode).toBe("equal");
    expect(body.paidBy).toBe("Alice");
    expect(body.shareToken).toBeNull();
    expect(body.splits).toHaveLength(3);
    const splitSum = body.splits.reduce((sum: number, s: { amount: number }) => sum + s.amount, 0);
    expect(splitSum).toBeCloseTo(100, 2);
    expect(body.splits[0].amount).toBe(33.34);
    expect(body.splits[1].amount).toBe(33.33);
    expect(body.splits[2].amount).toBe(33.33);
  });

  it("creates exact split EUR bill returning 201", async () => {
    const response = await app.inject({
      method: "POST",
      url: "/api/bills",
      headers: { "x-test-user": "user-1" },
      payload: {
        title: "Split expenses",
        totalAmount: 100,
        currency: "EUR",
        participants: ["Alice", "Bob"],
        paidBy: "Alice",
        splitMode: "exact",
        splits: [
          { participant: "Alice", amount: 60 },
          { participant: "Bob", amount: 40 },
        ],
      },
    });

    expect(response.statusCode).toBe(201);
    const body = JSON.parse(response.body);
    expect(body.currency).toBe("EUR");
    expect(body.splitMode).toBe("exact");
    expect(body.splits).toHaveLength(2);
    expect(
      body.splits.find((s: { participant: string }) => s.participant === "Alice")?.amount,
    ).toBe(60);
    expect(body.splits.find((s: { participant: string }) => s.participant === "Bob")?.amount).toBe(
      40,
    );
  });

  it("creates percentage split JPY bill with 0 decimals returning 201", async () => {
    const response = await app.inject({
      method: "POST",
      url: "/api/bills",
      headers: { "x-test-user": "user-1" },
      payload: {
        title: "Tokyo trip",
        totalAmount: 10000,
        currency: "JPY",
        participants: ["Alice", "Bob"],
        paidBy: "Bob",
        splitMode: "percentage",
        splits: [
          { participant: "Alice", percentage: 50 },
          { participant: "Bob", percentage: 50 },
        ],
      },
    });

    expect(response.statusCode).toBe(201);
    const body = JSON.parse(response.body);
    expect(body.currency).toBe("JPY");
    expect(body.splitMode).toBe("percentage");
    expect(body.splits).toHaveLength(2);
    expect(body.splits[0].amount).toBe(5000);
    expect(body.splits[1].amount).toBe(5000);
  });

  it("returns 400 when totalAmount is zero", async () => {
    const response = await app.inject({
      method: "POST",
      url: "/api/bills",
      headers: { "x-test-user": "user-1" },
      payload: {
        title: "Invalid",
        totalAmount: 0,
        participants: ["Alice"],
        paidBy: "Alice",
      },
    });

    expect(response.statusCode).toBe(400);
    const body = JSON.parse(response.body);
    expect(body.error).toBe("Invalid bill data");
    expect(body.issues).toBeDefined();
  });

  it("returns 400 when participants is empty", async () => {
    const response = await app.inject({
      method: "POST",
      url: "/api/bills",
      headers: { "x-test-user": "user-1" },
      payload: {
        title: "Invalid",
        totalAmount: 100,
        participants: [],
        paidBy: "Alice",
      },
    });

    expect(response.statusCode).toBe(400);
    const body = JSON.parse(response.body);
    expect(body.error).toBe("Invalid bill data");
  });

  it("returns 400 when paidBy is missing", async () => {
    const response = await app.inject({
      method: "POST",
      url: "/api/bills",
      headers: { "x-test-user": "user-1" },
      payload: {
        title: "Invalid",
        totalAmount: 100,
        participants: ["Alice"],
      },
    });

    expect(response.statusCode).toBe(400);
    const body = JSON.parse(response.body);
    expect(body.error).toBe("Invalid bill data");
  });

  it("returns 400 when paidBy is not in participants", async () => {
    const response = await app.inject({
      method: "POST",
      url: "/api/bills",
      headers: { "x-test-user": "user-1" },
      payload: {
        title: "Invalid",
        totalAmount: 100,
        participants: ["Alice", "Bob"],
        paidBy: "Charlie",
      },
    });

    expect(response.statusCode).toBe(400);
    const body = JSON.parse(response.body);
    expect(body.error).toBe("Invalid bill data");
  });

  it("returns 400 when exact split does not sum to totalAmount", async () => {
    const response = await app.inject({
      method: "POST",
      url: "/api/bills",
      headers: { "x-test-user": "user-1" },
      payload: {
        title: "Invalid",
        totalAmount: 100,
        participants: ["Alice", "Bob"],
        paidBy: "Alice",
        splitMode: "exact",
        splits: [
          { participant: "Alice", amount: 50 },
          { participant: "Bob", amount: 60 },
        ],
      },
    });

    expect(response.statusCode).toBe(400);
    const body = JSON.parse(response.body);
    expect(body.error).toBe("Invalid bill data");
  });

  it("returns 400 when percentage split does not sum to 100", async () => {
    const response = await app.inject({
      method: "POST",
      url: "/api/bills",
      headers: { "x-test-user": "user-1" },
      payload: {
        title: "Invalid",
        totalAmount: 100,
        participants: ["Alice", "Bob"],
        paidBy: "Alice",
        splitMode: "percentage",
        splits: [
          { participant: "Alice", percentage: 60 },
          { participant: "Bob", percentage: 50 },
        ],
      },
    });

    expect(response.statusCode).toBe(400);
    const body = JSON.parse(response.body);
    expect(body.error).toBe("Invalid bill data");
  });
});

describe("GET /api/bills", () => {
  let app: Awaited<ReturnType<typeof buildApp>>;
  let billRepo: InMemoryBillRepository;

  beforeEach(async () => {
    billRepo = new InMemoryBillRepository();
    const sessionResolver = vi.fn().mockImplementation(async (headers: IncomingHttpHeaders) => {
      return headers["x-test-user"] ? { user: { id: String(headers["x-test-user"]) } } : null;
    });

    app = await buildApp({
      profileRepository: new InMemoryProfileRepository(),
      groupRepository: new InMemoryGroupRepository(),
      ...socialDeps(),
      billRepository: billRepo,
      getSession: sessionResolver,
      logger: false,
    });
  });

  it("isolates bills per userId", async () => {
    await billRepo.create(
      "user-1",
      createBillSchema.parse({
        title: "User 1 Bill",
        totalAmount: 100,
        participants: ["Alice"],
        paidBy: "Alice",
      }),
    );
    await billRepo.create(
      "user-2",
      createBillSchema.parse({
        title: "User 2 Bill",
        totalAmount: 200,
        participants: ["Bob"],
        paidBy: "Bob",
      }),
    );

    const response = await app.inject({
      method: "GET",
      url: "/api/bills",
      headers: { "x-test-user": "user-1" },
    });

    expect(response.statusCode).toBe(200);
    const body = JSON.parse(response.body);
    expect(body.bills).toHaveLength(1);
    expect(body.bills[0].title).toBe("User 1 Bill");
  });

  it("returns normalized legacy document with currency USD, splitMode equal, and unsettled splits", async () => {
    billRepo.seedLegacy([
      {
        userId: "user-1",
        title: "Legacy Bill",
        totalAmount: 90,
        participants: ["Alice", "Bob", "Charlie"],
      },
    ]);

    const response = await app.inject({
      method: "GET",
      url: "/api/bills",
      headers: { "x-test-user": "user-1" },
    });

    expect(response.statusCode).toBe(200);
    const body = JSON.parse(response.body);
    expect(body.bills).toHaveLength(1);
    const bill = body.bills[0];
    expect(bill.currency).toBe("USD");
    expect(bill.splitMode).toBe("equal");
    expect(bill.paidBy).toBe("Alice");
    expect(bill.splits).toHaveLength(3);
    expect(bill.splits.every((s: { settled: boolean }) => s.settled === false)).toBe(true);
  });
});

describe("GET /api/bills/:id", () => {
  let app: Awaited<ReturnType<typeof buildApp>>;
  let billRepo: InMemoryBillRepository;

  beforeEach(async () => {
    billRepo = new InMemoryBillRepository();
    const sessionResolver = vi.fn().mockImplementation(async (headers: IncomingHttpHeaders) => {
      return headers["x-test-user"] ? { user: { id: String(headers["x-test-user"]) } } : null;
    });

    app = await buildApp({
      profileRepository: new InMemoryProfileRepository(),
      groupRepository: new InMemoryGroupRepository(),
      ...socialDeps(),
      billRepository: billRepo,
      getSession: sessionResolver,
      logger: false,
    });
  });

  it("returns 200 for owned valid ObjectId", async () => {
    const bill = await billRepo.create(
      "user-1",
      createBillSchema.parse({
        title: "My Bill",
        totalAmount: 100,
        participants: ["Alice"],
        paidBy: "Alice",
      }),
    );

    const response = await app.inject({
      method: "GET",
      url: `/api/bills/${bill.id}`,
      headers: { "x-test-user": "user-1" },
    });

    expect(response.statusCode).toBe(200);
    const body = JSON.parse(response.body);
    expect(body.title).toBe("My Bill");
  });

  it("returns 404 for malformed id", async () => {
    const response = await app.inject({
      method: "GET",
      url: "/api/bills/invalid-id",
      headers: { "x-test-user": "user-1" },
    });

    expect(response.statusCode).toBe(404);
    expect(JSON.parse(response.body)).toEqual({ error: "Bill not found" });
  });

  it("returns 404 for valid ObjectId owned by another user", async () => {
    const bill = await billRepo.create(
      "user-2",
      createBillSchema.parse({
        title: "Other User Bill",
        totalAmount: 100,
        participants: ["Bob"],
        paidBy: "Bob",
      }),
    );

    const response = await app.inject({
      method: "GET",
      url: `/api/bills/${bill.id}`,
      headers: { "x-test-user": "user-1" },
    });

    expect(response.statusCode).toBe(404);
  });
});

describe("PATCH /api/bills/:id/settle", () => {
  let app: Awaited<ReturnType<typeof buildApp>>;
  let billRepo: InMemoryBillRepository;

  beforeEach(async () => {
    billRepo = new InMemoryBillRepository();
    const sessionResolver = vi.fn().mockImplementation(async (headers: IncomingHttpHeaders) => {
      return headers["x-test-user"] ? { user: { id: String(headers["x-test-user"]) } } : null;
    });

    app = await buildApp({
      profileRepository: new InMemoryProfileRepository(),
      groupRepository: new InMemoryGroupRepository(),
      ...socialDeps(),
      billRepository: billRepo,
      getSession: sessionResolver,
      logger: false,
    });
  });

  it("toggles settled to true returning 200", async () => {
    const bill = await billRepo.create(
      "user-1",
      createBillSchema.parse({
        title: "Dinner",
        totalAmount: 100,
        participants: ["Alice", "Bob"],
        paidBy: "Alice",
      }),
    );

    const response = await app.inject({
      method: "PATCH",
      url: `/api/bills/${bill.id}/settle`,
      headers: { "x-test-user": "user-1" },
      payload: {
        participant: "Bob",
        settled: true,
      },
    });

    expect(response.statusCode).toBe(200);
    const body = JSON.parse(response.body);
    const bobSplit = body.splits.find((s: { participant: string }) => s.participant === "Bob");
    expect(bobSplit.settled).toBe(true);
  });

  it("toggles settled to false returning 200", async () => {
    const bill = await billRepo.create(
      "user-1",
      createBillSchema.parse({
        title: "Dinner",
        totalAmount: 100,
        participants: ["Alice", "Bob"],
        paidBy: "Alice",
        splits: [
          { participant: "Alice", amount: 50, settled: true },
          { participant: "Bob", amount: 50, settled: true },
        ],
      }),
    );

    const response = await app.inject({
      method: "PATCH",
      url: `/api/bills/${bill.id}/settle`,
      headers: { "x-test-user": "user-1" },
      payload: {
        participant: "Bob",
        settled: false,
      },
    });

    expect(response.statusCode).toBe(200);
    const body = JSON.parse(response.body);
    const bobSplit = body.splits.find((s: { participant: string }) => s.participant === "Bob");
    expect(bobSplit.settled).toBe(false);
  });

  it("succeeds on legacy bill lacking splits (read-hydrate-save)", async () => {
    billRepo.seedLegacy([
      {
        userId: "user-1",
        title: "Legacy",
        totalAmount: 90,
        participants: ["Alice", "Bob", "Charlie"],
      },
    ]);

    const bills = await billRepo.listByUser("user-1");
    const legacyId = bills[0].id;

    const response = await app.inject({
      method: "PATCH",
      url: `/api/bills/${legacyId}/settle`,
      headers: { "x-test-user": "user-1" },
      payload: {
        participant: "Bob",
        settled: true,
      },
    });

    expect(response.statusCode).toBe(200);
    const body = JSON.parse(response.body);
    expect(body.splits).toBeDefined();
    const bobSplit = body.splits.find((s: { participant: string }) => s.participant === "Bob");
    expect(bobSplit.settled).toBe(true);
  });

  it("returns 400 when participant is not in the bill", async () => {
    const bill = await billRepo.create(
      "user-1",
      createBillSchema.parse({
        title: "Dinner",
        totalAmount: 100,
        participants: ["Alice", "Bob"],
        paidBy: "Alice",
      }),
    );

    const response = await app.inject({
      method: "PATCH",
      url: `/api/bills/${bill.id}/settle`,
      headers: { "x-test-user": "user-1" },
      payload: {
        participant: "Charlie",
        settled: true,
      },
    });

    expect(response.statusCode).toBe(400);
    const body = JSON.parse(response.body);
    expect(body.error).toBeDefined();
  });

  it("returns 400 when body fails settleBillSchema", async () => {
    const bill = await billRepo.create(
      "user-1",
      createBillSchema.parse({
        title: "Dinner",
        totalAmount: 100,
        participants: ["Alice"],
        paidBy: "Alice",
      }),
    );

    const response = await app.inject({
      method: "PATCH",
      url: `/api/bills/${bill.id}/settle`,
      headers: { "x-test-user": "user-1" },
      payload: {
        participant: "",
        settled: true,
      },
    });

    expect(response.statusCode).toBe(400);
  });

  it("returns 404 for malformed or non-owned ObjectId", async () => {
    const response = await app.inject({
      method: "PATCH",
      url: "/api/bills/invalid-id/settle",
      headers: { "x-test-user": "user-1" },
      payload: {
        participant: "Alice",
        settled: true,
      },
    });

    expect(response.statusCode).toBe(404);
  });
});

describe("POST /api/bills/:id/share", () => {
  let app: Awaited<ReturnType<typeof buildApp>>;
  let billRepo: InMemoryBillRepository;

  beforeEach(async () => {
    billRepo = new InMemoryBillRepository();
    const sessionResolver = vi.fn().mockImplementation(async (headers: IncomingHttpHeaders) => {
      return headers["x-test-user"] ? { user: { id: String(headers["x-test-user"]) } } : null;
    });

    app = await buildApp({
      profileRepository: new InMemoryProfileRepository(),
      groupRepository: new InMemoryGroupRepository(),
      ...socialDeps(),
      billRepository: billRepo,
      getSession: sessionResolver,
      logger: false,
    });
  });

  it("mints non-null shareToken matching pattern when enabled:true", async () => {
    const bill = await billRepo.create(
      "user-1",
      createBillSchema.parse({
        title: "Dinner",
        totalAmount: 100,
        participants: ["Alice"],
        paidBy: "Alice",
      }),
    );

    const response = await app.inject({
      method: "POST",
      url: `/api/bills/${bill.id}/share`,
      headers: { "x-test-user": "user-1" },
      payload: { enabled: true },
    });

    expect(response.statusCode).toBe(200);
    const body = JSON.parse(response.body);
    expect(body.shareToken).toMatch(/^[A-Za-z0-9_-]{16,64}$/);
  });

  it("is idempotent when already enabled", async () => {
    const bill = await billRepo.create(
      "user-1",
      createBillSchema.parse({
        title: "Dinner",
        totalAmount: 100,
        participants: ["Alice"],
        paidBy: "Alice",
      }),
    );

    const firstResponse = await app.inject({
      method: "POST",
      url: `/api/bills/${bill.id}/share`,
      headers: { "x-test-user": "user-1" },
      payload: { enabled: true },
    });

    const firstToken = JSON.parse(firstResponse.body).shareToken;

    const secondResponse = await app.inject({
      method: "POST",
      url: `/api/bills/${bill.id}/share`,
      headers: { "x-test-user": "user-1" },
      payload: { enabled: true },
    });

    const secondToken = JSON.parse(secondResponse.body).shareToken;
    expect(secondToken).toBe(firstToken);
  });

  it("revokes shareToken when enabled:false", async () => {
    const bill = await billRepo.create(
      "user-1",
      createBillSchema.parse({
        title: "Dinner",
        totalAmount: 100,
        participants: ["Alice"],
        paidBy: "Alice",
      }),
    );

    await app.inject({
      method: "POST",
      url: `/api/bills/${bill.id}/share`,
      headers: { "x-test-user": "user-1" },
      payload: { enabled: true },
    });

    const response = await app.inject({
      method: "POST",
      url: `/api/bills/${bill.id}/share`,
      headers: { "x-test-user": "user-1" },
      payload: { enabled: false },
    });

    expect(response.statusCode).toBe(200);
    const body = JSON.parse(response.body);
    expect(body.shareToken).toBeNull();
  });

  it("returns 400 on invalid body", async () => {
    const bill = await billRepo.create(
      "user-1",
      createBillSchema.parse({
        title: "Dinner",
        totalAmount: 100,
        participants: ["Alice"],
        paidBy: "Alice",
      }),
    );

    const response = await app.inject({
      method: "POST",
      url: `/api/bills/${bill.id}/share`,
      headers: { "x-test-user": "user-1" },
      payload: { invalid: "data" },
    });

    expect(response.statusCode).toBe(400);
  });

  it("returns 404 for malformed or non-owned ObjectId", async () => {
    const response = await app.inject({
      method: "POST",
      url: "/api/bills/invalid-id/share",
      headers: { "x-test-user": "user-1" },
      payload: { enabled: true },
    });

    expect(response.statusCode).toBe(404);
  });
});

describe("DELETE /api/bills/:id", () => {
  let app: Awaited<ReturnType<typeof buildApp>>;
  let billRepo: InMemoryBillRepository;

  beforeEach(async () => {
    billRepo = new InMemoryBillRepository();
    const sessionResolver = vi.fn().mockImplementation(async (headers: IncomingHttpHeaders) => {
      return headers["x-test-user"] ? { user: { id: String(headers["x-test-user"]) } } : null;
    });

    app = await buildApp({
      profileRepository: new InMemoryProfileRepository(),
      groupRepository: new InMemoryGroupRepository(),
      ...socialDeps(),
      billRepository: billRepo,
      getSession: sessionResolver,
      logger: false,
    });
  });

  it("deletes owned bill returning 200 with success:true", async () => {
    const bill = await billRepo.create(
      "user-1",
      createBillSchema.parse({
        title: "To Delete",
        totalAmount: 100,
        participants: ["Alice"],
        paidBy: "Alice",
      }),
    );

    const deleteResponse = await app.inject({
      method: "DELETE",
      url: `/api/bills/${bill.id}`,
      headers: { "x-test-user": "user-1" },
    });

    expect(deleteResponse.statusCode).toBe(200);
    expect(JSON.parse(deleteResponse.body)).toEqual({ success: true });

    const getResponse = await app.inject({
      method: "GET",
      url: `/api/bills/${bill.id}`,
      headers: { "x-test-user": "user-1" },
    });

    expect(getResponse.statusCode).toBe(404);
  });

  it("returns 404 for malformed or non-owned ObjectId", async () => {
    const response = await app.inject({
      method: "DELETE",
      url: "/api/bills/invalid-id",
      headers: { "x-test-user": "user-1" },
    });

    expect(response.statusCode).toBe(404);
  });
});

describe("GET /api/shared/:token (public endpoint)", () => {
  let app: Awaited<ReturnType<typeof buildApp>>;
  let billRepo: InMemoryBillRepository;

  beforeEach(async () => {
    billRepo = new InMemoryBillRepository();
    const sessionResolver = vi.fn().mockImplementation(async (headers: IncomingHttpHeaders) => {
      return headers["x-test-user"] ? { user: { id: String(headers["x-test-user"]) } } : null;
    });

    app = await buildApp({
      profileRepository: new InMemoryProfileRepository(),
      groupRepository: new InMemoryGroupRepository(),
      ...socialDeps(),
      billRepository: billRepo,
      getSession: sessionResolver,
      logger: false,
    });
  });

  it("returns 200 with PublicBillSummary and Cache-Control:no-store for active token", async () => {
    const bill = await billRepo.create(
      "user-1",
      createBillSchema.parse({
        title: "Shared Dinner",
        totalAmount: 120,
        currency: "EUR",
        participants: ["Alice", "Bob"],
        paidBy: "Alice",
        group: "Friends",
      }),
    );

    const shareResponse = await app.inject({
      method: "POST",
      url: `/api/bills/${bill.id}/share`,
      headers: { "x-test-user": "user-1" },
      payload: { enabled: true },
    });

    const shareToken = JSON.parse(shareResponse.body).shareToken;

    const response = await app.inject({
      method: "GET",
      url: `/api/shared/${shareToken}`,
    });

    expect(response.statusCode).toBe(200);
    expect(response.headers["cache-control"]).toBe("no-store");

    const body = JSON.parse(response.body);
    expect(body.id).toBeDefined();
    expect(body.title).toBe("Shared Dinner");
    expect(body.totalAmount).toBe(120);
    expect(body.currency).toBe("EUR");
    expect(body.paidBy).toBe("Alice");
    expect(body.splitMode).toBe("equal");
    expect(body.participants).toEqual(["Alice", "Bob"]);
    expect(body.group).toBe("Friends");
    expect(body.userId).toBeUndefined();
    expect(body.shareToken).toBeUndefined();
  });

  it("returns 404 with Cache-Control:no-store after token revocation", async () => {
    const bill = await billRepo.create(
      "user-1",
      createBillSchema.parse({
        title: "Dinner",
        totalAmount: 100,
        participants: ["Alice"],
        paidBy: "Alice",
      }),
    );

    const shareResponse = await app.inject({
      method: "POST",
      url: `/api/bills/${bill.id}/share`,
      headers: { "x-test-user": "user-1" },
      payload: { enabled: true },
    });

    const oldToken = JSON.parse(shareResponse.body).shareToken;

    await app.inject({
      method: "POST",
      url: `/api/bills/${bill.id}/share`,
      headers: { "x-test-user": "user-1" },
      payload: { enabled: false },
    });

    const response = await app.inject({
      method: "GET",
      url: `/api/shared/${oldToken}`,
    });

    expect(response.statusCode).toBe(404);
    expect(response.headers["cache-control"]).toBe("no-store");
  });

  it("returns 404 with Cache-Control:no-store after sharing stops", async () => {
    const bill = await billRepo.create(
      "user-1",
      createBillSchema.parse({
        title: "Dinner",
        totalAmount: 100,
        participants: ["Alice"],
        paidBy: "Alice",
      }),
    );

    const firstResponse = await app.inject({
      method: "POST",
      url: `/api/bills/${bill.id}/share`,
      headers: { "x-test-user": "user-1" },
      payload: { enabled: true },
    });

    const oldToken = JSON.parse(firstResponse.body).shareToken;

    await app.inject({
      method: "POST",
      url: `/api/bills/${bill.id}/share`,
      headers: { "x-test-user": "user-1" },
      payload: { enabled: false },
    });

    const response = await app.inject({
      method: "GET",
      url: `/api/shared/${oldToken}`,
    });

    expect(response.statusCode).toBe(404);
    expect(response.headers["cache-control"]).toBe("no-store");
  });

  it("returns 404 with Cache-Control:no-store for malformed token", async () => {
    const response = await app.inject({
      method: "GET",
      url: "/api/shared/invalid@token",
    });

    expect(response.statusCode).toBe(404);
    expect(response.headers["cache-control"]).toBe("no-store");
    expect(JSON.parse(response.body)).toEqual({ error: "Shared bill not found" });
  });

  it("returns 404 with Cache-Control:no-store for unknown token", async () => {
    const response = await app.inject({
      method: "GET",
      url: "/api/shared/UnknownValidToken12345678",
    });

    expect(response.statusCode).toBe(404);
    expect(response.headers["cache-control"]).toBe("no-store");
  });
});

describe("a bill sent again after a lost reply", () => {
  it("changes the first bill instead of adding a second one", async () => {
    const app = await buildApp({
      profileRepository: new InMemoryProfileRepository(),
      groupRepository: new InMemoryGroupRepository(),
      ...socialDeps(),
      billRepository: new InMemoryBillRepository(),
      getSession: async () => ({ user: { id: "u1" } }),
    });
    const send = (payload: object) =>
      app.inject({
        method: "POST",
        url: "/api/bills",
        payload: { title: "Dinner", participants: ["You", "Bob"], paidBy: "You", ...payload },
      });
    const first = await send({ totalAmount: 90, requestId: "request-1" });
    const again = await send({ totalAmount: 80, requestId: "request-1" });
    expect([first.statusCode, again.statusCode]).toEqual([201, 200]);
    expect(again.json()).toMatchObject({ id: first.json().id, totalAmount: 80 });
    await send({ totalAmount: 90, requestId: "request-2" });
    const { bills } = (await app.inject("/api/bills")).json();
    expect(bills).toHaveLength(2);
  });
});

describe("the server log", () => {
  it("never holds the tokens and emails in request addresses", async () => {
    let log = "";
    const app = await buildApp({
      profileRepository: new InMemoryProfileRepository(),
      groupRepository: new InMemoryGroupRepository(),
      ...socialDeps(),
      billRepository: new InMemoryBillRepository(),
      getSession: async () => null,
      logger: { stream: { write: (line) => void (log += line) } },
    });
    for (const url of [
      "/api/shared/SECRET-token-0123456789",
      "/api/friends/invites/SECRET-token-0123456789",
      "/api/friends/lookup?q=SECRET@example.com",
      "/api/shared/SECRET-token/extra",
      "/api/shared/%SECRET",
    ])
      await app.inject(url);
    expect(log).toContain("/api/shared/:token");
    expect(log).not.toContain("SECRET");
  });
});
