import {
  APP_NAME,
  formatCurrency,
  type NotificationData,
  type NotificationType,
} from "@bill-splitter/core";
import { renderEmail, type TabbyEmailProps } from "./emails/tabby-email.js";
import type { NotificationRepository } from "./repositories/notification-repository.js";
import type { ProfileRepository } from "./repositories/profile-repository.js";
import type { UserDirectory } from "./repositories/user-directory.js";

export interface EmailMessage {
  to: string;
  subject: string;
  html: string;
}
export type SendEmail = (message: EmailMessage) => Promise<void>;

interface Log {
  info(message: string): void;
  error(error: unknown, message: string): void;
}

/** "Name <a@b.c>" or "a@b.c" → Brevo's sender object. */
export function parseSender(from: string): { name?: string; email: string } {
  const match = /^\s*(.*?)\s*<([^>]+)>\s*$/.exec(from);
  if (!match) return { email: from.trim() };
  return match[1] ? { name: match[1], email: match[2]! } : { email: match[2]! };
}

/** Sends through Brevo's transactional email API; without an API key it only logs, so dev and tests need none. */
export function createBrevoMailer(
  apiKey: string | undefined,
  from: string | undefined,
  log: Log,
): SendEmail {
  // config requires `from` whenever `apiKey` is set; without a key no email is sent.
  const sender = parseSender(from ?? "");
  return async ({ to, subject, html }) => {
    if (!apiKey) {
      log.info(`email (not sent, BREVO_API_KEY unset) to=${to} subject=${subject}`);
      return;
    }
    const response = await fetch("https://api.brevo.com/v3/smtp/email", {
      method: "POST",
      headers: {
        "api-key": apiKey,
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body: JSON.stringify({ sender, to: [{ email: to }], subject, htmlContent: html }),
      signal: AbortSignal.timeout(10_000),
    });
    if (!response.ok) throw new Error(`Brevo ${response.status}: ${await response.text()}`);
  };
}

type NotificationEmail = Omit<TabbyEmailProps, "preview" | "name" | "footer"> & { subject: string };

/** The email for a notification type, from the Stitch "Email: …" designs. */
function emailFor(
  type: NotificationType,
  data: NotificationData,
  appUrl: string,
): NotificationEmail {
  const actor = data.fromName;
  const groupUrl = `${appUrl}/groups/${encodeURIComponent(data.groupId ?? "")}`;
  const share = data.amount === undefined ? undefined : formatCurrency(data.amount, data.currency);
  switch (type) {
    case "friend_request":
      return {
        subject: `${data.fromName} sent you a friend request`,
        actor,
        message: `wants to be friends on ${APP_NAME}.`,
        action: "View request",
        url: `${appUrl}/friends`,
      };
    case "friend_accepted":
      return {
        subject: `${data.fromName} accepted your friend request`,
        actor,
        message: `is now your friend on ${APP_NAME}. You can add them to groups.`,
        action: "View friends",
        url: `${appUrl}/friends`,
      };
    case "added_to_group":
      return {
        subject: `${data.fromName} added you to ${data.groupName}`,
        actor,
        message: "added you to a shared group so you can view bills and track balances.",
        group: data.groupName,
        action: "View group",
        url: groupUrl,
      };
    case "bill_added":
      return {
        subject: `New bill: ${data.billTitle}${share ? ` (${share} your share)` : ""}`,
        actor,
        message: `added a new bill${share ? " under your name" : ""} in ${data.groupName}.`,
        card: {
          title: data.billTitle ?? "New bill",
          subtitle: `Paid by ${data.fromName}`,
          amount: share,
          tone: "negative",
        },
        action: "View bill in group",
        url: groupUrl,
      };
    case "bill_updated": {
      const was =
        data.previousAmount === undefined
          ? undefined
          : formatCurrency(data.previousAmount, data.currency);
      const photos = data.photoCount
        ? ` · ${data.photoCount} receipt ${data.photoCount === 1 ? "photo" : "photos"} attached`
        : "";
      return {
        subject: `Bill updated: ${data.billTitle} in ${data.groupName}`,
        heading: "Bill updated",
        actor,
        message: `updated ${data.billTitle} in ${data.groupName}.`,
        card: {
          title: data.billTitle ?? "Bill",
          subtitle: `${data.groupName}${photos}`,
          badge: "Updated",
          amount: share,
          // Only show the old share when it changed.
          was: was !== share ? was : undefined,
          tone: "negative",
        },
        action: "Review bill",
        url: groupUrl,
      };
    }
    case "bill_settled":
      return {
        subject: `${data.fromName} settled ${share ?? data.billTitle} with you`,
        heading: "You're all settled up",
        actor,
        message: `recorded a payment to clear your share of ${data.billTitle} in ${data.groupName}.`,
        card: {
          title: data.billTitle ?? "Bill",
          subtitle: `${data.groupName} · Settled`,
          mark: "✓",
          amount: share,
          tone: "positive",
        },
        action: "View group balance",
        url: groupUrl,
      };
    case "payment_reminder":
      return {
        subject: `Reminder: ${share ?? "your share"} owed to ${data.fromName} in ${data.groupName}`,
        actor,
        message: `sent a friendly reminder to settle your share of ${data.billTitle} in ${data.groupName}.`,
        card: {
          title: data.billTitle ?? "Bill",
          subtitle: `You owe ${data.fromName}`,
          amount: share,
          tone: "negative",
        },
        action: "Settle up now",
        url: groupUrl,
      };
  }
}

/** better-auth's sendVerificationEmail hook. Never throws: a failed send must not fail sign-up. */
export function createVerificationSender(sendEmail: SendEmail, log: Log) {
  return async ({ user, url }: { user: { email: string }; url: string }) => {
    try {
      await sendEmail({
        to: user.email,
        subject: `Confirm your email for ${APP_NAME}`,
        html: await renderEmail({
          preview: `Confirm your email for ${APP_NAME}`,
          message: `Confirm this address so you can invite friends to ${APP_NAME} by email.`,
          action: "Confirm email",
          url,
          footer: "If you didn't sign up, you can ignore this email.",
        }),
      });
    } catch (error) {
      log.error(error, "verification email failed");
    }
  };
}

export interface Notifier {
  /**
   * Stores the notification for every recipient, then emails those who allow it in the
   * background, so a slow email service never holds up the request. Never throws.
   */
  notify(userIds: string[], type: NotificationType, data: NotificationData): Promise<void>;
  /** Emails an invite link to someone without an account, in the background. Never throws. */
  invite(email: string, fromName: string, token: string): Promise<void>;
  /** Waits for emails still being sent, so shutdown doesn't drop them. */
  flush(): Promise<void>;
}

export function createNotifier(deps: {
  notificationRepository: NotificationRepository;
  profileRepository: ProfileRepository;
  userDirectory: UserDirectory;
  sendEmail: SendEmail;
  appUrl: string;
  log: Log;
}): Notifier {
  const { notificationRepository, profileRepository, userDirectory, sendEmail, appUrl, log } = deps;
  // shortcut: emails are sent in-process with no retry; move to an outbox + worker when volume or reliability matters.
  const pending = new Set<Promise<void>>();
  /** Runs `send` after the response; it must log its own errors. */
  const inBackground = (send: () => Promise<void>) => {
    const work = send().finally(() => pending.delete(work));
    pending.add(work);
  };
  return {
    async notify(userIds, type, data) {
      if (userIds.length === 0) return;
      try {
        // A fixed number of queries however many recipients: one write, then two batched reads.
        await notificationRepository.create(userIds, type, data);
        const email = emailFor(type, data, appUrl);
        const [optOuts, people] = await Promise.all([
          profileRepository.emailOptOuts(userIds),
          userDirectory.describe(userIds),
        ]);
        inBackground(async () => {
          await Promise.all(
            userIds.map(async (userId) => {
              const person = people.get(userId);
              const to = optOuts.has(userId) ? null : person?.email;
              if (!to) return;
              // Each send fails alone, so one bad address never blocks the others.
              await renderEmail({
                ...email,
                preview: email.subject,
                name: person?.name,
                footer: "You get this because email notifications are on.",
                footerLink: { label: "Turn off email notifications", url: `${appUrl}/profile` },
              })
                .then((html) => sendEmail({ to, subject: email.subject, html }))
                .catch((error: unknown) =>
                  log.error(error, `notify ${type} email to ${userId} failed`),
                );
            }),
          );
        });
      } catch (error) {
        log.error(error, `notify ${type} to ${userIds.join(",")} failed`);
      }
    },
    async invite(email, fromName, token) {
      inBackground(async () => {
        try {
          await sendEmail({
            to: email,
            subject: `${fromName} invited you to ${APP_NAME}`,
            html: await renderEmail({
              preview: `${fromName} invited you to ${APP_NAME}`,
              actor: fromName,
              message: `invited you to split bills together on ${APP_NAME}.`,
              action: "Join and connect",
              url: `${appUrl}/friends?invite=${encodeURIComponent(token)}`,
              footer: "If you weren't expecting this, you can ignore it.",
            }),
          });
        } catch (error) {
          log.error(error, "invite email failed");
        }
      });
    },
    async flush() {
      await Promise.all(pending);
    },
  };
}
