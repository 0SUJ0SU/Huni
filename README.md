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
| `ci/<run-id>` | One CI run | Deleted at the end of the run |
| `preview/<git-branch>` | One Vercel preview | Deleted with the git branch |

CI stops with a clear error when the project reaches 9 branches. If that happens, delete stale `preview/*` or `ci/*` branches in the Neon console.

## 2. The `app_user` role

The app never connects as the branch owner. It connects as `app_user`, which has no `BYPASSRLS`, so row-level security applies to every query. The app refuses to start if it finds itself connected as the owner.

1. Choose a strong password for `app_user` and put it in `APP_DB_PASSWORD` (step 3).
2. Create the role on `main`, then on `dev` (it already existed before the role, so it needs its own run):

   ```sh
   pnpm db:setup-role DATABASE_URL_ADMIN_MAIN   # main
   pnpm db:setup-role                           # the branch in DATABASE_URL_ADMIN (dev)
   ```

   Branches made after this copy the role automatically. The script is safe to run again; it resets the role's attributes and password and checks it has no superuser, `BYPASSRLS`, `CREATEROLE`, `CREATEDB` or `REPLICATION`.
3. Run the migrations on `dev`:

   ```sh
   pnpm db:migrate
   ```

## 3. Environment variables

Copy `.env.example` to `.env.local` and fill it in. `.env.local` is never committed.

| Variable | Local (`.env.local`) | Vercel | What it is |
|---|---|---|---|
| `DATABASE_URL_ADMIN` | `dev` owner URL | Production: `main` owner URL. Previews: leave unset (falls back to the Neon integration's `DATABASE_URL_UNPOOLED`) | Owner role. Migrations, cron, demo clone and cleanup only |
| `DATABASE_URL_ADMIN_MAIN` | `main` owner URL | Not needed | Only for `db:setup-role` on main. Tests refuse to run if `DATABASE_URL_ADMIN` points at the same host |
| `DATABASE_URL_APP` | Leave empty | Leave unset | `app_user` URL. When empty it's built from the admin URL's host and `APP_DB_PASSWORD` |
| `APP_DB_PASSWORD` | The `app_user` password | Same | |
| `BETTER_AUTH_SECRET` | `openssl rand -base64 32` | A different random value per environment | Signs sessions and the demo cookie |
| `BETTER_AUTH_URL` | `http://localhost:3000` | Production: the production URL. Previews: see step 7 | Base URL for auth links and callbacks |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | From step 5 | Same | Google sign-in. Leave both empty to turn it off |
| `EMAIL_TRANSPORT` | `log` | Leave unset | `log` writes emails to `.mail/`; `smtp` sends through Gmail. Unset means `smtp` on Vercel, `log` elsewhere |
| `GMAIL_USER`, `GMAIL_APP_PASSWORD` | From step 4 | Same | Sending account |
| `CRON_SECRET` | Any random value | A random value | Vercel Cron sends it as a bearer token to `/api/cron/daily` |
| `NEXT_PUBLIC_SENTRY_DSN` | From step 6 | Same | Leave empty to turn Sentry off |
| `SENTRY_ORG`, `SENTRY_PROJECT` | `huni-9m`, `huni` | Same | |
| `SENTRY_AUTH_TOKEN` | From step 6 | Same | Uploads source maps during the Vercel build |
| `NEON_API_KEY`, `NEON_PROJECT_ID` | Optional | Not needed | Used by CI to create and delete `ci/*` branches |
| `FEATURE_INDONESIAN` | Leave empty | Leave unset | `1` turns on Indonesian and the language row in Account (Phase 6). Off, everyone gets English |
| `FEATURE_JOIN` | Leave empty | Leave unset | `1` turns on "I have a code from my kos" (Phase 1) |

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
2. **OAuth consent screen**: user type External, app name Huni, your support email. Scopes: `openid`, `email`, `profile`. Publish it when you're ready for people outside your test users.
3. **Credentials → Create credentials → OAuth client ID**, type **Web application**:
   - Authorized JavaScript origins: `http://localhost:3000` and the production URL
   - Authorized redirect URIs: `http://localhost:3000/api/auth/callback/google` and `https://<production-domain>/api/auth/callback/google`
4. Copy the client ID and secret into `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`.

Google doesn't accept wildcard redirect URIs, so Google sign-in only works on URLs you list. For previews, either add a stable preview domain or leave the Google variables unset there (email sign-in and the demo still work).

## 6. Sentry

1. In Sentry, the org is `huni-9m` and the project `huni` (platform Next.js).
2. Copy the project's DSN (**Settings → Projects → huni → Client Keys**) into `NEXT_PUBLIC_SENTRY_DSN`.
3. Create an **organization auth token** (**Settings → Developer Settings → Organization Tokens**) and put it in `SENTRY_AUTH_TOKEN`. The build uses it to upload source maps, which are then deleted from the output, never served.
4. Check events arrive: run `pnpm dev`, open <http://localhost:3000/api/dev/sentry-test>, and look for "Sentry test error from development" in Sentry. On a preview, the same URL throws. In production it's a 404 unless you send the cron secret:

   ```sh
   curl -H "Authorization: Bearer $CRON_SECRET" https://<production-domain>/api/dev/sentry-test
   ```

Events carry no user, no email addresses and no names; org ids are hashed.

## 7. Vercel

1. Import the GitHub repo into Vercel (Hobby plan). Framework: Next.js. `vercel.json` already sets the install and build commands, the `sin1` region and the daily cron (19:00 UTC, 02:00 WIB).
2. Install Neon's Vercel integration and connect it to the Neon project, with preview branches enabled. Each preview then gets its own `preview/<git-branch>` Neon branch, migrated by its own build.
3. Add the environment variables from step 3 for **Production** and **Preview**.
4. `BETTER_AUTH_URL` on previews: each preview has its own URL. Leave it unset there so the origin comes from the request, and check sign-in on the first preview.
5. Deploy. The build runs `pnpm db:migrate` against that environment's branch, then `next build`.
6. After the first production deploy, check:
   - **Settings → Functions** shows region `sin1`
   - **Settings → Cron Jobs** lists `/api/cron/daily`
   - a test error from production and from a preview arrives in Sentry (step 6)

## 8. GitHub Actions

CI (`.github/workflows/ci.yml`) runs typecheck, lint, the migration check, all tests against a fresh `ci/<run-id>` Neon branch, the build and Playwright. Add these repository secrets:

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
| `pnpm test:e2e` | Playwright |
| `pnpm db:generate` | Generate a migration after a schema change (commit `drizzle/`) |
| `pnpm auth:generate` | Regenerate the Better Auth schema after changing `src/server/auth/schema-options.ts` |
| `pnpm email:send-test <address>` | Send one real email through Gmail |
| `pnpm demo:measure` | Time demo clone and reuse on `dev` |
