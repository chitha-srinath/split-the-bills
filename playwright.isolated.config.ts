import { defineConfig, devices } from "@playwright/test";

// Every browser test, against its own API, web server and database, with no email or photo storage,
// so nothing touches dev data or a deployed site. Only MongoDB must be running. CI runs this one;
// playwright.config.ts runs ./e2e against the dev API or a deployed site instead.
const WEB = "http://127.0.0.1:4174";
const API = "http://127.0.0.1:4177";
const mongo = process.env.MONGODB_URI_TEST ?? "mongodb://127.0.0.1:27018";

export default defineConfig({
  projects: [
    { name: "demo account", testDir: "./e2e" },
    { name: "new accounts", testDir: "./e2e-isolated" }, // signs up, so never run on a real site
  ],
  workers: 1, // the demo tests share one account, and one of them changes its currency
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
      // Seeding also resets what the last run left on the demo account. Runs the packed API that
      // ships in the Docker image.
      command:
        "pnpm demo:seed && pnpm --filter @bill-splitter/api... build && pnpm --filter @bill-splitter/api start",
      url: `${API}/api/health`,
      timeout: 120_000,
      stdout: process.env.CI ? "pipe" : "ignore",
      // These win over .env.
      env: {
        NODE_ENV: "development",
        HOST: "127.0.0.1",
        PORT: "4177",
        MONGODB_URI: `${mongo}/bill-splitter-e2e`,
        BETTER_AUTH_SECRET: "only-for-the-isolated-browser-tests",
        BETTER_AUTH_URL: WEB,
        CLIENT_ORIGIN: WEB,
        CLIENT_ORIGINS: WEB,
        GOOGLE_CLIENT_ID: "unused",
        GOOGLE_CLIENT_SECRET: "unused",
        BREVO_API_KEY: "", // emails are logged, not sent
        PHOTO_STORAGE: "cloudinary",
        // Empty keeps photos in MongoDB.
        CLOUDINARY_CLOUD_NAME: "",
        CLOUDINARY_API_KEY: "",
        CLOUDINARY_API_SECRET: "",
      },
    },
    {
      command:
        "pnpm --filter @bill-splitter/web dev --host 127.0.0.1 --port 4174 --strictPort --bypass-lock",
      url: `${WEB}/auth`,
      env: { VITE_API_URL: "", API_PROXY_TARGET: API },
      stderr: "ignore", // route-splitting hints on every page load
      timeout: 120_000,
    },
  ],
});
