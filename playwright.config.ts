import { existsSync } from "node:fs";
import { defineConfig, devices } from "@playwright/test";

// Remote targets log in as E2E_EMAIL/E2E_PASSWORD from .env; local runs keep the seeded demo user.
if (process.env.PLAYWRIGHT_BASE_URL && existsSync(".env")) process.loadEnvFile(".env");

const baseURL = process.env.PLAYWRIGHT_BASE_URL ?? "http://127.0.0.1:4173";
const basePort = new URL(baseURL).port || (baseURL.startsWith("https") ? "443" : "80");

export default defineConfig({
  testDir: "./e2e",
  fullyParallel: true,
  // A deployed API rate-limits sign-in; every test logs in, so remote runs go one at a time.
  // Locally two: more overload the dev server and the photo uploads time out.
  workers: process.env.PLAYWRIGHT_BASE_URL ? 1 : 2,
  // Photos make a real round trip to storage, about 3s on an idle machine.
  expect: { timeout: 20_000 },
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  reporter: "list",
  use: {
    baseURL,
    trace: "on-first-retry",
    ...devices["Desktop Chrome"],
  },
  webServer: {
    command: `pnpm --filter @bill-splitter/web dev --host 127.0.0.1 --port ${basePort} --bypass-lock`,
    url: `${baseURL}/auth`,
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
  },
});
