import "server-only";
import { and, eq, inArray, lt, lte, sql } from "drizzle-orm";
import { getAdminDb } from "../db/admin-client";
import { demoLaunch } from "../db/schema/admin";
import { member, organization, user } from "../db/schema/auth";

/** demo_launch rows only matter for the 10-minute rate window; a day is plenty. */
export const DEMO_LAUNCH_RETENTION_MS = 24 * 60 * 60 * 1000;

/** Arbitrary constant: holders of this advisory lock are cleaning up demos. */
const CLEANUP_LOCK = 4_812_001;

export type DemoCleanupResult = {
  /** The orgs this run deleted. Overlapping runs never share one. */
  orgIds: string[];
  deletedOrgs: number;
  deletedUsers: number;
  deletedLaunches: number;
};

/**
 * Deletes every demo org whose `demo_expires_at` has passed (spec section 11),
 * however overdue, with its demo users, then `demo_launch` rows past retention.
 *
 * One transaction, so a failure leaves nothing half-deleted. Deleting the org
 * cascades to members, invitations, kos, rooms, assignments and occupancy;
 * deleting the users cascades to their sessions and accounts. Only `is_demo`
 * users are deleted, never a real account. An advisory lock makes overlapping
 * runs wait, so running twice deletes each org once and errors on neither.
 */
export async function cleanUpExpiredDemos(now: Date = new Date()): Promise<DemoCleanupResult> {
  return getAdminDb().transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(${CLEANUP_LOCK})`);

    const expired = await tx
      .select({ id: organization.id })
      .from(organization)
      .where(and(eq(organization.isDemo, true), lte(organization.demoExpiresAt, now)));
    const orgIds = expired.map((o) => o.id);

    let userIds: string[] = [];
    if (orgIds.length) {
      const demoMembers = await tx
        .selectDistinct({ id: user.id })
        .from(member)
        .innerJoin(user, eq(user.id, member.userId))
        .where(and(inArray(member.organizationId, orgIds), eq(user.isDemo, true)));
      userIds = demoMembers.map((u) => u.id);
      await tx.delete(organization).where(inArray(organization.id, orgIds));
      if (userIds.length) await tx.delete(user).where(and(inArray(user.id, userIds), eq(user.isDemo, true)));
    }

    const launches = await tx
      .delete(demoLaunch)
      .where(lt(demoLaunch.createdAt, new Date(now.getTime() - DEMO_LAUNCH_RETENTION_MS)))
      .returning({ id: demoLaunch.id });

    return { orgIds, deletedOrgs: orgIds.length, deletedUsers: userIds.length, deletedLaunches: launches.length };
  });
}
