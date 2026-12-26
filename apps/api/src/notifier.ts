import {
  APP_NAME,
  formatCurrency,
  type NotificationData,
  type NotificationType,
  type SplitMode,
} from "@bill-splitter/core";
import { renderEmail, type SplinzuEmailProps } from "./emails/splinzu-email.js";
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

type NotificationEmail = Omit<SplinzuEmailProps, "preview" | "name" | "footer"> & {
  subject: string;
};

/** How to send it, and email-only details the stored notification doesn't keep. */
export interface EmailDetails {
  totalAmount?: number;
  paidBy?: string;
  splitMode?: SplitMode;
  /** The recipient's name on the bill. */
  participant?: string;
  /** The group's member names. */
  members?: string[];
  /** bill_updated: receipt photos on the bill before the edit. */
  previousPhotoCount?: number;
  /** Store the notification without emailing it. */
  inAppOnly?: boolean;
  /** Takes the place of the recipient's earlier in-app notification with the same key. */
  key?: string;
}

const firstName = (name: string) => name.trim().split(/\s+/)[0] ?? name;
const splitLabels: Record<SplitMode, string> = {
  equal: "Split equally",
  exact: "Split by exact amounts",
  percentage: "Split by percentage",
};

/** The email for a notification type, from the Stitch "Email: …" designs. */
function emailFor(
  type: SentNotificationType,
  data: NotificationData,
  appUrl: string,
  details: EmailDetails = {},
): NotificationEmail {
  const actor = data.fromName;
  const first = firstName(data.fromName);
  const groupUrl = `${appUrl}/groups/${encodeURIComponent(data.groupId ?? "")}`;
  const money = (value: number | undefined) =>
    value === undefined ? undefined : formatCurrency(value, data.currency);
  const share = money(data.amount);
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
    case "added_to_group": {
      const members = details.members ?? [];
      return {
        subject: `${first} added you to ${data.groupName}`,
        actor,
        message: "added you to a shared group so you can add bills and track balances.",
        card: {
          title: data.groupName ?? "Group",
          subtitle: [
            `Owned by ${first}`,
            members.length && `${members.length} ${members.length === 1 ? "member" : "members"}`,
          ]
            .filter(Boolean)
            .join(" · "),
          people: members.slice(0, 3),
        },
        action: "View group",
        url: groupUrl,
      };
    }
    case "removed_from_group":
      return {
        subject: `${first} removed you from ${data.groupName}`,
        actor,
        message: `removed you from ${data.groupName}. You can no longer see its bills.`,
        action: "View your groups",
        url: `${appUrl}/groups`,
      };
    case "bill_added": {
      const { totalAmount, splitMode } = details;
      const percent =
        data.amount !== undefined && totalAmount
          ? ` (${Math.round((data.amount / totalAmount) * 100)}%)`
          : "";
      return {
        subject: `New bill: ${data.billTitle}${share ? ` (${share} your share)` : ""}`,
        actor,
        message: `added a new bill${share ? " under your name" : ""} in ${data.groupName}.`,
        card: {
          title: data.billTitle ?? "New bill",
          subtitle: [
            `Paid by ${firstName(details.paidBy ?? data.fromName)}`,
            splitMode && `${splitLabels[splitMode]}${percent}`,
          ]
            .filter(Boolean)
            .join(" · "),
          amount: money(totalAmount),
          amountLabel: "Total bill",
          row: share ? { label: "Your share", amount: share } : undefined,
        },
        action: "View bill in group",
        url: groupUrl,
      };
    }
    case "bill_updated": {
      const was = money(data.previousAmount);
      // Only show the old share when it changed.
      const splitChanged = was !== undefined && was !== share;
      const photos = data.photoCount ?? 0;
      const added = photos - (details.previousPhotoCount ?? photos);
      const changes = [
        splitChanged && "updated the split",
        added > 0 && `attached ${added === 1 ? "a receipt photo" : `${added} receipt photos`}`,
      ].filter(Boolean);
      const photoNote = photos
        ? ` · ${photos} receipt ${photos === 1 ? "photo" : "photos"} attached`
        : "";
      return {
        subject: `Bill updated: ${data.billTitle} in ${data.groupName}`,
        heading: "Bill updated",
        actor,
        message: changes.length
          ? `${changes.join(" and ")} for ${data.billTitle}.`
          : `updated ${data.billTitle} in ${data.groupName}.`,
        card: {
          title: data.billTitle ?? "Bill",
          subtitle: `${data.groupName}${photoNote}`,
          badge: "Updated",
          row: share
            ? {
                label: splitChanged ? "Updated share" : "Your share",
                amount: share,
                was: splitChanged ? was : undefined,
              }
            : undefined,
        },
        action: "Review bill",
        url: groupUrl,
      };
    }
    case "bill_settled":
      return {
        subject: `${first} settled ${share ?? data.billTitle} with you`,
        heading: data.paidShareOf ? "You were paid back" : "You're all settled up",
        actor,
        // Names the bill: settling one share doesn't clear the whole group balance.
        message: data.paidShareOf
          ? `marked ${data.paidShareOf}'s share of ${data.billTitle} in ${data.groupName} as paid to you.`
          : `recorded a payment to clear your share of ${data.billTitle} in ${data.groupName}.`,
        card: {
          // Who paid whom: the share's owner paid the bill's payer.
          title:
            details.participant && details.paidBy
              ? `${details.participant} → ${details.paidBy}`
              : (data.billTitle ?? "Bill"),
          subtitle: `${data.groupName} · Settled`,
          mark: "✓",
          amount: share,
          tone: "positive",
        },
        action: "View group balance",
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

/** Payment reminders are no longer sent; the type stays for ones already in people's lists. */
export type SentNotificationType = Exclude<NotificationType, "payment_reminder">;

/**
 * Emails one user can cause in a day. All emails share one sending quota with sign-up and
 * password resets; past this, friends still get the in-app notification.
 */
export const EMAIL_DAILY_LIMIT = 50;
const DAY_MS = 24 * 60 * 60 * 1000;

export interface Notifier {
  /**
   * Stores the notification for every recipient, then emails those with a confirmed address who
   * allow it, up to the sender's daily limit. Emails go out in the background, so a slow email
   * service never holds up the request. Never throws.
   */
  notify(
    senderId: string,
    userIds: string[],
    type: SentNotificationType,
    data: NotificationData,
    details?: EmailDetails,
  ): Promise<void>;
  /** False once the sender's emails for the day are spent. */
  canEmail(senderId: string): boolean;
  /**
   * Emails an invite link to someone without an account, in the background. Never throws.
   * Check `canEmail` first: an invite has no in-app copy to fall back on.
   */
  invite(senderId: string, email: string, fromName: string, token: string): Promise<void>;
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
  // shortcut: per-process memory, so the count resets on restart and is per instance; move to
  // the database when the API runs on several instances.
  const emailDays = new Map<string, { sent: number; resetAt: number }>();
  const sentToday = (senderId: string) => {
    const now = Date.now();
    for (const [k, { resetAt }] of emailDays) if (resetAt <= now) emailDays.delete(k);
    return emailDays.get(senderId) ?? { sent: 0, resetAt: now + DAY_MS };
  };
  const canEmail = (senderId: string) => sentToday(senderId).sent < EMAIL_DAILY_LIMIT;
  const countEmail = (senderId: string) => {
    const day = sentToday(senderId);
    emailDays.set(senderId, { ...day, sent: day.sent + 1 });
  };
  return {
    canEmail,
    async notify(senderId, userIds, type, data, details) {
      if (userIds.length === 0) return;
      try {
        // A fixed number of queries however many recipients: one write, then two batched reads.
        await notificationRepository.create(userIds, type, data, details?.key);
        if (details?.inAppOnly) return;
        const email = emailFor(type, data, appUrl, details);
        const [optOuts, people] = await Promise.all([
          profileRepository.emailOptOuts(userIds),
          userDirectory.describe(userIds),
        ]);
        inBackground(async () => {
          await Promise.all(
            userIds.map(async (userId) => {
              const person = people.get(userId);
              const to = person?.emailVerified && !optOuts.has(userId) ? person.email : null;
              if (!to || !canEmail(senderId)) return;
              countEmail(senderId);
              // Each send fails alone, so one bad address never blocks the others.
              await renderEmail({
                ...email,
                preview: email.subject,
                name: person?.name,
                footer: `Sent by ${APP_NAME}`,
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
    async invite(senderId, email, fromName, token) {
      countEmail(senderId);
      const subject = `${firstName(fromName)} invited you to ${APP_NAME}`;
      inBackground(async () => {
        try {
          await sendEmail({
            to: email,
            subject,
            html: await renderEmail({
              preview: subject,
              actor: fromName,
              message: `invited you to join ${APP_NAME} to split bills together.`,
              action: "Join and connect",
              url: `${appUrl}/friends?invite=${encodeURIComponent(token)}`,
              note: "If you weren't expecting this, you can ignore this email.",
              footer: `Sent by ${APP_NAME}`,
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
