import { defineConfig } from "vitest/config";

// The 5s default times out on a cold start when every package tests at once (pre-push).
export default defineConfig({ test: { testTimeout: 30_000, hookTimeout: 30_000 } });
