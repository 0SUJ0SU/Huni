import "server-only";
import { getCurrentAdapter, tryGetCurrentAuthEndpointContext } from "@better-auth/core/context";
import { drizzleAdapter } from "@better-auth/drizzle-adapter";
import * as Sentry from "@sentry/nextjs";
import { APIError, betterAuth } from "better-auth";
import { nextCookies } from "better-auth/next-js";
import { organization } from "better-auth/plugins/organization";
import { ensureSafeAppRole, getAppDb } from "../db/app-client";
import * as authSchema from "../db/schema/auth";
import { sendEmail } from "../email/send";
import { existingAccountEmail, resetPasswordEmail, verifyEmail } from "../email/templates";
import { pickActiveOrg } from "./active-org";
import { liveMemberships, type MembershipRow } from "./member-standing";
import { MAX_PASSWORD, MIN_PASSWORD } from "./form-input";
import { SIGN_IN_EMAIL_PATH } from "./paths";
import { demoPlugin, demoSignInOnly, isDemoSignIn } from "./demo-plugin";
import { memberPrivacyPlugin } from "./member-privacy";
import { syncProfileName } from "../profiles/sync-name";
import { organizationSchemaOptions, rateLimitSchemaOptions, userAdditionalFields } from "./schema-options";

const baseURL = process.env.BETTER_AUTH_URL;
const secureCookies = baseURL?.startsWith("https://") ?? process.env.NODE_ENV === "production";

/** Whether "Continue with Google" is shown: only with both Google credentials set. */
export const googleEnabled = Boolean(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET);

const google =
  process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET
    ? { google: { clientId: process.env.GOOGLE_CLIENT_ID, clientSecret: process.env.GOOGLE_CLIENT_SECRET } }
    : {};

/**
 * Counts the owners of an org through Better Auth's adapter, inside the
 * current transaction when there is one (org creation in createOwnedOrg()).
 */
async function ownerCount(organizationId: string): Promise<number> {
  const ctx = await auth.$context;
  const adapter = await getCurrentAdapter(ctx.adapter);
  return adapter.count({
    model: "member",
    where: [
      { field: "organizationId", value: organizationId },
      { field: "role", value: "owner" },
    ],
  });
}

/**
 * Runs before every new session. Demo users only get one through demoSignIn
 * (never password or Google); everyone starts in the org pickActiveOrg() picks.
 */
async function prepareSession(userId: string): Promise<string | null> {
  const ctx = await auth.$context;
  const [memberships, user] = await Promise.all([
    ctx.adapter.findMany<MembershipRow>({ model: "member", where: [{ field: "userId", value: userId }] }),
    ctx.internalAdapter.findUserById(userId),
  ]);
  const fields = user as { lastOrgId?: string | null; isDemo?: boolean } | null;
  if (fields?.isDemo === true && !isDemoSignIn()) throw demoSignInOnly();
  // A membership that has ended (spec section 7) isn't a place to start in.
  const live = await liveMemberships(userId, memberships);
  return pickActiveOrg(
    live.map((m) => m.organizationId),
    fields?.lastOrgId,
  );
}

/** Keeps user.last_org_id in step with the session's active org. */
async function rememberActiveOrg(session: { userId: string; activeOrganizationId?: unknown }): Promise<void> {
  const orgId = session.activeOrganizationId;
  if (typeof orgId !== "string" || orgId === "") return;
  const ctx = await auth.$context;
  const user = (await ctx.internalAdapter.findUserById(session.userId)) as { lastOrgId?: string | null } | null;
  if (user && user.lastOrgId !== orgId) await ctx.internalAdapter.updateUser(session.userId, { lastOrgId: orgId });
}

/**
 * The site's origin for links in email. Direct auth.api calls (server actions)
 * have no request, but Better Auth resolves the base URL from their headers
 * for the endpoint context, so previews without BETTER_AUTH_URL still work.
 */
async function requestOrigin(request: Request | undefined): Promise<string> {
  const endpoint = await tryGetCurrentAuthEndpointContext();
  const base = endpoint?.context.baseURL || request?.url || baseURL;
  if (!base) throw new Error("No origin for the email link");
  return new URL(base).origin;
}

/**
 * Keeps member_profile.display_name in step with user.name (spec section 5).
 * app_sync_profile_name() updates every profile of the user, so one of their
 * memberships is enough for withOrg(); with none, there's nothing to update.
 * The rename has already been saved, so a failed sync is reported, not thrown:
 * the next rename brings the profiles back in step.
 */
async function syncNameToProfiles(user: { id: string; name: string }): Promise<void> {
  try {
    const ctx = await auth.$context;
    const membership = await ctx.adapter.findOne<{ organizationId: string }>({
      model: "member",
      where: [{ field: "userId", value: user.id }],
    });
    if (!membership) return;
    await syncProfileName({ userId: user.id, orgId: membership.organizationId }, user.name);
  } catch (error) {
    Sentry.captureException(error, { tags: { area: "profile" } });
  }
}

const oneOwnerOnly = () => APIError.from("FORBIDDEN", { code: "ONE_OWNER_PER_ORG", message: "An organization has exactly one owner" });

export const auth = betterAuth({
  baseURL,
  secret: process.env.BETTER_AUTH_SECRET,
  // transaction: Better Auth runs sign-up (user and account) in one transaction,
  // and createOwnedOrg() does the same for an org and its owner.
  database: drizzleAdapter(getAppDb(), { provider: "pg", schema: authSchema, transaction: true }),
  telemetry: { enabled: false },

  user: { additionalFields: userAdditionalFields },

  // Counters in the database, shared by every serverless instance. Better Auth
  // turns rate limiting on in production builds (Vercel, and Playwright's
  // `pnpm start`); its default rules apply (3 sign-in or sign-up tries per 10 seconds per IP).
  rateLimit: rateLimitSchemaOptions,

  emailAndPassword: {
    enabled: true,
    requireEmailVerification: true,
    minPasswordLength: MIN_PASSWORD,
    maxPasswordLength: MAX_PASSWORD,
    revokeSessionsOnPasswordReset: true,
    async sendResetPassword({ user, url }) {
      await sendEmail(user, resetPasswordEmail({ name: user.name, url }));
    },
    // A sign-up for an email that already has an account gets the same answer
    // as a new one (requireEmailVerification), so the address's owner hears instead.
    async onExistingUserSignUp({ user }, request) {
      const origin = await requestOrigin(request);
      await sendEmail(user, existingAccountEmail({ name: user.name, url: `${origin}${SIGN_IN_EMAIL_PATH}` }));
    },
    // The reset link proves the person reads this inbox, so an unconfirmed email counts as confirmed.
    async onPasswordReset({ user }) {
      if (user.emailVerified) return;
      const ctx = await auth.$context;
      await ctx.internalAdapter.updateUser(user.id, { emailVerified: true });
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

  databaseHooks: {
    user: {
      update: {
        async after(user) {
          await syncNameToProfiles(user);
        },
      },
    },
    session: {
      create: {
        async before(session) {
          return { data: { ...session, activeOrganizationId: await prepareSession(session.userId) } };
        },
        async after(session) {
          await rememberActiveOrg(session);
        },
      },
      update: {
        // setActiveOrganization (switching, the chooser, a new org) lands here.
        async after(session) {
          await rememberActiveOrg(session);
        },
      },
    },
  },

  advanced: {
    useSecureCookies: secureCookies,
    defaultCookieAttributes: { sameSite: "lax", secure: secureCookies, httpOnly: true },
  },

  plugins: [
    organization({
      ...organizationSchemaOptions,
      allowUserToCreateOrganization: true,
      // Members are never deleted (former tenants stay for history), so the
      // plugin's default of 100 members per org would close a busy kos within
      // a few years.
      membershipLimit: 100_000,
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
    demoPlugin(),
    memberPrivacyPlugin(),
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
