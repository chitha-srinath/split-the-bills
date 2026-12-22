import { defineConfig, devices } from "@playwright/test";

// Tests that create their own accounts: they get their own API, web server and database, and send
// no email, so they never touch dev data or a deployed site. Only MongoDB must be running.
const WEB = "http://127.0.0.1:4174";
const API = "http://127.0.0.1:4177";
const mongo = process.env.MONGODB_URI_TEST ?? "mongodb://127.0.0.1:27018";

export default defineConfig({
  testDir: "./e2e-isolated",
  timeout: 120_000, // several full page loads against the Vite dev server
  expect: { timeout: 20_000 },
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  reporter: "list",
  use: {
    baseURL: WEB,
    actionTimeout: 20_000,
    trace: "on-first-retry",
    ...devices["Desktop Chrome"],
  },
  webServer: [
    {
      command: "pnpm --filter @bill-splitter/api exec tsx src/server.ts",
      url: `${API}/api/health`,
      stdout: process.env.CI ? "pipe" : "ignore",
      // These win over .env.
      env: {
        NODE_ENV: "development",
        HOST: "127.0.0.1",
        PORT: "4177",
        MONGODB_URI: `${mongo}/bill-splitter-e2e`,
        BETTER_AUTH_SECRET: "only-for-the-isolated-browser-tests",
        BETTER_AUTH_URL: API,
        CLIENT_ORIGIN: WEB,
        CLIENT_ORIGINS: WEB,
        GOOGLE_CLIENT_ID: "unused",
        GOOGLE_CLIENT_SECRET: "unused",
        BREVO_API_KEY: "", // emails are logged, not sent
        PHOTO_STORAGE: "cloudinary",
      },
    },
    {
      command:
        "pnpm --filter @bill-splitter/web dev --host 127.0.0.1 --port 4174 --strictPort --bypass-lock",
      url: `${WEB}/auth`,
      env: { VITE_API_URL: API },
      stderr: "ignore", // route-splitting hints on every page load
      timeout: 120_000,
    },
  ],
});
