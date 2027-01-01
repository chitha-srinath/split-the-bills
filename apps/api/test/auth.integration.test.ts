// The sign-in rules in src/auth.ts, against a real MongoDB with email sends captured.
// Skipped unless MONGODB_URI_TEST is set (CI sets it).
import { randomBytes } from "node:crypto";
// Loaded before NODE_ENV turns to production, which would leave out what vitest compiles JSX to.
import "react/jsx-dev-runtime";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

const uri = process.env.MONGODB_URI_TEST;
const ORIGIN = "http://localhost:3000";

describe.skipIf(!uri)("sign-in rules", () => {
  let server: typeof import("../src/auth.js");
  const sent: { to: string; subject: string }[] = [];
  const subjects = (to: string) => sent.filter((mail) => mail.to === to).map((m) => m.subject);

  beforeAll(async () => {
    const database = new URL(uri!);
    database.pathname = `/bill-splitter-test-${randomBytes(4).toString("hex")}`;
    // Set before auth.ts loads, so these win over .env. Production turns the rate limits on.
    const settings = {
      NODE_ENV: "production",
      MONGODB_URI: database.href,
      BETTER_AUTH_SECRET: "only-for-the-sign-in-rule-tests-0123456789",
      BETTER_AUTH_URL: ORIGIN,
      CLIENT_ORIGIN: ORIGIN,
      CLIENT_ORIGINS: ORIGIN,
      GOOGLE_CLIENT_ID: "unused",
      GOOGLE_CLIENT_SECRET: "unused",
      BREVO_API_KEY: "unused",
      EMAIL_FROM: "test@example.com",
      CLOUDINARY_CLOUD_NAME: "unused",
      CLOUDINARY_API_KEY: "unused",
      CLOUDINARY_API_SECRET: "unused",
    };
    for (const [name, value] of Object.entries(settings)) vi.stubEnv(name, value);
    vi.stubGlobal("fetch", async (_url: string, init: RequestInit) => {
      const { to, subject } = JSON.parse(String(init.body)) as {
        to: [{ email: string }];
        subject: string;
      };
      sent.push({ to: to[0].email, subject });
      return new Response("{}");
    });
    server = await import("../src/auth.js");
    await server.auth.$context;
    // Only better-auth's start-up reads it; the email templates need React's development build.
    vi.stubEnv("NODE_ENV", "test");
    // Loading better-auth is slow while every package tests at once.
  }, 60_000);

  afterAll(async () => {
    await server.authClient.db().dropDatabase();
    await server.authClient.close();
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  const post = (path: string, body: object, ip: string, userAgent = "Browser", cookie = "") =>
    server.auth.handler(
      new Request(`${ORIGIN}/api/auth${path}`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "User-Agent": userAgent,
          "X-Forwarded-For": ip,
          Origin: ORIGIN,
          Cookie: cookie,
        },
        body: JSON.stringify(body),
      }),
    );
  const password = "long-enough-password";
  const users = () => server.authClient.db().collection("user");

  it("sends codes and sign-in alerts only to a confirmed address", async () => {
    const email = "victim@example.com";
    const ip = "203.0.113.1";
    const askForCode = () =>
      post("/email-otp/send-verification-otp", { email, type: "sign-in" }, ip);
    const signIn = async (browser: string) =>
      expect((await post("/sign-in/email", { email, password }, ip, browser)).status).toBe(200);

    expect((await post("/sign-up/email", { name: "Vic", email, password }, ip)).status).toBe(200);
    expect((await askForCode()).status).toBe(200);
    await signIn("Firefox/1 Windows");
    await users().updateOne({ email }, { $set: { emailVerified: true } });
    expect((await askForCode()).status).toBe(200);
    await signIn("Chrome/1 Windows");

    await vi.waitFor(() => expect(subjects(email)).toHaveLength(3), 5000);
    // Nothing late from the unconfirmed attempts either.
    await new Promise((resolve) => setTimeout(resolve, 300));
    expect(subjects(email).sort()).toEqual([
      "Confirm your email for Splinzu",
      "New sign-in on Chrome on Windows",
      "Your Splinzu sign-in code",
    ]);
  });

  it("knows a browser again after signing out there, until the password is reset", async () => {
    const email = "again@example.com";
    const ip = "203.0.113.6";
    const alerts = () => subjects(email).filter((subject) => subject.startsWith("New sign-in"));
    let visits = 0;
    const signIn = async (browser: string, secret = password) => {
      // A new address each time: one address may only try a few times in a row.
      const from = `198.51.100.${100 + visits++}`;
      const reply = await post("/sign-in/email", { email, password: secret }, from, browser);
      expect(reply.status).toBe(200);
      return reply.headers
        .getSetCookie()
        .map((value) => value.split(";")[0])
        .join("; ");
    };
    await post("/sign-up/email", { name: "Again", email, password }, ip, "Firefox/1 Windows");
    await users().updateOne(
      { email },
      { $set: { emailVerified: true, createdAt: new Date("2026-01-01") } },
    );
    const signOut = async (cookie: string) =>
      expect((await post("/sign-out", {}, ip, "Firefox/1 Windows", cookie)).status).toBe(200);
    const user = await users().findOne({ email });
    await server.authClient.db().collection("session").deleteMany({ userId: user!._id });
    await signOut(await signIn("Firefox/1 Windows"));
    await signOut(await signIn("Firefox/1 Windows"));
    await new Promise((resolve) => setTimeout(resolve, 300));
    expect(alerts()).toEqual([]);

    await signIn("Chrome/1 Windows");
    await vi.waitFor(() => expect(alerts()).toEqual(["New sign-in on Chrome on Windows"]), 5000);

    await post("/request-password-reset", { email }, ip);
    const link = await server.authClient
      .db()
      .collection("verification")
      .findOne({ value: String(user!._id) });
    const token = String(link!.identifier).replace("reset-password:", "");
    const newPassword = "another-long-password";
    expect((await post("/reset-password", { token, newPassword }, ip)).status).toBe(200);
    await signIn("Chrome/1 Windows", newPassword);
    await vi.waitFor(() => expect(alerts()).toHaveLength(2), 5000);
  });

  it("stops sign-in alerts after a few a day, however often the browser name changes", async () => {
    const email = "many@example.com";
    await post("/sign-up/email", { name: "Many", email, password }, "203.0.113.5");
    await users().updateOne({ email }, { $set: { emailVerified: true } });
    for (let n = 0; n < 8; n++) {
      const reply = await post(
        "/sign-in/email",
        { email, password },
        `198.51.100.${n}`,
        `Agent-${n}`,
      );
      expect(reply.status).toBe(200);
    }
    const alerts = () => subjects(email).filter((subject) => subject.startsWith("New sign-in"));
    await vi.waitFor(() => expect(alerts()).toHaveLength(5), 5000);
    await new Promise((resolve) => setTimeout(resolve, 300));
    expect(alerts()).toHaveLength(5);
  });

  it("sends an unknown Google sign-in back to the sign-in page", async () => {
    const reply = await server.auth.handler(
      new Request(`${ORIGIN}/api/auth/callback/google?code=x&state=unknown`),
    );
    expect(reply.status).toBe(302);
    expect(reply.headers.get("location")).toBe(`${ORIGIN}/auth?error=state_mismatch`);
  });

  it("cuts names to what a bill can hold", async () => {
    const email = "long@example.com";
    const ip = "203.0.113.2";
    const signUp = await post("/sign-up/email", { name: "x".repeat(500), email, password }, ip);
    expect((await users().findOne({ email }))?.name).toBe("x".repeat(100));

    const cookie = signUp.headers
      .getSetCookie()
      .map((value) => value.split(";")[0])
      .join("; ");
    const rename = await post("/update-user", { name: "y".repeat(500) }, ip, "Browser", cookie);
    expect(rename.status).toBe(200);
    expect(await users().findOne({ email })).toMatchObject({ name: "y".repeat(100), email });
  });

  it("cancels every other reset link of that account once the password is reset", async () => {
    const ip = "203.0.113.4";
    const links = server.authClient.db().collection("verification");
    const linksOf = async (email: string) => {
      const user = await users().findOne({ email });
      const rows = await links.find({ value: String(user!._id) }).toArray();
      return rows.map((row) => String(row.identifier).replace("reset-password:", ""));
    };
    for (const email of ["rae@example.com", "other@example.com"]) {
      await post("/sign-up/email", { name: "Rae", email, password }, ip);
      for (let n = 0; n < 2; n++) await post("/request-password-reset", { email }, ip);
    }
    const [used, older] = await linksOf("rae@example.com");
    const reset = (token?: string) =>
      post("/reset-password", { token, newPassword: "another-long-password" }, ip);
    expect((await reset(used)).status).toBe(200);
    expect((await reset(older)).status).toBe(400);
    expect(await linksOf("other@example.com")).toHaveLength(2);
  });

  it("stops one address from signing up again and again", async () => {
    const signUp = (n: number) =>
      post(
        "/sign-up/email",
        { name: "Bot", email: `bot${n}@example.com`, password },
        "203.0.113.3",
      );
    for (let n = 0; n < 20; n++) expect((await signUp(n)).status).toBe(200);
    expect((await signUp(20)).status).toBe(429);
    // Counted in the database until the day ends, so a restart changes nothing.
    const row = await server.rateLimitRows.findOne({ count: 21 });
    expect(row!.expiresAt.getTime() % (24 * 60 * 60 * 1000)).toBe(0);
  });
});
