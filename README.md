# Bill Splitter

A monorepo application for splitting bills among friends and groups.

## Tech Stack

| Layer                 | Technology                       |
| --------------------- | -------------------------------- |
| Web                   | Vite + React + TanStack Router   |
| API                   | Fastify + TypeScript + Mongoose  |
| Database              | MongoDB                          |
| Shared                | Shared types & utilities package |
| Build & Orchestration | Turborepo                        |
| Linter                | oxlint                           |
| Formatter             | oxfmt                            |
| Package Mgr           | pnpm (workspaces)                |

## Project Structure

```
bill-splitter/
├── apps/
│   ├── web/               # Vite + React + TanStack Router
│   ├── api/               # Fastify API server
│   └── mobile/            # Expo (React Native) app for Android and iOS
├── packages/
│   ├── core/              # Shared types, constants, utilities
│   └── ui/                # Shared UI component library
├── package.json           # Root workspace config (delegates to Turborepo)
├── turbo.json             # Turborepo task pipeline & caching
├── pnpm-workspace.yaml    # pnpm workspace definition
├── tsconfig.base.json     # Shared TypeScript config
├── oxlint.config.ts       # Linter config
└── .oxfmtrc.json          # Formatter config
```

## Getting Started

### Prerequisites

- [Node.js](https://nodejs.org/) >= 20
- [pnpm](https://pnpm.io/) >= 10
- [MongoDB](https://www.mongodb.com/) (local or Atlas)

### Install

```bash
pnpm install
```

Copy `.env.example` to `.env` and set `MONGODB_URI` for your MongoDB instance. The example
value matches the local database from `docker compose -f docker-compose.local.yml up -d`.
Set `BETTER_AUTH_SECRET` to a securely generated value of at least 32 characters.
For Google sign-in, create a Web OAuth client and set `GOOGLE_CLIENT_ID` and
`GOOGLE_CLIENT_SECRET`. Register `http://localhost:4000/api/auth/callback/google`
as an authorized redirect URI for local development.
Friend requests and group invites are emailed through [Brevo](https://www.brevo.com) when
`BREVO_API_KEY` is set (sender: `EMAIL_FROM`, a verified Brevo sender and required with the key; links point at `CLIENT_ORIGIN`); without it the
API logs each email instead of sending it.

Receipt and profile photos are stored with the provider `PHOTO_STORAGE` names. Without a configured
provider they stay in MongoDB; in production the API refuses to start without one.

- `cloudinary` (default): [Cloudinary](https://cloudinary.com), once `CLOUDINARY_CLOUD_NAME`,
  `CLOUDINARY_API_KEY` and `CLOUDINARY_API_SECRET` are set.
- `s3`: any S3-compatible server, such as [VaultS3](https://github.com/Kodiqa-Solutions/VaultS3),
  which `docker-compose.local.yml` runs. Set `S3_ENDPOINT`, `S3_BUCKET`, `S3_ACCESS_KEY` and
  `S3_SECRET_KEY` (and `S3_REGION` if it isn't `us-east-1`). Use a bucket of its own: at startup the
  API replaces its CORS rules. Browsers connect to the endpoint directly, so in production it needs
  a public `https` address.

The API checks access and signs; browsers then upload to and load from the provider directly, and
MongoDB keeps only each photo's metadata. After choosing a provider, run `pnpm photos:migrate` once to
move the photos already in MongoDB. It does not move photos between providers, and photos can only be
shown while their own provider is configured. To add a provider, implement `PhotoStorage` in
`apps/api/src/photo-storage.ts`.

### Development

```bash
# Start both web and api in parallel
pnpm dev

# Start only the web app
pnpm dev:web

# Start only the API server
pnpm dev:api
```

### Demo data

With MongoDB running and the API environment configured, create a login-ready demo account with
representative bills, groups, currencies, split modes, and settlement states:

```bash
pnpm demo:seed
```

Sign in with `demo@splitly.local` / `SplitlyDemo123!`. The command is repeatable and replaces only
this fixed demo account's data. Remove it without affecting other users with:

```bash
pnpm demo:clear
```

Both commands refuse to run when `NODE_ENV=production` or `MONGODB_URI` points anywhere other than
`localhost`, `127.0.0.1` or `[::1]`, because the demo password is public. Add `--force` only for a
disposable non-local database: `pnpm demo:seed --force`.

### Build

```bash
# Topological build orchestrated with caching by Turborepo
pnpm build
```

### Test

```bash
# Parallel workspace tests orchestrated by Turborepo
pnpm test

# The tests that need a real database or photo server are skipped, without failing, unless these are
# set (values for docker-compose.local.yml). CI always runs them.
MONGODB_URI_TEST=mongodb://127.0.0.1:27018 S3_ENDPOINT_TEST=http://localhost:9000 pnpm test

# Test coverage across monorepo packages
pnpm test:coverage

# All browser tests, in their own database, without email or photo storage.
# Needs only MongoDB; CI runs it before each deploy.
pnpm e2e:isolated
```

### Android app

The app in `apps/mobile` uses the live website's API; set `EXPO_PUBLIC_WEB_ORIGIN` to use another.

From the repo root, `pnpm mobile:android` opens it in a running Android emulator, and `pnpm mobile:ios`
shows a code to scan with a phone that has Expo Go.

To try it on an iPhone or Android phone against your local API, put `http://<this PC's Wi-Fi address>:3000`
in `CLIENT_ORIGINS`, run `pnpm dev`, then in `apps/mobile` run
`EXPO_PUBLIC_WEB_ORIGIN=http://<the same address>:3000 pnpm ios` and scan the code with Expo Go.
An iPhone also needs Expo Go and `npx expo login` on the same Expo account. Google sign-in doesn't work in Expo Go.
Building needs JDK 17 (`JAVA_HOME`), the Android SDK (`ANDROID_HOME`) and a signing key: `release.jks`
and `signing.properties` (`storePassword`, `keyAlias`) in `~/.splinzu`, or the folder in
`SPLINZU_KEYS`. Never commit them: only the same key can update an installed app. The key's SHA-1
must also be registered as an Android OAuth client for Google sign-in. On Windows, build from a
clone at a short path without spaces, such as `C:\s`, and add `nodeLinker: hoisted` to that clone's
`pnpm-workspace.yaml` before `pnpm install`: pnpm's usual folders go over Windows' path limit.

```bash
# Makes apps/mobile/splinzu-<version>.apk, which runs on 64-bit and 32-bit phones
pnpm mobile:apk

# Smaller files for one phone type: splinzu-<version>-<type>.apk (Git Bash)
ABIS=arm64-v8a pnpm mobile:apk   # 64-bit phones
ABIS=armeabi-v7a pnpm mobile:apk # older 32-bit phones
```

Before each release, raise `version` and `android.versionCode` in `apps/mobile/app.json`.

### Typecheck

```bash
# Typecheck all packages
pnpm typecheck
```

### Lint & Format

```bash
# Lint
pnpm lint
pnpm lint:fix

# Format
pnpm fmt
pnpm fmt:check
```

## Packages

### `@bill-splitter/web`

React SPA powered by Vite and TanStack Router for file-based routing.

### `@bill-splitter/api`

Fastify REST API server with TypeScript.

### `@bill-splitter/mobile`

Expo Router app for Android and iOS. Its bill rules come from `core`; its API calls too (`core/api-client`), shared with the web app.

### `@bill-splitter/core`

Shared TypeScript types, constants, and utility functions used by both apps, and the API calls the web and phone apps share.
