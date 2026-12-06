import { defineConfig, devices } from "@playwright/test";

const baseURL = process.env.PLAYWRIGHT_BASE_URL ?? "http://127.0.0.1:4173";
const basePort = new URL(baseURL).port || (baseURL.startsWith("https") ? "443" : "80");

export default defineConfig({
  testDir: "./e2e",
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  reporter: "list",
  use: {
    baseURL,
    trace: "on-first-retry",
    ...devices["Desktop Chrome"],
  },
  webServer: {
    command: `pnpm --filter @bill-splitter/web dev --host 127.0.0.1 --port ${basePort} -- --bypass-lock`,
    url: `${baseURL}/auth`,
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
  },
});
