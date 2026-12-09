import fs from "node:fs";
import path from "node:path";
import { describe, it, expect } from "vitest";
import fastify, { type FastifyInstance } from "fastify";
import {
  computeItemizedSplits,
  type Bill,
  type BillSplit,
  type PublicBillSummary,
} from "@bill-splitter/core";
import {
  InMemoryBillRepository,
  RepositoryValidationError,
  type BillRepository,
} from "../../src/repositories/bill-repository.js";
import { billsRoute } from "../../src/routes/bills.js";
import { publicBillsRoute } from "../../src/routes/public-bills.js";
import { createRequireAuth } from "../../src/plugins/require-auth.js";

interface SessionUser {
  id: string;
  name?: string | null;
  email?: string | null;
}

interface Session {
  user: SessionUser;
}

type GetSession = (headers: Record<string, unknown>) => Promise<Session | null>;

interface ErrorBody {
  error: string;
  issues?: Array<{ path: string; message: string }>;
}

const MISSING_OBJECT_ID = "507f1f77bcf86cd799439099";
const MALFORMED_ID = "not-a-valid-object-id";

function buildTestApp(
  billRepository: BillRepository,
  getSessionStub: GetSession,
  prefix = "",
): FastifyInstance {
  const app = fastify({ logger: false });
  const requireAuth = createRequireAuth(getSessionStub);

  app.register(billsRoute, { ...(prefix ? { prefix } : {}), billRepository, requireAuth });
  app.register(publicBillsRoute, { ...(prefix ? { prefix } : {}), billRepository });

  return app;
}

function createRepoWithOverrides(overrides: Partial<BillRepository>): BillRepository {
  const base = new InMemoryBillRepository();
  return {
    listByUser: (userId, filters) =>
      overrides.listByUser
        ? overrides.listByUser(userId, filters)
        : base.listByUser(userId, filters),
    findOwnedById: (id, userId) =>
      overrides.findOwnedById
        ? overrides.findOwnedById(id, userId)
        : base.findOwnedById(id, userId),
    create: (userId, input) =>
      overrides.create ? overrides.create(userId, input) : base.create(userId, input),
    updateOwned: (id, userId, input) =>
      overrides.updateOwned
        ? overrides.updateOwned(id, userId, input)
        : base.updateOwned(id, userId, input),
    toggleSettle: (id, userId, input) =>
      overrides.toggleSettle
        ? overrides.toggleSettle(id, userId, input)
        : base.toggleSettle(id, userId, input),
    setShareToken: (id, userId, input) =>
      overrides.setShareToken
        ? overrides.setShareToken(id, userId, input)
        : base.setShareToken(id, userId, input),
    deleteOwned: (id, userId) =>
      overrides.deleteOwned ? overrides.deleteOwned(id, userId) : base.deleteOwned(id, userId),
    findByShareToken: (token) =>
      overrides.findByShareToken ? overrides.findByShareToken(token) : base.findByShareToken(token),
  };
}

describe("ST-007 — Bills and Public Routes", () => {
  it("env-less collection: ST-007 modules have no static auth/config/env/mongoose imports", () => {
    const srcRoot = path.resolve(import.meta.dirname, "../../src");
    const modules = [
      path.join(srcRoot, "plugins/require-auth.ts"),
      path.join(srcRoot, "routes/bills.ts"),
      path.join(srcRoot, "routes/public-bills.ts"),
    ];

    for (const filePath of modules) {
      const source = fs.readFileSync(filePath, "utf8");
      expect(source).not.toMatch(/from ["'][^"']*(?:auth|config|env)\.js["']/);
      expect(source).not.toMatch(/from ["']mongoose["']/);
    }

    const app = buildTestApp(new InMemoryBillRepository(), async () => null);
    expect(app).toBeDefined();
  });

  it("requireAuth enrichment: missing session returns 401", async () => {
    const repo = new InMemoryBillRepository();
    const getSessionStub: GetSession = async () => null;
    const app = buildTestApp(repo, getSessionStub);

    const response = await app.inject({ method: "GET", url: "/bills" });
    expect(response.statusCode).toBe(401);
    const body = JSON.parse(response.body) as ErrorBody;
    expect(body.error).toBe("Unauthorized");
    await app.close();
  });

  it("requireAuth enrichment: probe route verifies userId, userName, userEmail, nullable fallbacks, and cookie header forwarding", async () => {
    let seenHeaders: Record<string, unknown> | undefined;
    let activeSession: Session | null = {
      user: { id: "user123", name: "Test User", email: "test@example.com" },
    };

    const getSessionStub: GetSession = async (headers) => {
      seenHeaders = headers;
      return activeSession;
    };

    const app = fastify({ logger: false });
    const requireAuth = createRequireAuth(getSessionStub);
    app.get("/probe", { preHandler: requireAuth }, async (request) => ({
      userId: request.userId,
      userName: request.userName,
      userEmail: request.userEmail,
    }));

    const fullResponse = await app.inject({
      method: "GET",
      url: "/probe",
      headers: {
        cookie: "better-auth.session_token=session-abc.123",
        "x-forwarded-host": "splitly.test",
      },
    });
    expect(fullResponse.statusCode).toBe(200);
    expect(seenHeaders?.cookie).toBe("better-auth.session_token=session-abc.123");
    expect(seenHeaders?.["x-forwarded-host"]).toBe("splitly.test");
    expect(JSON.parse(fullResponse.body)).toEqual({
      userId: "user123",
      userName: "Test User",
      userEmail: "test@example.com",
    });

    activeSession = { user: { id: "user-omitted" } };
    const omittedResponse = await app.inject({ method: "GET", url: "/probe" });
    expect(omittedResponse.statusCode).toBe(200);
    expect(JSON.parse(omittedResponse.body)).toEqual({
      userId: "user-omitted",
      userName: null,
      userEmail: null,
    });

    activeSession = { user: { id: "user-null", name: null, email: null } };
    const nullResponse = await app.inject({ method: "GET", url: "/probe" });
    expect(nullResponse.statusCode).toBe(200);
    expect(JSON.parse(nullResponse.body)).toEqual({
      userId: "user-null",
      userName: null,
      userEmail: null,
    });

    await app.close();
  });

  it("auth coverage: all /api/bills* endpoints reject unauthenticated requests under /api prefix", async () => {
    const repo = new InMemoryBillRepository();
    const getSessionStub: GetSession = async () => null;
    const app = buildTestApp(repo, getSessionStub, "/api");

    const endpoints: Array<{
      method: "GET" | "POST" | "PATCH" | "DELETE";
      url: string;
      payload?: Record<string, unknown>;
    }> = [
      { method: "GET", url: "/api/bills" },
      { method: "GET", url: `/api/bills/${MISSING_OBJECT_ID}` },
      { method: "POST", url: "/api/bills", payload: {} },
      { method: "PATCH", url: `/api/bills/${MISSING_OBJECT_ID}`, payload: {} },
      { method: "PATCH", url: `/api/bills/${MISSING_OBJECT_ID}/settle`, payload: {} },
      { method: "POST", url: `/api/bills/${MISSING_OBJECT_ID}/share`, payload: {} },
      { method: "DELETE", url: `/api/bills/${MISSING_OBJECT_ID}` },
    ];

    for (const endpoint of endpoints) {
      const response = await app.inject(endpoint);
      expect(response.statusCode).toBe(401);
      expect((JSON.parse(response.body) as ErrorBody).error).toBe("Unauthorized");
    }

    await app.close();
  });

  it("create/list/get: POST valid bill asserts full fields and verifies survival in GET list and GET by id", async () => {
    const repo = new InMemoryBillRepository();
    const getSessionStub: GetSession = async () => ({
      user: { id: "user123", name: "Test User", email: "test@example.com" },
    });
    const app = buildTestApp(repo, getSessionStub);

    const createPayload = {
      title: "Team Lunch",
      totalAmount: 120.0,
      currency: "USD",
      participants: ["Alice", "Bob", "Charlie"],
      paidBy: "Alice",
      splitMode: "equal" as const,
      group: "Work Squad",
      category: "meal" as const,
      items: [
        { id: "item1", name: "Pizza", amount: 60.0, participants: ["Alice", "Bob"] },
        { id: "item2", name: "Drinks", amount: 60.0, participants: ["Charlie"] },
      ],
    };

    const createResponse = await app.inject({
      method: "POST",
      url: "/bills",
      payload: createPayload,
    });
    expect(createResponse.statusCode).toBe(201);
    const created = JSON.parse(createResponse.body) as Bill;
    expect(created.id).toBeTruthy();
    expect(created.title).toBe("Team Lunch");
    expect(created.totalAmount).toBe(120);
    expect(created.splitAmount).toBe(40);
    expect(created.participants).toEqual(["Alice", "Bob", "Charlie"]);
    expect(created.paidBy).toBe("Alice");
    expect(created.currency).toBe("USD");
    expect(created.splitMode).toBe("equal");
    expect(created.splits).toEqual([
      { participant: "Alice", amount: 40, settled: false },
      { participant: "Bob", amount: 40, settled: false },
      { participant: "Charlie", amount: 40, settled: false },
    ]);
    expect(created.group).toBe("Work Squad");
    expect(created.category).toBe("meal");
    expect(created.items).toEqual(createPayload.items);
    expect(created.shareToken).toBeNull();

    const listResponse = await app.inject({ method: "GET", url: "/bills" });
    expect(listResponse.statusCode).toBe(200);
    const listBody = JSON.parse(listResponse.body) as { bills: Bill[] };
    expect(listBody.bills).toHaveLength(1);
    expect(listBody.bills[0]).toMatchObject({
      id: created.id,
      title: "Team Lunch",
      totalAmount: 120,
      splitAmount: 40,
      participants: ["Alice", "Bob", "Charlie"],
      paidBy: "Alice",
      currency: "USD",
      splitMode: "equal",
      splits: created.splits,
      group: "Work Squad",
      category: "meal",
      items: createPayload.items,
    });

    const getResponse = await app.inject({ method: "GET", url: `/bills/${created.id}` });
    expect(getResponse.statusCode).toBe(200);
    const retrieved = JSON.parse(getResponse.body) as Bill;
    expect(retrieved).toMatchObject({
      id: created.id,
      title: "Team Lunch",
      totalAmount: 120,
      splitAmount: 40,
      participants: ["Alice", "Bob", "Charlie"],
      paidBy: "Alice",
      currency: "USD",
      splitMode: "equal",
      splits: created.splits,
      group: "Work Squad",
      category: "meal",
      items: createPayload.items,
    });

    await app.close();
  });

  it("POST /bills: returns 400 with deterministic { error, issues } on invalid split modes, payer, participants, totalAmount, category, and items", async () => {
    const repo = new InMemoryBillRepository();
    const getSessionStub: GetSession = async () => ({ user: { id: "user123" } });
    const app = buildTestApp(repo, getSessionStub);

    const invalidCases: Array<{
      name: string;
      payload: Record<string, unknown>;
      expectedPath: string;
      expectedMessagePart: string;
    }> = [
      {
        name: "exact split mismatch",
        payload: {
          title: "Dinner",
          totalAmount: 100,
          currency: "USD",
          participants: ["Alice", "Bob"],
          paidBy: "Alice",
          splitMode: "exact",
          splits: [
            { participant: "Alice", amount: 50 },
            { participant: "Bob", amount: 40 },
          ],
        },
        expectedPath: "splits",
        expectedMessagePart: "Sum of exact splits must equal total amount",
      },
      {
        name: "too many participants",
        payload: {
          title: "Dinner",
          totalAmount: 100,
          currency: "USD",
          participants: Array.from({ length: 101 }, (_, index) => `P${index}`),
          paidBy: "P0",
        },
        expectedPath: "participants",
        expectedMessagePart: "At most 100 participants",
      },
      {
        name: "percentage split mismatch",
        payload: {
          title: "Dinner",
          totalAmount: 100,
          currency: "USD",
          participants: ["Alice", "Bob"],
          paidBy: "Alice",
          splitMode: "percentage",
          splits: [
            { participant: "Alice", percentage: 60 },
            { participant: "Bob", percentage: 30 },
          ],
        },
        expectedPath: "splits",
        expectedMessagePart: "Sum of percentage splits must equal 100%",
      },
      {
        name: "bad paidBy",
        payload: {
          title: "Dinner",
          totalAmount: 100,
          currency: "USD",
          participants: ["Alice", "Bob"],
          paidBy: "Charlie",
          splitMode: "equal",
        },
        expectedPath: "paidBy",
        expectedMessagePart: "Payer must be one of the participants",
      },
      {
        name: "empty participants",
        payload: {
          title: "Dinner",
          totalAmount: 100,
          currency: "USD",
          participants: [],
          paidBy: "Alice",
          splitMode: "equal",
        },
        expectedPath: "participants",
        expectedMessagePart: "At least one participant is required",
      },
      {
        name: "non-positive totalAmount",
        payload: {
          title: "Dinner",
          totalAmount: 0,
          currency: "USD",
          participants: ["Alice"],
          paidBy: "Alice",
          splitMode: "equal",
        },
        expectedPath: "totalAmount",
        expectedMessagePart: "Total amount must be greater than zero",
      },
      {
        name: "invalid category",
        payload: {
          title: "Dinner",
          totalAmount: 100,
          currency: "USD",
          participants: ["Alice"],
          paidBy: "Alice",
          splitMode: "equal",
          category: "luxury",
        },
        expectedPath: "category",
        expectedMessagePart: "Invalid",
      },
      {
        name: "malformed items",
        payload: {
          title: "Dinner",
          totalAmount: 100,
          currency: "USD",
          participants: ["Alice"],
          paidBy: "Alice",
          splitMode: "equal",
          items: [{ id: "item-1", name: "", amount: 50, participants: ["Alice"] }],
        },
        expectedPath: "items.0.name",
        expectedMessagePart: "Item name is required",
      },
    ];

    for (const testCase of invalidCases) {
      const response = await app.inject({
        method: "POST",
        url: "/bills",
        payload: testCase.payload,
      });
      expect(response.statusCode, testCase.name).toBe(400);
      const body = JSON.parse(response.body) as ErrorBody;
      expect(body.error).toBe("Invalid bill data");
      expect(body.issues?.length).toBeGreaterThan(0);
      const matched = body.issues?.find((issue) => issue.path === testCase.expectedPath);
      expect(matched, testCase.name).toBeDefined();
      expect(matched?.message).toContain(testCase.expectedMessagePart);
    }

    await app.close();
  });

  it("zero-decimal rounding: non-divisible JPY and KRW totals produce exact integer splits across POST, PATCH, and GET", async () => {
    const repo = new InMemoryBillRepository();
    const getSessionStub: GetSession = async () => ({ user: { id: "user123" } });
    const app = buildTestApp(repo, getSessionStub);

    const jpyCreate = await app.inject({
      method: "POST",
      url: "/bills",
      payload: {
        title: "Ramen Night",
        totalAmount: 1000,
        currency: "JPY",
        participants: ["Alice", "Bob", "Charlie"],
        paidBy: "Alice",
        splitMode: "equal",
        group: "Tokyo",
      },
    });
    expect(jpyCreate.statusCode).toBe(201);
    const jpyBill = JSON.parse(jpyCreate.body) as Bill;
    expect(jpyBill.currency).toBe("JPY");
    expect(jpyBill.splitAmount).toBe(333);
    expect(jpyBill.splits?.map((s) => s.amount)).toEqual([334, 333, 333]);
    expect(jpyBill.splits?.every((s) => Number.isInteger(s.amount))).toBe(true);

    const krwCreate = await app.inject({
      method: "POST",
      url: "/bills",
      payload: {
        title: "Seoul BBQ",
        totalAmount: 10000,
        currency: "KRW",
        participants: ["Alice", "Bob", "Charlie"],
        paidBy: "Bob",
        splitMode: "equal",
        group: "Seoul",
      },
    });
    expect(krwCreate.statusCode).toBe(201);
    const krwBill = JSON.parse(krwCreate.body) as Bill;
    expect(krwBill.currency).toBe("KRW");
    expect(krwBill.splitAmount).toBe(3333);
    expect(krwBill.splits?.map((s) => s.amount)).toEqual([3334, 3333, 3333]);
    expect(krwBill.splits?.every((s) => Number.isInteger(s.amount))).toBe(true);

    const patchJpyToKrw = await app.inject({
      method: "PATCH",
      url: `/bills/${jpyBill.id}`,
      payload: {
        totalAmount: 10000,
        currency: "KRW",
      },
    });
    expect(patchJpyToKrw.statusCode).toBe(200);
    const patchedKrw = JSON.parse(patchJpyToKrw.body) as Bill;
    expect(patchedKrw.splitAmount).toBe(3333);
    expect(patchedKrw.splits?.map((s) => s.amount)).toEqual([3334, 3333, 3333]);

    const patchBackToJpy = await app.inject({
      method: "PATCH",
      url: `/bills/${jpyBill.id}`,
      payload: {
        totalAmount: 1000,
        currency: "JPY",
      },
    });
    expect(patchBackToJpy.statusCode).toBe(200);
    const patchedJpy = JSON.parse(patchBackToJpy.body) as Bill;
    expect(patchedJpy.splitAmount).toBe(333);
    expect(patchedJpy.splits?.map((s) => s.amount)).toEqual([334, 333, 333]);

    const getJpy = await app.inject({ method: "GET", url: `/bills/${jpyBill.id}` });
    expect(getJpy.statusCode).toBe(200);
    expect((JSON.parse(getJpy.body) as Bill).splits?.map((s) => s.amount)).toEqual([334, 333, 333]);

    await app.close();
  });

  it("itemized zero-decimal round-trip: JPY and KRW itemized bills preserve integer splits, category, and items across POST and GET", async () => {
    const repo = new InMemoryBillRepository();
    const getSessionStub: GetSession = async () => ({ user: { id: "user123" } });
    const app = buildTestApp(repo, getSessionStub);

    const jpyItems = [
      { id: "i1", name: "Sushi", amount: 300, participants: ["Alice"] },
      { id: "i2", name: "Ramen", amount: 300, participants: ["Bob"] },
      { id: "i3", name: "Tea", amount: 300, participants: ["Charlie"] },
    ];
    const jpyItemized = computeItemizedSplits({
      totalAmount: 1000,
      currency: "JPY",
      items: jpyItems,
    });
    expect(jpyItemized.splits.map((s) => s.amount)).toEqual([334, 333, 333]);

    const jpyPost = await app.inject({
      method: "POST",
      url: "/bills",
      payload: {
        title: "Tokyo Receipt",
        totalAmount: 1000,
        currency: "JPY",
        participants: ["Alice", "Bob", "Charlie"],
        paidBy: "Alice",
        splitMode: "exact",
        splits: jpyItemized.splits,
        group: "Tokyo",
        category: "dining",
        items: jpyItems,
      },
    });
    expect(jpyPost.statusCode).toBe(201);
    const jpyCreated = JSON.parse(jpyPost.body) as Bill;
    expect(jpyCreated.splits?.map((s) => s.amount)).toEqual([334, 333, 333]);
    expect(jpyCreated.splitAmount).toBe(333);
    expect(jpyCreated.category).toBe("dining");
    expect(jpyCreated.items).toEqual(jpyItems);

    const jpyGet = await app.inject({ method: "GET", url: `/bills/${jpyCreated.id}` });
    expect(jpyGet.statusCode).toBe(200);
    expect(JSON.parse(jpyGet.body)).toMatchObject({
      currency: "JPY",
      totalAmount: 1000,
      splitAmount: 333,
      splits: jpyCreated.splits,
      category: "dining",
      items: jpyItems,
    });

    const krwItems = [
      { id: "k1", name: "Bibimbap", amount: 3000, participants: ["Alice"] },
      { id: "k2", name: "Bulgogi", amount: 3000, participants: ["Bob"] },
      { id: "k3", name: "Kimchi", amount: 3000, participants: ["Charlie"] },
    ];
    const krwItemized = computeItemizedSplits({
      totalAmount: 10000,
      currency: "KRW",
      items: krwItems,
    });
    expect(krwItemized.splits.map((s) => s.amount)).toEqual([3334, 3333, 3333]);

    const krwPost = await app.inject({
      method: "POST",
      url: "/bills",
      payload: {
        title: "Seoul Receipt",
        totalAmount: 10000,
        currency: "KRW",
        participants: ["Alice", "Bob", "Charlie"],
        paidBy: "Bob",
        splitMode: "exact",
        splits: krwItemized.splits,
        group: "Seoul",
        category: "meal",
        items: krwItems,
      },
    });
    expect(krwPost.statusCode).toBe(201);
    const krwCreated = JSON.parse(krwPost.body) as Bill;
    expect(krwCreated.splits?.map((s) => s.amount)).toEqual([3334, 3333, 3333]);
    expect(krwCreated.splitAmount).toBe(3333);
    expect(krwCreated.category).toBe("meal");
    expect(krwCreated.items).toEqual(krwItems);

    const krwGet = await app.inject({ method: "GET", url: `/bills/${krwCreated.id}` });
    expect(krwGet.statusCode).toBe(200);
    expect(JSON.parse(krwGet.body)).toMatchObject({
      currency: "KRW",
      totalAmount: 10000,
      splitAmount: 3333,
      splits: krwCreated.splits,
      category: "meal",
      items: krwItems,
    });

    await app.close();
  });

  it("list filters: q, group, status=settled/unsettled, and currency filter expected results", async () => {
    const repo = new InMemoryBillRepository();
    const userId = "user123";
    const getSessionStub: GetSession = async () => ({ user: { id: userId } });
    const app = buildTestApp(repo, getSessionStub);

    const workSettled = await repo.create(userId, {
      title: "Team Espresso",
      totalAmount: 50,
      currency: "USD",
      participants: ["Alice", "Bob"],
      paidBy: "Alice",
      splitMode: "equal",
      group: "Work",
      splits: [
        { participant: "Alice", amount: 25, settled: true },
        { participant: "Bob", amount: 25, settled: true },
      ],
    });
    await repo.create(userId, {
      title: "Work Ramen",
      totalAmount: 1000,
      currency: "JPY",
      participants: ["Alice", "Kenji"],
      paidBy: "Alice",
      splitMode: "equal",
      group: "Work",
    });
    await repo.create(userId, {
      title: "Friends Dinner",
      totalAmount: 100,
      currency: "EUR",
      participants: ["Bob", "Cara"],
      paidBy: "Bob",
      splitMode: "equal",
      group: "Friends",
    });

    const byQ = await app.inject({ method: "GET", url: "/bills?q=ramen" });
    expect(byQ.statusCode).toBe(200);
    expect((JSON.parse(byQ.body) as { bills: Bill[] }).bills.map((b) => b.title)).toEqual([
      "Work Ramen",
    ]);

    const byGroup = await app.inject({ method: "GET", url: "/bills?group=Work" });
    expect(byGroup.statusCode).toBe(200);
    expect((JSON.parse(byGroup.body) as { bills: Bill[] }).bills).toHaveLength(2);

    const bySettled = await app.inject({ method: "GET", url: "/bills?status=settled" });
    expect(bySettled.statusCode).toBe(200);
    expect((JSON.parse(bySettled.body) as { bills: Bill[] }).bills.map((b) => b.id)).toEqual([
      workSettled.id,
    ]);

    const byUnsettled = await app.inject({ method: "GET", url: "/bills?status=unsettled" });
    expect(byUnsettled.statusCode).toBe(200);
    expect((JSON.parse(byUnsettled.body) as { bills: Bill[] }).bills).toHaveLength(2);

    const byCurrency = await app.inject({ method: "GET", url: "/bills?currency=JPY" });
    expect(byCurrency.statusCode).toBe(200);
    expect((JSON.parse(byCurrency.body) as { bills: Bill[] }).bills.map((b) => b.title)).toEqual([
      "Work Ramen",
    ]);

    const combined = await app.inject({
      method: "GET",
      url: "/bills?q=espresso&group=Work&status=settled&currency=USD",
    });
    expect(combined.statusCode).toBe(200);
    expect((JSON.parse(combined.body) as { bills: Bill[] }).bills.map((b) => b.id)).toEqual([
      workSettled.id,
    ]);

    await app.close();
  });

  it("update: PATCH a percentage bill's total and percentages without resending splitMode", async () => {
    const repo = new InMemoryBillRepository();
    const getSessionStub: GetSession = async () => ({ user: { id: "user123" } });
    const app = buildTestApp(repo, getSessionStub);
    const bill = await repo.create("user123", {
      title: "Cab",
      totalAmount: 60,
      currency: "USD",
      participants: ["Alice", "Bob"],
      paidBy: "Alice",
      splitMode: "percentage",
      splits: [
        { participant: "Alice", percentage: 50 },
        { participant: "Bob", percentage: 50 },
      ],
      group: null,
    });

    const response = await app.inject({
      method: "PATCH",
      url: `/bills/${bill.id}`,
      payload: {
        totalAmount: 90,
        splits: [
          { participant: "Alice", percentage: 40 },
          { participant: "Bob", percentage: 60 },
        ],
      },
    });

    expect(response.statusCode).toBe(200);
    expect(response.json<Bill>().splits?.map((s) => s.amount)).toEqual([36, 54]);

    // A stored exact bill still has its sums checked when splitMode is not resent.
    const exactBill = await repo.create("user123", {
      title: "Hotel",
      totalAmount: 100,
      currency: "USD",
      participants: ["Alice", "Bob"],
      paidBy: "Alice",
      splitMode: "exact",
      splits: [
        { participant: "Alice", amount: 50 },
        { participant: "Bob", amount: 50 },
      ],
      group: null,
    });
    const badSum = await app.inject({
      method: "PATCH",
      url: `/bills/${exactBill.id}`,
      payload: {
        totalAmount: 120,
        splits: [
          { participant: "Alice", amount: 50 },
          { participant: "Bob", amount: 50 },
        ],
      },
    });
    expect(badSum.statusCode).toBe(400);
    expect(badSum.json<ErrorBody>().error).toContain("Sum of exact splits must equal total amount");
    await app.close();
  });

  it("update: PATCH domain fields, category, and items persists on follow-up GET /bills/:id", async () => {
    const repo = new InMemoryBillRepository();
    const userId = "user123";
    const getSessionStub: GetSession = async () => ({ user: { id: userId } });
    const app = buildTestApp(repo, getSessionStub);

    const bill = await repo.create(userId, {
      title: "Original",
      totalAmount: 50,
      currency: "USD",
      participants: ["Alice", "Bob"],
      paidBy: "Alice",
      splitMode: "equal",
      group: null,
      category: "other",
      items: [{ id: "old", name: "Snack", amount: 50, participants: ["Alice", "Bob"] }],
    });

    const updatedItems = [
      { id: "new-1", name: "Train Ticket", amount: 60, participants: ["Alice", "Bob"] },
      { id: "new-2", name: "Shuttle", amount: 40, participants: ["Bob", "Charlie"] },
    ];
    const updateResponse = await app.inject({
      method: "PATCH",
      url: `/bills/${bill.id}`,
      payload: {
        title: "Updated Transit",
        totalAmount: 100,
        currency: "EUR",
        participants: ["Alice", "Bob", "Charlie"],
        paidBy: "Bob",
        splitMode: "exact",
        splits: [
          { participant: "Alice", amount: 30 },
          { participant: "Bob", amount: 50 },
          { participant: "Charlie", amount: 20 },
        ],
        group: "Euro Trip",
        category: "transit",
        items: updatedItems,
      },
    });
    expect(updateResponse.statusCode).toBe(200);
    const updated = JSON.parse(updateResponse.body) as Bill;
    expect(updated).toMatchObject({
      id: bill.id,
      title: "Updated Transit",
      totalAmount: 100,
      currency: "EUR",
      participants: ["Alice", "Bob", "Charlie"],
      paidBy: "Bob",
      splitMode: "exact",
      splitAmount: 33.33,
      group: "Euro Trip",
      category: "transit",
      items: updatedItems,
      splits: [
        { participant: "Alice", amount: 30, settled: false },
        { participant: "Bob", amount: 50, settled: false },
        { participant: "Charlie", amount: 20, settled: false },
      ],
    });

    const getResponse = await app.inject({ method: "GET", url: `/bills/${bill.id}` });
    expect(getResponse.statusCode).toBe(200);
    expect(JSON.parse(getResponse.body)).toMatchObject({
      id: bill.id,
      title: "Updated Transit",
      totalAmount: 100,
      currency: "EUR",
      participants: ["Alice", "Bob", "Charlie"],
      paidBy: "Bob",
      splitMode: "exact",
      group: "Euro Trip",
      category: "transit",
      items: updatedItems,
      splits: updated.splits,
    });

    await app.close();
  });

  it("update: malformed totalAmount, invalid category, and malformed items return 400 with deterministic { path, message } issues", async () => {
    const repo = new InMemoryBillRepository();
    const userId = "user123";
    const getSessionStub: GetSession = async () => ({ user: { id: userId } });
    const app = buildTestApp(repo, getSessionStub);

    const bill = await repo.create(userId, {
      title: "Test",
      totalAmount: 50,
      currency: "USD",
      participants: ["A"],
      paidBy: "A",
      splitMode: "equal",
      group: null,
    });

    const invalidPatches: Array<{
      payload: Record<string, unknown>;
      expectedPath: string;
    }> = [
      { payload: { totalAmount: "invalid" }, expectedPath: "totalAmount" },
      { payload: { category: "invalid-cat" }, expectedPath: "category" },
      {
        payload: { items: [{ id: "1", name: "Bad", amount: -10, participants: ["A"] }] },
        expectedPath: "items.0.amount",
      },
    ];

    for (const testCase of invalidPatches) {
      const updateResponse = await app.inject({
        method: "PATCH",
        url: `/bills/${bill.id}`,
        payload: testCase.payload,
      });
      expect(updateResponse.statusCode).toBe(400);
      const body = JSON.parse(updateResponse.body) as ErrorBody;
      expect(body.error).toBe("Invalid bill data");
      expect(body.issues).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            path: testCase.expectedPath,
            message: expect.any(String),
          }),
        ]),
      );
    }

    await app.close();
  });

  it("settle: PATCH /:id/settle toggles settled state, persists, and returns 400 on invalid input", async () => {
    const repo = new InMemoryBillRepository();
    const userId = "user123";
    const getSessionStub: GetSession = async () => ({ user: { id: userId } });
    const app = buildTestApp(repo, getSessionStub);

    const bill = await repo.create(userId, {
      title: "Test",
      totalAmount: 100,
      currency: "USD",
      participants: ["Alice", "Bob"],
      paidBy: "Alice",
      splitMode: "equal",
      group: null,
    });

    const settleResponse = await app.inject({
      method: "PATCH",
      url: `/bills/${bill.id}/settle`,
      payload: { participant: "Bob", settled: true },
    });
    expect(settleResponse.statusCode).toBe(200);
    const settled = JSON.parse(settleResponse.body) as Bill;
    expect(settled.splits?.find((s: BillSplit) => s.participant === "Bob")?.settled).toBe(true);

    const persistedResponse = await app.inject({ method: "GET", url: `/bills/${bill.id}` });
    expect(persistedResponse.statusCode).toBe(200);
    const persisted = JSON.parse(persistedResponse.body) as Bill;
    expect(persisted.splits?.find((s: BillSplit) => s.participant === "Bob")?.settled).toBe(true);

    const invalidSettleResponse = await app.inject({
      method: "PATCH",
      url: `/bills/${bill.id}/settle`,
      payload: {},
    });
    expect(invalidSettleResponse.statusCode).toBe(400);
    const invalidBody = JSON.parse(invalidSettleResponse.body) as ErrorBody;
    expect(invalidBody.error).toBe("Invalid bill data");
    expect(invalidBody.issues).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ path: "participant", message: expect.any(String) }),
      ]),
    );

    await app.close();
  });

  it("share: POST /:id/share mints/persists token, supports rotate:true, revokes on enabled:false, and validates input", async () => {
    const repo = new InMemoryBillRepository();
    const userId = "user123";
    const getSessionStub: GetSession = async () => ({ user: { id: userId } });
    const app = buildTestApp(repo, getSessionStub);

    const bill = await repo.create(userId, {
      title: "Shared Dinner",
      totalAmount: 100,
      currency: "USD",
      participants: ["Alice", "Bob"],
      paidBy: "Alice",
      splitMode: "equal",
      group: "Dinner Club",
    });

    const shareResponse = await app.inject({
      method: "POST",
      url: `/bills/${bill.id}/share`,
      payload: { enabled: true },
    });
    expect(shareResponse.statusCode).toBe(200);
    const shared = JSON.parse(shareResponse.body) as Bill;
    expect(shared.shareToken).toMatch(/^[A-Za-z0-9_-]{16,64}$/);

    const getOwned = await app.inject({ method: "GET", url: `/bills/${bill.id}` });
    expect(getOwned.statusCode).toBe(200);
    expect((JSON.parse(getOwned.body) as Bill).shareToken).toBe(shared.shareToken);

    const publicInitial = await app.inject({
      method: "GET",
      url: `/shared/${shared.shareToken}`,
    });
    expect(publicInitial.statusCode).toBe(200);

    const rotateResponse = await app.inject({
      method: "POST",
      url: `/bills/${bill.id}/share`,
      payload: { enabled: true, rotate: true },
    });
    expect(rotateResponse.statusCode).toBe(200);
    const rotated = JSON.parse(rotateResponse.body) as Bill;
    expect(rotated.shareToken).toMatch(/^[A-Za-z0-9_-]{16,64}$/);
    expect(rotated.shareToken).not.toBe(shared.shareToken);

    const publicOldAfterRotate = await app.inject({
      method: "GET",
      url: `/shared/${shared.shareToken}`,
    });
    expect(publicOldAfterRotate.statusCode).toBe(404);

    const publicRotated = await app.inject({
      method: "GET",
      url: `/shared/${rotated.shareToken}`,
    });
    expect(publicRotated.statusCode).toBe(200);

    const revokeResponse = await app.inject({
      method: "POST",
      url: `/bills/${bill.id}/share`,
      payload: { enabled: false },
    });
    expect(revokeResponse.statusCode).toBe(200);
    expect((JSON.parse(revokeResponse.body) as Bill).shareToken).toBeNull();

    const getAfterRevoke = await app.inject({ method: "GET", url: `/bills/${bill.id}` });
    expect((JSON.parse(getAfterRevoke.body) as Bill).shareToken).toBeNull();
    const publicAfterRevoke = await app.inject({
      method: "GET",
      url: `/shared/${rotated.shareToken}`,
    });
    expect(publicAfterRevoke.statusCode).toBe(404);

    const invalidShareResponse = await app.inject({
      method: "POST",
      url: `/bills/${bill.id}/share`,
      payload: { enabled: "yes", unknown: true },
    });
    expect(invalidShareResponse.statusCode).toBe(400);
    const invalidBody = JSON.parse(invalidShareResponse.body) as ErrorBody;
    expect(invalidBody.error).toBe("Invalid bill data");
    expect(invalidBody.issues?.length).toBeGreaterThan(0);

    await app.close();
  });

  it("delete: DELETE owned bill returns success and removes bill", async () => {
    const repo = new InMemoryBillRepository();
    const userId = "user123";
    const getSessionStub: GetSession = async () => ({ user: { id: userId } });
    const app = buildTestApp(repo, getSessionStub);

    const bill = await repo.create(userId, {
      title: "Test",
      totalAmount: 50,
      currency: "USD",
      participants: ["A"],
      paidBy: "A",
      splitMode: "equal",
      group: null,
    });

    const deleteResponse = await app.inject({ method: "DELETE", url: `/bills/${bill.id}` });
    expect(deleteResponse.statusCode).toBe(200);
    expect(JSON.parse(deleteResponse.body)).toEqual({ success: true });

    const getResponse = await app.inject({ method: "GET", url: `/bills/${bill.id}` });
    expect(getResponse.statusCode).toBe(404);

    await app.close();
  });

  it("tenant ownership: user2 receives 404 on get, patch, settle, share, and delete for user1's bill", async () => {
    const repo = new InMemoryBillRepository();
    const bill = await repo.create("user1", {
      title: "User1 Bill",
      totalAmount: 50,
      currency: "USD",
      participants: ["Alice", "Bob"],
      paidBy: "Alice",
      splitMode: "equal",
      group: "Private",
    });

    const appUser2 = buildTestApp(repo, async () => ({ user: { id: "user2" } }));
    const requests: Array<{
      method: "GET" | "PATCH" | "POST" | "DELETE";
      url: string;
      payload?: Record<string, unknown>;
    }> = [
      { method: "GET", url: `/bills/${bill.id}` },
      { method: "PATCH", url: `/bills/${bill.id}`, payload: { title: "Hijacked" } },
      {
        method: "PATCH",
        url: `/bills/${bill.id}/settle`,
        payload: { participant: "Bob", settled: true },
      },
      { method: "POST", url: `/bills/${bill.id}/share`, payload: { enabled: true } },
      { method: "DELETE", url: `/bills/${bill.id}` },
    ];

    for (const req of requests) {
      const response = await appUser2.inject(req);
      expect(response.statusCode, `${req.method} ${req.url}`).toBe(404);
      expect(JSON.parse(response.body)).toEqual({ error: "Bill not found" });
    }

    const ownedAfter = await repo.findOwnedById(bill.id, "user1");
    expect(ownedAfter?.title).toBe("User1 Bill");
    expect(ownedAfter?.shareToken).toBeNull();

    await appUser2.close();
  });

  it("invalid/missing ids: malformed and absent 24-hex ObjectIds return 404 across GET, PATCH, settle, share, and DELETE", async () => {
    const repo = new InMemoryBillRepository();
    const app = buildTestApp(repo, async () => ({ user: { id: "user123" } }));

    for (const id of [MALFORMED_ID, MISSING_OBJECT_ID]) {
      const requests: Array<{
        method: "GET" | "PATCH" | "POST" | "DELETE";
        url: string;
        payload?: Record<string, unknown>;
      }> = [
        { method: "GET", url: `/bills/${id}` },
        { method: "PATCH", url: `/bills/${id}`, payload: { title: "Updated" } },
        {
          method: "PATCH",
          url: `/bills/${id}/settle`,
          payload: { participant: "Alice", settled: true },
        },
        { method: "POST", url: `/bills/${id}/share`, payload: { enabled: true } },
        { method: "DELETE", url: `/bills/${id}` },
      ];

      for (const req of requests) {
        const response = await app.inject(req);
        expect(response.statusCode, `${req.method} ${req.url}`).toBe(404);
        expect(JSON.parse(response.body)).toEqual({ error: "Bill not found" });
      }
    }

    await app.close();
  });

  it("repository validation translation: RepositoryValidationError maps to HTTP 400 { error, issues } without stack trace across create, update, settle, and share", async () => {
    const stubRepo = createRepoWithOverrides({
      create: async () => {
        throw new RepositoryValidationError("Create validation failed", [
          { path: "totalAmount", message: "Invalid repository amount" },
        ]);
      },
      updateOwned: async () => {
        throw new RepositoryValidationError("Update validation failed", [
          { path: "category", message: "Invalid repository category" },
        ]);
      },
      toggleSettle: async () => {
        throw new RepositoryValidationError("Participant not found in bill", [
          { path: "participant", message: "Participant is not part of this bill" },
        ]);
      },
      setShareToken: async () => {
        throw new RepositoryValidationError("Share validation failed", [
          { path: "enabled", message: "Share disabled by policy" },
        ]);
      },
    });

    const app = buildTestApp(stubRepo, async () => ({ user: { id: "user123" } }));

    const cases = [
      {
        method: "POST" as const,
        url: "/bills",
        payload: {
          title: "Valid Bill",
          totalAmount: 100,
          currency: "USD",
          participants: ["Alice"],
          paidBy: "Alice",
          splitMode: "equal",
        },
        expectedError: "Create validation failed",
        expectedIssues: [{ path: "totalAmount", message: "Invalid repository amount" }],
      },
      {
        method: "PATCH" as const,
        url: `/bills/${MISSING_OBJECT_ID}`,
        payload: { title: "Updated" },
        expectedError: "Update validation failed",
        expectedIssues: [{ path: "category", message: "Invalid repository category" }],
      },
      {
        method: "PATCH" as const,
        url: `/bills/${MISSING_OBJECT_ID}/settle`,
        payload: { participant: "Ghost", settled: true },
        expectedError: "Participant not found in bill",
        expectedIssues: [{ path: "participant", message: "Participant is not part of this bill" }],
      },
      {
        method: "POST" as const,
        url: `/bills/${MISSING_OBJECT_ID}/share`,
        payload: { enabled: true },
        expectedError: "Share validation failed",
        expectedIssues: [{ path: "enabled", message: "Share disabled by policy" }],
      },
    ];

    for (const c of cases) {
      const response = await app.inject({
        method: c.method,
        url: c.url,
        payload: c.payload,
      });
      expect(response.statusCode).toBe(400);
      const body = JSON.parse(response.body) as Record<string, unknown>;
      expect(body).toEqual({
        error: c.expectedError,
        issues: c.expectedIssues,
      });
      expect("stack" in body).toBe(false);
    }

    await app.close();
  });

  it("public share projection: unauthenticated GET /api/shared/:token returns full PublicBillSummary without userId or shareToken", async () => {
    const repo = new InMemoryBillRepository();
    const created = await repo.create("user123", {
      title: "Shared Bill",
      totalAmount: 100,
      currency: "USD",
      participants: ["Alice", "Bob"],
      paidBy: "Alice",
      splitMode: "equal",
      group: "Weekend Trip",
      category: "stays",
      items: [{ id: "item-1", name: "Hotel", amount: 100, participants: ["Alice", "Bob"] }],
    });
    const shared = await repo.setShareToken(created.id, "user123", { enabled: true });
    expect(shared?.shareToken).toBeTruthy();

    const app = buildTestApp(repo, async () => null, "/api");

    const unknownResponse = await app.inject({ method: "GET", url: "/api/shared/unknowntoken" });
    expect(unknownResponse.statusCode).toBe(404);
    expect(JSON.parse(unknownResponse.body)).toEqual({ error: "Shared bill not found" });

    const response = await app.inject({
      method: "GET",
      url: `/api/shared/${shared!.shareToken}`,
    });
    expect(response.statusCode).toBe(200);
    const body = JSON.parse(response.body) as PublicBillSummary & Record<string, unknown>;
    expect(body).toMatchObject({
      id: created.id,
      title: "Shared Bill",
      totalAmount: 100,
      currency: "USD",
      paidBy: "Alice",
      splitMode: "equal",
      splits: [
        { participant: "Alice", amount: 50, settled: false },
        { participant: "Bob", amount: 50, settled: false },
      ],
      participants: ["Alice", "Bob"],
      splitAmount: 50,
      group: "Weekend Trip",
      category: "stays",
      items: [{ id: "item-1", name: "Hotel", amount: 100, participants: ["Alice", "Bob"] }],
      createdAt: created.createdAt,
    });
    expect("userId" in body).toBe(false);
    expect("shareToken" in body).toBe(false);

    await app.close();
  });

  it("public share projection: strips leaked userId/shareToken if repository stub returns extra private fields", async () => {
    const leakySummary: Record<string, unknown> = {
      id: MISSING_OBJECT_ID,
      userId: "secret-owner",
      shareToken: "secret-token-value-1234",
      title: "Sanitized Bill",
      totalAmount: 50,
      currency: "USD",
      paidBy: "Alice",
      splitMode: "equal",
      splits: [{ participant: "Alice", amount: 50, settled: false }],
      participants: ["Alice"],
      splitAmount: 50,
      group: null,
      createdAt: "2026-12-05T00:00:00.000Z",
    };

    const repo = createRepoWithOverrides({
      findByShareToken: async () => leakySummary as unknown as PublicBillSummary,
    });
    const app = fastify({ logger: false });
    app.register(publicBillsRoute, { prefix: "/api", billRepository: repo });

    const response = await app.inject({
      method: "GET",
      url: "/api/shared/secret-token-value-1234",
    });
    expect(response.statusCode).toBe(200);
    const body = JSON.parse(response.body) as Record<string, unknown>;
    expect(body.title).toBe("Sanitized Bill");
    expect("userId" in body).toBe(false);
    expect("shareToken" in body).toBe(false);

    await app.close();
  });

  it("encapsulation regression: sibling plugins under /api serve 200 /api/shared/:token without invoking requireAuth while /api/bills invokes requireAuth", async () => {
    const repo = new InMemoryBillRepository();
    const created = await repo.create("user123", {
      title: "Public Sibling Bill",
      totalAmount: 80,
      currency: "USD",
      participants: ["Alice", "Bob"],
      paidBy: "Alice",
      splitMode: "equal",
      group: null,
    });
    const shared = await repo.setShareToken(created.id, "user123", { enabled: true });

    let authCallCount = 0;
    const getSessionStub: GetSession = async (headers) => {
      authCallCount += 1;
      return headers.cookie === "session=valid" ? { user: { id: "user123" } } : null;
    };

    const app = buildTestApp(repo, getSessionStub, "/api");

    const publicResponse = await app.inject({
      method: "GET",
      url: `/api/shared/${shared!.shareToken}`,
    });
    expect(publicResponse.statusCode).toBe(200);
    expect((JSON.parse(publicResponse.body) as PublicBillSummary).title).toBe(
      "Public Sibling Bill",
    );
    expect(authCallCount).toBe(0);

    const unauthBills = await app.inject({ method: "GET", url: "/api/bills" });
    expect(unauthBills.statusCode).toBe(401);
    expect(authCallCount).toBe(1);

    const authBills = await app.inject({
      method: "GET",
      url: "/api/bills",
      headers: { cookie: "session=valid" },
    });
    expect(authBills.statusCode).toBe(200);
    expect((JSON.parse(authBills.body) as { bills: Bill[] }).bills).toHaveLength(1);
    expect(authCallCount).toBe(2);

    await app.close();
  });

  it("update: PATCH without group keeps the bill in its group", async () => {
    const repo = new InMemoryBillRepository();
    const userId = "user123";
    const app = buildTestApp(repo, async () => ({ user: { id: userId } }));
    const bill = await repo.create(userId, {
      title: "Dinner",
      totalAmount: 40,
      currency: "USD",
      participants: ["Alice", "Bob"],
      paidBy: "Alice",
      splitMode: "equal",
      group: "Flatmates",
    });

    const response = await app.inject({
      method: "PATCH",
      url: `/bills/${bill.id}`,
      payload: { title: "Team dinner" },
    });
    expect(response.statusCode).toBe(200);
    expect(JSON.parse(response.body) as Bill).toMatchObject({
      title: "Team dinner",
      group: "Flatmates",
    });

    const cleared = await app.inject({
      method: "PATCH",
      url: `/bills/${bill.id}`,
      payload: { group: null },
    });
    expect((JSON.parse(cleared.body) as Bill).group).toBeNull();

    await app.close();
  });

  it("update: exact splits naming someone outside the bill are rejected", async () => {
    const repo = new InMemoryBillRepository();
    const userId = "user123";
    const app = buildTestApp(repo, async () => ({ user: { id: userId } }));
    const bill = await repo.create(userId, {
      title: "Groceries",
      totalAmount: 100,
      currency: "USD",
      participants: ["Alice", "Bob"],
      paidBy: "Alice",
      splitMode: "equal",
      group: null,
    });

    const response = await app.inject({
      method: "PATCH",
      url: `/bills/${bill.id}`,
      payload: {
        splitMode: "exact",
        splits: [
          { participant: "Alice", amount: 30 },
          { participant: "Bob", amount: 30 },
          { participant: "Charlie", amount: 40 },
        ],
      },
    });
    expect(response.statusCode).toBe(400);
    expect((JSON.parse(response.body) as ErrorBody).issues?.[0]?.path).toBe("splits");
    const unchanged = await repo.findOwnedById(bill.id, userId);
    expect(unchanged?.splitMode).toBe("equal");

    await app.close();
  });
});
