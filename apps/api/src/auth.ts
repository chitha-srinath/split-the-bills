import { mongodbAdapter } from "@better-auth/mongo-adapter";
import { betterAuth } from "better-auth/minimal";
import { emailOTP } from "better-auth/plugins/email-otp";
import { passkey } from "@better-auth/passkey";
import { MongoClient } from "mongodb";
import { APP_NAME } from "@bill-splitter/core";
import {
  createAuthEmails,
  isNewDevice,
  RESET_LINK_MINUTES,
  SIGN_IN_CODE_MINUTES,
} from "./auth-emails.js";
import { clientOrigins, env } from "./config.js";
import { createBrevoMailer, createVerificationSender } from "./notifier.js";

// Runs before Fastify's logger exists, so it logs to the console.
const log = {
  info: (message: string) => process.stdout.write(`${message}\n`),
  error: (error: unknown, message: string) =>
    process.stderr.write(`${message}: ${error instanceof Error ? error.message : String(error)}\n`),
};

export const authClient = new MongoClient(env.MONGODB_URI);
const sendEmail = createBrevoMailer(env.BREVO_API_KEY, env.EMAIL_FROM, log);
const emails = createAuthEmails(sendEmail, log, clientOrigins[0] ?? env.CLIENT_ORIGIN);

export const auth = betterAuth({
  database: mongodbAdapter(authClient.db()),
  secret: env.BETTER_AUTH_SECRET,
  baseURL: env.BETTER_AUTH_URL,
  trustedOrigins: clientOrigins,
  emailAndPassword: {
    enabled: true,
    resetPasswordTokenExpiresIn: RESET_LINK_MINUTES * 60,
    // Not awaited, so response time doesn't reveal whether the email has an account.
    sendResetPassword: async (data) => void emails.sendResetPassword(data),
    revokeSessionsOnPasswordReset: true,
    onPasswordReset: async (data, request) =>
      void emails.passwordUpdated(data, request?.headers.get("user-agent")),
  },
  // Password sign-ups start unverified; inviting friends by email needs a verified address.
  emailVerification: {
    sendOnSignUp: true,
    sendVerificationEmail: createVerificationSender(sendEmail, log),
  },
  plugins: [
    // "Log in with Face ID": a WebAuthn passkey, unlocked by Face ID / Touch ID / Windows Hello.
    passkey({
      rpID: new URL(clientOrigins[0] ?? env.CLIENT_ORIGIN).hostname,
      rpName: APP_NAME,
      origin: clientOrigins,
    }),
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
            if (user && isNewDevice(session, sessions, new Date(user.createdAt)))
              void emails.newSignIn(user, session.userAgent, new Date(session.createdAt));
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
