import { describe, expect, it, vi } from "vitest";
import { createVerificationSender, type EmailMessage } from "../src/notifier.js";

const log = { info: vi.fn(), error: vi.fn() };
const user = { email: "maya@example.com" };
const url = "https://api.example.com/api/auth/verify-email?token=t&callbackURL=x";

describe("verification email", () => {
  it("emails the confirmation link to the new user", async () => {
    const sent: EmailMessage[] = [];
    await createVerificationSender(async (message) => void sent.push(message), log)({ user, url });
    expect(sent).toHaveLength(1);
    expect(sent[0]!.to).toBe("maya@example.com");
    expect(sent[0]!.html).toContain(`href="${url}"`);
  });

  it("never fails sign-up when the email cannot be sent", async () => {
    const send = createVerificationSender(async () => {
      throw new Error("Resend 500");
    }, log);
    await expect(send({ user, url })).resolves.toBeUndefined();
    expect(log.error).toHaveBeenCalled();
  });
});
