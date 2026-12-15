import "server-only";
import { APIError } from "better-auth";
import { sql } from "drizzle-orm";
import { headers as requestHeaders } from "next/headers";
import { redirect } from "next/navigation";
import { cache } from "react";
import { type OrgTx, withOrg } from "../db/with-org";
import type { Actor, ActorKos } from "../permissions/can";
import { auth, ensureAuthReady } from "./better-auth";
import { demoCookieFromHeaders, readDemoCookie } from "../demo/cookie";
import { demoOrgStatus } from "../demo/launch";
import { REQUESTED_PATH_HEADER, withNext } from "./next-path";
import { CHOOSE_PLACE_PATH, DEMO_ENDED_PATH, ROLE_HOME, SET_UP_KOS_PATH, SIGN_IN_PATH, START_PATH } from "./paths";
import { tagSentryActor } from "../observability/sentry-tags";
import { liveMemberships } from "./member-standing";
import { isRole, type Role } from "./roles";
import { type TenantStay, tenantStanding } from "./standing";

export type MemberLookup =
  | { status: "signed-out" }
  /** Signed in with no live membership → "No kos yet". */
  | { status: "no-membership"; userId: string }
  /** Live memberships, but no active org, or the active one has ended or its member row is gone → the org chooser. */
  | { status: "choose-place"; userId: string }
  /** A demo whose org expired or was cleaned up → "Demo ended". */
  | { status: "demo-ended" }
  | { status: "member"; actor: Actor };

/**
 * Reads the session and the active org's member row through Better Auth, then
 * the caretaker assignments, tenant stays and kos toggles through withOrg().
 * A membership that has ended (a removed caretaker, a tenant with no stay, a
 * former tenant past 90 days) counts as none: the chooser or "No kos yet".
 * Never redirects, so tests and route handlers can use it directly.
 */
export async function lookupMember(headers: Headers): Promise<MemberLookup> {
  await ensureAuthReady();
  const session = await auth.api.getSession({ headers });
  if (!session) return (await demoCookieEnded(headers)) ? { status: "demo-ended" } : { status: "signed-out" };
  const userId = session.user.id;
  const isDemo = (session.user as { isDemo?: boolean | null }).isDemo === true;
  // A demo user belongs to their demo org alone: with no usable membership, that org is gone.
  const noMembership = (): Promise<MemberLookup> => (isDemo ? Promise.resolve({ status: "demo-ended" }) : chooserFor(userId));
  const orgId = session.session.activeOrganizationId;
  if (!orgId) return noMembership();

  // The member row through Better Auth's adapter, in one query. getActiveMember()
  // would read the session and user again first: three more round trips.
  const ctx = await auth.$context;
  const row = await ctx.adapter.findOne<{ id: string; organizationId: string; userId: string; role: string }>({
    model: "member",
    where: [
      { field: "userId", value: userId },
      { field: "organizationId", value: orgId },
    ],
  });
  if (!row || row.organizationId !== orgId || row.userId !== userId) return noMembership();
  if (!isRole(row.role)) throw new Error(`Member ${row.id} has an unknown role`);

  const role = row.role;
  const memberId = row.id;
  if (isDemo && (await demoOrgStatus(orgId)) !== "live") return { status: "demo-ended" };
  const actor = await actorForMember({ userId, orgId, memberId, role, isDemo });
  return actor ? { status: "member", actor } : noMembership();
}

/**
 * Signed out with a demo cookie whose org is expired or gone. Cleanup deletes a
 * demo's users and sessions with its org, so this is how a demo that ended
 * while open is noticed. A tampered cookie isn't "ended": it's ignored.
 */
async function demoCookieEnded(headers: Headers): Promise<boolean> {
  const check = readDemoCookie(demoCookieFromHeaders(headers));
  if (check.status === "expired") return true;
  if (check.status !== "valid") return false;
  return (await demoOrgStatus(check.orgId)) !== "live";
}

/** No usable active org: "No kos yet" when no membership is live, else the org chooser. */
async function chooserFor(userId: string): Promise<MemberLookup> {
  const ctx = await auth.$context;
  const memberships = await ctx.adapter.findMany<{ id: string; organizationId: string; role: string }>({
    model: "member",
    where: [{ field: "userId", value: userId }],
  });
  const live = await liveMemberships(userId, memberships);
  return live.length === 0 ? { status: "no-membership", userId } : { status: "choose-place", userId };
}

/**
 * An owner whose org has no kos at all: setup stopped between the org and its
 * first kos. They finish it on "Set up your kos" instead of opening owner Home.
 */
export function needsFirstKos(actor: Actor): boolean {
  return actor.role === "owner" && Object.keys(actor.kos).length === 0;
}

/** Where a member lands: their role's home, or "Set up your kos" to finish setup. */
export function memberHome(actor: Actor): string {
  return needsFirstKos(actor) ? SET_UP_KOS_PATH : ROLE_HOME[actor.role];
}

/**
 * The actor for this request, or a redirect: signed out → sign-in, keeping
 * the role page that was asked for as `?next=` (the proxy passes it in); no
 * membership → "No kos yet"; memberships but no valid active org → the org
 * chooser; an owner with no kos → "Set up your kos". Cached for the request, so the layout and the page share one lookup.
 */
export const requireMember = cache(async (): Promise<Actor> => {
  const headers = await requestHeaders();
  const result = await lookupMember(headers);
  switch (result.status) {
    case "signed-out":
      redirect(withNext(SIGN_IN_PATH, headers.get(REQUESTED_PATH_HEADER)));
    case "no-membership":
      redirect(START_PATH);
    case "choose-place":
      redirect(CHOOSE_PLACE_PATH);
    case "demo-ended":
      redirect(DEMO_ENDED_PATH);
    case "member":
      if (needsFirstKos(result.actor)) redirect(SET_UP_KOS_PATH);
      tagSentryActor(result.actor);
      return result.actor;
  }
});

/**
 * Signs in as a demo user (the server action behind "Try the demo" and "See
 * this demo as"), through the server-only demoSignIn endpoint. In a server
 * action, nextCookies() sets the session cookie; the Set-Cookie headers are
 * also returned for callers outside one.
 */
export async function signInDemoUser(userId: string): Promise<Headers> {
  await ensureAuthReady();
  const { headers } = await auth.api.demoSignIn({ body: { userId }, returnHeaders: true });
  return headers;
}

export type SwitchResult = { ok: true; home: string; actor: Actor } | { ok: false; reason: "signed-out" | "not-a-member" };

/**
 * Makes `orgId` the session's active org (Account's org switch and the org
 * chooser). Better Auth refuses an org the user doesn't belong to; the session
 * update hook stores it as `last_org_id`. Returns the page to open: the
 * role's home, or "Set up your kos" for an owner whose org has no kos yet.
 * Callers in a server action redirect to `home`.
 *
 * Membership is checked first, and must be live: Better Auth clears the active
 * org when asked to switch to an org the user isn't in, and a stale chooser
 * row shouldn't sign someone out of the place they're in.
 */
export async function switchOrg(headers: Headers, orgId: string): Promise<SwitchResult> {
  await ensureAuthReady();
  const session = await auth.api.getSession({ headers });
  if (!session) return { ok: false, reason: "signed-out" };
  const ctx = await auth.$context;
  const memberships = await ctx.adapter.findMany<{ id: string; organizationId: string; role: string }>({
    model: "member",
    where: [
      { field: "userId", value: session.user.id },
      { field: "organizationId", value: orgId },
    ],
  });
  if ((await liveMemberships(session.user.id, memberships)).length === 0) return { ok: false, reason: "not-a-member" };
  try {
    await auth.api.setActiveOrganization({ body: { organizationId: orgId }, headers });
  } catch (error) {
    if (!(error instanceof APIError)) throw error;
    return { ok: false, reason: error.status === "UNAUTHORIZED" ? "signed-out" : "not-a-member" };
  }
  const result = await lookupMember(headers);
  if (result.status === "signed-out") return { ok: false, reason: "signed-out" };
  if (result.status !== "member" || result.actor.orgId !== orgId) return { ok: false, reason: "not-a-member" };
  return { ok: true, home: memberHome(result.actor), actor: result.actor };
}

/**
 * The org owner's display name, through the app_org_owner_name() function
 * (migration 0004): only the name, only for the org and member withOrg() set.
 */
export async function orgOwnerName(tx: OrgTx): Promise<string | null> {
  const { rows } = await tx.execute<{ name: string | null }>(sql`select app_org_owner_name() as name`);
  return rows[0]?.name ?? null;
}

type ActorKosRow = ActorKos & { id: string };

/** One row with everything an actor needs, for one role. */
type ActorRow = {
  owner_name: string | null;
  removed: boolean | null;
  kos: ActorKosRow[];
  stays: TenantStay[];
};

const kosJson = sql`json_build_object(
  'id', k.id,
  'archived', k.archived_at is not null,
  'caretakerCanPost', k.caretaker_can_post,
  'caretakerCanBroadcast', k.caretaker_can_broadcast,
  'caretakerCanRecordCash', k.caretaker_can_record_cash)`;

/**
 * Everything the actor needs in one statement (one round trip inside the
 * transaction): the owner's name, whether a caretaker was removed, the kos
 * this role sees, and a tenant's stays. RLS limits every subquery to the org.
 */
async function actorRow(tx: OrgTx, role: Role, memberId: string): Promise<ActorRow> {
  const kosFilter =
    role === "owner"
      ? sql`true`
      : role === "caretaker"
        ? sql`k.id in (select a.kos_id from caretaker_assignment a where a.member_id = ${memberId})`
        : sql`k.id in (select r.kos_id from occupancy o join room r on r.id = o.room_id and r.org_id = o.org_id where o.member_id = ${memberId})`;
  const stays =
    role === "tenant"
      ? sql`coalesce((
          select json_agg(json_build_object(
            'tenancyId', o.tenancy_id, 'roomId', r.id, 'kosId', k.id,
            'startsOn', o.starts_on, 'endsOn', o.ends_on, 'timezone', k.timezone))
            from occupancy o
            join room r on r.id = o.room_id and r.org_id = o.org_id
            join kos k on k.id = r.kos_id and k.org_id = r.org_id
           where o.member_id = ${memberId}), '[]'::json)`
      : sql`'[]'::json`;
  const removed =
    role === "caretaker" ? sql`(select p.removed_at is not null from member_profile p where p.member_id = ${memberId})` : sql`null::boolean`;
  const { rows } = await tx.execute<ActorRow>(sql`
    select app_org_owner_name() as owner_name,
           ${removed} as removed,
           coalesce((select json_agg(${kosJson}) from kos k where ${kosFilter}), '[]'::json) as kos,
           ${stays} as stays`);
  return rows[0]!;
}

function toKosMap(rows: readonly ActorKosRow[]): Record<string, ActorKos> {
  const map: Record<string, ActorKos> = {};
  for (const { id, ...flags } of rows) map[id] = flags;
  return map;
}

/**
 * The actor for a member of `orgId`, loaded through withOrg(), or null when
 * the membership has ended. `lookupMember()` uses it after checking the
 * session; tests and server code that already know the member can too.
 * Owners see every kos; caretakers their assigned kos (archived ones stay in
 * the map but not in `caretakerKosIds`); tenants the kos of the stay behind
 * their standing.
 */
export async function actorForMember(
  member: { userId: string; orgId: string; memberId: string; role: Role; isDemo?: boolean },
  now: Date = new Date(),
): Promise<Actor | null> {
  const { userId, orgId, memberId, role } = member;
  const row = await withOrg({ orgId, userId }, (tx) => actorRow(tx, role, memberId));
  const base = { userId, orgId, memberId, role, isDemo: member.isDemo ?? false, ownerName: row.owner_name };
  const notTenant = { tenantState: null, tenantKosId: null, tenantRoomId: null, tenancyId: null, accessUntil: null };

  if (role === "owner") return { ...base, ...notTenant, caretakerKosIds: [], kos: toKosMap(row.kos) };
  if (role === "caretaker") {
    if (row.removed) return null;
    const caretakerKosIds = row.kos.filter((k) => !k.archived).map((k) => k.id);
    return { ...base, ...notTenant, caretakerKosIds, kos: toKosMap(row.kos) };
  }

  const standing = tenantStanding(row.stays, now);
  if (!standing) return null;
  return {
    ...base,
    caretakerKosIds: [],
    tenantState: standing.state,
    tenantKosId: standing.kosId,
    tenantRoomId: standing.roomId,
    tenancyId: standing.tenancyId,
    accessUntil: standing.accessUntil,
    kos: toKosMap(row.kos.filter((k) => k.id === standing.kosId)),
  };
}
