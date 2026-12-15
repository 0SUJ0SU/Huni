import type { BetterAuthPlugin } from "better-auth";
import { APIError, createAuthMiddleware, getSessionFromCtx } from "better-auth/api";

/**
 * Better Auth's organization plugin lets any member list every member (names,
 * emails) and the org's invitations. In Huni only the owner may: a tenant
 * must not see the other tenants. Everyone else gets 403 OWNERS_ONLY from
 * these endpoints, over HTTP and from auth.api alike. Members still read
 * their own member row and role; the owner's name comes from
 * app_org_owner_name() (spec section 7).
 */
export const OWNER_ONLY_PATHS: ReadonlySet<string> = new Set([
  "/organization/list-members",
  "/organization/get-full-organization",
  "/organization/list-invitations",
]);

/**
 * Endpoints refused over HTTP for everyone, the owner included (spec section
 * 7): members are never removed, never leave, never change role, and join
 * only through a code. Huni does all of this on the server (`auth.api`, which
 * never passes through the router, so `onRequest` doesn't see it).
 */
export const SERVER_ONLY_PATHS: ReadonlySet<string> = new Set([
  "/organization/remove-member",
  "/organization/leave",
  "/organization/update-member-role",
  "/organization/add-member",
  "/organization/invite-member",
  "/organization/accept-invitation",
  "/organization/reject-invitation",
  "/organization/cancel-invitation",
  "/organization/get-invitation",
  "/organization/list-invitations",
  "/organization/list-user-invitations",
]);

export const notOverHttp = () =>
  Response.json(
    { code: "MEMBERS_ARE_MANAGED_BY_HUNI", message: "Huni manages members on the server" },
    { status: 403 },
  );

/** Asking for another member's role is owner-only too; your own is fine. */
const MEMBER_ROLE_PATH = "/organization/get-active-member-role";

export const ownersOnly = () =>
  APIError.from("FORBIDDEN", { code: "OWNERS_ONLY", message: "Only the owner can see the members of this organization" });

type Query = { organizationId?: string; organizationSlug?: string; userId?: string } | undefined;

export const memberPrivacyPlugin = () =>
  ({
    id: "huni-member-privacy",
    async onRequest(request, ctx) {
      const basePath = ctx.options.basePath ?? "/api/auth";
      const pathname = new URL(request.url).pathname.replace(/\/+$/, "");
      const path = pathname.startsWith(basePath) ? pathname.slice(basePath.length) : pathname;
      if (SERVER_ONLY_PATHS.has(path)) return { response: notOverHttp() };
    },
    hooks: {
      before: [
        {
          matcher: (ctx) => OWNER_ONLY_PATHS.has(ctx.path ?? "") || ctx.path === MEMBER_ROLE_PATH,
          handler: createAuthMiddleware(async (ctx) => {
            const session = await getSessionFromCtx(ctx);
            // Signed out: the endpoint refuses on its own.
            if (!session) return;
            const query = ctx.query as Query;
            if (ctx.path === MEMBER_ROLE_PATH && (!query?.userId || query.userId === session.user.id)) return;

            let orgId = query?.organizationId ?? session.session.activeOrganizationId ?? undefined;
            if (query?.organizationSlug) {
              const org = await ctx.context.adapter.findOne<{ id: string }>({
                model: "organization",
                where: [{ field: "slug", value: query.organizationSlug }],
              });
              orgId = org?.id;
            }
            if (!orgId) return;
            const me = await ctx.context.adapter.findOne<{ role: string }>({
              model: "member",
              where: [
                { field: "organizationId", value: orgId },
                { field: "userId", value: session.user.id },
              ],
            });
            if (me?.role !== "owner") throw ownersOnly();
          }),
        },
      ],
    },
  }) satisfies BetterAuthPlugin;
