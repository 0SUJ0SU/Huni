import { eq, inArray, like } from "drizzle-orm";
import type { PgColumn, PgTable } from "drizzle-orm/pg-core";
import { afterAll, afterEach, describe, expect, it, vi } from "vitest";
import { getAdminDb } from "@/server/db/admin-client";
import { newId } from "@/server/db/id";
import { demoLaunch, storageCleanup } from "@/server/db/schema/admin";
import { member, organization, session, user } from "@/server/db/schema/auth";
import { conditionCheck, conditionItem, kos, occupancy, room } from "@/server/db/schema/huni";
import { memoryDriver } from "@/server/storage/memory";
import { insertRoomType, insertStay } from "../../../tests/helpers/orgs";
import { cleanUpExpiredDemos, DEMO_LAUNCH_RETENTION_MS, emptyDeletedDemoStorage, ORPHAN_DEMO_USER_AGE_MS } from "./cleanup";

const capture = vi.hoisted(() => vi.fn());
vi.mock("@sentry/nextjs", async (original) => ({ ...(await original<object>()), captureException: capture }));

const HOUR = 60 * 60 * 1000;
const created = { orgIds: [] as string[], userIds: [] as string[], launchIds: [] as string[] };

type SeededOrg = { orgId: string; userIds: string[]; sessionIds: string[]; kosId: string };

/**
 * An org like a demo clone makes: owner, caretaker and tenant users, members,
 * a session each, a kos, a room and the tenant's occupancy (which checks the
 * deferred occupancy → member foreign key survives the cascade).
 */
async function seedOrg(opts: { demo: boolean; expiresAt: Date | null; demoUsers?: boolean }): Promise<SeededOrg> {
  const db = getAdminDb();
  const tag = newId(8).toLowerCase();
  const orgId = newId();
  const roles = ["owner", "caretaker", "tenant"] as const;
  const userIds = roles.map(() => newId());
  const memberIds = roles.map(() => newId());
  const sessionIds = roles.map(() => newId());
  const kosId = newId();
  const roomId = newId();
  created.orgIds.push(orgId);
  created.userIds.push(...userIds);

  await db.insert(organization).values({
    id: orgId,
    name: `Cleanup ${tag}`,
    slug: `cleanup-${tag}`,
    createdAt: new Date(),
    isDemo: opts.demo,
    demoExpiresAt: opts.expiresAt,
  });
  await db.insert(user).values(
    roles.map((role, i) => ({
      id: userIds[i]!,
      name: `${role} ${tag}`,
      email: `demo-${role}-${tag}@huni.invalid`,
      emailVerified: true,
      isDemo: opts.demoUsers ?? opts.demo,
    })),
  );
  await db
    .insert(member)
    .values(roles.map((role, i) => ({ id: memberIds[i]!, organizationId: orgId, userId: userIds[i]!, role, createdAt: new Date() })));
  await db.insert(session).values(
    roles.map((_, i) => ({
      id: sessionIds[i]!,
      token: newId(),
      userId: userIds[i]!,
      expiresAt: new Date(Date.now() + 24 * HOUR),
      activeOrganizationId: orgId,
    })),
  );
  await db.insert(kos).values({ id: kosId, orgId, name: `Kos ${tag}` });
  const roomTypeId = await insertRoomType(db, { orgId, kosId });
  await db.insert(room).values({ id: roomId, orgId, kosId, roomTypeId, name: "7B" });
  await insertStay(db, { orgId, roomId, memberIds: [memberIds[2]!], startsOn: "2026-12-01" });
  return { orgId, userIds, sessionIds, kosId };
}

/** A user with no membership and one session, created `ageMs` ago. */
async function loneUser(opts: { demo: boolean; ageMs: number }): Promise<{ userId: string; sessionId: string }> {
  const db = getAdminDb();
  const tag = newId(8).toLowerCase();
  const userId = newId();
  const sessionId = newId();
  created.userIds.push(userId);
  const createdAt = new Date(Date.now() - opts.ageMs);
  await db.insert(user).values({
    id: userId,
    name: `Lone ${tag}`,
    email: opts.demo ? `demo-tenant-${tag}@huni.invalid` : `lone-${tag}@example.com`,
    emailVerified: true,
    isDemo: opts.demo,
    createdAt,
    updatedAt: createdAt,
  });
  await db.insert(session).values({ id: sessionId, token: newId(), userId, expiresAt: new Date(Date.now() + 24 * HOUR) });
  return { userId, sessionId };
}

async function launch(ageMs: number): Promise<string> {
  const id = newId();
  created.launchIds.push(id);
  await getAdminDb()
    .insert(demoLaunch)
    .values({ id, ipHash: `test-${id}`, createdAt: new Date(Date.now() - ageMs) });
  return id;
}

/** The ids from `ids` that still exist in `table`, sorted. */
async function existing(table: PgTable & { id: PgColumn }, ids: string[]): Promise<string[]> {
  if (!ids.length) return [];
  const rows = await getAdminDb().select({ id: table.id }).from(table).where(inArray(table.id, ids));
  return rows.map((r) => String(r.id)).sort();
}

afterAll(async () => {
  const db = getAdminDb();
  if (created.orgIds.length) await db.delete(organization).where(inArray(organization.id, created.orgIds));
  if (created.userIds.length) await db.delete(user).where(inArray(user.id, created.userIds));
  if (created.launchIds.length) await db.delete(demoLaunch).where(inArray(demoLaunch.id, created.launchIds));
});

describe("cleanUpExpiredDemos", () => {
  it("deletes expired demos however overdue, with their users and sessions, and keeps everything else", async () => {
    const justExpired = await seedOrg({ demo: true, expiresAt: new Date(Date.now() - 60_000) });
    const longOverdue = await seedOrg({ demo: true, expiresAt: new Date(Date.now() - 72 * HOUR) });
    const live = await seedOrg({ demo: true, expiresAt: new Date(Date.now() + 12 * HOUR) });
    const real = await seedOrg({ demo: false, expiresAt: null });
    const oldLaunch = await launch(DEMO_LAUNCH_RETENTION_MS + HOUR);
    const recentLaunch = await launch(5 * 60_000);

    const result = await cleanUpExpiredDemos();
    expect(result.deletedOrgs).toBeGreaterThanOrEqual(2);
    expect(result.deletedUsers).toBeGreaterThanOrEqual(6);
    expect(result.deletedLaunches).toBeGreaterThanOrEqual(1);

    const gone = [justExpired, longOverdue];
    const kept = [live, real];
    expect(await existing(organization, gone.map((o) => o.orgId))).toEqual([]);
    expect(await existing(user, gone.flatMap((o) => o.userIds))).toEqual([]);
    expect(await existing(session, gone.flatMap((o) => o.sessionIds))).toEqual([]);
    expect(await existing(kos, gone.map((o) => o.kosId))).toEqual([]);

    expect(await existing(organization, kept.map((o) => o.orgId))).toEqual(kept.map((o) => o.orgId).sort());
    expect(await existing(user, kept.flatMap((o) => o.userIds))).toEqual(kept.flatMap((o) => o.userIds).sort());
    expect(await existing(session, kept.flatMap((o) => o.sessionIds))).toEqual(kept.flatMap((o) => o.sessionIds).sort());

    expect(await existing(demoLaunch, [oldLaunch, recentLaunch])).toEqual([recentLaunch]);
  });

  // Other test files expire demos on the same branch, so these check this file's
  // orgs by id rather than global counts.
  it("doesn't touch an org again when run again", async () => {
    const demo = await seedOrg({ demo: true, expiresAt: new Date(Date.now() - HOUR) });
    const first = await cleanUpExpiredDemos();
    const second = await cleanUpExpiredDemos();
    expect(first.orgIds).toContain(demo.orgId);
    expect(second.orgIds).not.toContain(demo.orgId);
  });

  it("deletes each org once when two runs overlap, and neither errors", async () => {
    const a = await seedOrg({ demo: true, expiresAt: new Date(Date.now() - HOUR) });
    const b = await seedOrg({ demo: true, expiresAt: new Date(Date.now() - HOUR) });
    const [first, second] = await Promise.all([cleanUpExpiredDemos(), cleanUpExpiredDemos()]);
    const mine = (ids: string[]) => ids.filter((id) => id === a.orgId || id === b.orgId);
    expect([...mine(first.orgIds), ...mine(second.orgIds)].sort()).toEqual([a.orgId, b.orgId].sort());
    expect(await existing(organization, [a.orgId, b.orgId])).toEqual([]);
  });

  it("never deletes a real user, even one who is a member of an expired demo org", async () => {
    const demo = await seedOrg({ demo: true, expiresAt: new Date(Date.now() - HOUR), demoUsers: false });
    await cleanUpExpiredDemos();
    expect(await existing(organization, [demo.orgId])).toEqual([]);
    expect(await existing(user, demo.userIds)).toEqual([...demo.userIds].sort());
  });

  it("deletes demo users left with no membership after a day, with their sessions, and nobody else", async () => {
    const oldOrphan = await loneUser({ demo: true, ageMs: ORPHAN_DEMO_USER_AGE_MS + HOUR });
    const youngOrphan = await loneUser({ demo: true, ageMs: HOUR });
    const oldRealUser = await loneUser({ demo: false, ageMs: 30 * 24 * HOUR });
    // Demo users of a live demo still have their membership, however old they are.
    const live = await seedOrg({ demo: true, expiresAt: new Date(Date.now() + 12 * HOUR) });
    await getAdminDb()
      .update(user)
      .set({ createdAt: new Date(Date.now() - ORPHAN_DEMO_USER_AGE_MS - HOUR) })
      .where(inArray(user.id, live.userIds));

    const result = await cleanUpExpiredDemos();
    expect(result.deletedOrphanUsers).toBeGreaterThanOrEqual(1);

    expect(await existing(user, [oldOrphan.userId])).toEqual([]);
    expect(await existing(session, [oldOrphan.sessionId])).toEqual([]);
    const kept = [youngOrphan, oldRealUser];
    expect(await existing(user, kept.map((u) => u.userId))).toEqual(kept.map((u) => u.userId).sort());
    expect(await existing(session, kept.map((u) => u.sessionId))).toEqual(kept.map((u) => u.sessionId).sort());
    expect(await existing(user, live.userIds)).toEqual([...live.userIds].sort());
  });
});

/** A check-in with one area pointing at a stored photo, as an upload leaves it. */
async function photoRow(org: SeededOrg, photoPath: string): Promise<void> {
  const db = getAdminDb();
  const [occ] = await db.select().from(occupancy).where(eq(occupancy.orgId, org.orgId));
  const checkId = newId();
  await db.insert(conditionCheck).values({
    id: checkId,
    orgId: org.orgId,
    roomId: occ!.roomId,
    tenancyId: occ!.tenancyId,
    occupancyId: occ!.id,
    kind: "move_in",
    doneBy: occ!.memberId,
  });
  await db.insert(conditionItem).values({ orgId: org.orgId, checkId, area: "bed", photoPath });
}

describe("emptyDeletedDemoStorage", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
  });

  const photo = new Uint8Array([0xff, 0xd8, 0xff]);

  it("queues an expired demo's prefix with the cleanup, then empties it once the cleanup has committed", async () => {
    vi.stubEnv("STORAGE_DRIVER", "memory");
    const expired = await seedOrg({ demo: true, expiresAt: new Date(Date.now() - 60_000) });
    const noPhotos = await seedOrg({ demo: true, expiresAt: new Date(Date.now() - 60_000) });
    const real = await seedOrg({ demo: false, expiresAt: null });
    await photoRow(expired, `development/org/${expired.orgId}/checks/c/a.jpg`);
    await memoryDriver.put(`development/org/${expired.orgId}/checks/c/a.jpg`, photo, "image/jpeg");
    await memoryDriver.put(`development/org/${expired.orgId}/checks/c/b.jpg`, photo, "image/jpeg");
    await memoryDriver.put(`development/org/${real.orgId}/checks/c/a.jpg`, photo, "image/jpeg");
    await memoryDriver.put("seed/7b-bed.jpg", photo, "image/jpeg");

    await cleanUpExpiredDemos();
    const queued = await getAdminDb().select().from(storageCleanup).where(eq(storageCleanup.prefix, `development/org/${expired.orgId}/`));
    expect(queued).toHaveLength(1);
    expect(await getAdminDb().select().from(storageCleanup).where(eq(storageCleanup.prefix, `development/org/${noPhotos.orgId}/`))).toEqual([]);
    expect(await memoryDriver.exists(`development/org/${expired.orgId}/checks/c/a.jpg`)).toBe(true);

    const result = await emptyDeletedDemoStorage();
    expect(result.deletedFiles).toBeGreaterThanOrEqual(2);
    expect(await memoryDriver.exists(`development/org/${expired.orgId}/checks/c/a.jpg`)).toBe(false);
    expect(await memoryDriver.exists(`development/org/${expired.orgId}/checks/c/b.jpg`)).toBe(false);
    expect(await memoryDriver.exists(`development/org/${real.orgId}/checks/c/a.jpg`)).toBe(true);
    expect(await memoryDriver.exists("seed/7b-bed.jpg")).toBe(true);
    expect(await getAdminDb().select().from(storageCleanup).where(eq(storageCleanup.prefix, `development/org/${expired.orgId}/`))).toEqual([]);
    await memoryDriver.delete([`development/org/${real.orgId}/checks/c/a.jpg`, "seed/7b-bed.jpg"]);
  });

  it("keeps a prefix it couldn't empty for the next run, and reports it", async () => {
    vi.stubEnv("STORAGE_DRIVER", "memory");
    const prefix = `development/org/${newId()}/`;
    await getAdminDb().insert(storageCleanup).values({ prefix });
    await memoryDriver.put(`${prefix}a.jpg`, photo, "image/jpeg");
    const failure = new Error("Blob unavailable");
    const real = memoryDriver.deletePrefix.bind(memoryDriver);
    vi.spyOn(memoryDriver, "deletePrefix").mockImplementation((p) => (p === prefix ? Promise.reject(failure) : real(p)));

    const first = await emptyDeletedDemoStorage();
    expect(first.failedPrefixes).toBeGreaterThanOrEqual(1);
    expect(capture).toHaveBeenCalledWith(failure, { tags: { area: "storage" } });
    expect(await getAdminDb().select().from(storageCleanup).where(eq(storageCleanup.prefix, prefix))).toHaveLength(1);

    vi.restoreAllMocks();
    await emptyDeletedDemoStorage();
    expect(await memoryDriver.exists(`${prefix}a.jpg`)).toBe(false);
    expect(await getAdminDb().select().from(storageCleanup).where(eq(storageCleanup.prefix, prefix))).toEqual([]);
  });

  it("refuses a queued prefix that isn't one org's folder", async () => {
    vi.stubEnv("STORAGE_DRIVER", "memory");
    await getAdminDb().insert(storageCleanup).values({ prefix: "development/org/" });
    try {
      await expect(emptyDeletedDemoStorage()).rejects.toThrow(/Refusing/);
    } finally {
      await getAdminDb().delete(storageCleanup).where(eq(storageCleanup.prefix, "development/org/"));
    }
  });

  it("leaves another environment's queued prefixes and files alone", async () => {
    vi.stubEnv("STORAGE_DRIVER", "memory");
    const prefix = `production/org/${newId()}/`;
    await getAdminDb().insert(storageCleanup).values({ prefix });
    await memoryDriver.put(`${prefix}a.jpg`, photo, "image/jpeg");
    try {
      await emptyDeletedDemoStorage();
      expect(await memoryDriver.exists(`${prefix}a.jpg`)).toBe(true);
      expect(await getAdminDb().select().from(storageCleanup).where(eq(storageCleanup.prefix, prefix))).toHaveLength(1);
    } finally {
      await getAdminDb().delete(storageCleanup).where(eq(storageCleanup.prefix, prefix));
      await memoryDriver.delete([`${prefix}a.jpg`]);
    }
  });

  it("queues only this environment's photos when deleting a demo copied from production", async () => {
    vi.stubEnv("STORAGE_DRIVER", "memory");
    const copied = await seedOrg({ demo: true, expiresAt: new Date(Date.now() - 60_000) });
    await photoRow(copied, `production/org/${copied.orgId}/checks/c/a.jpg`);
    await cleanUpExpiredDemos();
    expect(await getAdminDb().select().from(storageCleanup).where(like(storageCleanup.prefix, `%/org/${copied.orgId}/`))).toEqual([]);
  });
});
