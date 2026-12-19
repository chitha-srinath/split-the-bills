import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";
import path from "node:path";

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      "@": path.resolve(import.meta.dirname, "./src"),
    },
  },
  test: {
    environment: "jsdom",
    globals: true,
    setupFiles: ["./src/test/setup.ts"],
    // The 5s (and later 15s) default timed out at random when all packages test in parallel (pre-push verify).
    testTimeout: 30_000,
    // The default currency follows the time zone; pin it so tests match on every machine.
    env: { TZ: "America/New_York" },
  },
});
