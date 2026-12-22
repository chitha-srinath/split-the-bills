import { describe, expect, it, vi } from "vitest";
import { buildApp } from "../../src/app.js";
import { authRoute } from "../../src/routes/auth.js";
import {
  InMemoryGroupRepository,
  InMemoryProfileRepository,
  socialDeps,
} from "../support/in-memory.js";

describe("authRoute request/header/body marshaling via buildApp", () => {
  it(
    "forwards GET /api/auth/get-session with correct method, URL, headers, and no body",
    { timeout: 10000 },
    async () => {
      const authHandler = vi.fn(async (request: Request) => {
        expect(request.method).toBe("GET");
        expect(request.url).toMatch(/^http:\/\/.+\/api\/auth\/get-session$/);
        expect(request.headers.get("cookie")).toBe("test-cookie");
        expect(request.headers.get("x-custom")).toBe("custom-value");
        expect(request.body).toBeNull();
        return new Response(JSON.stringify({ user: null }), {
          status: 200,
          headers: { "content-type": "application/json" },
        });
      });

      const app = await buildApp({
        profileRepository: new InMemoryProfileRepository(),
        groupRepository: new InMemoryGroupRepository(),
        ...socialDeps(),
        billRepository: {} as never,
        getSession: vi.fn(),
        authPlugin: (instance) => authRoute(instance, { authHandler }),
        logger: false,
      });

      const response = await app.inject({
        method: "GET",
        url: "/api/auth/get-session",
        headers: {
          cookie: "test-cookie",
          "x-custom": "custom-value",
        },
      });

      expect(response.statusCode).toBe(200);
      expect(authHandler).toHaveBeenCalledOnce();
    },
  );

  it("forwards POST /api/auth/sign-in/email with JSON body", async () => {
    const authHandler = vi.fn(async (request: Request) => {
      expect(request.method).toBe("POST");
      expect(request.url).toMatch(/^http:\/\/.+\/api\/auth\/sign-in\/email$/);
      const body = await request.text();
      const parsed = JSON.parse(body);
      expect(parsed.email).toBe("test@example.com");
      expect(parsed.password).toBe("password123");
      return new Response(JSON.stringify({ session: { token: "abc" } }), {
        status: 200,
        headers: {
          "content-type": "application/json",
          "set-cookie": "session=abc; Path=/; HttpOnly",
        },
      });
    });

    const app = await buildApp({
      profileRepository: new InMemoryProfileRepository(),
      groupRepository: new InMemoryGroupRepository(),
      ...socialDeps(),
      billRepository: {} as never,
      getSession: vi.fn(),
      authPlugin: (instance) => authRoute(instance, { authHandler }),
      logger: false,
    });

    const response = await app.inject({
      method: "POST",
      url: "/api/auth/sign-in/email",
      headers: {
        "content-type": "application/json",
      },
      payload: { email: "test@example.com", password: "password123" },
    });

    expect(response.statusCode).toBe(200);
    expect(response.headers["set-cookie"]).toContain("session=abc");
    expect(authHandler).toHaveBeenCalledOnce();
  });

  it("turns better-auth's empty 500 into a readable 503 and passes other errors through", async () => {
    const authHandler = vi
      .fn<(request: Request) => Promise<Response>>()
      .mockResolvedValueOnce(
        new Response(null, { status: 500, headers: { "content-length": "0" } }),
      )
      .mockResolvedValueOnce(
        Response.json({ message: "Invalid email or password" }, { status: 401 }),
      );
    const app = await buildApp({
      profileRepository: new InMemoryProfileRepository(),
      groupRepository: new InMemoryGroupRepository(),
      ...socialDeps(),
      billRepository: {} as never,
      getSession: vi.fn(),
      authPlugin: (instance) => authRoute(instance, { authHandler }),
      logger: false,
    });
    const signIn = () =>
      app.inject({
        method: "POST",
        url: "/api/auth/sign-in/email",
        payload: { email: "test@example.com", password: "password123" },
      });

    const crashed = await signIn();
    expect(crashed.statusCode).toBe(503);
    expect(crashed.json()).toMatchObject({ code: "SERVICE_UNAVAILABLE", message: /database/ });

    const rejected = await signIn();
    expect(rejected.statusCode).toBe(401);
    expect(rejected.json()).toEqual({ message: "Invalid email or password" });
  });

  it("preserves multi-value and set-cookie headers from upstream", async () => {
    const authHandler = vi.fn(async () => {
      const response = new Response("ok", { status: 200 });
      response.headers.append("set-cookie", "cookie1=value1; Path=/");
      response.headers.append("set-cookie", "cookie2=value2; Path=/");
      response.headers.set("x-custom-header", "test-value");
      return response;
    });

    const app = await buildApp({
      profileRepository: new InMemoryProfileRepository(),
      groupRepository: new InMemoryGroupRepository(),
      ...socialDeps(),
      billRepository: {} as never,
      getSession: vi.fn(),
      authPlugin: (instance) => authRoute(instance, { authHandler }),
      logger: false,
    });

    const response = await app.inject({
      method: "GET",
      url: "/api/auth/get-session",
    });

    expect(response.statusCode).toBe(200);
    const setCookies = response.headers["set-cookie"];
    expect(setCookies).toBeDefined();
    if (Array.isArray(setCookies)) {
      expect(setCookies).toContain("cookie1=value1; Path=/");
      expect(setCookies).toContain("cookie2=value2; Path=/");
    } else {
      expect(setCookies).toContain("cookie1=value1");
      expect(setCookies).toContain("cookie2=value2");
    }
    expect(response.headers["x-custom-header"]).toBe("test-value");
  });
});

describe("healthRoute & logging hygiene", () => {
  it("returns 200 with status ok and timestamp for GET /api/health without authentication", async () => {
    const app = await buildApp({
      profileRepository: new InMemoryProfileRepository(),
      groupRepository: new InMemoryGroupRepository(),
      ...socialDeps(),
      billRepository: {} as never,
      getSession: vi.fn().mockResolvedValue(null),
      logger: false,
    });

    const response = await app.inject({
      method: "GET",
      url: "/api/health",
    });

    expect(response.statusCode).toBe(200);
    const body = JSON.parse(response.body);
    expect(body.status).toBe("ok");
    expect(body.timestamp).toBeDefined();
    expect(new Date(body.timestamp).getTime()).toBeGreaterThan(0);
  });

  it("hides the text of unexpected errors, but still explains a bad request", async () => {
    const app = await buildApp({
      profileRepository: new InMemoryProfileRepository(),
      groupRepository: new InMemoryGroupRepository(),
      ...socialDeps(),
      billRepository: {
        listByUser: vi.fn().mockRejectedValue(new Error("connect ECONNREFUSED db.internal:27017")),
      } as never,
      getSession: vi.fn().mockResolvedValue({ user: { id: "u1" } }),
      logger: false,
    });

    const failed = await app.inject({ method: "GET", url: "/api/bills" });
    expect(failed.statusCode).toBe(500);
    expect(failed.body).not.toContain("db.internal");

    const badJson = await app.inject({
      method: "POST",
      url: "/api/bills",
      headers: { "content-type": "application/json" },
      payload: "{",
    });
    expect(badJson.statusCode).toBe(400);
    expect(badJson.json().message).toMatch(/JSON/);
  });
});
