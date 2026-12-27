# Splinzu Mobile App (iOS and Android)

- **Author:** chitha_srinath
- **Date:** 2026-12-27

## Overview

Build a new Expo app in `apps/mobile` that gives phone users everything the Splinzu website does, as native screens in the same colours and fonts. It uses the live API at `https://tabby-web-f2su.onrender.com` and the bill maths in `packages/core`. The Android APK is built on this Windows PC and handed over as a file.

The idea is feasible. Seven reviewers read the code, and all seven reported. Nobody ran anything, so statements marked **(test)** come from general knowledge and must be proved in the first stage.

Four findings shape the plan:

1. **The login change to the live API may not be needed.** Email, code and Google login can probably all work with the API as it is.
2. **Saving a bill twice is a real risk.** If the reply is lost after the server saved the bill, pressing Save again adds a second one.
3. **"Never loses a half-typed bill" is new work.** The website keeps the form only in memory.
4. **The Windows build is the biggest unknown.** Prove it with an empty app before building any screen.

## Analysis

### What the app must match

"Every feature" means every action available in the website's phone layout. Only the person who added a bill can edit, delete, settle or share it, or remove its photos; a group owner cannot change a member's bill.

| Web screen (`apps/web/src/routes/`)         | What it does                                                                                                                                                                            |
| ------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `__root.tsx`                                | Login gate, return to the page you wanted, "Could not reach Splinzu" with retry, clears cached data on sign-out. Tabs: Groups, Stats, Friends, Profile. Header: bell, theme, avatar     |
| `auth.tsx`                                  | Log in with email **or @handle**, sign up (name, handle, currency), Google. If sign-up works but the profile save fails, only the profile save is retried                               |
| `sign-in-code.tsx`                          | 6-digit email code, 60-second resend timer that survives a reload                                                                                                                       |
| `forgot-password.tsx`, `reset-password.tsx` | Ask for a reset link (the reply never reveals whether an account exists); choose a new password                                                                                         |
| `index.tsx`                                 | Net balance, display currency, fixed-rate note, recent groups, open debts, Pay/Settle with confirm and 8-second Undo                                                                    |
| `groups.index.tsx`                          | Search, 4 filters, 4 sorts, "Your groups", "Shared with you", and **"No group" bills (the only place to edit or share those)**                                                          |
| `groups.new.tsx`                            | Name, 4 types, up to 100 members, friend search, past members, link to a friend                                                                                                         |
| `groups.$groupId.tsx`                       | Balance, bills, photos. Owner: filters, add friend, remove member. Member: read-only header, Leave, add bill                                                                            |
| `split.tsx`                                 | 8 currencies, group, category, up to 6 photos, payer, equal / percentage / amount splits with conversion. Editing adds mark paid, reopen, delete, and a warning when paid shares reopen |
| `friends.tsx`                               | Requests, friends, outgoing requests, email invites (resend, cancel), pending invite, remove with a money warning                                                                       |
| `notifications.tsx`                         | Accept or decline inline, open the item, mark all read; leaving marks the shown items read                                                                                              |
| `stats.tsx`                                 | 4 time ranges, total, your share, donut chart, top partner                                                                                                                              |
| `profile.tsx`                               | Photo, share QR, verify email, active sessions, theme, email-notification switch, handle, currency, sign out                                                                            |
| `shared.$token.tsx`                         | Public read-only bill, no login                                                                                                                                                         |

Pop-ups to match: add friend (6 lookup results), share bill (create, copy, stop, QR), share profile, group members, leave group, friend menu.

The website does **not** have these, so the app does not need them: rename or delete a group, change password, edit name, delete account, receipt scanning, a QR scanner, push notifications.

### What breaks on a phone, by severity

**Blockers (settle before building screens)**

| #   | Problem                                                                                                                                          | Evidence                                                                                                                                    | Recommended fix                                                                                                                                                                                                                                              |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| B1  | A lost reply plus a second Save creates a duplicate bill. The website has this bug too                                                           | `POST /bills` always creates (`apps/api/src/routes/bills.ts:229-246`); `unfinishedId` covers only failed photos (`split.tsx:171-172`)       | The app makes a bill ID when the form opens, and `createBillSchema` accepts it as an optional field. A repeated ID returns 409 with its own code, and the app then updates that bill. Deploy the API first: the current schema silently drops unknown fields |
| B2  | A half-typed bill is easily lost: Android may close the app while the camera is open, and an expired login leaves the form                       | Form is memory only (`split.tsx:139-173`); `__root.tsx:29-47` moves to login                                                                | Keep a draft on the phone, following the rules below                                                                                                                                                                                                         |
| B3  | The APK may not build in this folder. The path contains a space, and Windows limits path length **(test)**                                       | `c:\sai\code practice\...`                                                                                                                  | Build from a separate clone at a short path such as `C:\s`. No branch needed                                                                                                                                                                                 |
| B4  | The Android tools are incomplete                                                                                                                 | The Android SDK has platform 37 and build-tools 37, but no NDK or CMake. No JDK was found in `Program Files`; other places were not checked | Install what the generated project asks for, then build an empty app                                                                                                                                                                                         |
| B5  | Login requests can be refused. A request to `/api/auth/*` that carries a cookie but no `Origin` gets 403, and phones send no `Origin` **(test)** | `better-auth` 1.7.28, `origin-check.mjs:96-117`                                                                                             | Send `Origin: https://tabby-web-f2su.onrender.com`, which is already trusted. No API change                                                                                                                                                                  |
| B6  | The website's photo upload code cannot run natively **(test)**                                                                                   | `apps/web/src/lib/api-client.ts:233-240`, `lib/image.ts`                                                                                    | Resize to JPEG with an Expo module and send the file itself. Keep the second upload path, used when photos are stored in the database                                                                                                                        |
| B7  | React versions differ: the website is locked to 19.3.1, the app needs 19.3.0                                                                     | `pnpm-lock.yaml`                                                                                                                            | Pin exactly 19.3.0 in `apps/mobile` only. Check that the app bundle holds one copy                                                                                                                                                                           |

**Major**

- **Google login could leak a session.** With the Expo login plugin, the session travels back to the app through a `splinzu://` address, which another Android app can also claim **(test)**. Native Google login avoids this: it sends a Google ID token, which the API's `/sign-in/social` already accepts (`sign-in.mjs:155-222`).
- **Receipt photos could leak the session.** They need login, then redirect to photo storage (`bills.ts:363-364`). A cookie added by hand may follow to that other company **(test)**. Use the phone's own cookie store. If that fails, add an API reply that returns only the photo address.
- **Sign-in data needs one owner.** Mixing the phone's cookie store with hand-made cookie headers leaves old sessions behind. Use the cookie store only, unless the Expo plugin becomes necessary.
- **The website's offline habits contradict this plan.** It pauses saves while offline and says they "will sync when you reconnect" (`state-views.tsx:227`). The app must fail at once (`networkMode: "always"`) and must not copy that text.
- **Mobile code can hold up production.** Every push to main that passes CI redeploys the API and the website (`.github/workflows/ci.yml:72-91`), and a failing mobile test blocks both. Both builds also install every package (`Dockerfile:6`, `render.yaml:39`).
- **Secrets and build files could reach the public repo.** `.gitignore` has no entry for `*.apk`, `*.jks`, `*.keystore`, `.expo/` or the generated `android/` and `ios/` folders.
- **The default signing key is public (test).** Anyone could then sign a fake update. The app needs its own private key.
- **Split rules sit inside a web screen.** `typedNumber`, `sharesReopened`, `splitFormError`, `convertShares` and others are in `split.tsx:97-110` and `:489-573`. A copy could drift and split money differently.
- **Web, invite, share and email links open the website.** Nothing links them to an app today.
- **The server sleeps when idle.** It is on Render's free plan, so the first request can be slow. That must not look like "no internet".
- **Session renewal can be lost.** `server.ts:51-52` drops a renewed cookie on ordinary API calls. At launch, finish the session check before other requests.
- **Old APKs live on.** There is no update channel, so API changes must stay compatible while an APK is in use.

**Nits**

- Theme colours use `oklch` in `packages/ui/src/styles/globals.css`; convert them to hex for the app. Mint appears only in dark mode, so "same look" means the same colours per theme.
- The app may show as "Unknown device". Send a fixed device name (platform and model). Leave the app version out, or each update would trigger a "new sign-in" email (`auth-emails.ts:104`).
- `window.confirm` is used in seven places; native alerts work differently, so those flows need rewriting.
- Stop the 30-second checks while the app is in the background, and refresh when it returns, so "Email not verified" clears.
- Friends behind one mobile network share login limits. Show the "too many tries" message.

### Definitions

**Draft.** A draft is not a saved bill and is never sent by itself.

| Event                                                               | Result                               |
| ------------------------------------------------------------------- | ------------------------------------ |
| Back, tab change, failed save, app closed by Android, phone restart | The new-bill draft comes back        |
| Login expires                                                       | Kept, shown only to the same account |
| Sign out                                                            | Warn first, then delete              |
| Another account logs in                                             | Never sees it                        |
| Bill fully saved, or "Discard"                                      | Deleted                              |

- It stores the raw typed text, all choices, the bill ID and the "saved without all photos" state.
- Photos come back if the phone still has the files. Otherwise the app says "Add your photos again".
- Edits to existing bills are not restored after the app is closed, because an old copy could overwrite newer changes. The app asks before leaving an unsaved edit.

**Clear error.** It says what failed, what is safe and what to do, and stays next to the button. Example: "No internet. Your bill isn't saved yet, but it's kept on this phone. Try again." After about 5 seconds of waiting, show "Waking up Splinzu. This can take a minute."

## Goals vs. Non-Goals

### In-Scope Goals

- Every action in the table above, working on Android and written for iOS too.
- The same colours, fonts, wording, light, dark and system themes. Icons come from one native icon set.
- Bill maths and form rules shared through `packages/core`, not copied.
- The draft and error rules above, and no duplicate bills.
- Accessibility: labels carried over, large text usable, touch areas of at least 44 px, errors read aloud.
- Android Back works in this order: close a pop-up, confirm an unsaved edit, go back, then exit.
- A signed APK that installs over an older one. The app version shows on the Profile screen.
- The website and its signed-in users are unaffected.

### Out-of-Scope Non-Goals

- Saving bills offline or sending them later.
- App stores, automatic updates, or Expo's cloud build service.
- An installable iOS app. The checks prove only that the code type-checks, passes tests and bundles; login, camera and layout on an iPhone stay untested.
- Push notifications. Alerts update while the app is open, as on the website.
- Opening web links directly in the app (see decision 2).
- Browser-only parts: PWA install, tablet and desktop layouts, hover effects.
- New features the website lacks.

## Alternatives Weighed

| Alternative                                                    | Verdict                                     | Technical reason                                                                                                                                                                                                                                                                                   |
| -------------------------------------------------------------- | ------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Website inside an app shell (WebView)                          | Rejected                                    | Least code, but not native screens, and Google blocks login inside embedded web views **(test)**                                                                                                                                                                                                   |
| NativeWind, to reuse the web's style classes                   | Rejected                                    | Web components depend on the browser, hover and custom CSS, so little would carry over, and it adds build risk on a new Expo version                                                                                                                                                               |
| Shared package for API hooks                                   | Rejected                                    | Two React versions could end up in one app, and the live website would need refactoring. Copy the thin data layer; both copies use types from `packages/core`                                                                                                                                      |
| Expo login plugin plus an `auth.ts` change (the original idea) | Fallback                                    | Works around the `Origin` check, but its Google login can expose the session, and it adds a production dependency. If used, pin it to the `better-auth` version and add `splinzu://` only in `trustedOrigins`. Never use `CLIENT_ORIGINS`, which also controls CORS, photo storage and email links |
| Plain login client, fixed `Origin`, native Google login        | **Preferred, if the first stage proves it** | No login change on the API; the session never passes through an app address                                                                                                                                                                                                                        |
| Warning text instead of a bill ID for retries                  | Fallback                                    | No API change, but it relies on the user checking. The bill ID uses the database's own uniqueness and is a small change                                                                                                                                                                            |
| Building in the current folder, or using `subst`               | Rejected                                    | Spaces and long paths break native builds, and tools can resolve `subst` back to the real path **(test)**                                                                                                                                                                                          |
| Pointing the app at `packages/core` source files               | Rejected                                    | Its imports end in `.js`, which would need a custom resolver. Use the built `dist` and build core first                                                                                                                                                                                            |

## Key Decisions & Staging for Next Steps

### Decisions only the user can make

1. **Google login.** Can you create an Android login entry in Google Cloud Console, using the package name and key fingerprint we give you? It takes a few steps and only the account owner can do it. _Recommended: yes._ If not, the app uses the Expo plugin, needs the `auth.ts` change, and carries the session risk described above.
2. **Links.** Should invite and shared-bill links open the app? _Recommended: no for the first version._ They keep opening the website, where they work today, though invites may need a separate login there. Android links could be added later with one file on the website; iOS needs an Apple developer account.
3. **Signing key.** Where will you keep a backup of the key file and its password? If it is lost, people must uninstall the app before they can update.

### Decisions proposed for the design

- Add the optional bill ID to the API (B1). This is a second, small production change that the original idea did not mention.
- Email links always point to the website, never to `splinzu://`.
- Put screens in `apps/mobile/src/app`, so cached checks notice changes. Do not name scripts `dev` or `build`, or the root commands will run them.
- Keep Gradle out of CI.

### Stages

Each stage must pass before the next starts. Every push to main redeploys production, so pushes are kept few.

| Stage                        | Work                                                                                                                                                                                   | Done when                                                                                                                                                  |
| ---------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1. Prove it (nothing pushed) | Empty Expo app using `packages/core`, built from the short path and signed with the private key. Test login, Google login, app restart, photo loading and sign-out against a local API | The APK runs on a real Android phone; login, `Origin` and photo questions are answered; the iOS bundle exports                                             |
| 2. Protect production        | `.gitignore` entries first. Install only the needed packages in `Dockerfile` and `render.yaml`                                                                                         | `docker build .`, `pnpm verify` and CI pass. Render's own dashboard setting is checked, as it may override the file                                        |
| 3. API changes, pushed alone | Bill ID, plus the login or photo change only if stage 1 showed a need                                                                                                                  | API tests and `pnpm e2e:isolated` pass. After deploy, an existing web session, password login and Google login still work. To undo: revert that one commit |
| 4. Share the rules           | Move the pure split, stats, balance and text functions to `packages/core`                                                                                                              | Website tests pass with no change in behaviour                                                                                                             |
| 5. App base                  | Theme, API client, login, tabs, error screens                                                                                                                                          | Password, code and Google login work on a phone, and survive a restart                                                                                     |
| 6. Bills and groups          | Home, groups, bill form, draft, photos, sharing                                                                                                                                        | Draft and duplicate tests pass with airplane mode, a closed app, an expired login and a lost reply                                                         |
| 7. Everything else           | Friends, notifications, stats, profile, shared bill                                                                                                                                    | Every row in the feature table is ticked, each with a named check                                                                                          |
| 8. Hand over                 | Final signed APK                                                                                                                                                                       | `apksigner` shows the private key; a newer APK installs over an older one and stays logged in; no APK or key is in git                                     |

### Not yet known

- Whether Expo SDK 58 works with this repo's TypeScript 7 and pnpm 12. If an Expo tool fails, pin an older TypeScript in `apps/mobile` only.
- Whether a matching version of the Expo login plugin exists (needed only for the fallback).
- Which photo storage production uses, and the live Render and Google settings.
- How currency text looks on the phone's JavaScript engine compared with the website.
