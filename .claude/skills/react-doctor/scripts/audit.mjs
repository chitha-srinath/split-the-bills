#!/usr/bin/env node
// React Doctor audit: runs oxlint with the full recommended react-doctor rule set
// (plus framework rules auto-detected from package.json deps) and prints findings
// grouped by rule, with each rule's title, category and fix recommendation.
//
// Usage (from repo root):
//   node .claude/skills/react-doctor/scripts/audit.mjs [paths...] [--changed] [--json out.json]
//   paths default to the repo's React source dirs; --changed audits only git-changed files.
//   Rules that cannot apply (SSR rules without SSR, prop-memo rules under React Compiler,
//   only-export-components in router route files) are skipped and listed; --all keeps them.
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, readFileSync, readdirSync, writeFileSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { join, relative, resolve } from "node:path";

process.noDeprecation = true; // spawn+shell warning on Windows; args are repo-relative paths we built
const root = process.cwd();
const require = createRequire(join(root, "package.json"));
let plugin;
try {
  plugin = require("oxlint-plugin-react-doctor");
} catch {
  console.error(
    "oxlint-plugin-react-doctor is not installed here. Install: pnpm add -D oxlint oxlint-plugin-react-doctor",
  );
  process.exit(2);
}

const args = process.argv.slice(2);
const jsonIdx = args.indexOf("--json");
const jsonOut = jsonIdx >= 0 ? args.splice(jsonIdx, 2)[1] : null;
const changed = args.includes("--changed");
let targets = args.filter((a) => !a.startsWith("--"));

const SOURCE_EXT = /\.(jsx?|tsx?|mjs|cjs)$/;
if (changed) {
  const git = (cmd) => execFileSync("git", cmd, { encoding: "utf8" }).split("\n").filter(Boolean);
  const files = [
    ...new Set([
      ...git(["diff", "--name-only", "HEAD"]),
      ...git(["ls-files", "--others", "--exclude-standard"]),
    ]),
  ];
  targets = files.filter((f) => SOURCE_EXT.test(f) && existsSync(f) && !f.endsWith(".gen.ts"));
  if (!targets.length) {
    console.log("No changed JS/TS files.");
    process.exit(0);
  }
}

// Workspace package.json files (depth <= 2) for framework detection and default targets.
const pkgDirs = [root];
for (const top of ["apps", "packages"]) {
  if (!existsSync(top)) continue;
  for (const d of readdirSync(top))
    if (existsSync(join(top, d, "package.json"))) pkgDirs.push(join(root, top, d));
}
const deps = new Set();
const reactDirs = [];
for (const dir of pkgDirs) {
  const pkg = JSON.parse(readFileSync(join(dir, "package.json"), "utf8"));
  const all = { ...pkg.dependencies, ...pkg.devDependencies, ...pkg.peerDependencies };
  Object.keys(all).forEach((d) => deps.add(d));
  if (dir !== root && ("react" in all || "react-native" in all) && existsSync(join(dir, "src")))
    reactDirs.push(relative(root, join(dir, "src")).replaceAll("\\", "/"));
}
if (!targets.length) targets = reactDirs.length ? reactDirs : ["."];

const has = (re) => [...deps].some((d) => re.test(d));
const frameworkSets = {
  "tanstack-query": [has(/^@tanstack\/(react-)?query$/), plugin.TANSTACK_QUERY_RULES],
  "tanstack-start": [has(/^@tanstack\/react-start$/), plugin.TANSTACK_START_RULES],
  nextjs: [deps.has("next"), plugin.NEXTJS_RULES],
  "react-native": [has(/^(react-native|expo)$/), plugin.REACT_NATIVE_RULES],
  preact: [deps.has("preact"), plugin.PREACT_RULES],
};
const rules = { ...plugin.RECOMMENDED_RULES };
const frameworks = [];
for (const [name, [on, set]] of Object.entries(frameworkSets)) {
  if (on && set) {
    Object.assign(rules, set);
    frameworks.push(name);
  }
}
// React Compiler rules live in a separate namespace not loaded here; keep only react-doctor/*.
for (const k of Object.keys(rules)) if (!k.startsWith("react-doctor/")) delete rules[k];

// Skip rule families that cannot apply to this project's setup (--all keeps them).
// shortcut: detection is deps + config/source regexes, misses exotic setups; pass --all to check.
const pkgFiles = (names) =>
  pkgDirs.flatMap((dir) => names.map((n) => join(dir, n))).filter((f) => existsSync(f));
const anyFileMatches = (files, re) => files.some((f) => re.test(readFileSync(f, "utf8")));
function sourceFiles(dir, out = []) {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    if (e.name === "node_modules" || e.name.startsWith(".")) continue;
    const p = join(dir, e.name);
    if (e.isDirectory()) sourceFiles(p, out);
    else if (SOURCE_EXT.test(e.name)) out.push(p);
  }
  return out;
}
const ssr =
  has(/^(next|@tanstack\/react-start|@remix-run\/.+|@react-router\/dev|gatsby|astro|vike)$/) ||
  anyFileMatches(
    reactDirs.flatMap((d) => sourceFiles(d)),
    /\b(renderToString|renderToPipeableStream|hydrateRoot)\b/,
  );
const compiler =
  deps.has("babel-plugin-react-compiler") ||
  anyFileMatches(
    pkgFiles([
      "vite.config.ts",
      "vite.config.js",
      "vite.config.mts",
      "next.config.js",
      "next.config.mjs",
      "next.config.ts",
      "babel.config.js",
      ".babelrc",
    ]),
    /compiler\s*:\s*true|reactCompiler\s*:\s*true|babel-plugin-react-compiler/,
  );
const routeGlobs = [
  ...(has(/^@tanstack\/react-router$/) ? ["**/routes/**"] : []),
  ...(deps.has("next") ? ["**/app/**", "**/pages/**"] : []),
];
const skipped = [];
const skip = (reason, keys) => {
  const hit = keys.filter((k) => k in rules);
  hit.forEach((k) => delete rules[k]);
  if (hit.length)
    skipped.push(`${reason}: ${hit.map((k) => k.replace("react-doctor/", "")).join(", ")}`);
};
if (!args.includes("--all")) {
  if (!ssr)
    skip("no server rendering", [
      "react-doctor/no-unguarded-browser-global-in-render-or-hook-init",
      "react-doctor/no-unguarded-browser-global-at-module-scope",
      "react-doctor/no-locale-format-in-render",
      "react-doctor/no-hydration-branch-on-browser-global",
      "react-doctor/rendering-hydration-mismatch-time",
      "react-doctor/rendering-hydration-no-flicker",
    ]);
  // shortcut: regex-reads `"react-doctor/x": "off"` from the root oxlint config, misses overrides/spread; import the config if that grows.
  const lintConfig = ["oxlint.config.ts", ".oxlintrc.json"].find((f) => existsSync(f));
  if (lintConfig)
    skip(
      `turned off in ${lintConfig}`,
      [...readFileSync(lintConfig, "utf8").matchAll(/"(react-doctor\/[\w-]+)"\s*:\s*"off"/g)].map(
        (m) => m[1],
      ),
    );
  if (compiler)
    skip("React Compiler memoizes props", [
      "react-doctor/jsx-no-new-function-as-prop",
      "react-doctor/jsx-no-new-object-as-prop",
      "react-doctor/jsx-no-new-array-as-prop",
      "react-doctor/jsx-no-jsx-as-prop",
    ]);
}
// File-based routers require non-component exports (export const Route) in route files.
const overrides =
  !args.includes("--all") && routeGlobs.length && "react-doctor/only-export-components" in rules
    ? [{ files: routeGlobs, rules: { "react-doctor/only-export-components": "off" } }]
    : [];
if (overrides.length)
  skipped.push(`router route files (${routeGlobs.join(", ")}): only-export-components`);

const meta = new Map(plugin.REACT_DOCTOR_RULES.map((r) => [r.key, r.rule]));
const cfgPath = ".react-doctor-audit.oxlintrc.json"; // relative: the Windows shell would split a path with spaces
writeFileSync(
  cfgPath,
  JSON.stringify({
    jsPlugins: [{ name: "react-doctor", specifier: "oxlint-plugin-react-doctor" }],
    ignorePatterns: [
      "dist",
      "build",
      "node_modules",
      "*.gen.ts",
      "coverage",
      "**/*.test.*",
      "**/*.spec.*",
      "**/test/**",
      "**/__tests__/**",
    ],
    rules,
    overrides,
  }),
);

let out;
try {
  const bin = join("node_modules", ".bin", process.platform === "win32" ? "oxlint.cmd" : "oxlint");
  const res = spawnSync(
    existsSync(bin) ? bin : "oxlint",
    ["-c", cfgPath, "-f", "json", ...targets],
    {
      encoding: "utf8",
      maxBuffer: 256 * 1024 * 1024,
      shell: process.platform === "win32",
    },
  );
  out = res.stdout;
  if (!out?.trim()) {
    console.error("oxlint produced no output.\n", res.stderr);
    process.exit(2);
  }
} finally {
  rmSync(cfgPath, { force: true });
}

const diagnostics = JSON.parse(out).diagnostics ?? [];
const byRule = new Map();
for (const d of diagnostics) {
  // oxlint codes look like "react-doctor(rule-id)"
  const m = /^([\w-]+)\(([\w-]+)\)$/.exec(d.code ?? "");
  const key = m ? `${m[1]}/${m[2]}` : (d.code ?? "unknown");
  const label = d.labels?.[0]?.span;
  const loc = `${d.filename}${label ? `:${label.line}:${label.column}` : ""}`;
  if (!byRule.has(key)) byRule.set(key, { key, ...pick(meta.get(key)), locations: [] });
  byRule.get(key).locations.push({ loc, message: d.message });
}
function pick(r) {
  return r
    ? {
        title: r.title,
        category: r.category,
        severity: r.severity,
        recommendation: r.recommendation,
      }
    : {};
}

const sevRank = { error: 0, warn: 1 };
const groups = [...byRule.values()].sort(
  (a, b) =>
    (sevRank[a.severity] ?? 2) - (sevRank[b.severity] ?? 2) ||
    b.locations.length - a.locations.length,
);
if (jsonOut)
  writeFileSync(
    resolve(jsonOut),
    JSON.stringify({ frameworks, targets, skipped, groups }, null, 2),
  );

console.log(
  `React Doctor audit — ${Object.keys(rules).length} rules (recommended${frameworks.map((f) => ` + ${f}`).join("")})`,
);
console.log(`Targets: ${targets.length > 5 ? `${targets.length} files` : targets.join(", ")}`);
if (skipped.length)
  console.log(
    `Skipped (not applicable here; --all to include):\n${skipped.map((s) => `  - ${s}`).join("\n")}`,
  );
console.log(`${diagnostics.length} findings across ${groups.length} rules\n`);
for (const g of groups) {
  console.log(
    `[${g.severity ?? "?"}] ${g.key} (${g.category ?? "?"}) x${g.locations.length} — ${g.title ?? ""}`,
  );
  if (g.recommendation) console.log(`    fix: ${g.recommendation}`);
  for (const l of g.locations.slice(0, 8)) console.log(`    ${l.loc}  ${l.message}`);
  if (g.locations.length > 8)
    console.log(`    … ${g.locations.length - 8} more (use --json for all)`);
}
