# Huni

A multi-tenant SaaS for managing kos in Indonesia.

Next.js 16, Neon Postgres with row-level security, Better Auth, Drizzle, Sentry, Vercel. Everything runs on free tiers.

## Requirements

- Node.js 24 or later
- pnpm 12 (`corepack enable` picks up the version in `package.json`)
- Accounts: Neon, Vercel, Sentry, Google Cloud, and a Gmail account for sending email

## 1. Neon

1. Create a Neon project in **AWS Asia Pacific (Singapore)**, `ap-southeast-1`. Vercel functions run in `sin1` next to it (`vercel.json`).
2. The default branch is `main` (production and the live demo). Create a second branch, `dev`, for local development.
3. Copy the **owner** connection string of each branch (role `neondb_owner`). Use the direct (unpooled) one.

The Free plan allows 10 branches per project, counting `main`. They're used like this:

| Branch | Used by | Lifetime |
|---|---|---|
| `main` | Production, the live demo | Permanent |
| `dev` | Local development and local tests | Permanent |
| `ci/<run-id>-<job>` | One CI test job, three per run | Deleted at the end of the job |
| `preview/<git-branch>` | One Vercel preview | Deleted with the git branch |

CI stops with a clear error when there isn't room for a run's three branches, so with more than 7 in the project. If that happens, delete stale `preview/*` or `ci/*` branches in the Neon console.

## 2. The `app_user` role

The app never connects as the branch owner. It connects as `app_user`, which has no `BYPASSRLS`, so row-level security applies to every query. The app refuses to start if it finds itself connected as the owner.

1. Choose a strong password for `app_user` and put it in `APP_DB_PASSWORD` (step 3).
2. Create the role on `main`, then on `dev` (it already existed before the role, so it needs its own run):

   ```sh
   pnpm db:setup-role DATABASE_URL_ADMIN_MAIN   # main
   pnpm db:setup-role                           # the branch in DATABASE_URL_ADMIN (dev)
   ```

   Branches made after this copy the role automatically. The script is safe to run again. It resets the role's attributes and password and checks it has no superuser, `BYPASSRLS`, `CREATEROLE`, `CREATEDB` or `REPLICATION`.
3. Run the migrations on `dev`:

   ```sh
   pnpm db:migrate
   ```

## 3. Environment variables

Copy `.env.example` to `.env.local` and fill it in. `.env.local` is never committed.

| Variable | Local (`.env.local`) | Vercel Production | Vercel Preview | What it is |
|---|---|---|---|---|
| `DATABASE_URL_ADMIN` | `dev` owner URL | `main` owner URL (direct, role `neondb_owner`) | **Never set.** Falls back to the Neon integration's `DATABASE_URL_UNPOOLED`, the preview's own branch. Set here, every preview would migrate and write to `main` | Owner role. Migrations, cron, demo clone and cleanup only |
| `DATABASE_URL_ADMIN_MAIN` | `main` owner URL | Not needed | Not needed | Only for `db:setup-role` on main. Tests refuse to run if `DATABASE_URL_ADMIN` points at the same host |
| `DATABASE_URL_APP` | Leave empty | Leave unset | Leave unset | `app_user` URL. When empty it's built from the admin URL's host and `APP_DB_PASSWORD` |
| `APP_DB_PASSWORD` | The `app_user` password | Same | Same | Preview branches copy `app_user` from `main` |
| `BETTER_AUTH_SECRET` | `openssl rand -base64 32` | Its own random value | Its own random value | Signs sessions and the demo cookie |
| `BETTER_AUTH_URL` | `http://localhost:3000` | `https://<production-domain>`, no trailing slash | Leave unset: the origin comes from the request (step 7) | Base URL for auth links and callbacks |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | From step 5 | Same | Same | Google sign-in. Leave both empty to turn it off |
| `EMAIL_TRANSPORT` | `log` | Leave unset | Leave unset | `log` writes emails to `.mail/` and `smtp` sends through Gmail. Unset means `smtp` on Vercel, `log` elsewhere |
| `GMAIL_USER`, `GMAIL_APP_PASSWORD` | From step 4 | Same | Same | Sending account |
| `CRON_SECRET` | Any random value | `openssl rand -hex 32` | A different `openssl rand -hex 32` | Vercel Cron sends it as a bearer token to `/api/cron/daily`. It also opens `/api/dev/sentry-test` (step 6) |
| `NEXT_PUBLIC_SENTRY_DSN` | From step 6 | Same | Same | Leave empty to turn Sentry off |
| `SENTRY_ORG`, `SENTRY_PROJECT` | `huni-9m`, `huni` | Same | Same | |
| `SENTRY_AUTH_TOKEN` | From step 6 | Same | Same | Uploads source maps during the Vercel build |
| `STORAGE_DRIVER` | Leave empty | Leave unset | Leave unset | Where photos go: `blob` (Vercel Blob) or `memory` (kept in the server process, lost on restart). Unset means `blob` on Vercel, `memory` elsewhere |
| `BLOB_STORE_ID` | Not needed | Added by connecting the store (step 7) | Same | On Vercel the Blob SDK signs in with Vercel's OIDC token and this store id |
| `BLOB_READ_WRITE_TOKEN` | Only with `STORAGE_DRIVER=blob` | Added by connecting the store (step 7) | Same | The SDK's fallback when there's no OIDC token, and what a local run with `STORAGE_DRIVER=blob` uses |
| `BLOB_WEBHOOK_PUBLIC_KEY` | Not needed | Added by connecting the store (step 7) | Same | Unused. It's for direct browser uploads, and Huni uploads through its own route |
| `ENABLE_EXPERIMENTAL_COREPACK` | Not needed | `1` | `1` | Makes Vercel install the pnpm version pinned in `package.json` (`packageManager`) instead of picking one from the lockfile |
| `NEON_API_KEY`, `NEON_PROJECT_ID` | Optional | Not needed | Not needed | Used by CI to create and delete `ci/*` branches |
| `FEATURE_INDONESIAN` | Leave empty | Leave unset | Leave unset | `1` turns on Indonesian and the language row in Account (Phase 6). Off, everyone gets English |
| `FEATURE_JOIN` | `1` | `1` | `1` | `1` shows "I have a code from my kos" on No kos yet and "Join with a code" in Account. Invite links open either way |

Set for you on Vercel: `DATABASE_URL`, `DATABASE_URL_UNPOOLED` and the `PG*` variables by the Neon integration, and `VERCEL`, `VERCEL_ENV` and `VERCEL_GIT_COMMIT_SHA` by Vercel. Keep "Automatically expose System Environment Variables" on, since Sentry's environment and release come from them.

## 4. Gmail (sending email)

Verification and password-reset emails go out through Gmail SMTP from a dedicated account.

1. Use a Gmail account just for Huni, and turn on 2-Step Verification for it.
2. Go to <https://myaccount.google.com/apppasswords>, create an app password named "Huni", and copy the 16 characters.
3. Set `GMAIL_USER` to the address and `GMAIL_APP_PASSWORD` to the app password (no spaces).
4. Check it:

   ```sh
   pnpm email:send-test you@example.com
   ```

Gmail limits how much one account can send per day (about 500 messages), which is plenty for verification and reset emails. Nothing is ever sent to demo users or `.invalid` addresses.

## 5. Google sign-in

1. In Google Cloud Console, create a project (or reuse one) and open **APIs & Services**.
2. **OAuth consent screen** (Google now calls it **Google Auth Platform**): user type External, app name Huni, your support email. Scopes: `openid`, `email`, `profile`.
3. **Credentials → Create credentials → OAuth client ID**, type **Web application**:
   - Authorized JavaScript origins: `http://localhost:3000` and the production URL
   - Authorized redirect URIs: `http://localhost:3000/api/auth/callback/google` and `https://<production-domain>/api/auth/callback/google`
4. Copy the client ID and secret into `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`.

To let in people who aren't on your test user list, once `/privacy` is live in production:

1. Open **Google Auth Platform → Branding**. Set **Application home page** to `https://<production-domain>` and **Application privacy policy link** to `https://<production-domain>/privacy`.
2. Under **Authorized domains**, add `<production-domain>`. Fill in the developer contact email and save. Leave the logo empty, since adding one asks for Google's review.
3. Open **Google Auth Platform → Audience** and press **Publish app**, then confirm. The publishing status should say **In production**.
4. Sign in on production with a Google account that was never a test user.

The three scopes above aren't sensitive, so publishing needs no review. Google shows your domain on its consent screen instead of the name Huni until you ask it to verify the brand.

Google doesn't accept wildcard redirect URIs, so Google sign-in only works on URLs you list. For previews, either add a stable preview domain or leave the Google variables unset there (email sign-in and the demo still work).

## 6. Sentry

1. In Sentry, the org is `huni-9m` and the project `huni` (platform Next.js).
2. Copy the project's DSN (**Settings → Projects → huni → Client Keys**) into `NEXT_PUBLIC_SENTRY_DSN`.
3. Create an **organization auth token** (**Settings → Developer Settings → Organization Tokens**) and put it in `SENTRY_AUTH_TOKEN`. The build uses it to upload source maps, which are then deleted from the output, never served.
4. Check events arrive: run `pnpm dev`, open <http://localhost:3000/api/dev/sentry-test>, and look for "Sentry test error from development" in Sentry. On a preview or in production it's a 404 unless you send that environment's cron secret:

   ```sh
   curl -H "Authorization: Bearer $CRON_SECRET" https://<production-domain>/api/dev/sentry-test
   curl -H "Authorization: Bearer $PREVIEW_CRON_SECRET" https://<preview-url>/api/dev/sentry-test
   ```

Events carry no user, no email addresses and no names. Org ids are hashed.

## 7. Vercel

1. Import the GitHub repo into Vercel (Hobby plan). Framework: Next.js. `vercel.json` already sets the install and build commands, the `sin1` region and the daily cron (19:00 UTC, 02:00 WIB).
2. **Settings → Build and Deployment**: Node.js Version 24.x. **Settings → Deployment Protection**: turn off Vercel Authentication, so the preview link opens without a Vercel login.
3. Install Neon's Vercel integration (Link Existing Neon Account) and connect it to the Neon project: production on `main`, preview branches on, obsolete branches deleted with their git branch. Each preview then gets its own `preview/<git-branch>` Neon branch, made from `main` and migrated by its own build.
4. Add the environment variables from step 3 for **Production** and **Preview**.
5. `BETTER_AUTH_URL` on previews: each preview has its own URL. Leave it unset there so the origin comes from the request, and check sign-in on the first preview.
6. Google sign-in on previews: Google doesn't take wildcard redirect URIs, so add the branch alias, `https://<project>-git-<git-branch>-<team>.vercel.app/api/auth/callback/google` (and the host as a JavaScript origin). It stays the same across pushes to that branch. A deployment's own URL won't work with Google. While the consent screen is in Testing, only its test users can sign in.
7. **Blob store for photos:** **Storage → Create Database → Blob**. Pick **Private** access (it can't be changed later) and the Singapore region if it's offered. Connect it to the project for **Production** and **Preview** with the `BLOB` prefix, which adds `BLOB_STORE_ID`, `BLOB_READ_WRITE_TOKEN` and `BLOB_WEBHOOK_PUBLIC_KEY` to both. Huni's store is `huni-photos` in `sin1`. Production and previews share the one store. Uploads sit under their environment, `production/org/<orgId>/` or `preview/org/<orgId>/` (local runs and CI use `development/` and keep files in memory), and demo seed photos under `seed/`. The daily cron only runs on production and only cleans `production/`. Run `pnpm demo:upload-seed-photos` once after creating the store, and `pnpm storage:clear-preview` now and then to empty `preview/`. Photos are served only through `/api/checks/items/<itemId>/photo`, which checks who's asking.
8. Deploy. The build runs `pnpm db:migrate` against that environment's branch, then `next build`.
9. After the first production deploy, check:
   - **Settings → Functions** shows region `sin1`
   - **Settings → Cron Jobs** lists `/api/cron/daily`
   - a test error from production and from a preview arrives in Sentry (step 6)
   - **Storage** shows the Blob store as Private and connected to Production and Preview

## 8. GitHub Actions

CI (`.github/workflows/ci.yml`) runs typecheck, lint and the migration check first. Then three jobs run at once, each on its own fresh Neon branch: the unit and database tests, Playwright for the owner, tenant and caretaker screens, and the rest of Playwright. Add these repository secrets:

- `NEON_API_KEY`: a Neon API key (Account settings → API keys)
- `NEON_PROJECT_ID`: the project's ID (project settings)
- `APP_DB_PASSWORD`: the same `app_user` password

## Running locally

```sh
pnpm install
pnpm db:migrate      # migrate the dev branch
pnpm dev             # http://localhost:3000
```

| Command | What it does |
|---|---|
| `pnpm typecheck` | TypeScript |
| `pnpm lint` | ESLint, including the database-access guards |
| `pnpm test` | Vitest, against the `dev` branch (never `main`) |
| `pnpm test:e2e` | Playwright, on the production build (`pnpm build` first). A local run deletes the demos it made when it ends, only on `dev`. It asks Neon which branch the database is on, so it needs `NEON_API_KEY` and `NEON_PROJECT_ID` in `.env.local`. Without them the demos stay and expire |
| `pnpm db:generate` | Generate a migration after a schema change (commit `drizzle/`) |
| `pnpm auth:generate` | Regenerate the Better Auth schema after changing `src/server/auth/schema-options.ts` |
| `pnpm email:send-test <address>` | Send one real email through Gmail |
| `pnpm demo:measure` | Time demo clone and reuse on `dev` |
| `pnpm storage:clear-preview` | Delete every photo previews uploaded (`preview/` in the Blob store). Vercel Cron only runs on production, so nothing else cleans them. Needs `BLOB_READ_WRITE_TOKEN` in `.env.local`, copied from the project's Production variables. Production's files and `seed/` are never touched |
| `pnpm demo:upload-seed-photos` | Upload the demo's condition photos (`src/server/demo/seed-photos/`) to `seed/` in the Blob store. Uploads only what's missing, so running it again is safe. Needs `BLOB_READ_WRITE_TOKEN` in `.env.local`. Without Blob, launching a demo copies them into memory storage |
