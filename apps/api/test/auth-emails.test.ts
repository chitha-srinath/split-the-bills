import { describe, expect, it, vi } from "vitest";
import { createAuthEmails, isFirstSignIn } from "../src/auth-emails.js";
import type { EmailMessage } from "../src/notifier.js";

const chrome = "Mozilla/5.0 (Windows NT 10.0) AppleWebKit/537.36 Chrome/131.0 Safari/537.36";

function setup(fail = false) {
  const sent: EmailMessage[] = [];
  const log = { info: vi.fn(), error: vi.fn() };
  const emails = createAuthEmails(
    async (message) => {
      if (fail) throw new Error("Brevo 500");
      sent.push(message);
    },
    log,
    "https://app.test",
  );
  return { sent, log, emails };
}

describe("auth emails", () => {
  it("sends the reset link, the sign-in code split in two, and security alerts", async () => {
    const { sent, emails } = setup();
    const user = { email: "alex@example.com", name: "Alex Chen" };
    await emails.sendResetPassword({ user, url: "https://api.test/reset/tok" });
    await emails.signInCode("alex@example.com", "482910");
    await emails.passwordUpdated({ user }, chrome);
    await emails.newSignIn(user, chrome, new Date("2026-12-14T10:00:00Z"));

    expect(sent.map((m) => m.subject)).toEqual([
      "Reset your Splinzu password",
      "Your Splinzu sign-in code",
      "Your Splinzu password was updated",
      "New sign-in on Chrome on Windows",
    ]);
    expect(sent[0]!.html).toContain('href="https://api.test/reset/tok"');
    expect(sent[1]!.html).toContain("482 910");
    expect(sent[3]!.html).toContain("https://app.test/profile#sessions");
    // Password updated offers both signing back in and reviewing sessions.
    expect(sent[2]!.html).toContain("Review active sessions");
  });

  it("leaves the typed name out of the reset email, so a stranger can't put a link in it", async () => {
    const { sent, emails } = setup();
    const user = { email: "victim@example.com", name: "evil.com/prize" };
    await emails.sendResetPassword({ user, url: "https://api.test/reset/tok" });
    expect(sent[0]!.html).not.toContain("evil.com");
  });

  it("logs a failed send instead of throwing, so sign-in never fails on email", async () => {
    const { emails, log } = setup(true);
    await expect(emails.signInCode("a@b.co", "123456")).resolves.toBeUndefined();
    expect(log.error).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(log.error.mock.calls[0]![1])).not.toContain("123456");
  });
});

describe("isFirstSignIn", () => {
  it("is only the single session right after sign-up", () => {
    const created = new Date("2026-01-01T00:00:00Z");
    const after = (minutes: number) => new Date(created.getTime() + minutes * 60_000);
    expect(isFirstSignIn(1, created, after(1))).toBe(true);
    expect(isFirstSignIn(2, created, after(1))).toBe(false);
    expect(isFirstSignIn(1, created, after(6))).toBe(false);
  });
});
