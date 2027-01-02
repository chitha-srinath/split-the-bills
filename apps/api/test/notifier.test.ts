import { describe, expect, it, vi } from "vitest";
import { renderEmail } from "../src/emails/splinzu-email.js";
import {
  createNotifier,
  createVerificationSender,
  EMAIL_DAILY_LIMIT,
  EMAIL_TOTAL_LIMIT,
  parseSender,
  type EmailMessage,
} from "../src/notifier.js";
import {
  InMemoryEmailQuotaRepository,
  InMemoryNotificationRepository,
  InMemoryProfileRepository,
  InMemoryUserDirectory,
} from "./support/in-memory.js";

describe("notify many recipients", () => {
  it("stores one per recipient, emails only confirmed addresses that allow it, and isolates a failed send", async () => {
    const notificationRepository = new InMemoryNotificationRepository();
    const profileRepository = new InMemoryProfileRepository();
    await profileRepository.updateProfile("quiet", {
      emailNotifications: false,
    });
    const userDirectory = new InMemoryUserDirectory();
    for (const id of ["quiet", "broken", "ok", "unconfirmed"])
      userDirectory.add({
        userId: id,
        name: id,
        handle: null,
        email: `${id}@example.com`,
        emailVerified: id !== "unconfirmed",
      });
    const sent: string[] = [];
    const errors = vi.fn();
    const notifier = createNotifier({
      notificationRepository,
      profileRepository,
      userDirectory,
      emailQuota: new InMemoryEmailQuotaRepository(),
      sendEmail: async ({ to }) => {
        if (to.startsWith("broken")) throw new Error("Resend 500");
        sent.push(to);
      },
      appUrl: "http://app.test",
      log: { info: () => {}, error: errors },
    });

    await notifier.notify("ana", ["quiet", "broken", "ok", "unconfirmed"], "added_to_group", {
      fromName: "Ana",
      groupName: "Trip",
      groupId: "s-1",
    });
    await notifier.flush();

    expect(notificationRepository.items.map((n) => n.userId).sort()).toEqual([
      "broken",
      "ok",
      "quiet",
      "unconfirmed",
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
      emailVerified: true,
    });
    let open!: () => void;
    const gate = new Promise<void>((resolve) => (open = resolve));
    const sent: string[] = [];
    const notifier = createNotifier({
      notificationRepository,
      profileRepository: new InMemoryProfileRepository(),
      userDirectory,
      emailQuota: new InMemoryEmailQuotaRepository(),
      sendEmail: async ({ to }) => {
        await gate;
        sent.push(to);
      },
      appUrl: "http://app.test",
      log: { info: () => {}, error: () => {} },
    });

    await notifier.notify("ana", ["ok"], "friend_accepted", { fromName: "Ana" });
    await notifier.invite("ana", "new@example.com", "Ana", "token");
    expect(notificationRepository.items).toHaveLength(1);
    expect(sent).toEqual([]);

    open();
    await notifier.flush();
    expect(sent.sort()).toEqual(["new@example.com", "ok@example.com"]);
  });

  it("keeps a link typed as a name out of every email, but leaves initials alone", async () => {
    const userDirectory = new InMemoryUserDirectory();
    userDirectory.add({
      userId: "ok",
      name: "ok",
      handle: null,
      email: "ok@example.com",
      emailVerified: true,
    });
    const sent: EmailMessage[] = [];
    const notifier = createNotifier({
      notificationRepository: new InMemoryNotificationRepository(),
      profileRepository: new InMemoryProfileRepository(),
      userDirectory,
      emailQuota: new InMemoryEmailQuotaRepository(),
      sendEmail: async (message) => void sent.push(message),
      appUrl: "http://app.test",
      log: { info: () => {}, error: () => {} },
    });
    for (const fromName of ["Refund at evil.com", "https://1", "J.R. Smith"]) {
      await notifier.invite("ana", "new@example.com", fromName, "token");
      await notifier.notify("ana", ["ok"], "friend_request", { fromName });
    }
    await notifier.flush();
    const text = sent.map(({ subject, html }) => subject + html);
    expect(text).toHaveLength(6);
    expect(text.filter((t) => /evil\.com|https:\/\/1/.test(t))).toEqual([]);
    expect(text.filter((t) => t.includes("A friend"))).toHaveLength(4);
    expect(text.filter((t) => t.includes("J.R. Smith"))).toHaveLength(2);
  });

  it("caps the emails each sender causes in a day, of every kind, but not the in-app ones", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      const notificationRepository = new InMemoryNotificationRepository();
      const userDirectory = new InMemoryUserDirectory();
      userDirectory.add({
        userId: "ok",
        name: "ok",
        handle: null,
        email: "ok@example.com",
        emailVerified: true,
      });
      const sent: string[] = [];
      const emailQuota = new InMemoryEmailQuotaRepository();
      const notifier = createNotifier({
        notificationRepository,
        profileRepository: new InMemoryProfileRepository(),
        userDirectory,
        emailQuota,
        sendEmail: async ({ to }) => void sent.push(to),
        appUrl: "http://app.test",
        log: { info: () => {}, error: () => {} },
      });
      const remove = (sender: string) =>
        notifier.notify(sender, ["ok"], "removed_from_group", { fromName: "A", groupName: "Trip" });

      await notifier.invite("ana", "new@example.com", "Ana", "token");
      expect(await notifier.canEmail("ana")).toBe(true);
      for (let i = 0; i < EMAIL_DAILY_LIMIT + 1; i++) await remove("ana");
      await notifier.flush();
      expect(sent).toHaveLength(EMAIL_DAILY_LIMIT);
      expect(await notifier.canEmail("ana")).toBe(false);
      expect(notificationRepository.items).toHaveLength(EMAIL_DAILY_LIMIT + 1);

      await remove("bo"); // someone else's day is their own
      vi.advanceTimersByTime(24 * 60 * 60 * 1000);
      await remove("ana");
      await notifier.flush();
      expect(sent).toHaveLength(EMAIL_DAILY_LIMIT + 2);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("the day's emails for everyone", () => {
  it("run out for invites and notifications together, whoever sends them", async () => {
    const userDirectory = new InMemoryUserDirectory();
    userDirectory.add({
      userId: "ok",
      name: "ok",
      handle: null,
      email: "ok@example.com",
      emailVerified: true,
    });
    const sent: string[] = [];
    const emailQuota = new InMemoryEmailQuotaRepository();
    await emailQuota.add("everyone", EMAIL_TOTAL_LIMIT - 1);
    const notifier = createNotifier({
      notificationRepository: new InMemoryNotificationRepository(),
      profileRepository: new InMemoryProfileRepository(),
      userDirectory,
      emailQuota,
      sendEmail: async ({ to }) => void sent.push(to),
      appUrl: "http://app.test",
      log: { info: () => {}, error: () => {} },
    });
    await notifier.invite("ana", "new@example.com", "Ana", "token");
    await notifier.invite("bo", "other@example.com", "Bo", "token");
    await notifier.notify("cy", ["ok"], "friend_request", { fromName: "Cy" });
    await notifier.flush();
    expect(sent).toEqual(["new@example.com"]);
    expect(await notifier.canEmail("dee")).toBe(false);
  });
});

describe("notify each with their own details", () => {
  it("reads and writes once for everyone, and sends only what's left of the day", async () => {
    const notificationRepository = new InMemoryNotificationRepository();
    const profileRepository = new InMemoryProfileRepository();
    const userDirectory = new InMemoryUserDirectory();
    const ids = ["a", "b", "c", "quiet"];
    for (const id of ids)
      userDirectory.add({
        userId: id,
        name: id,
        handle: null,
        email: `${id}@example.com`,
        emailVerified: true,
      });
    const emailQuota = new InMemoryEmailQuotaRepository();
    await emailQuota.add("ana", EMAIL_DAILY_LIMIT - 2);
    const queries = [
      vi.spyOn(notificationRepository, "create"),
      vi.spyOn(profileRepository, "emailOptOuts"),
      vi.spyOn(userDirectory, "describe"),
    ];
    const counted = vi.spyOn(emailQuota, "add");
    const sent: EmailMessage[] = [];
    const notifier = createNotifier({
      notificationRepository,
      profileRepository,
      userDirectory,
      emailQuota,
      sendEmail: async (message) => void sent.push(message),
      appUrl: "http://app.test",
      log: { info: () => {}, error: () => {} },
    });

    await notifier.notifyEach(
      "ana",
      "bill_added",
      ids.map((userId) => ({
        userId,
        data: { fromName: "Ana", billTitle: `Bill for ${userId}` },
        details: { inAppOnly: userId === "quiet" },
      })),
    );
    await notifier.flush();

    for (const query of queries) expect(query).toHaveBeenCalledTimes(1);
    expect(counted).toHaveBeenCalledTimes(2); // the sender's day and everyone's
    expect(notificationRepository.items.map((n) => [n.userId, n.data.billTitle]).sort()).toEqual(
      ids.map((id) => [id, `Bill for ${id}`]),
    );
    expect(sent.map((email) => email.to).sort()).toEqual(["a@example.com", "b@example.com"]);
    for (const { to, html } of sent) expect(html).toContain(`Bill for ${to[0]}`);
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
      emailVerified: true,
    });
    const sent: EmailMessage[] = [];
    const notifier = createNotifier({
      notificationRepository: new InMemoryNotificationRepository(),
      profileRepository: new InMemoryProfileRepository(),
      userDirectory,
      emailQuota: new InMemoryEmailQuotaRepository(),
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
      "ana",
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

  it("leaves nothing a mail app would turn into a link in typed names and titles", async () => {
    const evil = (name: string) => `${name} https://evil.com`;
    const data = {
      fromName: "Ananya Rao",
      groupId: "s-1",
      groupName: evil("Group"),
      billTitle: evil("Bill"),
      paidShareOf: evil("Ravi"),
      amount: 10,
    };
    const details = {
      totalAmount: 20,
      paidBy: "evil.com",
      participant: evil("Zoya"),
      members: [evil("Priya")],
    };
    for (const type of [
      "added_to_group",
      "removed_from_group",
      "bill_added",
      "bill_updated",
      "bill_settled",
    ] as const) {
      const email = await emailOf("ana", ["alex"], type, data, details);
      expect(email.subject + email.html).not.toMatch(/evil\.com/);
      expect(email.subject + email.html).toContain("evil. com");
    }
  });

  it("added to group: owner, member count and member initials", async () => {
    const email = await emailOf(
      "ana",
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
      "ana",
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
      "ana",
      ["alex"],
      "bill_settled",
      { fromName: "Maya Lin", ...bill, amount: 2400 },
      { participant: "Alex Chen", paidBy: "Maya Lin" },
    );
    expect(email.subject).toBe("Maya settled ₹2,400.00 with you");
    expect(email.html).toContain("Alex Chen → Maya Lin");
  });

  it("settled: tells the payer whose share came back", async () => {
    const email = await emailOf(
      "ana",
      ["alex"],
      "bill_settled",
      { fromName: "Maya Lin", ...bill, amount: 2400, paidShareOf: "Zoya" },
      { participant: "Zoya", paidBy: "Alex Chen" },
    );
    expect(email.html).toContain("You were paid back");
    expect(email.html).toContain("Zoya → Alex Chen");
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
