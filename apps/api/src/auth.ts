import { mongodbAdapter } from "@better-auth/mongo-adapter";
import { betterAuth } from "better-auth/minimal";
import { MongoClient } from "mongodb";
import { clientOrigins, env } from "./config.js";
import { createResendMailer, createVerificationSender } from "./notifier.js";

// Runs before Fastify's logger exists, so it logs to the console.
const log = {
  info: (message: string) => process.stdout.write(`${message}\n`),
  error: (error: unknown, message: string) =>
    process.stderr.write(`${message}: ${error instanceof Error ? error.message : String(error)}\n`),
};

export const authClient = new MongoClient(env.MONGODB_URI);

export const auth = betterAuth({
  database: mongodbAdapter(authClient.db()),
  secret: env.BETTER_AUTH_SECRET,
  baseURL: env.BETTER_AUTH_URL,
  trustedOrigins: clientOrigins,
  emailAndPassword: {
    enabled: true,
  },
  // Password sign-ups start unverified; inviting friends by email needs a verified address.
  emailVerification: {
    sendOnSignUp: true,
    sendVerificationEmail: createVerificationSender(
      createResendMailer(env.RESEND_API_KEY, env.EMAIL_FROM, log),
      log,
    ),
  },
  socialProviders: {
    google: {
      clientId: env.GOOGLE_CLIENT_ID,
      clientSecret: env.GOOGLE_CLIENT_SECRET,
      prompt: "select_account",
    },
  },
});
