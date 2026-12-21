import "server-only";
import { and, eq, inArray, like, lt, lte, notExists, sql } from "drizzle-orm";
import { getAdminDb } from "../db/admin-client";
import * as Sentry from "@sentry/nextjs";
import { demoLaunch, storageCleanup } from "../db/schema/admin";
import { member, organization, user } from "../db/schema/auth";
import { conditionItem } from "../db/schema/huni";
import { orgPrefix, storage, storageEnvironment } from "../storage";

/** demo_launch rows only matter for the 10-minute rate window, so a day is plenty. */
export const DEMO_LAUNCH_RETENTION_MS = 24 * 60 * 60 * 1000;

/** A demo user with no membership this old is left over from a demo that's gone. */
export const ORPHAN_DEMO_USER_AGE_MS = 24 * 60 * 60 * 1000;

/** Arbitrary constant: holders of this advisory lock are cleaning up demos. */
const CLEANUP_LOCK = 4_812_001;

export type DemoCleanupResult = {
  /** The orgs this run deleted. Overlapping runs never share one. */
  orgIds: string[];
  deletedOrgs: number;
  deletedUsers: number;
  /** `is_demo` users with no membership, older than a day, from demos removed some other way. */
  deletedOrphanUsers: number;
  deletedLaunches: number;
};

/**
 * Deletes every demo org whose `demo_expires_at` has passed, however overdue,
 * with its demo users, and queues the storage prefix of each one that stored
 * a photo for emptyDeletedDemoStorage(). Then deletes `is_demo` users with no membership left,
 * older than a day. Their org was deleted without them, so the org pass can't
 * find them through members. Last, it deletes `demo_launch` rows past
 * retention.
 *
 * One transaction, so a failure leaves nothing half-deleted. Deleting the org
 * cascades to members, invitations, kos, rooms, assignments and occupancy, and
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
      // Only demos that stored a photo get queued: each queued prefix costs a
      // Blob list, and Hobby includes 2,000 a month.
      // A preview's database is a copy of production's, so only this environment's files count.
      const withFiles = await tx
        .selectDistinct({ orgId: conditionItem.orgId })
        .from(conditionItem)
        .where(and(inArray(conditionItem.orgId, orgIds), like(conditionItem.photoPath, `${storageEnvironment()}/org/%`)));
      await tx.delete(organization).where(inArray(organization.id, orgIds));
      // Files can't be deleted in the transaction. These rows say which to empty once it commits.
      if (withFiles.length) {
        await tx
          .insert(storageCleanup)
          .values(withFiles.map((o) => ({ prefix: orgPrefix(o.orgId) })))
          .onConflictDoNothing();
      }
      if (userIds.length) await tx.delete(user).where(and(inArray(user.id, userIds), eq(user.isDemo, true)));
    }

    // A clone writes a user and its member in one transaction, so a demo user
    // without one is never mid-clone. The day's margin is a second guard.
    const orphans = await tx
      .delete(user)
      .where(
        and(
          eq(user.isDemo, true),
          lt(user.createdAt, new Date(now.getTime() - ORPHAN_DEMO_USER_AGE_MS)),
          notExists(tx.select({ id: member.id }).from(member).where(eq(member.userId, user.id))),
        ),
      )
      .returning({ id: user.id });

    const launches = await tx
      .delete(demoLaunch)
      .where(lt(demoLaunch.createdAt, new Date(now.getTime() - DEMO_LAUNCH_RETENTION_MS)))
      .returning({ id: demoLaunch.id });

    return {
      orgIds,
      deletedOrgs: orgIds.length,
      deletedUsers: userIds.length,
      deletedOrphanUsers: orphans.length,
      deletedLaunches: launches.length,
    };
  });
}

export type StorageCleanupResult = { emptiedPrefixes: number; deletedFiles: number; failedPrefixes: number };

const ORG_PREFIX = /^(production|preview|development)\/org\/[^/]+\/$/;

/**
 * Empties the storage prefixes cleanUpExpiredDemos() queued, after its
 * transaction has committed. A prefix leaves the queue only once its files are
 * gone. A failure is reported with `area=storage` and tried again on the next
 * run, since a leftover file can't be reached anyway. Only the orgs a cleanup
 * deleted, and only under this environment's prefix, so a preview sharing
 * the Blob store never empties a production org's files.
 */
export async function emptyDeletedDemoStorage(): Promise<StorageCleanupResult> {
  const db = getAdminDb();
  // Rows a preview copied from production's database name production's files. Leave them.
  const queued = await db
    .select({ prefix: storageCleanup.prefix })
    .from(storageCleanup)
    .where(like(storageCleanup.prefix, `${storageEnvironment()}/%`));
  const result: StorageCleanupResult = { emptiedPrefixes: 0, deletedFiles: 0, failedPrefixes: 0 };
  for (const { prefix } of queued) {
    if (!ORG_PREFIX.test(prefix)) throw new Error(`Refusing to empty storage prefix "${prefix}"`);
    try {
      result.deletedFiles += await storage().deletePrefix(prefix);
      await db.delete(storageCleanup).where(eq(storageCleanup.prefix, prefix));
      result.emptiedPrefixes++;
    } catch (error) {
      result.failedPrefixes++;
      Sentry.captureException(error, { tags: { area: "storage" } });
    }
  }
  return result;
}
