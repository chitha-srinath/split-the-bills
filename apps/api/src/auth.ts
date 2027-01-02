import { mongodbAdapter } from "@better-auth/mongo-adapter";
import { createAuthMiddleware, isAPIError } from "better-auth/api";
import { betterAuth } from "better-auth/minimal";
import { emailOTP } from "better-auth/plugins/email-otp";
import { createHash } from "node:crypto";
import { MongoClient } from "mongodb";
import {
  createAuthEmails,
  isFirstSignIn,
  RESET_LINK_MINUTES,
  SIGN_IN_CODE_MINUTES,
} from "./auth-emails.js";
import { clientOrigins, env } from "./config.js";
import { createBrevoMailer, createVerificationSender } from "./notifier.js";
import { createRateLimitStore, type RateLimitRow } from "./rate-limit-store.js";
import { TRUSTED_PROXIES } from "./trusted-proxies.js";

// Runs before Fastify's logger exists, so it logs to the console.
const log = {
  info: (message: string) => process.stdout.write(`${message}\n`),
  error: (error: unknown, message: string) =>
    process.stderr.write(`${message}: ${error instanceof Error ? error.message : String(error)}\n`),
};

/** Same cap as a name on a bill: a longer one couldn't be saved as a participant. */
const MAX_NAME_LENGTH = 100;
const capName = async (user: { name?: string | null }) =>
  user.name ? { data: { name: user.name.trim().slice(0, MAX_NAME_LENGTH) } } : undefined;
const DAY_SECONDS = 24 * 60 * 60;
/** "New sign-in" emails per person and day: the browser name that triggers them is the visitor's to change. */
const MAX_SIGN_IN_ALERTS = 5;
/** How long a browser stays known after its last sign-in, also when the user signed out there. */
const KNOWN_BROWSER_SECONDS = 90 * DAY_SECONDS;
const knownBrowsers = (userId: string) => `known-browser:${userId}:`;
// shortcut: knows a browser by its User-Agent, which others can share; use a signed device cookie if that is too loose.
const knownBrowser = (userId: string, userAgent?: string | null) =>
  knownBrowsers(userId) +
  createHash("sha256")
    .update(userAgent ?? "")
    .digest("hex");
/** After these, a browser the user no longer trusts must be new again. */
const DISTRUST_PATHS = new Set([
  "/revoke-session",
  "/revoke-sessions",
  "/revoke-other-sessions",
  "/change-password",
]);

export const authClient = new MongoClient(env.MONGODB_URI);
export const rateLimitRows = authClient.db().collection<RateLimitRow>("loginRateLimit");
const rateLimitStore = createRateLimitStore(rateLimitRows);
const sendEmail = createBrevoMailer(env.BREVO_API_KEY, env.EMAIL_FROM, log);
const webOrigin = clientOrigins[0] ?? env.CLIENT_ORIGIN;
const emails = createAuthEmails(sendEmail, log, webOrigin);

const rememberBrowser = (userId: string, userAgent?: string | null) =>
  rateLimitStore.remember(knownBrowser(userId, userAgent), KNOWN_BROWSER_SECONDS);
/** `keep`: a browser that stays known if it was. It is never made known here. */
const forgetBrowsers = (userId: string, keep = "") =>
  rateLimitRows
    .deleteMany({ _id: { $regex: `^${knownBrowsers(userId)}`, $ne: keep } })
    .catch((error: unknown) => log.error(error, "forgetting known browsers failed"));

export const auth = betterAuth({
  database: mongodbAdapter(authClient.db()),
  secret: env.BETTER_AUTH_SECRET,
  baseURL: env.BETTER_AUTH_URL,
  trustedOrigins: clientOrigins,
  // emailOTP below also opens these. Nothing uses them, and a 6-digit code is too easy to guess to
  // change a password with: resets go through the emailed link only.
  disabledPaths: [
    "/email-otp/request-password-reset",
    "/forget-password/email-otp",
    "/email-otp/reset-password",
    "/email-otp/verify-email",
    "/email-otp/check-verification-otp",
  ],
  // For a Google sign-in we can't match to its start (reused or expired), so its own error address is unknown.
  onAPIError: { errorURL: `${webOrigin}/auth` },
  advanced: { ipAddress: { trustedProxies: TRUSTED_PROXIES } },
  // Per visitor address and day. These all send email from the one daily quota, so together they
  // must stay well below it: one visitor must not use up everyone's sign-in codes and resets.
  rateLimit: {
    enabled: env.NODE_ENV === "production",
    customStorage: rateLimitStore,
    customRules: {
      "/sign-up/email": { window: DAY_SECONDS, max: 20 },
      "/request-password-reset": { window: DAY_SECONDS, max: 10 },
      "/send-verification-email": { window: DAY_SECONDS, max: 10 },
      // More room: people behind one shared address sign in with these every day.
      "/email-otp/send-verification-otp": { window: DAY_SECONDS, max: 50 },
    },
  },
  emailAndPassword: {
    enabled: true,
    resetPasswordTokenExpiresIn: RESET_LINK_MINUTES * 60,
    // Not awaited, so response time doesn't reveal whether the email has an account.
    sendResetPassword: async (data) => void emails.sendResetPassword(data),
    revokeSessionsOnPasswordReset: true,
    onPasswordReset: async (data, request) => {
      // better-auth cancels only the link that was used; an older one in the inbox would still work.
      await authClient
        .db()
        .collection("verification")
        .deleteMany({ value: data.user.id, identifier: /^reset-password:/ })
        .catch((error: unknown) => log.error(error, "cancelling old reset links failed"));
      // Whoever knew the old password may be the reason for the reset: their browser is new again.
      await forgetBrowsers(data.user.id);
      void emails.passwordUpdated(data, request?.headers.get("user-agent"));
    },
  },
  // Password sign-ups start unverified; inviting friends by email needs a verified address.
  emailVerification: {
    sendOnSignUp: true,
    sendVerificationEmail: createVerificationSender(sendEmail, log),
    // Whoever opened the link owns the address, unlike whoever signed up with it.
    afterEmailVerification: async (user, request) => {
      await rememberBrowser(user.id, request?.headers.get("user-agent")).catch((error: unknown) =>
        log.error(error, "remembering a browser failed"),
      );
    },
  },
  hooks: {
    after: createAuthMiddleware(async (ctx) => {
      const session = ctx.context.session?.session;
      if (!session || !DISTRUST_PATHS.has(ctx.path) || isAPIError(ctx.context.returned)) return;
      await forgetBrowsers(session.userId, knownBrowser(session.userId, session.userAgent));
    }),
  },
  plugins: [
    emailOTP({
      expiresIn: SIGN_IN_CODE_MINUTES * 60,
      storeOTP: "hashed",
      // Codes sign in existing accounts only; new accounts go through sign-up to pick a handle.
      disableSignUp: true,
      sendVerificationOTP: async ({ email, otp, type }, ctx) => {
        if (type !== "sign-in") return;
        // A code sign-in marks the email verified, so an unverified account could be a stranger's
        // sign-up with this address and their own password: the owner must reset the password
        // instead, which also signs that stranger out. Same reply either way, so nothing leaks.
        const found = await ctx?.context.internalAdapter.findUserByEmail(email);
        if (found?.user.emailVerified) void emails.signInCode(email, otp);
      },
    }),
  ],
  databaseHooks: {
    user: { create: { before: capName }, update: { before: capName } },
    session: {
      create: {
        after: async (session, context) => {
          const adapter = context?.context.internalAdapter;
          if (!adapter) return;
          try {
            const [user, sessions] = await Promise.all([
              adapter.findUserById(session.userId),
              adapter.listSessions(session.userId),
            ]);
            // Unconfirmed, the address may be a stranger's: anyone can sign up with it.
            if (!user?.emailVerified) return;
            if (await rememberBrowser(user.id, session.userAgent)) return;
            // Other open sessions prove nothing: one may date from before the address was confirmed.
            if (isFirstSignIn(sessions.length, new Date(user.createdAt))) return;
            const { allowed } = await rateLimitStore.consume(`new-sign-in:${user.id}`, {
              window: DAY_SECONDS,
              max: MAX_SIGN_IN_ALERTS,
            });
            if (allowed)
              void emails.newSignIn(user, session.userAgent, new Date(session.createdAt));
            // Nobody was told about this browser, so it must not count as known.
            else await rateLimitRows.deleteOne({ _id: knownBrowser(user.id, session.userAgent) });
          } catch (error) {
            log.error(error, "new sign-in check failed");
          }
        },
      },
    },
  },
  socialProviders: {
    google: {
      clientId: env.GOOGLE_CLIENT_ID,
      clientSecret: env.GOOGLE_CLIENT_SECRET,
      prompt: "select_account",
    },
  },
});
