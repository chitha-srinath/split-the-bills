import { APP_NAME, describeUserAgent } from "@bill-splitter/core";
import { renderEmail, type TabbyEmailProps } from "./emails/tabby-email.js";
import type { SendEmail } from "./notifier.js";

interface Log {
  info(message: string): void;
  error(error: unknown, message: string): void;
}

interface Person {
  email: string;
  name?: string | null;
}

/** Minutes a sign-in code stays valid; the email states it, so the OTP plugin is set from it. */
export const SIGN_IN_CODE_MINUTES = 10;
export const RESET_LINK_MINUTES = 60;

// shortcut: always UTC, since the server can't know the reader's time zone; send it from the client if users ask.
const when = (date: Date) =>
  `${date.toLocaleString("en-US", { dateStyle: "medium", timeStyle: "short", timeZone: "UTC" })} UTC`;

/** Emails for the Stitch "Email: …" security designs. Every sender logs failures and never throws. */
export function createAuthEmails(sendEmail: SendEmail, log: Log, appUrl: string) {
  const security = { footer: `Sent by ${APP_NAME} Security` };
  async function send(to: string, subject: string, props: Omit<TabbyEmailProps, "preview">) {
    try {
      await sendEmail({
        to,
        subject,
        html: await renderEmail({ preview: subject, ...props }),
      });
    } catch (error) {
      log.error(error, `"${subject}" email failed`);
    }
  }

  return {
    sendResetPassword: ({ user, url }: { user: Person; url: string }) =>
      send(user.email, `Reset your ${APP_NAME} password`, {
        ...security,
        name: user.name,
        message: `We received a request to reset the password for your ${APP_NAME} account. Use the button below to choose a new password.`,
        card: {
          title: "Password reset link",
          subtitle: `Valid for ${RESET_LINK_MINUTES} minutes · Single-use link`,
          mark: "↺",
        },
        action: "Reset password",
        url,
        note: "Didn't ask to reset your password? No changes were made to your account—you can ignore this email.",
        footerLink: {
          label: "Request another link",
          url: `${appUrl}/forgot-password`,
        },
      }),

    passwordUpdated: ({ user }: { user: Person }, userAgent?: string | null) =>
      send(user.email, `Your ${APP_NAME} password was updated`, {
        ...security,
        heading: "Password updated",
        message: `Your ${APP_NAME} password was changed just now. All other active sessions have been signed out for your protection.`,
        card: {
          title: describeUserAgent(userAgent),
          subtitle: when(new Date()),
          mark: "✓",
        },
        action: "Sign in",
        url: `${appUrl}/auth`,
        secondaryLink: {
          label: "Review active sessions",
          url: `${appUrl}/profile#sessions`,
        },
        footerLink: {
          label: "Didn't do this? Reset now",
          url: `${appUrl}/forgot-password`,
        },
      }),

    signInCode: (email: string, otp: string) =>
      // The code stays out of the subject: subjects reach logs, provider dashboards and lock screens.
      send(email, `Your ${APP_NAME} sign-in code`, {
        ...security,
        heading: `Sign in to ${APP_NAME}`,
        message: `Enter this one-time verification code to finish signing in as ${email}.`,
        code: {
          value: `${otp.slice(0, 3)} ${otp.slice(3)}`,
          caption: `Expires in ${SIGN_IN_CODE_MINUTES} minutes`,
        },
        note: "If you didn't request this code, you can safely ignore this email. Never share your sign-in code with anyone.",
        footerLink: {
          label: "Open sign-in screen",
          url: `${appUrl}/sign-in-code`,
        },
      }),

    newSignIn: (user: Person, userAgent: string | null | undefined, at: Date) => {
      const device = describeUserAgent(userAgent);
      return send(user.email, `New sign-in on ${device}`, {
        ...security,
        heading: "New sign-in detected",
        message: `Your ${APP_NAME} account was signed in from a new browser session. If this was you, no action is needed.`,
        card: { title: device, subtitle: when(at), mark: "⌂" },
        action: "Review active sessions",
        url: `${appUrl}/profile#sessions`,
        footerLink: {
          label: "Not you? Secure account",
          url: `${appUrl}/forgot-password`,
        },
      });
    },
  };
}

export type AuthEmails = ReturnType<typeof createAuthEmails>;

/**
 * Whether a new session deserves a "new sign-in" email: not the first session right after
 * sign-up, and not a browser this user already has a session in.
 */
export function isNewDevice(
  session: { id: string; userAgent?: string | null },
  others: { id: string; userAgent?: string | null }[],
  userCreatedAt: Date,
  now = new Date(),
) {
  const rest = others.filter((other) => other.id !== session.id);
  const justSignedUp = rest.length === 0 && now.getTime() - userCreatedAt.getTime() < 5 * 60_000;
  return !justSignedUp && !rest.some((other) => other.userAgent === session.userAgent);
}
