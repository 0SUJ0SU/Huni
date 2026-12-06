import "server-only";
import { drizzleAdapter } from "@better-auth/drizzle-adapter";
import { APIError, betterAuth } from "better-auth";
import { nextCookies } from "better-auth/next-js";
import { organization } from "better-auth/plugins/organization";
import { ensureSafeAppRole, getAppDb } from "../db/app-client";
import * as authSchema from "../db/schema/auth";
import { sendEmail } from "../email/send";
import { resetPasswordEmail, verifyEmail } from "../email/templates";
import { organizationSchemaOptions, userAdditionalFields } from "./schema-options";

const baseURL = process.env.BETTER_AUTH_URL;
const secureCookies = baseURL?.startsWith("https://") ?? process.env.NODE_ENV === "production";

const google =
  process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET
    ? { google: { clientId: process.env.GOOGLE_CLIENT_ID, clientSecret: process.env.GOOGLE_CLIENT_SECRET } }
    : {};

/** Counts the owners of an org through Better Auth's adapter. */
async function ownerCount(organizationId: string): Promise<number> {
  const ctx = await auth.$context;
  return ctx.adapter.count({
    model: "member",
    where: [
      { field: "organizationId", value: organizationId },
      { field: "role", value: "owner" },
    ],
  });
}

const oneOwnerOnly = () => APIError.from("FORBIDDEN", { code: "ONE_OWNER_PER_ORG", message: "An organization has exactly one owner" });

export const auth = betterAuth({
  baseURL,
  secret: process.env.BETTER_AUTH_SECRET,
  database: drizzleAdapter(getAppDb(), { provider: "pg", schema: authSchema }),
  telemetry: { enabled: false },

  user: { additionalFields: userAdditionalFields },

  emailAndPassword: {
    enabled: true,
    requireEmailVerification: true,
    minPasswordLength: 8,
    revokeSessionsOnPasswordReset: true,
    async sendResetPassword({ user, url }) {
      await sendEmail(user, resetPasswordEmail({ name: user.name, url }));
    },
  },

  emailVerification: {
    sendOnSignUp: true,
    sendOnSignIn: true,
    autoSignInAfterVerification: true,
    async sendVerificationEmail({ user, url }) {
      await sendEmail(user, verifyEmail({ name: user.name, url }));
    },
  },

  socialProviders: google,

  account: {
    // No trusted providers: Better Auth links a Google account to an existing
    // user only when Google reports the email as verified.
    accountLinking: { enabled: true, trustedProviders: [], allowDifferentEmails: false },
  },

  advanced: {
    useSecureCookies: secureCookies,
    defaultCookieAttributes: { sameSite: "lax", secure: secureCookies, httpOnly: true },
  },

  plugins: [
    organization({
      ...organizationSchemaOptions,
      allowUserToCreateOrganization: true,
      organizationHooks: {
        // Runs for the creator too, so the first owner is allowed and any later one refused.
        async beforeAddMember({ member }) {
          if (member.role === "owner" && (await ownerCount(member.organizationId)) > 0) throw oneOwnerOnly();
        },
        async beforeUpdateMemberRole({ member, newRole }) {
          if (member.role === "owner" || newRole.split(",").includes("owner")) throw oneOwnerOnly();
        },
        async beforeCreateInvitation({ invitation }) {
          if (invitation.role.split(",").includes("owner")) throw oneOwnerOnly();
        },
      },
    }),
    nextCookies(),
  ],
});

export type Auth = typeof auth;

/**
 * Better Auth connects as app_user through the app client, so the boot guard
 * runs before its first query, as it does for withOrg(). Call before any
 * auth.api call in request code; the route handler wraps it in.
 */
export function ensureAuthReady(): Promise<void> {
  return ensureSafeAppRole();
}
