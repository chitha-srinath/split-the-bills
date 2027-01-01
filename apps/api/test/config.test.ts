import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

// config.ts parses process.env on import, so give it a valid environment first.
const base = {
  MONGODB_URI: "mongodb://localhost:27017/test",
  BETTER_AUTH_SECRET: "x".repeat(32),
  GOOGLE_CLIENT_ID: "id",
  GOOGLE_CLIENT_SECRET: "secret",
};

const cloudinary = {
  CLOUDINARY_CLOUD_NAME: "cloud",
  CLOUDINARY_API_KEY: "key",
  CLOUDINARY_API_SECRET: "secret",
};

let envSchema: typeof import("../src/config.js").envSchema;

beforeAll(async () => {
  for (const [key, value] of Object.entries(base)) vi.stubEnv(key, value);
  ({ envSchema } = await import("../src/config.js"));
});
afterAll(() => vi.unstubAllEnvs());

describe("EMAIL_FROM", () => {
  it("is required once BREVO_API_KEY is set, so emails never fail silently", () => {
    const result = envSchema.safeParse({ ...base, BREVO_API_KEY: "key" });
    expect(result.success).toBe(false);
    expect(result.error?.issues[0]?.path).toEqual(["EMAIL_FROM"]);
    expect(
      envSchema.safeParse({ ...base, BREVO_API_KEY: "key", EMAIL_FROM: "Splinzu" }).success,
    ).toBe(false);
  });

  it("is accepted with a sender address, and optional without BREVO_API_KEY", () => {
    expect(
      envSchema.safeParse({ ...base, BREVO_API_KEY: "key", EMAIL_FROM: "Splinzu <a@b.co>" })
        .success,
    ).toBe(true);
    expect(envSchema.safeParse(base).success).toBe(true);
  });
});

describe("PHOTO_STORAGE", () => {
  it("needs every S3 setting when it is s3", () => {
    const some = { ...base, PHOTO_STORAGE: "s3", S3_ENDPOINT: "http://localhost:9000" };
    expect(envSchema.safeParse(some).success).toBe(false);
    expect(
      envSchema.safeParse({ ...some, S3_BUCKET: "b", S3_ACCESS_KEY: "a", S3_SECRET_KEY: "s" })
        .success,
    ).toBe(true);
  });
});

describe("CLOUDINARY_*", () => {
  it("is all or nothing, so photos never silently stay in MongoDB", () => {
    const some = { ...base, CLOUDINARY_CLOUD_NAME: "cloud", CLOUDINARY_API_KEY: "key" };
    expect(envSchema.safeParse(some).success).toBe(false);
    expect(envSchema.safeParse({ ...some, CLOUDINARY_API_SECRET: "secret" }).success).toBe(true);
    expect(envSchema.safeParse({ ...some, CLOUDINARY_API_SECRET: "" }).success).toBe(false);
    const empty = { CLOUDINARY_CLOUD_NAME: "", CLOUDINARY_API_KEY: "", CLOUDINARY_API_SECRET: "" };
    expect(envSchema.safeParse({ ...base, ...empty }).success).toBe(true);
  });
});

describe("photo storage in production", () => {
  it("is required, as Cloudinary or S3, so photos never silently fill the database", () => {
    const production = {
      ...base,
      NODE_ENV: "production",
      BREVO_API_KEY: "key",
      EMAIL_FROM: "Splinzu <a@b.co>",
    };
    const result = envSchema.safeParse(production);
    expect(result.error?.issues.map((issue) => issue.path)).toEqual([["PHOTO_STORAGE"]]);
    const s3 = {
      PHOTO_STORAGE: "s3",
      S3_ENDPOINT: "https://s3.example.com",
      S3_BUCKET: "b",
      S3_ACCESS_KEY: "a",
      S3_SECRET_KEY: "s",
    };
    expect(envSchema.safeParse({ ...production, ...s3 }).success).toBe(true);
  });
});

describe("BREVO_API_KEY", () => {
  it("may be empty to turn email off, but not in production", () => {
    expect(envSchema.safeParse({ ...base, BREVO_API_KEY: "" }).success).toBe(true);
    const production = { ...base, NODE_ENV: "production", BREVO_API_KEY: "" };
    expect(envSchema.safeParse(production).success).toBe(false);
  });

  it("is required in production, so email is never silently off there", () => {
    const result = envSchema.safeParse({ ...base, NODE_ENV: "production" });
    expect(result.success).toBe(false);
    expect(result.error?.issues[0]?.path).toEqual(["BREVO_API_KEY"]);
    expect(
      envSchema.safeParse({
        ...base,
        NODE_ENV: "production",
        BREVO_API_KEY: "key",
        EMAIL_FROM: "Splinzu <a@b.co>",
        ...cloudinary,
      }).success,
    ).toBe(true);
  });
});
