/**
 * pnpm db:migrate
 *
 * Applies the SQL migrations in drizzle/ to the branch in DATABASE_URL_ADMIN
 * (on Vercel, the integration's owner URL for that environment's branch).
 * Runs in the Vercel build before `next build`, and in CI on the ci/<run-id>
 * branch.
 */
import { existsSync } from "node:fs";
import path from "node:path";
import { migrate } from "drizzle-orm/neon-serverless/migrator";
import { closeAdminPool, getAdminDb } from "../admin-client";
import { adminDatabaseUrl } from "../env";

const migrationsFolder = path.resolve(process.cwd(), "drizzle");

async function main() {
  const host = new URL(adminDatabaseUrl()).hostname;
  if (!existsSync(path.join(migrationsFolder, "meta", "_journal.json"))) {
    console.log("No migrations yet; nothing to apply.");
    return;
  }
  console.log(`Applying migrations to ${host}`);
  await migrate(getAdminDb(), { migrationsFolder });
  console.log("Migrations applied.");
}

main()
  .catch((error: unknown) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => closeAdminPool());
