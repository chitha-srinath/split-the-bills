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
    // Optional outside production: without it, or empty, emails are logged instead of sent.
    BREVO_API_KEY: z.string().optional(),
    // Must be a sender verified in Brevo; required with BREVO_API_KEY (refine below).
    EMAIL_FROM: z.string().trim().optional(),
    // Where photos go: Cloudinary, or any S3-compatible server such as VaultS3.
    PHOTO_STORAGE: z.enum(["cloudinary", "s3"]).default("cloudinary"),
    S3_ENDPOINT: z.url({ protocol: /^https?$/ }).optional(),
    S3_BUCKET: z.string().trim().min(1).optional(),
    S3_REGION: z.string().trim().min(1).default("us-east-1"),
    S3_ACCESS_KEY: z.string().trim().min(1).optional(),
    S3_SECRET_KEY: z.string().trim().min(1).optional(),
    // Optional outside production: without them, or empty, photos are kept in MongoDB. All three or none (refine below).
    CLOUDINARY_CLOUD_NAME: z.string().trim().optional(),
    CLOUDINARY_API_KEY: z.string().trim().optional(),
    CLOUDINARY_API_SECRET: z.string().trim().optional(),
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
    message: 'EMAIL_FROM is required with BREVO_API_KEY, e.g. "Splinzu <you@your-domain.com>"',
  })
  .refine(
    (env) =>
      env.PHOTO_STORAGE !== "s3" ||
      (env.S3_ENDPOINT && env.S3_BUCKET && env.S3_ACCESS_KEY && env.S3_SECRET_KEY),
    {
      path: ["PHOTO_STORAGE"],
      message: "PHOTO_STORAGE=s3 needs S3_ENDPOINT, S3_BUCKET, S3_ACCESS_KEY and S3_SECRET_KEY",
    },
  )
  // A missing one would silently keep new photos in MongoDB.
  .refine(
    (env) =>
      new Set([!env.CLOUDINARY_CLOUD_NAME, !env.CLOUDINARY_API_KEY, !env.CLOUDINARY_API_SECRET])
        .size === 1,
    {
      path: ["CLOUDINARY_CLOUD_NAME"],
      message:
        "Set all of CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY and CLOUDINARY_API_SECRET, or none",
    },
  )
  // Photos would silently fill up the database, which is the smaller and dearer place for them.
  .refine(
    (env) =>
      env.NODE_ENV !== "production" || env.PHOTO_STORAGE === "s3" || env.CLOUDINARY_CLOUD_NAME,
    {
      path: ["PHOTO_STORAGE"],
      message: "Production needs photo storage: set the CLOUDINARY_* keys, or PHOTO_STORAGE=s3",
    },
  );

export type Env = z.infer<typeof envSchema>;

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
export const clientOrigins = (env.CLIENT_ORIGINS ?? env.CLIENT_ORIGIN)
  .split(",")
  .map((origin) => origin.trim().replace(/\/$/, ""))
  .filter(Boolean);
