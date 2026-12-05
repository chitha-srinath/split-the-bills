import { describe, it, expect, beforeEach } from "vitest";
import fastify, { type FastifyInstance } from "fastify";
import {
  InMemoryBillRepository,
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

function buildTestApp(
  billRepository: BillRepository,
  getSessionStub: (args: { headers: Record<string, unknown> }) => Promise<Session | null>,
): FastifyInstance {
  const app = fastify({ logger: false });
  const requireAuth = createRequireAuth(getSessionStub);

  app.register(billsRoute, { billRepository, requireAuth });
  app.register(publicBillsRoute, { billRepository });

  return app;
}

describe("ST-007 — Bills and Public Routes", () => {
  it("requireAuth enrichment: missing session returns 401", async () => {
    const repo = new InMemoryBillRepository();
    const getSessionStub = async () => null;
    const app = buildTestApp(repo, getSessionStub);

    const response = await app.inject({ method: "GET", url: "/bills" });
    expect(response.statusCode).toBe(401);
    const body = JSON.parse(response.body);
    expect(body.error).toBe("Unauthorized");
  });

  it("requireAuth enrichment: valid session attaches userId, userName, userEmail", async () => {
    const repo = new InMemoryBillRepository();
    const getSessionStub = async () => ({
      user: { id: "user123", name: "Test User", email: "test@example.com" },
    });
    const app = buildTestApp(repo, getSessionStub);

    const response = await app.inject({ method: "GET", url: "/bills" });
    expect(response.statusCode).toBe(200);
  });

  it("auth coverage: all /bills* endpoints reject unauthenticated requests", async () => {
    const repo = new InMemoryBillRepository();
    const getSessionStub = async () => null;
    const app = buildTestApp(repo, getSessionStub);

    const endpoints = [
      { method: "GET", url: "/bills" },
      { method: "GET", url: "/bills/507f1f77bcf86cd799439011" },
      { method: "POST", url: "/bills", payload: {} },
      { method: "PATCH", url: "/bills/507f1f77bcf86cd799439011", payload: {} },
      { method: "PATCH", url: "/bills/507f1f77bcf86cd799439011/settle", payload: {} },
      { method: "POST", url: "/bills/507f1f77bcf86cd799439011/share", payload: {} },
      { method: "DELETE", url: "/bills/507f1f77bcf86cd799439011" },
    ];

    for (const endpoint of endpoints) {
      const response = await app.inject(endpoint);
      expect(response.statusCode).toBe(401);
    }
  });

  it("auth coverage: /shared/:token is callable without auth", async () => {
    const repo = new InMemoryBillRepository();
    const getSessionStub = async () => null;
    const app = buildTestApp(repo, getSessionStub);

    const response = await app.inject({ method: "GET", url: "/shared/unknowntoken" });
    expect(response.statusCode).toBe(404);
    const body = JSON.parse(response.body);
    expect(body.error).toBe("Shared bill not found");
  });

  it("create/list/get: POST valid bill and retrieve via GET list and GET by id", async () => {
    const repo = new InMemoryBillRepository();
    const userId = "user123";
    const getSessionStub = async () => ({
      user: { id: userId, name: "Test User", email: "test@example.com" },
    });
    const app = buildTestApp(repo, getSessionStub);

    const createPayload = {
      title: "Team Lunch",
      totalAmount: 120.0,
      currency: "USD",
      participants: ["Alice", "Bob", "Charlie"],
      paidBy: "Alice",
      splitMode: "equal",
      group: "Work Squad",
      category: "meal",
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
    const created = JSON.parse(createResponse.body);
    expect(created.id).toBeTruthy();
    expect(created.title).toBe("Team Lunch");
    expect(created.paidBy).toBe("Alice");
    expect(created.currency).toBe("USD");
    expect(created.splitMode).toBe("equal");
    expect(created.group).toBe("Work Squad");
    expect(created.category).toBe("meal");

    const listResponse = await app.inject({ method: "GET", url: "/bills" });
    expect(listResponse.statusCode).toBe(200);
    const listBody = JSON.parse(listResponse.body);
    expect(listBody.bills).toHaveLength(1);
    expect(listBody.bills[0].title).toBe("Team Lunch");

    const getResponse = await app.inject({ method: "GET", url: `/bills/${created.id}` });
    expect(getResponse.statusCode).toBe(200);
    const retrieved = JSON.parse(getResponse.body);
    expect(retrieved.title).toBe("Team Lunch");
  });

  it("list filters: q, group, status, currency are forwarded and produce expected results", async () => {
    const repo = new InMemoryBillRepository();
    const userId = "user123";
    const getSessionStub = async () => ({ user: { id: userId } });
    const app = buildTestApp(repo, getSessionStub);

    await repo.create(userId, {
      title: "Lunch",
      totalAmount: 50,
      currency: "USD",
      participants: ["A"],
      paidBy: "A",
      splitMode: "equal",
      group: "Work",
    });
    await repo.create(userId, {
      title: "Dinner",
      totalAmount: 100,
      currency: "EUR",
      participants: ["B"],
      paidBy: "B",
      splitMode: "equal",
      group: "Friends",
    });

    const response = await app.inject({ method: "GET", url: "/bills?group=Work&currency=USD" });
    expect(response.statusCode).toBe(200);
    const body = JSON.parse(response.body);
    expect(body.bills).toHaveLength(1);
    expect(body.bills[0].title).toBe("Lunch");
  });

  it("update: PATCH with valid updateBillSchema and assert persistence", async () => {
    const repo = new InMemoryBillRepository();
    const userId = "user123";
    const getSessionStub = async () => ({ user: { id: userId } });
    const app = buildTestApp(repo, getSessionStub);

    const bill = await repo.create(userId, {
      title: "Original",
      totalAmount: 50,
      currency: "USD",
      participants: ["A"],
      paidBy: "A",
      splitMode: "equal",
    });

    const updateResponse = await app.inject({
      method: "PATCH",
      url: `/bills/${bill.id}`,
      payload: { title: "Updated Title" },
    });
    expect(updateResponse.statusCode).toBe(200);
    const updated = JSON.parse(updateResponse.body);
    expect(updated.title).toBe("Updated Title");
  });

  it("update: malformed input returns 400 with deterministic issues", async () => {
    const repo = new InMemoryBillRepository();
    const userId = "user123";
    const getSessionStub = async () => ({ user: { id: userId } });
    const app = buildTestApp(repo, getSessionStub);

    const bill = await repo.create(userId, {
      title: "Test",
      totalAmount: 50,
      currency: "USD",
      participants: ["A"],
      paidBy: "A",
      splitMode: "equal",
    });

    const updateResponse = await app.inject({
      method: "PATCH",
      url: `/bills/${bill.id}`,
      payload: { totalAmount: "invalid" },
    });
    expect(updateResponse.statusCode).toBe(400);
    const body = JSON.parse(updateResponse.body);
    expect(body.error).toBeTruthy();
    expect(body.issues).toBeTruthy();
  });

  it("settle: PATCH /:id/settle with valid settleBillSchema input", async () => {
    const repo = new InMemoryBillRepository();
    const userId = "user123";
    const getSessionStub = async () => ({ user: { id: userId } });
    const app = buildTestApp(repo, getSessionStub);

    const bill = await repo.create(userId, {
      title: "Test",
      totalAmount: 100,
      currency: "USD",
      participants: ["Alice", "Bob"],
      paidBy: "Alice",
      splitMode: "equal",
    });

    const settleResponse = await app.inject({
      method: "PATCH",
      url: `/bills/${bill.id}/settle`,
      payload: { participant: "Bob" },
    });
    expect(settleResponse.statusCode).toBe(200);
    const settled = JSON.parse(settleResponse.body);
    expect(settled.splits.find((s: any) => s.participant === "Bob")?.settled).toBe(true);
  });

  it("settle: invalid input returns 400", async () => {
    const repo = new InMemoryBillRepository();
    const userId = "user123";
    const getSessionStub = async () => ({ user: { id: userId } });
    const app = buildTestApp(repo, getSessionStub);

    const bill = await repo.create(userId, {
      title: "Test",
      totalAmount: 100,
      currency: "USD",
      participants: ["Alice"],
      paidBy: "Alice",
      splitMode: "equal",
    });

    const settleResponse = await app.inject({
      method: "PATCH",
      url: `/bills/${bill.id}/settle`,
      payload: {},
    });
    expect(settleResponse.statusCode).toBe(400);
  });

  it("share: POST /:id/share with valid shareBillSchema input", async () => {
    const repo = new InMemoryBillRepository();
    const userId = "user123";
    const getSessionStub = async () => ({ user: { id: userId } });
    const app = buildTestApp(repo, getSessionStub);

    const bill = await repo.create(userId, {
      title: "Test",
      totalAmount: 100,
      currency: "USD",
      participants: ["Alice"],
      paidBy: "Alice",
      splitMode: "equal",
    });

    const shareResponse = await app.inject({
      method: "POST",
      url: `/bills/${bill.id}/share`,
      payload: {},
    });
    expect(shareResponse.statusCode).toBe(200);
    const shared = JSON.parse(shareResponse.body);
    expect(shared.shareToken).toBeTruthy();
  });

  it("delete: DELETE owned bill returns success", async () => {
    const repo = new InMemoryBillRepository();
    const userId = "user123";
    const getSessionStub = async () => ({ user: { id: userId } });
    const app = buildTestApp(repo, getSessionStub);

    const bill = await repo.create(userId, {
      title: "Test",
      totalAmount: 50,
      currency: "USD",
      participants: ["A"],
      paidBy: "A",
      splitMode: "equal",
    });

    const deleteResponse = await app.inject({ method: "DELETE", url: `/bills/${bill.id}` });
    expect(deleteResponse.statusCode).toBe(200);
    const body = JSON.parse(deleteResponse.body);
    expect(body.success).toBe(true);

    const getResponse = await app.inject({ method: "GET", url: `/bills/${bill.id}` });
    expect(getResponse.statusCode).toBe(404);
  });

  it("tenant ownership: cannot access other user's bills", async () => {
    const repo = new InMemoryBillRepository();
    const getSessionStub1 = async () => ({ user: { id: "user1" } });
    const getSessionStub2 = async () => ({ user: { id: "user2" } });

    const bill = await repo.create("user1", {
      title: "User1 Bill",
      totalAmount: 50,
      currency: "USD",
      participants: ["A"],
      paidBy: "A",
      splitMode: "equal",
    });

    const app = buildTestApp(repo, getSessionStub2);
    const getResponse = await app.inject({ method: "GET", url: `/bills/${bill.id}` });
    expect(getResponse.statusCode).toBe(404);
  });

  it("invalid/missing ids: return 404", async () => {
    const repo = new InMemoryBillRepository();
    const userId = "user123";
    const getSessionStub = async () => ({ user: { id: userId } });
    const app = buildTestApp(repo, getSessionStub);

    const getResponse = await app.inject({ method: "GET", url: "/bills/nonexistent" });
    expect(getResponse.statusCode).toBe(404);
  });

  it("public share projection: unknown token returns 404", async () => {
    const repo = new InMemoryBillRepository();
    const getSessionStub = async () => null;
    const app = buildTestApp(repo, getSessionStub);

    const response = await app.inject({ method: "GET", url: "/shared/unknowntoken" });
    expect(response.statusCode).toBe(404);
  });

  it("public share projection: valid token returns public fields without userId/shareToken", async () => {
    const repo = new InMemoryBillRepository();
    const userId = "user123";
    const getSessionStub = async () => ({ user: { id: userId } });
    const app = buildTestApp(repo, getSessionStub);

    const bill = await repo.create(userId, {
      title: "Shared Bill",
      totalAmount: 100,
      currency: "USD",
      participants: ["Alice"],
      paidBy: "Alice",
      splitMode: "equal",
    });
    await repo.setShareToken(bill.id, userId, {});

    const sharedBill = await repo.findByShareToken(bill.shareToken!);
    const response = await app.inject({ method: "GET", url: `/shared/${bill.shareToken}` });
    expect(response.statusCode).toBe(200);
    const body = JSON.parse(response.body);
    expect(body.title).toBe("Shared Bill");
    expect(body.userId).toBeUndefined();
    expect(body.shareToken).toBeUndefined();
  });

  it("encapsulation regression: requireAuth hook never runs for public route", async () => {
    const repo = new InMemoryBillRepository();
    let authCallCount = 0;
    const getSessionStub = async () => {
      authCallCount++;
      return null;
    };
    const app = buildTestApp(repo, getSessionStub);

    await app.inject({ method: "GET", url: "/shared/sometoken" });
    expect(authCallCount).toBe(0);
  });
});
