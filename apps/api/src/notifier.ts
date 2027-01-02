import {
  APP_NAME,
  formatCurrency,
  type NotificationData,
  type NotificationType,
  type SplitMode,
} from "@bill-splitter/core";
import { renderEmail, type SplinzuEmailProps } from "./emails/splinzu-email.js";
import type { EmailQuotaRepository } from "./repositories/email-quota-repository.js";
import type { NotificationRepository } from "./repositories/notification-repository.js";
import type { ProfileRepository } from "./repositories/profile-repository.js";
import type { DirectoryUser, UserDirectory } from "./repositories/user-directory.js";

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
  /** Already counted with `spendEmail`, so sending it doesn't count again. */
  emailPaid?: boolean;
  /** Takes the place of the recipient's earlier in-app notification with the same key. */
  key?: string;
}

/**
 * Mail apps load photos only from https links, not from the data URLs kept without photo storage.
 * shortcut: S3 links expire after 3 hours, so later opens miss the photo; serve avatars from a lasting URL if S3 is used.
 */
const emailPhoto = (account: DirectoryUser | undefined) =>
  account?.avatar?.startsWith("https://") ? account.avatar : undefined;

/** Anyone can pick any name, and mail apps turn "evil.com" in it into a link in an email from us. */
const emailName = (name: string) => (/:\/\/|[\p{L}\d]\.\p{L}{2,}/u.test(name) ? "A friend" : name);
/** The same for other typed text, which has to stay readable: "evil.com" becomes "evil. com". */
const emailText = (text: string) =>
  text.replaceAll("://", " ").replace(/(?<=[\p{L}\d])\.(?=\p{L}{2,})/gu, ". ");
const maybeEmailText = (text: string | undefined) => text && emailText(text);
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
/**
 * Invites and notifications everyone together can send in a day. The rest of the sending quota is
 * left for sign-in codes and password resets.
 * shortcut: assumes Brevo's free 300 a day; raise it with a bigger plan.
 */
export const EMAIL_TOTAL_LIMIT = 200;
/** Invites or friend requests one user can email to the same person in a day. */
export const INVITES_PER_PERSON = 3;
const EVERYONE = "everyone";

/** One person's notification, when each recipient gets different details. */
export interface PersonalNotification {
  userId: string;
  data: NotificationData;
  details?: EmailDetails;
}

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
  /** Like `notify`, with details per recipient; still a fixed number of queries. */
  notifyEach(
    senderId: string,
    type: SentNotificationType,
    people: PersonalNotification[],
  ): Promise<void>;
  /** False once the day's emails are spent, the sender's own or everyone's. */
  canEmail(senderId: string): Promise<boolean>;
  /** Counts one email now, whether or not it is sent later; false past today's limit. */
  spendEmail(senderId: string): Promise<boolean>;
  /**
   * Counts one more invite from the sender to this email or user id; false past today's limit.
   * Counted apart from the invite itself, so cancelling and inviting again doesn't reset it.
   */
  mayInvite(senderId: string, to: string): Promise<boolean>;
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
  emailQuota: EmailQuotaRepository;
  sendEmail: SendEmail;
  appUrl: string;
  log: Log;
}): Notifier {
  const {
    notificationRepository,
    profileRepository,
    userDirectory,
    emailQuota,
    sendEmail,
    appUrl,
    log,
  } = deps;
  // shortcut: emails are sent in-process with no retry; move to an outbox + worker when volume or reliability matters.
  const pending = new Set<Promise<void>>();
  /** Runs `send` after the response; it must log its own errors. */
  const inBackground = (send: () => Promise<void>) => {
    const work = send().finally(() => pending.delete(work));
    pending.add(work);
  };
  /**
   * Takes up to `wanted` emails from the sender's day and everyone's; returns how many may go.
   * Counted before sending, in one write each, so saves at the same time can't pass a limit.
   */
  const spend = async (senderId: string, wanted: number) => {
    let allowed = wanted;
    for (const [key, limit] of [
      [senderId, EMAIL_DAILY_LIMIT],
      [EVERYONE, EMAIL_TOTAL_LIMIT],
    ] as const) {
      if (allowed === 0) break;
      const before = (await emailQuota.add(key, allowed)) - allowed;
      allowed = Math.min(allowed, Math.max(0, limit - before));
    }
    return allowed;
  };
  const notifyEach: Notifier["notifyEach"] = async (senderId, type, people) => {
    if (people.length === 0) return;
    try {
      await notificationRepository.create(
        people.map(({ userId, data, details }) => ({ userId, data, key: details?.key })),
        type,
      );
      const emailed = people.filter(({ details }) => !details?.inAppOnly);
      if (emailed.length === 0) return;
      const userIds = emailed.map(({ userId }) => userId);
      const [optOuts, accounts] = await Promise.all([
        profileRepository.emailOptOuts(userIds),
        userDirectory.describe([...userIds, senderId]),
      ]);
      const messages = emailed.flatMap(({ userId, data, details }) => {
        const account = accounts.get(userId);
        return account?.emailVerified && account.email && !optOuts.has(userId)
          ? [{ userId, to: account.email, name: account.name, data, details }]
          : [];
      });
      if (messages.length === 0) return;
      const actorPhoto = emailPhoto(accounts.get(senderId));
      const left = messages.every(({ details }) => details?.emailPaid)
        ? messages.length
        : await spend(senderId, messages.length);
      inBackground(async () => {
        await Promise.all(
          messages.slice(0, left).map(async ({ userId, to, name, data, details }) => {
            // Each send fails alone, so one bad address never blocks the others.
            try {
              const safeData = {
                ...data,
                fromName: emailName(data.fromName),
                groupName: maybeEmailText(data.groupName),
                billTitle: maybeEmailText(data.billTitle),
                paidShareOf: maybeEmailText(data.paidShareOf),
              };
              const email = emailFor(type, safeData, appUrl, {
                ...details,
                paidBy: maybeEmailText(details?.paidBy),
                participant: maybeEmailText(details?.participant),
                members: details?.members?.map(emailText),
              });
              const html = await renderEmail({
                ...email,
                actorPhoto,
                preview: email.subject,
                name,
                footer: `Sent by ${APP_NAME}`,
                footerLink: { label: "Turn off email notifications", url: `${appUrl}/profile` },
              });
              await sendEmail({ to, subject: email.subject, html });
            } catch (error) {
              log.error(error, `notify ${type} email to ${userId} failed`);
            }
          }),
        );
      });
    } catch (error) {
      log.error(error, `notify ${type} to ${people.map((p) => p.userId).join(",")} failed`);
    }
  };
  return {
    async canEmail(senderId) {
      const [own, total] = await Promise.all([
        emailQuota.sentToday(senderId),
        emailQuota.sentToday(EVERYONE),
      ]);
      return own < EMAIL_DAILY_LIMIT && total < EMAIL_TOTAL_LIMIT;
    },
    spendEmail: async (senderId) => (await spend(senderId, 1)) === 1,
    mayInvite: async (senderId, to) =>
      (await emailQuota.add(`${senderId}>${to}`, 1)) <= INVITES_PER_PERSON,
    notifyEach,
    notify: (senderId, userIds, type, data, details) =>
      notifyEach(
        senderId,
        type,
        userIds.map((userId) => ({ userId, data, details })),
      ),
    async invite(senderId, email, fromName, token) {
      try {
        if ((await spend(senderId, 1)) === 0) return;
      } catch (error) {
        log.error(error, "invite email failed");
        return;
      }
      const actor = emailName(fromName);
      const subject = `${firstName(actor)} invited you to ${APP_NAME}`;
      inBackground(async () => {
        try {
          // The photo is optional: failing to load it must not lose the invite.
          const sender = await userDirectory.describe([senderId]).catch(() => null);
          await sendEmail({
            to: email,
            subject,
            html: await renderEmail({
              preview: subject,
              actor,
              actorPhoto: emailPhoto(sender?.get(senderId)),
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
