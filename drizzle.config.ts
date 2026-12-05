import { defineConfig } from "drizzle-kit";

export default defineConfig({
  dialect: "postgresql",
  schema: "./src/server/db/schema/*.ts",
  out: "./drizzle",
  casing: "snake_case",
  strict: true,
  verbose: true,
  // app_user is created by `pnpm db:setup-role`, not by migrations.
  entities: { roles: { provider: "neon" } },
  dbCredentials: {
    url: process.env.DATABASE_URL_ADMIN ?? "",
  },
});
