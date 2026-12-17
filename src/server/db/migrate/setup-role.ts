/**
 * pnpm db:setup-role [ENV_VAR]
 *
 * Creates (or updates) the app_user role on a branch, using the owner URL in
 * ENV_VAR (default DATABASE_URL_ADMIN) and the password in APP_DB_PASSWORD.
 * Run it once on `main`. Branches made afterwards copy the role. Safe to run
 * again: it only resets the attributes and password.
 *
 * Table grants, default privileges and policies live in the migrations, so
 * every branch gets them.
 */
import { Pool } from "@neondatabase/serverless";
import { APP_ROLE } from "../env";

function quoteLiteral(value: string): string {
  return `'${value.replaceAll("'", "''")}'`;
}

async function main() {
  const envVar = process.argv[2] ?? "DATABASE_URL_ADMIN";
  const url = process.env[envVar];
  const password = process.env.APP_DB_PASSWORD;
  if (!url) throw new Error(`${envVar} is not set`);
  if (!password || password.length < 16) throw new Error("APP_DB_PASSWORD must be at least 16 characters");

  const pool = new Pool({ connectionString: url, max: 1 });
  const client = await pool.connect();
  try {
    const host = new URL(url).hostname;
    const { rows } = await client.query<{ db: string; user: string }>(
      `select current_database() as db, current_user as "user"`,
    );
    const { db, user } = rows[0]!;
    console.log(`Setting up ${APP_ROLE} on ${host}/${db} as ${user}`);

    await client.query("begin");
    const exists = await client.query(`select 1 from pg_roles where rolname = $1`, [APP_ROLE]);
    if (exists.rowCount === 0) {
      await client.query(`create role ${APP_ROLE} login`);
      console.log(`Created role ${APP_ROLE}`);
    }
    // Neon's owner role isn't a superuser, so it may only set attributes it holds
    // itself (no BYPASSRLS, REPLICATION). New roles default to none of them, and
    // the check below fails if the role somehow has any.
    // The password can't be a bind parameter in ALTER ROLE.
    await client.query(`alter role ${APP_ROLE} with login password ${quoteLiteral(password)}`);
    await client.query(`grant connect on database "${db.replaceAll('"', '""')}" to ${APP_ROLE}`);
    await client.query(`grant usage on schema public to ${APP_ROLE}`);

    const check = await client.query<{
      rolbypassrls: boolean;
      rolsuper: boolean;
      rolcreaterole: boolean;
      rolcreatedb: boolean;
      rolreplication: boolean;
      rolcanlogin: boolean;
    }>(
      `select rolbypassrls, rolsuper, rolcreaterole, rolcreatedb, rolreplication, rolcanlogin
         from pg_roles where rolname = $1`,
      [APP_ROLE],
    );
    const attrs = check.rows[0]!;
    const unsafe = Object.entries(attrs).filter(([k, v]) => k !== "rolcanlogin" && v);
    if (unsafe.length || !attrs.rolcanlogin) {
      throw new Error(`${APP_ROLE} has unsafe attributes: ${JSON.stringify(attrs)}`);
    }
    await client.query("commit");
    console.log(`${APP_ROLE}:`, attrs);
  } catch (error) {
    await client.query("rollback").catch(() => {});
    throw error;
  } finally {
    client.release();
    await pool.end();
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
