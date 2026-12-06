import "server-only";
import { APIError } from "better-auth";
import { and, eq, isNull } from "drizzle-orm";
import { headers as requestHeaders } from "next/headers";
import { redirect } from "next/navigation";
import { cache } from "react";
import { caretakerAssignment, kos, occupancy, room } from "../db/schema/huni";
import { type OrgTx, withOrg } from "../db/with-org";
import type { Actor, ActorKos } from "../permissions/can";
import { auth, ensureAuthReady } from "./better-auth";
import { CHOOSE_PLACE_PATH, ROLE_HOME, SIGN_IN_PATH, START_PATH } from "./paths";
import { tagSentryActor } from "../observability/sentry-tags";
import { isRole, type Role } from "./roles";

export type MemberLookup =
  | { status: "signed-out" }
  /** Signed in with no membership at all → "No kos yet". */
  | { status: "no-membership"; userId: string }
  /** Memberships, but no active org or its member row is gone (removed mid-session) → the org chooser. */
  | { status: "choose-place"; userId: string }
  | { status: "member"; actor: Actor };

/**
 * Reads the session and the active org's member row through Better Auth, then
 * the caretaker assignments, tenant occupancy and kos toggles through withOrg().
 * Never redirects, so tests and route handlers can use it directly.
 */
export async function lookupMember(headers: Headers): Promise<MemberLookup> {
  await ensureAuthReady();
  const session = await auth.api.getSession({ headers });
  if (!session) return { status: "signed-out" };
  const userId = session.user.id;
  const orgId = session.session.activeOrganizationId;
  if (!orgId) return chooserFor(headers, userId);

  let row: { id: string; organizationId: string; userId: string; role: string } | null;
  try {
    row = await auth.api.getActiveMember({ headers });
  } catch (error) {
    if (error instanceof APIError) return chooserFor(headers, userId);
    throw error;
  }
  if (!row || row.organizationId !== orgId || row.userId !== userId) return chooserFor(headers, userId);
  if (!isRole(row.role)) throw new Error(`Member ${row.id} has an unknown role`);

  const role = row.role;
  const memberId = row.id;
  const isDemo = (session.user as { isDemo?: boolean | null }).isDemo === true;
  const actor = await withOrg({ orgId, userId }, (tx) => loadActor(tx, { userId, orgId, memberId, role, isDemo }));
  return { status: "member", actor };
}

/** No usable active org: "No kos yet" when the user belongs nowhere, else the org chooser. */
async function chooserFor(headers: Headers, userId: string): Promise<MemberLookup> {
  const orgs = await auth.api.listOrganizations({ headers });
  return orgs.length === 0 ? { status: "no-membership", userId } : { status: "choose-place", userId };
}

/**
 * The actor for this request, or a redirect: signed out → sign-in; no
 * membership → "No kos yet"; memberships but no valid active org → the org
 * chooser. Cached for the request, so the layout and the page share one lookup.
 */
export const requireMember = cache(async (): Promise<Actor> => {
  const result = await lookupMember(await requestHeaders());
  switch (result.status) {
    case "signed-out":
      redirect(SIGN_IN_PATH);
    case "no-membership":
      redirect(START_PATH);
    case "choose-place":
      redirect(CHOOSE_PLACE_PATH);
    case "member":
      tagSentryActor(result.actor);
      return result.actor;
  }
});

export type SwitchResult = { ok: true; home: string; actor: Actor } | { ok: false; reason: "signed-out" | "not-a-member" };

/**
 * Makes `orgId` the session's active org (Account's org switch and the org
 * chooser). Better Auth refuses an org the user doesn't belong to; the session
 * update hook stores it as `last_org_id`. Returns the role's home to open.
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
  return { ok: true, home: ROLE_HOME[result.actor.role], actor: result.actor };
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

async function loadActor(
  tx: OrgTx,
  base: { userId: string; orgId: string; memberId: string; role: Role; isDemo: boolean },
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
