import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    // The 5s default times out at random when all packages test in parallel (pre-push verify).
    testTimeout: 15_000,
  },
});
