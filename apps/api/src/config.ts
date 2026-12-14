import dotenvx from "@dotenvx/dotenvx";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { z } from "zod";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

// Load the first value found across the current directory, API app, and repo root.
dotenvx.config({
  path: [
    path.resolve(process.cwd(), ".env"),
    path.resolve(__dirname, "../.env"),
    path.resolve(__dirname, "../../../.env"),
  ],
  ignore: ["MISSING_ENV_FILE"],
  quiet: true,
});

export const envSchema = z
  .object({
    NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
    PORT: z.coerce.number().int().positive().default(4000),
    HOST: z.string().default("0.0.0.0"),
    MONGODB_URI: z.string().min(1, "MONGODB_URI is required"),
    BETTER_AUTH_SECRET: z
      .string()
      .min(32, "BETTER_AUTH_SECRET must contain at least 32 characters"),
    BETTER_AUTH_URL: z
      .string()
      .url("BETTER_AUTH_URL must be a valid URL")
      .default("http://localhost:4000"),
    CLIENT_ORIGIN: z
      .string()
      .url("CLIENT_ORIGIN must be a valid URL")
      .default("http://localhost:3000"),
    CLIENT_ORIGINS: z
      .string()
      .optional()
      .refine(
        (value) =>
          value === undefined ||
          value
            .split(",")
            .map((origin) => origin.trim())
            .filter(Boolean)
            .every((origin) => URL.canParse(origin)),
        "CLIENT_ORIGINS must be a comma-separated list of valid URLs",
      ),
    GOOGLE_CLIENT_ID: z.string().min(1, "GOOGLE_CLIENT_ID is required"),
    GOOGLE_CLIENT_SECRET: z.string().min(1, "GOOGLE_CLIENT_SECRET is required"),
    // Optional outside production: without it, emails are logged instead of sent.
    BREVO_API_KEY: z.string().min(1).optional(),
    // Must be a sender verified in Brevo; required with BREVO_API_KEY (refine below).
    EMAIL_FROM: z.string().trim().optional(),
  })
  // Logged-only email in production silently breaks sign-up verification and invites.
  .refine((env) => env.NODE_ENV !== "production" || env.BREVO_API_KEY, {
    path: ["BREVO_API_KEY"],
    message:
      "BREVO_API_KEY is required in production, or no email (sign-up verification included) is sent",
  })
  // Brevo rejects unverified senders, and a rejected send is only logged, so fail at boot instead.
  .refine((env) => !env.BREVO_API_KEY || env.EMAIL_FROM?.includes("@"), {
    path: ["EMAIL_FROM"],
    message: 'EMAIL_FROM is required with BREVO_API_KEY, e.g. "Tabby <you@your-domain.com>"',
  });

export type Env = z.infer<typeof envSchema>;
export type Config = Env;

const result = envSchema.safeParse(process.env);

if (!result.success) {
  const formattedErrors = result.error.issues
    .map((issue) => `  - ${issue.path.join(".")}: ${issue.message}`)
    .join("\n");

  // eslint-disable-next-line no-console
  console.error(`❌ Invalid environment configuration:\n${formattedErrors}\n`);
  throw new Error(`Invalid environment configuration:\n${formattedErrors}`);
}

export const env: Env = result.data;
export const config: Config = result.data;
export const clientOrigins = (env.CLIENT_ORIGINS ?? env.CLIENT_ORIGIN)
  .split(",")
  .map((origin) => origin.trim().replace(/\/$/, ""))
  .filter(Boolean);

export default config;
