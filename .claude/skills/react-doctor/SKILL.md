---
name: react-doctor
description: Audit a React codebase with React Doctor (oxlint-plugin-react-doctor, ~570 recommended rules across bugs, performance, accessibility, security, maintainability), triage the findings against how this project actually runs, fix the real ones with minimal diffs, and verify. Use whenever the user says "react doctor", "react-doctor", asks to audit/health-check/lint/clean up React components, hooks or pages, wants to find React bugs, re-render or perf problems, a11y issues, effect misuse (fetch-in-effect, derived state, effect chains, missing cleanup), or asks to "check my React changes" before committing — even if they don't name the tool.
---

# React Doctor

React Doctor ships hundreds of rules. Running them all produces a long list where a few real bugs hide among many findings that don't apply to this project. The value of this skill is the **triage**: deciding which findings are real here, fixing those, and explaining the rest — not mechanically silencing every warning.

## 1. Run the audit

From the repo root:

```bash
node .claude/skills/react-doctor/scripts/audit.mjs            # all React package src dirs
node .claude/skills/react-doctor/scripts/audit.mjs --changed  # only git-changed files
node .claude/skills/react-doctor/scripts/audit.mjs apps/web/src/routes/split.tsx
# add --json <path> for the full, untruncated list
```

The script enables the plugin's recommended set plus framework rules detected from `package.json` deps (TanStack Query, Next.js, React Native…), skips tests and generated files, and prints findings grouped by rule, most severe first, each with the rule's fix recommendation. It also skips rule families that cannot apply to the project (SSR rules when nothing renders on a server, prop-memoization rules when React Compiler is on, `only-export-components` in router route files) and prints them under "Skipped"; list those under "Not applicable" in the report, and pass `--all` if detection looks wrong. It needs `oxlint` and `oxlint-plugin-react-doctor` installed; if they're missing, tell the user the install command rather than installing silently.

Pick the scope from the request: "check my changes" → `--changed`; a named file or feature → those paths; "audit the app" → default. Grab `--json` if a rule has more than 8 hits and you need them all.

## 2. Learn how the app runs before judging anything

Several rule families only matter under conditions this project may not have. Check these first, quickly:

- **SSR?** Look for Next.js, TanStack Start, Remix, `renderToString`, `hydrateRoot`. A plain Vite SPA using `createRoot` has no server render, so SSR/hydration rules (`no-unguarded-browser-global-*`, `no-locale-format-in-render`, hydration-mismatch messages) are false positives.
- **React Compiler?** It can be switched on in several ways, so check them all before concluding: `babel-plugin-react-compiler` in deps or a Babel config, `react({ compiler: true })` or a `reactCompiler` option on the Vite React plugin, or `reactCompiler: true` in `next.config.*`. Grep the Vite/Next/Babel configs for `compiler`. With it on, `useCallback`/`useMemo` advice is mostly moot, because the compiler memoizes for you.
- **Memoized children?** `jsx-no-new-function-as-prop`, `jsx-no-new-object-as-prop`, `jsx-no-jsx-as-prop` only cost anything when the child is `memo`-wrapped or uses the prop in a dependency array. Passing an inline arrow to a `<button>` or a design-system component that isn't memoized costs nothing.
- **Router conventions.** File-based routers (TanStack Router, Next app dir) require non-component exports like `export const Route = createFileRoute(...)`. `only-export-components` on those files is expected.

See [references/triage.md](references/triage.md) for per-rule verdicts on the rules that come up most.

## 3. Triage into three buckets

For each rule group, open at least one flagged location and decide:

- **Fix** — a real bug or a cheap, clearly-better change: a loading flag that really is reset only on success, a missing effect cleanup, fetch-in-effect where the project already has TanStack Query, an IME-unsafe Enter handler, `transition-all`, a label wrapping two controls, an effect chain that should be computed during render, a non-submit button inside a `<form>` that is missing `type="button"`.
- **Defer** — real but too big for an audit pass: splitting a giant component, reducing complexity. List them with a one-line suggestion; only do them if the user asks.
- **Not applicable** — doesn't hold in this project (see step 2). Say why in one line.

Verify each finding at the location rather than trusting the rule message. Rules are static heuristics and often misread context. For example, `button-has-type` is only a bug when a button inside a `<form>` is _not_ meant to submit it. An untyped button that is the form's submit button, or one outside any form, works correctly. Adding an explicit `type` there is optional tidying, not a fix. Another example: `no-loading-flag-reset-outside-finally` can point at a flag that is meant to stay set after failure. Before you call something a bug, read the code and work out what the author intended.

## 3b. Read the code, not just the list

The audit only sees what its rules encode. While you have each flagged file open, also look for plain logic bugs the rules can't express, such as:

- NaN or Infinity from dividing by an empty list
- entities matched by display name instead of by id
- state copied from props that can drift out of sync
- error paths that leave the UI stuck
- async calls with no timeout behind a disabled button

Report these alongside the rule findings and fix them if they are small. If the user described a symptom ("the button stays disabled"), the symptom is the goal. When the audit doesn't explain it, keep tracing the code until something does, or say plainly that you couldn't find it.

## 4. Fix

- Smallest diff that resolves the finding; follow the surrounding code's patterns and existing helpers (e.g. use the project's existing query options instead of a new fetch wrapper).
- Don't add `useCallback`/`useMemo` just to silence a perf rule when nothing downstream is memoized — that's added code with no benefit.
- Don't sprinkle `// oxlint-disable` comments to make the count go down. If a rule is wrong for the whole project, suggest turning it off in config instead (step 6).
- Don't touch files the user has uncommitted work in unless the fix is there on purpose; mention it if a finding lives in such a file.

## 5. Verify

1. Re-run the audit on the files you touched — the fixed findings should be gone and nothing new introduced.
2. Run the project's own checks: lint, typecheck, and the tests covering touched files (find the commands in `package.json` scripts). Report the commands and their results; if something fails, say so with the output.

## 6. Report

Keep it scannable:

```
## React Doctor — <scope>
<N> findings / <M> rules → fixed <a>, deferred <b>, not applicable <c>

### Fixed
- <rule> — <file:line> — <what changed, one line>

### Deferred (real, larger change)
- <rule> — <file> — <suggested approach>

### Not applicable here
- <rule> (xN) — <why, one line>

### Suggested config
- Enable as guardrails in the lint config: <rules that found real bugs>
- Turn off: <rules that are pure noise for this stack>

### Verification
- <command> → <result>
```

The config suggestion matters: the audit is a one-off, but enabling the rules that caught real bugs in the project's lint config (e.g. `oxlint.config.ts` `rules`, keyed `react-doctor/<id>`) keeps them caught. Suggest it; edit the config only if the user agrees.
