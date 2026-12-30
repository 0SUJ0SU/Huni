/**
 * Demo clone, sign-in and cookie handling against a real Neon branch.
 */
import { and, count, eq, inArray, isNotNull } from "drizzle-orm";
import { afterAll, describe, expect, it, vi } from "vitest";
import { auth } from "@/server/auth/better-auth";
import { lookupMember, signInDemoUser } from "@/server/auth/session";
import { getAdminDb } from "@/server/db/admin-client";
import { newId } from "@/server/db/id";
import { demoLaunch } from "@/server/db/schema/admin";
import { account, member, organization, session, user } from "@/server/db/schema/auth";
import {
  caretakerAssignment,
  conditionItem,
  inviteCode,
  kos,
  memberProfile,
  moveOutNotice,
  notification,
  occupancy,
  room,
} from "@/server/db/schema/huni";
import { checkPhotoPathFor, readCheckPhoto } from "@/server/checks/photos";
import { startCheck } from "@/server/checks/checks";
import { careToday } from "@/server/checks/due";
import { lookupInvite } from "@/server/invites/functions";
import { roomsOf } from "@/server/shell/rooms";
import { tenantStay } from "@/server/tenants/stay";
import { confirmMoveOutNotice } from "@/server/stays/move-out";
import { sessionHeaders } from "../../../tests/helpers/auth";
import { type DemoRole, hashIp, launchLock } from "./clone";
import { DEMO_COOKIE, demoCookieValue } from "./cookie";
import { demoFixture } from "./fixture";
import { demoUserFor, launchDemo } from "./launch";

// CI talks to Neon across the Pacific, and a clone is several round trips.
vi.setConfig({ testTimeout: 90_000 });

const ROLES: DemoRole[] = ["owner", "caretaker", "tenant"];
const BASE = process.env.BETTER_AUTH_URL ?? "http://localhost:3000";
const created = { orgIds: new Set<string>(), ips: new Set<string>(), realOrgIds: [] as string[], realUserIds: [] as string[] };

/** A fresh IP per test, so rate limits from one test never reach another. */
function testIp(): string {
  const ip = `test-${newId(12)}`;
  created.ips.add(ip);
  return ip;
}

async function launch(opts: Parameters<typeof launchDemo>[0]) {
  const result = await launchDemo(opts);
  if (result.status === "ready") created.orgIds.add(result.orgId);
  return result;
}

async function launchReady(opts: Parameters<typeof launchDemo>[0]) {
  const result = await launch(opts);
  if (result.status !== "ready") throw new Error(`Expected a demo, got ${result.status}`);
  return result;
}

async function signedInHeaders(userId: string, demoCookie?: string): Promise<Headers> {
  const res = await signInDemoUser(userId);
  const headers = sessionHeaders(new Response(null, { headers: res }));
  if (demoCookie) headers.set("cookie", `${headers.get("cookie")}; ${DEMO_COOKIE}=${encodeURIComponent(demoCookie)}`);
  return headers;
}

async function rowCount(table: typeof kos | typeof room | typeof occupancy | typeof caretakerAssignment, orgId: string) {
  const [row] = await getAdminDb().select({ n: count() }).from(table).where(eq(table.orgId, orgId));
  return row!.n;
}

afterAll(async () => {
  const db = getAdminDb();
  const orgIds = [...created.orgIds, ...created.realOrgIds];
  if (orgIds.length) {
    const users = await db.select({ id: member.userId }).from(member).where(inArray(member.organizationId, orgIds));
    await db.delete(organization).where(inArray(organization.id, orgIds));
    const userIds = [...users.map((u) => u.id), ...created.realUserIds];
    if (userIds.length) await db.delete(user).where(inArray(user.id, userIds));
  }
  if (created.ips.size) {
    await db.delete(demoLaunch).where(inArray(demoLaunch.ipHash, [...created.ips].map((ip) => hashIp(ip))));
  }
});

describe("clone", () => {
  it("copies the fixture into a fresh demo org with demo users that have no password", async () => {
    const { orgId } = await launchReady({ role: "tenant", cookie: undefined, ip: testIp() });
    const db = getAdminDb();

    const [org] = await db.select().from(organization).where(eq(organization.id, orgId));
    expect(org).toMatchObject({ isDemo: true, name: demoFixture.org.name });
    const hoursLeft = (org!.demoExpiresAt!.getTime() - Date.now()) / 3_600_000;
    expect(hoursLeft).toBeGreaterThan(23.9);
    expect(hoursLeft).toBeLessThanOrEqual(24);

    const people = await db
      .select({ id: user.id, email: user.email, isDemo: user.isDemo, verified: user.emailVerified, role: member.role })
      .from(member)
      .innerJoin(user, eq(user.id, member.userId))
      .where(eq(member.organizationId, orgId));
    expect(people).toHaveLength(1 + demoFixture.caretakers.length + demoFixture.tenants.length);
    for (const p of people) {
      expect(p).toMatchObject({ isDemo: true, verified: true });
      expect(p.email).toMatch(/^demo-[a-z0-9-]+@huni\.invalid$/);
    }
    expect(people.filter((p) => p.role === "owner")).toHaveLength(1);
    expect(people.filter((p) => p.role === "caretaker")).toHaveLength(demoFixture.caretakers.length);
    const accounts = await db.select({ n: count() }).from(account).where(inArray(account.userId, people.map((p) => p.id)));
    expect(accounts[0]!.n).toBe(0);

    const rooms = demoFixture.kos.reduce((n, k) => n + k.rooms.length, 0);
    expect(await rowCount(kos, orgId)).toBe(demoFixture.kos.length);
    expect(await rowCount(room, orgId)).toBe(rooms);
    expect(await rowCount(occupancy, orgId)).toBe(demoFixture.tenants.length);
    expect(await rowCount(caretakerAssignment, orgId)).toBe(demoFixture.caretakers.length);

    // Rani lives in 7B of the first kos.
    const rani = await demoUserFor(orgId, "tenant");
    const [home] = await db
      .select({ room: room.name, kos: kos.name })
      .from(occupancy)
      .innerJoin(member, eq(member.id, occupancy.memberId))
      .innerJoin(room, eq(room.id, occupancy.roomId))
      .innerJoin(kos, eq(kos.id, room.kosId))
      .where(and(eq(member.userId, rani!), eq(occupancy.orgId, orgId)));
    expect(home).toEqual({ room: "7B", kos: demoFixture.kos[0]!.name });
  });

  it("seeds Phase 1's stories so the app's own readers and writers work on them", async () => {
    const { orgId } = await launchReady({ role: "owner", cookie: undefined, ip: testIp() });
    const db = getAdminDb();
    const actorAs = async (role: DemoRole) => {
      const found = await lookupMember(await signedInHeaders((await demoUserFor(orgId, role))!));
      if (found.status !== "member") throw new Error(`No ${role} in the demo`);
      return found.actor;
    };
    const [owner, caretaker, rani] = [await actorAs("owner"), await actorAs("caretaker"), await actorAs("tenant")];
    const memberNamed = async (name: string) => {
      const [row] = await db
        .select({ id: memberProfile.memberId })
        .from(memberProfile)
        .where(and(eq(memberProfile.orgId, orgId), eq(memberProfile.displayName, name)));
      return row!.id;
    };

    const [anggrek] = await db.select({ id: kos.id }).from(kos).where(and(eq(kos.orgId, orgId), eq(kos.name, "Kos Anggrek")));
    const statuses = Object.fromEntries((await roomsOf(owner, anggrek!.id)).flatMap((g) => g.rooms.map((r) => [r.name, r.status])));
    expect(statuses).toMatchObject({ "1B": "occupied", "2C": "vacant", "3A": "maintenance", "7B": "occupied", "8A": "reserved", "9B": "reserved" });
    await expect(tenantStay(rani)).resolves.toMatchObject({ state: "current", room: { name: "7B" }, kosName: "Kos Anggrek" });

    const [profile] = await db.select().from(memberProfile).where(eq(memberProfile.memberId, rani.memberId));
    expect(profile).toMatchObject({ displayName: "Rani Pratiwi", emergencyName: "Ibu Wati", phone: expect.stringMatching(/^\+62/) });

    const [code] = await db.select({ code: inviteCode.code }).from(inviteCode).where(eq(inviteCode.orgId, orgId));
    await expect(lookupInvite(code!.code, { ip: testIp(), userId: null })).resolves.toMatchObject({ status: "demo" });

    // Rani's move-in photos are the shared seed files, which launch put in memory storage.
    const [item] = await db
      .select({ id: conditionItem.id })
      .from(conditionItem)
      .where(and(eq(conditionItem.orgId, orgId), eq(conditionItem.area, "bed"), isNotNull(conditionItem.photoPath)));
    const path = await checkPhotoPathFor(rani, item!.id);
    expect(path).toBe("seed/checks/bed.jpg");
    await expect(readCheckPhoto(path)).resolves.toMatchObject({ contentType: "image/jpeg" });

    // Wulan moves in today and has no check-in yet, so Pak Joko can start one.
    const [wulan] = await db.select({ id: occupancy.id }).from(occupancy).where(eq(occupancy.memberId, await memberNamed("Wulan Sari")));
    const day = await careToday(caretaker, anggrek!.id);
    expect(day.addedToday).toBe(false);
    // Ayu's check-in from the 1st can be overdue too, depending on today's date.
    expect(day.todo.map((c) => [c.kind, c.roomName, c.overdue])).toContainEqual(["move_in", "1B", false]);
    await expect(startCheck(caretaker, wulan!.id, "move_in")).resolves.toMatchObject({ doneAt: null });

    // Confirming Budi's notice frees 2D, and both people waiting for it hear.
    const [notice] = await db.select({ id: moveOutNotice.id }).from(moveOutNotice).where(eq(moveOutNotice.orgId, orgId));
    await confirmMoveOutNotice(owner, notice!.id, {});
    const freed = await db
      .select({ memberId: notification.memberId })
      .from(notification)
      .where(and(eq(notification.orgId, orgId), eq(notification.kind, "room.freed")));
    expect(freed.map((f) => f.memberId).sort()).toEqual([await memberNamed("Nadia Safitri"), await memberNamed("Sinta Anggraini")].sort());
  });

  it("gives each clone fresh ids, so two copies share nothing", async () => {
    const a = await launchReady({ role: "owner", cookie: undefined, ip: testIp() });
    const b = await launchReady({ role: "owner", cookie: undefined, ip: testIp() });
    expect(a.orgId).not.toBe(b.orgId);
    expect(a.userId).not.toBe(b.userId);
  });
});

describe("demo sessions through Better Auth", () => {
  it("signs in all three users and reads each session back with getSession", async () => {
    const first = await launchReady({ role: "owner", cookie: undefined, ip: testIp() });
    const cookie = first.cookie!.value;

    for (const role of ROLES) {
      const { userId, orgId, reused } = await launchReady({ role, cookie, ip: testIp() });
      expect(orgId).toBe(first.orgId);
      expect(reused).toBe(true);

      const headers = await signedInHeaders(userId);
      const got = await auth.api.getSession({ headers });
      expect(got?.user.id).toBe(userId);
      expect((got?.user as { isDemo?: boolean }).isDemo).toBe(true);
      expect(got?.session.activeOrganizationId).toBe(first.orgId);

      const member = await lookupMember(headers);
      expect(member).toMatchObject({ status: "member", actor: { role, orgId: first.orgId, isDemo: true } });
    }
  });

  it("is not reachable over HTTP", async () => {
    const { userId } = await launchReady({ role: "tenant", cookie: undefined, ip: testIp() });
    for (const path of ["/demo-sign-in", "/demoSignIn", "/demo/sign-in"]) {
      const res = await auth.handler(
        new Request(`${BASE}/api/auth${path}`, {
          method: "POST",
          headers: { "content-type": "application/json", origin: BASE },
          body: JSON.stringify({ userId }),
        }),
      );
      expect(res.status).toBe(404);
      expect(res.headers.getSetCookie()).toEqual([]);
    }
  });

  it("refuses to sign in a real user this way", async () => {
    const realId = newId();
    created.realUserIds.push(realId);
    await getAdminDb().insert(user).values({ id: realId, name: "Real", email: `real-${realId}@example.com`.toLowerCase(), emailVerified: true });
    await expect(signInDemoUser(realId)).rejects.toMatchObject({ status: "FORBIDDEN" });
  });
});

describe("demo users can't use other sign-in methods or change their account", () => {
  it("refuses a password sign-in even if a demo user somehow has a password", async () => {
    const { userId } = await launchReady({ role: "owner", cookie: undefined, ip: testIp() });
    const ctx = await auth.$context;
    const [demo] = await getAdminDb().select({ email: user.email }).from(user).where(eq(user.id, userId));
    await ctx.internalAdapter.linkAccount({
      userId,
      providerId: "credential",
      accountId: userId,
      password: await ctx.password.hash("correct horse 8"),
    });
    await expect(
      auth.api.signInEmail({ body: { email: demo!.email, password: "correct horse 8" } }),
    ).rejects.toMatchObject({ status: "FORBIDDEN", body: { code: "DEMO_SIGN_IN_ONLY" } });
  });

  it("refuses a session from any other path, which is how a Google callback would make one", async () => {
    const { userId } = await launchReady({ role: "caretaker", cookie: undefined, ip: testIp() });
    const ctx = await auth.$context;
    await expect(ctx.internalAdapter.createSession(userId)).rejects.toMatchObject({
      status: "FORBIDDEN",
      body: { code: "DEMO_SIGN_IN_ONLY" },
    });
    const sessions = await getAdminDb().select({ n: count() }).from(session).where(eq(session.userId, userId));
    expect(sessions[0]!.n).toBe(0);
  });

  it("refuses email, password and linked-account changes, through the API and over HTTP", async () => {
    const { userId } = await launchReady({ role: "tenant", cookie: undefined, ip: testIp() });
    const headers = await signedInHeaders(userId);

    await expect(auth.api.changeEmail({ body: { newEmail: "mine@example.com" }, headers })).rejects.toMatchObject({
      status: "FORBIDDEN",
      body: { code: "DEMO_ACCOUNT_LOCKED" },
    });
    await expect(
      auth.api.changePassword({ body: { currentPassword: "x".repeat(8), newPassword: "y".repeat(8) }, headers }),
    ).rejects.toMatchObject({ status: "FORBIDDEN", body: { code: "DEMO_ACCOUNT_LOCKED" } });

    for (const [path, body] of [
      ["/change-email", { newEmail: "mine@example.com" }],
      ["/change-password", { currentPassword: "x".repeat(8), newPassword: "y".repeat(8) }],
      ["/link-social", { provider: "google" }],
      ["/delete-user", {}],
    ] as const) {
      const res = await auth.handler(
        new Request(`${BASE}/api/auth${path}`, {
          method: "POST",
          headers: { "content-type": "application/json", origin: BASE, cookie: headers.get("cookie")! },
          body: JSON.stringify(body),
        }),
      );
      expect(res.status, path).toBe(403);
    }
    const [after] = await getAdminDb().select({ email: user.email }).from(user).where(eq(user.id, userId));
    expect(after!.email).toMatch(/@huni\.invalid$/);
  });
});

describe("the demo cookie", () => {
  it("reuses the same org for every role, and makes nothing new", async () => {
    const first = await launchReady({ role: "tenant", cookie: undefined, ip: testIp() });
    expect(first.reused).toBe(false);
    expect(first.cookie?.name).toBe(DEMO_COOKIE);

    const users = new Set<string>();
    for (const role of ROLES) {
      const again = await launchReady({ role, cookie: first.cookie!.value, ip: testIp() });
      expect(again).toMatchObject({ orgId: first.orgId, reused: true });
      expect(again.cookie).toBeUndefined();
      users.add(again.userId);
    }
    expect(users.size).toBe(3);
  });

  it("makes a fresh copy for a tampered cookie, never opening the org it points at", async () => {
    const mine = await launchReady({ role: "owner", cookie: undefined, ip: testIp() });
    const someoneElses = await launchReady({ role: "owner", cookie: undefined, ip: testIp() });
    const [, exp, sig] = mine.cookie!.value.split(".");
    const tampered = `${someoneElses.orgId}.${exp}.${sig}`;

    const result = await launchReady({ role: "owner", cookie: tampered, ip: testIp() });
    expect(result.reused).toBe(false);
    expect([mine.orgId, someoneElses.orgId]).not.toContain(result.orgId);
    expect(result.cookie).toBeDefined();
  });

  it("makes a fresh copy for a correctly signed cookie that names a real org", async () => {
    const realOrg = newId();
    created.realOrgIds.push(realOrg);
    await getAdminDb().insert(organization).values({ id: realOrg, name: "Real kos", slug: `real-${realOrg}`.toLowerCase(), createdAt: new Date() });
    const forged = demoCookieValue(realOrg, new Date(Date.now() + 3_600_000));

    const result = await launchReady({ role: "owner", cookie: forged, ip: testIp() });
    expect(result.orgId).not.toBe(realOrg);
    expect(result.reused).toBe(false);
  });

  it("makes a fresh copy when the cookie has expired", async () => {
    const old = await launchReady({ role: "tenant", cookie: undefined, ip: testIp() });
    const expired = demoCookieValue(old.orgId, new Date(Date.now() - 1000));
    const result = await launchReady({ role: "tenant", cookie: expired, ip: testIp() });
    expect(result.orgId).not.toBe(old.orgId);
  });

  it("makes a fresh copy when the org behind the cookie was cleaned up", async () => {
    const old = await launchReady({ role: "tenant", cookie: undefined, ip: testIp() });
    await getAdminDb().delete(organization).where(eq(organization.id, old.orgId));
    const result = await launchReady({ role: "tenant", cookie: old.cookie!.value, ip: testIp() });
    expect(result.orgId).not.toBe(old.orgId);
    expect(result.reused).toBe(false);
  });

  it("starts a fresh demo on request, leaving the old copy for cleanup", async () => {
    const old = await launchReady({ role: "caretaker", cookie: undefined, ip: testIp() });
    const fresh = await launchReady({ role: "caretaker", cookie: old.cookie!.value, ip: testIp(), fresh: true });
    expect(fresh.orgId).not.toBe(old.orgId);
    const [stillThere] = await getAdminDb().select({ id: organization.id }).from(organization).where(eq(organization.id, old.orgId));
    expect(stillThere).toBeDefined();
  });
});

describe("demo ended", () => {
  it("sends a signed-in demo user whose demo expired to Demo ended", async () => {
    const demo = await launchReady({ role: "tenant", cookie: undefined, ip: testIp() });
    // The demo cookie goes along, as in a browser: if cleanup removes the
    // expired org (and the session) before the lookup, the cookie still says so.
    const headers = await signedInHeaders(demo.userId, demo.cookie!.value);
    await getAdminDb()
      .update(organization)
      .set({ demoExpiresAt: new Date(Date.now() - 1000) })
      .where(eq(organization.id, demo.orgId));
    await expect(lookupMember(headers)).resolves.toEqual({ status: "demo-ended" });
  });

  it("sends a signed-in demo user whose org was deleted mid-session to Demo ended, not to onboarding", async () => {
    const demo = await launchReady({ role: "owner", cookie: undefined, ip: testIp() });
    const headers = await signedInHeaders(demo.userId);
    const members = await getAdminDb().select({ id: member.userId }).from(member).where(eq(member.organizationId, demo.orgId));
    // The org alone, before cleanup gets to the users and their sessions.
    await getAdminDb().delete(organization).where(eq(organization.id, demo.orgId));
    try {
      await expect(lookupMember(headers)).resolves.toEqual({ status: "demo-ended" });
    } finally {
      // Cleanup finds demo users through their membership, so remove these by hand.
      const ids = members.map((m) => m.id);
      await getAdminDb().delete(user).where(and(inArray(user.id, ids), eq(user.isDemo, true)));
    }
  });

  it("sends a signed-out browser whose demo was cleaned up to Demo ended", async () => {
    const demo = await launchReady({ role: "owner", cookie: undefined, ip: testIp() });
    await getAdminDb().delete(organization).where(eq(organization.id, demo.orgId));
    const headers = new Headers({ cookie: `${DEMO_COOKIE}=${encodeURIComponent(demo.cookie!.value)}` });
    await expect(lookupMember(headers)).resolves.toEqual({ status: "demo-ended" });
  });

  it("treats a tampered cookie as no demo at all", async () => {
    const headers = new Headers({ cookie: `${DEMO_COOKIE}=${newId()}.${Date.now() + 3_600_000}.forged` });
    await expect(lookupMember(headers)).resolves.toEqual({ status: "signed-out" });
  });
});

describe("rate limits", () => {
  it("allows 5 launches per IP in 10 minutes, then refuses and creates nothing", async () => {
    const ip = testIp();
    for (let i = 0; i < 5; i++) await launchReady({ role: "tenant", cookie: undefined, ip });
    // Scoped to this IP: other test files create orgs on the same branch in parallel.
    const launchesFrom = async () =>
      (await getAdminDb().select({ n: count() }).from(demoLaunch).where(eq(demoLaunch.ipHash, hashIp(ip))))[0]!.n;
    expect(await launchesFrom()).toBe(5);

    await expect(launch({ role: "tenant", cookie: undefined, ip })).resolves.toEqual({
      status: "rate-limited",
      clearCookie: false,
    });
    expect(await launchesFrom()).toBe(5);

    // Another IP is unaffected.
    await expect(launch({ role: "tenant", cookie: undefined, ip: testIp() })).resolves.toMatchObject({ status: "ready" });
  });

  it("lets launches older than 10 minutes fall out of the window", async () => {
    const ip = testIp();
    const elevenMinutesAgo = new Date(Date.now() - 11 * 60_000);
    await getAdminDb()
      .insert(demoLaunch)
      .values(Array.from({ length: 5 }, () => ({ ipHash: hashIp(ip), createdAt: elevenMinutesAgo })));
    await expect(launch({ role: "owner", cookie: undefined, ip })).resolves.toMatchObject({ status: "ready" });
  });

  it("holds the limit when launches from one IP arrive at once", async () => {
    const ip = testIp();
    const results = await Promise.all(Array.from({ length: 7 }, () => launch({ role: "tenant", cookie: undefined, ip })));
    expect(results.filter((r) => r.status === "ready")).toHaveLength(5);
    expect(results.filter((r) => r.status === "rate-limited")).toHaveLength(2);
  });

  it("doesn't make launches from different IPs wait on each other", async () => {
    const [busyIp, otherIp] = [testIp(), testIp()];
    // Hold busyIp's launch lock, as a launch from it would while cloning.
    let release!: () => void;
    const released = new Promise<void>((resolve) => (release = resolve));
    let holding!: () => void;
    const held = new Promise<void>((resolve) => (holding = resolve));
    const holder = getAdminDb().transaction(async (tx) => {
      await tx.execute(launchLock(hashIp(busyIp)));
      holding();
      await released;
    });
    await held;
    try {
      let busyDone = false;
      const busy = launch({ role: "tenant", cookie: undefined, ip: busyIp }).finally(() => (busyDone = true));
      // Another IP clones straight through while busyIp's lock is held...
      await expect(launch({ role: "tenant", cookie: undefined, ip: otherIp })).resolves.toMatchObject({ status: "ready" });
      // ...and the same IP waits for it.
      expect(busyDone).toBe(false);
      release();
      await expect(busy).resolves.toMatchObject({ status: "ready" });
    } finally {
      release();
      await holder;
    }
  });

  it("refuses at the live demo cap, creates nothing, and clears a bad cookie while saying so", async () => {
    // A cap of 0 is always reached, whatever other test files are doing.
    const ip = testIp();
    await expect(
      launch({ role: "owner", cookie: "tampered.value.here", ip, limits: { launchesPerIp: 5, maxLiveDemos: 0 } }),
    ).resolves.toEqual({ status: "demo-cap", clearCookie: true });
    const launches = await getAdminDb().select({ n: count() }).from(demoLaunch).where(eq(demoLaunch.ipHash, hashIp(ip)));
    expect(launches[0]!.n).toBe(0);
  });
});
