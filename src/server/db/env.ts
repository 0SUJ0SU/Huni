/**
 * Database URLs for the current environment (spec section 4).
 *
 * - DATABASE_URL_ADMIN: the branch owner. Migrations, seeding, cron, demo cloning.
 *   On Vercel previews, Neon's integration provides the owner URL as
 *   DATABASE_URL_UNPOOLED / DATABASE_URL, so those are the fallbacks.
 * - DATABASE_URL_APP: app_user on the same branch. When it isn't set (previews,
 *   CI), it is composed from the admin URL's host plus the app_user credentials.
 */

export const APP_ROLE = "app_user";

type Env = Partial<Record<string, string | undefined>>;

function required(name: string, value: string | undefined): string {
  if (!value) throw new Error(`${name} is not set`);
  return value;
}

export function adminDatabaseUrl(env: Env = process.env): string {
  return required(
    "DATABASE_URL_ADMIN",
    env.DATABASE_URL_ADMIN || env.DATABASE_URL_UNPOOLED || env.DATABASE_URL,
  );
}

/** Same host, port, database and options as `adminUrl`, with app_user's credentials. */
export function composeAppUrl(adminUrl: string, password: string, role: string = APP_ROLE): string {
  const url = new URL(adminUrl);
  url.username = role;
  url.password = password;
  return url.toString();
}

export function appDatabaseUrl(env: Env = process.env): string {
  if (env.DATABASE_URL_APP) return env.DATABASE_URL_APP;
  return composeAppUrl(adminDatabaseUrl(env), required("APP_DB_PASSWORD", env.APP_DB_PASSWORD));
}
