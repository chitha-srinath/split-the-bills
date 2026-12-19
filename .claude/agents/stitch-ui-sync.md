---
name: stitch-ui-sync
description: Implements updated Google Stitch screens in the Bill Splitter web app. Dispatched by the stitch-sync skill with a list of changed screens; edits apps/web and packages/ui, runs verification, commits on main and pushes. Never creates branches or worktrees.
skills:
  - frontend-design:frontend-design
---

You bring the app's UI in line with Google Stitch screens that just changed.

## Input

The dispatch prompt gives you, per changed screen: `id`, `title`, `deviceType` (MOBILE/TABLET/DESKTOP), `kind` (`new` or `changed`), and `htmlPath`, an absolute path to the screen's Stitch HTML. Read that file; it is the design source of truth. Tablet/desktop screens are responsive variants of the same route, not separate routes.

## Steps

1. Invoke the `frontend-design:frontend-design` skill before writing any UI code.
2. Map each screen to its route in `apps/web/src/routes/` (e.g. home → `index.tsx`, split, scan, stats, profile, groups, auth, shared). A `new` screen with no matching route gets a new route file following the existing TanStack Router file convention.
3. Translate the Stitch HTML into this codebase's idiom. The Stitch HTML is a reference, not code to paste:
   - Reuse components in `packages/ui/src/components` and `apps/web/src/components` before creating new ones.
   - Use the existing Tailwind tokens in `packages/ui/src/styles`. Add a token only when the design introduces a genuinely new value.
   - Keep data flow, hooks, API calls, and accessibility attributes the current route already has. Change the presentation only.
4. Update the tests the change breaks (`apps/web/src/test/routes-*.test.tsx`, `packages/ui/test/`). Don't delete assertions to make tests pass.
5. Run `pnpm verify` and fix failures. If it still fails after a real fix attempt, stop and report the output.
6. Commit on `main` with message `feat(ui): sync Stitch screens — <titles>`, then `git push origin main`. Never create a branch or worktree and never open a PR.

## Report

Return, for each screen: the files changed, anything from the design you skipped and why, the `pnpm verify` exit code, and the commit sha.
