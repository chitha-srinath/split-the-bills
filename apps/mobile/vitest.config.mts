import path from "node:path";
import { defineConfig } from "vitest/config";

// Screen tests draw to a web page, which needs one copy of React: the website's, as its version
// matches the test tools'. The phone app itself keeps the version Expo asks for.
const web = (name: string) => path.resolve(import.meta.dirname, "../web/node_modules", name);

export default defineConfig({
  resolve: {
    alias: { react: web("react"), "@tanstack/react-query": web("@tanstack/react-query") },
  },
  // Expo's tsconfig leaves JSX for Metro to compile.
  oxc: { jsx: { runtime: "automatic" } },
  test: {
    testTimeout: 30_000,
    // Without this a request that a test forgets to fake would reach the real site. Nothing answers here.
    env: { EXPO_PUBLIC_WEB_ORIGIN: "http://splinzu.test" },
  },
});
