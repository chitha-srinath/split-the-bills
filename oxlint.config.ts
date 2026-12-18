import { defineConfig } from "oxlint";

export default defineConfig({
  ignorePatterns: ["dist", "node_modules", "build", "*.gen.ts", "routeTree.gen.ts"],
  jsPlugins: [{ name: "react-doctor", specifier: "oxlint-plugin-react-doctor" }],

  rules: {
    // TypeScript
    "typescript/no-explicit-any": "warn",
    "typescript/no-unused-vars": "warn",

    // General
    "no-console": "warn",
    "no-debugger": "error",
    "no-duplicate-imports": "error",

    // React
    "react/jsx-no-duplicate-props": "error",
    "react/no-unknown-property": "error",
    "react-doctor/no-fetch-in-effect": "warn",
    "react-doctor/no-derived-state": "warn",
    // Both caught real bugs in the React Doctor audit (2026-12).
    "react-doctor/no-enter-submit-without-ime-composition-guard": "error",
    "react-doctor/no-transition-all": "warn",
    // Caught auth buttons stuck disabled after a network failure (2026-12-15 audit).
    "react-doctor/no-loading-flag-reset-outside-finally": "error",
    // Pure noise here: every untyped button in a <form> is that form's submit button.
    "react-doctor/button-has-type": "off",
  },
});
