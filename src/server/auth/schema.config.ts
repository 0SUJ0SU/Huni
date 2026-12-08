/**
 * Config used only by `pnpm auth:generate` to write src/server/db/schema/auth.ts.
 * It has no database connection; the real config is better-auth.ts.
 */
import { drizzleAdapter } from "@better-auth/drizzle-adapter";
import { betterAuth } from "better-auth";
import { organization } from "better-auth/plugins/organization";
import { drizzle } from "drizzle-orm/neon-serverless";
import { organizationSchemaOptions, rateLimitSchemaOptions, userAdditionalFields } from "./schema-options";

export const auth = betterAuth({
  database: drizzleAdapter(drizzle.mock(), { provider: "pg" }),
  user: { additionalFields: userAdditionalFields },
  rateLimit: rateLimitSchemaOptions,
  plugins: [organization(organizationSchemaOptions)],
  telemetry: { enabled: false },
});
