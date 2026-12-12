import { APP_NAME, type NotificationData, type NotificationType } from "@bill-splitter/core";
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
export function createBrevoMailer(apiKey: string | undefined, from: string, log: Log): SendEmail {
  const sender = parseSender(from);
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

const escape = (text: string) => text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

function emailHtml(line: string, action: string, url: string, footer: string) {
  return `<div style="font-family:system-ui,sans-serif;max-width:560px;margin:auto;padding:24px;color:#1c1b19">
<p style="font-size:20px;font-weight:700;color:#C2410C">${APP_NAME}</p>
<p style="font-size:16px;line-height:1.5">${line}</p>
<p><a href="${url}" style="display:inline-block;background:#C2410C;color:#fff;padding:12px 24px;border-radius:999px;text-decoration:none;font-weight:600">${action}</a></p>
<p style="font-size:12px;color:#6b6b6b">${footer}</p></div>`;
}

/** The email for a notification type; bill_added stays in-app only so busy groups don't flood inboxes. */
function emailFor(type: NotificationType, data: NotificationData, appUrl: string) {
  const from = escape(data.fromName);
  const group = escape(data.groupName ?? "");
  switch (type) {
    case "friend_request":
      return {
        subject: `${data.fromName} sent you a friend request`,
        line: `<b>${from}</b> wants to be friends on ${APP_NAME}.`,
        action: "View request",
        url: `${appUrl}/friends`,
      };
    case "friend_accepted":
      return {
        subject: `${data.fromName} accepted your friend request`,
        line: `<b>${from}</b> is now your friend on ${APP_NAME}. You can add them to groups.`,
        action: "View friends",
        url: `${appUrl}/friends`,
      };
    case "added_to_group":
      return {
        subject: `${data.fromName} added you to ${data.groupName}`,
        line: `<b>${from}</b> added you to the group <b>${group}</b>. You can now see its bills and balances.`,
        action: "View group",
        url: `${appUrl}/groups/${encodeURIComponent(data.groupId ?? "")}`,
      };
    case "bill_added":
      return null;
  }
}

/** better-auth's sendVerificationEmail hook. Never throws: a failed send must not fail sign-up. */
export function createVerificationSender(sendEmail: SendEmail, log: Log) {
  return async ({ user, url }: { user: { email: string }; url: string }) => {
    try {
      await sendEmail({
        to: user.email,
        subject: `Confirm your email for ${APP_NAME}`,
        html: emailHtml(
          `Confirm this address so you can invite friends to ${APP_NAME} by email.`,
          "Confirm email",
          url,
          "If you didn't sign up, you can ignore this email.",
        ),
      });
    } catch (error) {
      log.error(error, "verification email failed");
    }
  };
}

export interface Notifier {
  /** Stores the notification for every recipient and emails those who allow it. Never throws. */
  notify(userIds: string[], type: NotificationType, data: NotificationData): Promise<void>;
  /** Emails an invite link to someone without an account. Never throws. */
  invite(email: string, fromName: string, token: string): Promise<void>;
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
  // shortcut: emails are sent inline with no retry; move to an outbox + worker when volume or reliability matters.
  return {
    async notify(userIds, type, data) {
      if (userIds.length === 0) return;
      try {
        // A fixed number of queries however many recipients: one write, then two batched reads.
        await notificationRepository.create(userIds, type, data);
        const email = emailFor(type, data, appUrl);
        if (!email) return;
        const [optOuts, people] = await Promise.all([
          profileRepository.emailOptOuts(userIds),
          userDirectory.describe(userIds),
        ]);
        const html = emailHtml(
          email.line,
          email.action,
          email.url,
          `You get this because email notifications are on. Turn them off in ${APP_NAME} → Profile.`,
        );
        await Promise.all(
          userIds.map(async (userId) => {
            const to = optOuts.has(userId) ? null : people.get(userId)?.email;
            if (!to) return;
            // Each send fails alone, so one bad address never blocks the others.
            await sendEmail({ to, subject: email.subject, html }).catch((error: unknown) =>
              log.error(error, `notify ${type} email to ${userId} failed`),
            );
          }),
        );
      } catch (error) {
        log.error(error, `notify ${type} to ${userIds.join(",")} failed`);
      }
    },
    async invite(email, fromName, token) {
      try {
        await sendEmail({
          to: email,
          subject: `${fromName} invited you to ${APP_NAME}`,
          html: emailHtml(
            `<b>${escape(fromName)}</b> invited you to split bills together on ${APP_NAME}.`,
            "Join and connect",
            `${appUrl}/friends?invite=${encodeURIComponent(token)}`,
            "If you weren't expecting this, you can ignore it.",
          ),
        });
      } catch (error) {
        log.error(error, "invite email failed");
      }
    },
  };
}
