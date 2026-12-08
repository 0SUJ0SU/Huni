import "server-only";
import { APIError } from "better-auth";
import { and, eq, isNull, sql } from "drizzle-orm";
import { headers as requestHeaders } from "next/headers";
import { redirect } from "next/navigation";
import { cache } from "react";
import { caretakerAssignment, kos, occupancy, room } from "../db/schema/huni";
import { type OrgTx, withOrg } from "../db/with-org";
import type { Actor, ActorKos } from "../permissions/can";
import { auth, ensureAuthReady } from "./better-auth";
import { demoCookieFromHeaders, readDemoCookie } from "../demo/cookie";
import { demoOrgStatus } from "../demo/launch";
import { REQUESTED_PATH_HEADER, withNext } from "./next-path";
import { CHOOSE_PLACE_PATH, DEMO_ENDED_PATH, ROLE_HOME, SET_UP_KOS_PATH, SIGN_IN_PATH, START_PATH } from "./paths";
import { tagSentryActor } from "../observability/sentry-tags";
import { isRole, type Role } from "./roles";

export type MemberLookup =
  | { status: "signed-out" }
  /** Signed in with no membership at all → "No kos yet". */
  | { status: "no-membership"; userId: string }
  /** Memberships, but no active org or its member row is gone (removed mid-session) → the org chooser. */
  | { status: "choose-place"; userId: string }
  /** A demo whose org expired or was cleaned up → "Demo ended". */
  | { status: "demo-ended" }
  | { status: "member"; actor: Actor };

/**
 * Reads the session and the active org's member row through Better Auth, then
 * the caretaker assignments, tenant occupancy and kos toggles through withOrg().
 * Never redirects, so tests and route handlers can use it directly.
 */
export async function lookupMember(headers: Headers): Promise<MemberLookup> {
  await ensureAuthReady();
  const session = await auth.api.getSession({ headers });
  if (!session) return (await demoCookieEnded(headers)) ? { status: "demo-ended" } : { status: "signed-out" };
  const userId = session.user.id;
  const isDemo = (session.user as { isDemo?: boolean | null }).isDemo === true;
  // A demo user belongs to their demo org alone: with no usable membership, that org is gone.
  const noMembership = (): Promise<MemberLookup> => (isDemo ? Promise.resolve({ status: "demo-ended" }) : chooserFor(headers, userId));
  const orgId = session.session.activeOrganizationId;
  if (!orgId) return noMembership();

  let row: { id: string; organizationId: string; userId: string; role: string } | null;
  try {
    row = await auth.api.getActiveMember({ headers });
  } catch (error) {
    if (error instanceof APIError) return noMembership();
    throw error;
  }
  if (!row || row.organizationId !== orgId || row.userId !== userId) return noMembership();
  if (!isRole(row.role)) throw new Error(`Member ${row.id} has an unknown role`);

  const role = row.role;
  const memberId = row.id;
  if (isDemo && (await demoOrgStatus(orgId)) !== "live") return { status: "demo-ended" };
  const actor = await withOrg({ orgId, userId }, async (tx) => {
    const ownerName = await orgOwnerName(tx);
    return loadActor(tx, { userId, orgId, memberId, role, isDemo, ownerName });
  });
  return { status: "member", actor };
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

/** No usable active org: "No kos yet" when the user belongs nowhere, else the org chooser. */
async function chooserFor(headers: Headers, userId: string): Promise<MemberLookup> {
  const orgs = await auth.api.listOrganizations({ headers });
  return orgs.length === 0 ? { status: "no-membership", userId } : { status: "choose-place", userId };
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
 * Membership is checked first: Better Auth clears the active org when asked to
 * switch to an org the user isn't in, and a stale chooser row shouldn't sign
 * someone out of the place they're in.
 */
export async function switchOrg(headers: Headers, orgId: string): Promise<SwitchResult> {
  await ensureAuthReady();
  const session = await auth.api.getSession({ headers });
  if (!session) return { ok: false, reason: "signed-out" };
  const orgs = await auth.api.listOrganizations({ headers });
  if (!orgs.some((org) => org.id === orgId)) return { ok: false, reason: "not-a-member" };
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

const kosColumns = {
  id: kos.id,
  archivedAt: kos.archivedAt,
  caretakerCanPost: kos.caretakerCanPost,
  caretakerCanBroadcast: kos.caretakerCanBroadcast,
  caretakerCanRecordCash: kos.caretakerCanRecordCash,
};

type KosRow = { [K in keyof typeof kosColumns]: (typeof kos.$inferSelect)[K] };

function toKosMap(rows: KosRow[]): Record<string, ActorKos> {
  const map: Record<string, ActorKos> = {};
  for (const { id, archivedAt, ...toggles } of rows) map[id] = { archived: archivedAt !== null, ...toggles };
  return map;
}

/**
 * The org owner's display name, through the app_org_owner_name() function
 * (migration 0004): only the name, only for the org and member withOrg() set.
 */
export async function orgOwnerName(tx: OrgTx): Promise<string | null> {
  const { rows } = await tx.execute<{ name: string | null }>(sql`select app_org_owner_name() as name`);
  return rows[0]?.name ?? null;
}

async function loadActor(
  tx: OrgTx,
  base: { userId: string; orgId: string; memberId: string; role: Role; isDemo: boolean; ownerName: string | null },
): Promise<Actor> {
  const empty = { caretakerKosIds: [], tenantKosId: null, tenantRoomId: null };

  if (base.role === "owner") {
    const rows = await tx.select(kosColumns).from(kos).where(eq(kos.orgId, base.orgId));
    return { ...base, ...empty, kos: toKosMap(rows) };
  }

  if (base.role === "caretaker") {
    const rows = await tx
      .select(kosColumns)
      .from(caretakerAssignment)
      .innerJoin(kos, and(eq(kos.id, caretakerAssignment.kosId), eq(kos.orgId, caretakerAssignment.orgId)))
      .where(and(eq(caretakerAssignment.orgId, base.orgId), eq(caretakerAssignment.memberId, base.memberId)));
    return { ...base, ...empty, caretakerKosIds: rows.map((r) => r.id), kos: toKosMap(rows) };
  }

  const [current] = await tx
    .select({ roomId: room.id, ...kosColumns })
    .from(occupancy)
    .innerJoin(room, and(eq(room.id, occupancy.roomId), eq(room.orgId, occupancy.orgId)))
    .innerJoin(kos, and(eq(kos.id, room.kosId), eq(kos.orgId, room.orgId)))
    .where(
      and(eq(occupancy.orgId, base.orgId), eq(occupancy.memberId, base.memberId), isNull(occupancy.endsOn)),
    );
  if (!current) return { ...base, ...empty, kos: {} };
  const { roomId, ...kosRow } = current;
  return { ...base, ...empty, tenantKosId: kosRow.id, tenantRoomId: roomId, kos: toKosMap([kosRow]) };
}
