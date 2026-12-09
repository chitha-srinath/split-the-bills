---
name: stitch-sync
description: Check the Google Stitch project for changed or new screens and dispatch the stitch-ui-sync agent to implement them in the app. Use for "sync stitch", "stitch updated", "pull the new designs", or on a /loop (e.g. `/loop 10m /stitch-sync`) to react automatically to Stitch updates.
---

# Stitch → UI sync

Stitch has no webhooks, so this skill polls: each run compares Stitch with a saved snapshot and dispatches an agent only when something changed. Run it on a loop to get near-instant sync.

All Stitch access goes through `stitch.mjs` (next to this file). It reads `GOOGLE_STITCH_API_KEY` from the environment or the repo's `.env`, so it works without the `stitch` MCP server loaded. Snapshot: `.claude/stitch-sync/state.json` (project `902564303508199472`, "Bill splitter").

## Steps

1. **Busy check.** If a previous stitch-ui-sync agent from this session is still running, print `Stitch: sync already running` and stop. Don't stack syncs.
2. **Check.** Run `node .claude/skills/stitch-sync/stitch.mjs check` (add `--all` if the user passed `all`). It prints JSON:
   - `unchanged` → print `Stitch: no changes` and stop. On a loop, say nothing more.
   - `baseline` → first run; snapshot saved. Print `Stitch: baseline saved (N screens)` and stop.
   - `changed` → `changes[]` lists `id`, `title`, `deviceType`, `kind` (new|changed), `htmlPath` (absolute path to the screen's HTML).
   - On error, report the message and stop. Don't touch state.
3. **Dispatch** one `stitch-ui-sync` agent (Agent tool, `subagent_type: "stitch-ui-sync"`, `isolation: "worktree"`, so the user's working tree is never touched). Prompt: the `changes` JSON verbatim, plus: work on a new branch `stitch-sync/<YYYY-MM-DD-HHMM>`.
4. **Commit state.** Only after the agent reports a commit with `pnpm verify` passing, run `node .claude/skills/stitch-sync/stitch.mjs commit`. On failure, leave it, so the next poll retries the same screens.
5. **Report** to the user: screens synced, branch, commit sha, verify result, and anything the agent skipped. Suggest `/ship` to open the PR. Never push or merge yourself.
