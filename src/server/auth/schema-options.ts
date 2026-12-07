import type { BetterAuthOptions } from "better-auth";
import type { OrganizationOptions } from "better-auth/plugins/organization";
import { ac, roles } from "./roles";

/**
 * Everything in the Better Auth config that changes the database schema.
 * Shared by the real config (better-auth.ts) and the schema generator config
 * (schema.config.ts), so `pnpm auth:generate` always matches what runs.
 */

export const userAdditionalFields = {
  locale: { type: ["en", "id"], required: false, defaultValue: "en", input: true },
  theme: { type: ["system", "light", "dark"], required: false, defaultValue: "system", input: true },
  lastOrgId: { type: "string", required: false, input: false },
  isDemo: { type: "boolean", required: false, defaultValue: false, input: false },
} satisfies NonNullable<NonNullable<BetterAuthOptions["user"]>["additionalFields"]>;

export const organizationSchemaOptions = {
  ac,
  roles,
  creatorRole: "owner",
  schema: {
    organization: {
      additionalFields: {
        isDemo: { type: "boolean", required: false, defaultValue: false, input: false },
        demoExpiresAt: { type: "date", required: false, input: false },
      },
    },
  },
} satisfies OrganizationOptions;

/**
 * Rate limit counters live in the database (Better Auth's rateLimit table), so
 * every serverless instance shares them instead of each keeping its own in memory.
 */
export const rateLimitSchemaOptions = {
  storage: "database",
  modelName: "rateLimit",
} satisfies NonNullable<BetterAuthOptions["rateLimit"]>;
