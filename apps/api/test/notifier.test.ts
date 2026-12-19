import { describe, expect, it, vi } from "vitest";
import { renderEmail } from "../src/emails/splinzu-email.js";
import {
  createNotifier,
  createVerificationSender,
  parseSender,
  type EmailMessage,
} from "../src/notifier.js";
import {
  InMemoryNotificationRepository,
  InMemoryProfileRepository,
  InMemoryUserDirectory,
} from "./support/in-memory.js";

describe("notify many recipients", () => {
  it("stores one per recipient, emails only those who allow it, and isolates a failed send", async () => {
    const notificationRepository = new InMemoryNotificationRepository();
    const profileRepository = new InMemoryProfileRepository();
    await profileRepository.updateProfile("quiet", {
      emailNotifications: false,
    });
    const userDirectory = new InMemoryUserDirectory();
    for (const id of ["quiet", "broken", "ok"])
      userDirectory.add({
        userId: id,
        name: id,
        handle: null,
        email: `${id}@example.com`,
      });
    const sent: string[] = [];
    const errors = vi.fn();
    const notifier = createNotifier({
      notificationRepository,
      profileRepository,
      userDirectory,
      sendEmail: async ({ to }) => {
        if (to.startsWith("broken")) throw new Error("Resend 500");
        sent.push(to);
      },
      appUrl: "http://app.test",
      log: { info: () => {}, error: errors },
    });

    await notifier.notify(["quiet", "broken", "ok"], "added_to_group", {
      fromName: "Ana",
      groupName: "Trip",
      groupId: "s-1",
    });
    await notifier.flush();

    expect(notificationRepository.items.map((n) => n.userId).sort()).toEqual([
      "broken",
      "ok",
      "quiet",
    ]);
    expect(sent).toEqual(["ok@example.com"]);
    expect(errors).toHaveBeenCalledTimes(1);
  });

  it("stores the notification without waiting for a slow email, and flush waits for it", async () => {
    const notificationRepository = new InMemoryNotificationRepository();
    const userDirectory = new InMemoryUserDirectory();
    userDirectory.add({
      userId: "ok",
      name: "ok",
      handle: null,
      email: "ok@example.com",
    });
    let open!: () => void;
    const gate = new Promise<void>((resolve) => (open = resolve));
    const sent: string[] = [];
    const notifier = createNotifier({
      notificationRepository,
      profileRepository: new InMemoryProfileRepository(),
      userDirectory,
      sendEmail: async ({ to }) => {
        await gate;
        sent.push(to);
      },
      appUrl: "http://app.test",
      log: { info: () => {}, error: () => {} },
    });

    await notifier.notify(["ok"], "friend_accepted", { fromName: "Ana" });
    await notifier.invite("new@example.com", "Ana", "token");
    expect(notificationRepository.items).toHaveLength(1);
    expect(sent).toEqual([]);

    open();
    await notifier.flush();
    expect(sent.sort()).toEqual(["new@example.com", "ok@example.com"]);
  });
});

describe("notification email content", () => {
  async function emailOf(...args: Parameters<ReturnType<typeof createNotifier>["notify"]>) {
    const userDirectory = new InMemoryUserDirectory();
    userDirectory.add({
      userId: "alex",
      name: "Alex Chen",
      handle: null,
      email: "alex@example.com",
    });
    const sent: EmailMessage[] = [];
    const notifier = createNotifier({
      notificationRepository: new InMemoryNotificationRepository(),
      profileRepository: new InMemoryProfileRepository(),
      userDirectory,
      sendEmail: async (message) => void sent.push(message),
      appUrl: "http://app.test",
      log: { info: () => {}, error: () => {} },
    });
    await notifier.notify(...args);
    await notifier.flush();
    return sent[0]!;
  }
  const bill = {
    groupName: "Goa Trip",
    groupId: "s-1",
    billTitle: "Beach Shack Dinner",
    currency: "INR",
  };

  it("bill added: payer, split, total and the recipient's share", async () => {
    const email = await emailOf(
      ["alex"],
      "bill_added",
      { fromName: "Ananya Rao", ...bill, amount: 1200 },
      { totalAmount: 4800, paidBy: "Ananya Rao", splitMode: "equal" },
    );
    expect(email.html).toContain("Paid by Ananya · Split equally (25%)");
    expect(email.html).toContain("Total bill");
    expect(email.html).toContain("Your share");
    expect(email.html).toContain("Sent by Splinzu");
  });

  it("added to group: owner, member count and member initials", async () => {
    const email = await emailOf(
      ["alex"],
      "added_to_group",
      { fromName: "Ananya Rao", groupName: "Goa Trip", groupId: "s-1" },
      { members: ["Ananya", "Rohan Mehta", "Alex", "Priya"] },
    );
    expect(email.subject).toBe("Ananya added you to Goa Trip");
    expect(email.html).toContain("Owned by Ananya · 4 members");
    expect(email.html).toContain(">AN<");
    expect(email.html).toContain(">RM<");
    expect(email.html).not.toContain(">PR<");
  });

  it("bill updated: says what changed and strikes out the old share", async () => {
    const email = await emailOf(
      ["alex"],
      "bill_updated",
      {
        fromName: "Ananya Rao",
        ...bill,
        amount: 1450,
        previousAmount: 1200,
        photoCount: 2,
      },
      { previousPhotoCount: 1 },
    );
    expect(email.html).toContain(
      "updated the split and attached a receipt photo for Beach Shack Dinner.",
    );
    expect(email.html).toContain("Updated share");
    expect(email.html).toContain("line-through");
  });

  it("settled: shows who paid whom", async () => {
    const email = await emailOf(
      ["alex"],
      "bill_settled",
      { fromName: "Maya Lin", ...bill, amount: 2400 },
      { participant: "Alex Chen", paidBy: "Maya Lin" },
    );
    expect(email.subject).toBe("Maya settled ₹2,400.00 with you");
    expect(email.html).toContain("Alex Chen → Maya Lin");
  });
});

const log = { info: vi.fn(), error: vi.fn() };
const user = { email: "maya@example.com" };
const url = "https://api.example.com/api/auth/verify-email?token=t&callbackURL=x";

describe("verification email", () => {
  it("emails the confirmation link to the new user", async () => {
    const sent: EmailMessage[] = [];
    await createVerificationSender(async (message) => void sent.push(message), log)({ user, url });
    expect(sent).toHaveLength(1);
    expect(sent[0]!.to).toBe("maya@example.com");
    expect(sent[0]!.html).toContain(`href="${url.replaceAll("&", "&amp;")}"`);
  });

  it("never fails sign-up when the email cannot be sent", async () => {
    const send = createVerificationSender(async () => {
      throw new Error("Resend 500");
    }, log);
    await expect(send({ user, url })).resolves.toBeUndefined();
    expect(log.error).toHaveBeenCalled();
  });
});

describe("parseSender", () => {
  it("splits a display name from the address, and accepts a bare address", () => {
    expect(parseSender("Srinath Reddy <a@b.co>")).toEqual({
      name: "Srinath Reddy",
      email: "a@b.co",
    });
    expect(parseSender("<a@b.co>")).toEqual({ email: "a@b.co" });
    expect(parseSender(" a@b.co ")).toEqual({ email: "a@b.co" });
  });
});

describe("renderEmail", () => {
  it("greets by first name, shows the group card, and escapes user-supplied text", async () => {
    const html = await renderEmail({
      preview: "p",
      name: "Alex Kim",
      actor: "<script>x</script>",
      message: "added you to a shared group.",
      group: "Goa Trip",
      action: "View group",
      url: "https://app.example.com/groups/1",
      footer: "f",
    });
    expect(html).toContain("Hi Alex,");
    expect(html).toContain("Goa Trip");
    expect(html).toContain(">GT<");
    expect(html).not.toContain("<script>x");
    expect(html).toContain("&lt;script&gt;x");
  });
});
