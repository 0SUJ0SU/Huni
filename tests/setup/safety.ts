/**
 * Tests write to and delete from the database, so they must never run against
 * `main` (production and the live demo). Locally they use `dev`, and in CI a
 * temporary ci/<run-id> branch.
 */
const admin = process.env.DATABASE_URL_ADMIN;
const main = process.env.DATABASE_URL_ADMIN_MAIN;

if (admin && main && new URL(admin).hostname === new URL(main).hostname) {
  throw new Error("DATABASE_URL_ADMIN points at the main branch. Tests only run against dev or a CI branch.");
}
