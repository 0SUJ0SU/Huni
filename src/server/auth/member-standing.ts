import "server-only";
import { and, eq } from "drizzle-orm";
import { kos, memberProfile, occupancy, room } from "../db/schema/huni";
import { type OrgTx, withOrg } from "../db/with-org";
import { isRole, type Role } from "./roles";
import { type TenantStanding, type TenantStay, tenantStanding } from "./standing";

/** A tenant's stay with the kos and room details the actor and the chooser show. */
export type TenantStayRow = TenantStay & {
  kosName: string;
  roomName: string;
  archivedAt: Date | null;
  caretakerCanPost: boolean;
  caretakerCanBroadcast: boolean;
  caretakerCanRecordCash: boolean;
};

/** Every occupancy of a tenant in the org withOrg() set, with its kos. */
export async function tenantStays(tx: OrgTx, memberId: string): Promise<TenantStayRow[]> {
  return tx
    .select({
      tenancyId: occupancy.tenancyId,
      roomId: room.id,
      kosId: kos.id,
      startsOn: occupancy.startsOn,
      endsOn: occupancy.endsOn,
      timezone: kos.timezone,
      kosName: kos.name,
      roomName: room.name,
      archivedAt: kos.archivedAt,
      caretakerCanPost: kos.caretakerCanPost,
      caretakerCanBroadcast: kos.caretakerCanBroadcast,
      caretakerCanRecordCash: kos.caretakerCanRecordCash,
    })
    .from(occupancy)
    .innerJoin(room, and(eq(room.id, occupancy.roomId), eq(room.orgId, occupancy.orgId)))
    .innerJoin(kos, and(eq(kos.id, room.kosId), eq(kos.orgId, room.orgId)))
    .where(eq(occupancy.memberId, memberId));
}

/** A tenant's standing and the stay row it came from. Null when the membership has ended. */
export async function tenantStandingIn(
  tx: OrgTx,
  memberId: string,
  now: Date,
): Promise<{ standing: TenantStanding; stays: TenantStayRow[] } | null> {
  const stays = await tenantStays(tx, memberId);
  const standing = tenantStanding(stays, now);
  return standing ? { standing, stays } : null;
}

/** Whether a caretaker was removed (spec section 7): access ends at once. */
export async function caretakerRemoved(tx: OrgTx, memberId: string): Promise<boolean> {
  const [profile] = await tx
    .select({ removedAt: memberProfile.removedAt })
    .from(memberProfile)
    .where(eq(memberProfile.memberId, memberId));
  return profile?.removedAt != null;
}

/**
 * Whether a membership is still live, in the org withOrg() set: owners always;
 * caretakers until removed; tenants while upcoming, current, or former inside
 * the 90-day window.
 */
export async function membershipLive(tx: OrgTx, role: Role, memberId: string, now: Date): Promise<boolean> {
  if (role === "owner") return true;
  if (role === "caretaker") return !(await caretakerRemoved(tx, memberId));
  return (await tenantStandingIn(tx, memberId, now)) !== null;
}

export type MembershipRow = { id: string; organizationId: string; role: string };

/**
 * The user's memberships that haven't ended, in the order given. One withOrg()
 * per org, in parallel. A row with an unknown role is dropped.
 */
export async function liveMemberships<M extends MembershipRow>(
  userId: string,
  memberships: readonly M[],
  now: Date = new Date(),
): Promise<M[]> {
  const live = await Promise.all(
    memberships.map(async (m) => {
      if (!isRole(m.role)) return false;
      const role = m.role;
      return withOrg({ orgId: m.organizationId, userId }, (tx) => membershipLive(tx, role, m.id, now));
    }),
  );
  return memberships.filter((_, i) => live[i]);
}
