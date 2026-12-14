import "server-only";
import { createHmac } from "node:crypto";
import { and, count, eq, gt, sql } from "drizzle-orm";
import { getAdminDb } from "../db/admin-client";
import { newId } from "../db/id";
import { demoLaunch } from "../db/schema/admin";
import { member, organization, user } from "../db/schema/auth";
import { rupiah } from "@/i18n/format";
import { caretakerAssignment, kos, memberProfile, occupancy, room, roomType, tenancy, tenancyRent } from "../db/schema/huni";
import { type DemoFixture, demoFixture, monthsAgoInZone } from "./fixture";

export const DEMO_LIFETIME_MS = 24 * 60 * 60 * 1000;
export const LAUNCHES_PER_IP = 5;
export const LAUNCH_WINDOW_MS = 10 * 60 * 1000;
export const MAX_LIVE_DEMOS = 300;

/**
 * The advisory lock a launch holds while it checks its IP's limit and clones:
 * one per hashed IP, so launches from one IP queue (and can't both slip under
 * the limit) while different visitors clone in parallel.
 */
export function launchLock(ipHash: string) {
  return sql`select pg_advisory_xact_lock(hashtextextended(${`huni-demo-launch:${ipHash}`}, 0))`;
}

export type DemoRole = "owner" | "caretaker" | "tenant";

export type ClonedDemo = {
  orgId: string;
  expiresAt: Date;
  /** The user each "Try the demo" row signs in as. */
  users: Record<DemoRole, string>;
};

export type CloneResult =
  | { status: "cloned"; demo: ClonedDemo }
  | { status: "rate-limited" }
  | { status: "demo-cap" };

/** IPs are never stored: only a keyed hash, enough to count launches. */
export function hashIp(ip: string, secret = process.env.BETTER_AUTH_SECRET): string {
  if (!secret) throw new Error("BETTER_AUTH_SECRET must be set to hash demo launch IPs");
  return createHmac("sha256", `huni-demo-ip:${secret}`).update(ip).digest("hex");
}

/**
 * `demo-<random>@huni.invalid`. The three users the sign-in rows use are marked
 * `demo-owner-`, `demo-caretaker-` and `demo-tenant-`, so a reused demo finds
 * them even after a rename; demo users can't change their email.
 */
export function demoEmail(signInRole?: DemoRole): string {
  return `demo-${signInRole ? `${signInRole}-` : ""}${newId(16).toLowerCase()}@huni.invalid`;
}

export const DEMO_EMAIL_PREFIX: Record<DemoRole, string> = {
  owner: "demo-owner-",
  caretaker: "demo-caretaker-",
  tenant: "demo-tenant-",
};

/**
 * Makes a fresh demo org from the fixture (spec section 11), in one admin
 * transaction:
 *
 * 1. Rate check: at most 5 launches per IP per 10 minutes, under an advisory
 *    lock on the hashed IP so one IP's launches can't both slip under it; and
 *    at most 300 live demo orgs, a plain count (simultaneous launches from
 *    different IPs may pass it by a few). Over either limit nothing is created.
 * 2. The org (`is_demo`, expires in 24 hours) and a `demo_launch` row.
 * 3. Demo users (`is_demo`, `demo-<random>@huni.invalid`, verified, no account
 *    row so no password), their members, the kos, rooms, the caretaker's
 *    assignment and the occupancies, all with fresh ids.
 */
export type DemoLimits = { launchesPerIp: number; maxLiveDemos: number };

/**
 * `DEMO_MAX_LIVE_DEMOS` can lower the cap (the e2e cap server sets 0), never
 * raise it past MAX_LIVE_DEMOS, so a stray value can't lift the free-tier guard.
 */
export function maxLiveDemos(env: Record<string, string | undefined> = process.env): number {
  const raw = env.DEMO_MAX_LIVE_DEMOS;
  const value = raw !== undefined && /^\d+$/.test(raw) ? Number(raw) : MAX_LIVE_DEMOS;
  return Math.min(value, MAX_LIVE_DEMOS);
}

export const DEMO_LIMITS: DemoLimits = { launchesPerIp: LAUNCHES_PER_IP, maxLiveDemos: maxLiveDemos() };

export async function cloneDemo(opts: {
  ip: string;
  now?: Date;
  fixture?: DemoFixture;
  /** Tests lower these; the app always uses DEMO_LIMITS. */
  limits?: DemoLimits;
}): Promise<CloneResult> {
  const now = opts.now ?? new Date();
  const limits = opts.limits ?? DEMO_LIMITS;
  const fixture = opts.fixture ?? demoFixture;
  const ipHash = hashIp(opts.ip);

  return getAdminDb().transaction(async (tx) => {
    await tx.execute(launchLock(ipHash));

    const [launches] = await tx
      .select({ n: count() })
      .from(demoLaunch)
      .where(and(eq(demoLaunch.ipHash, ipHash), gt(demoLaunch.createdAt, new Date(now.getTime() - LAUNCH_WINDOW_MS))));
    if (launches!.n >= limits.launchesPerIp) return { status: "rate-limited" } as const;

    const [live] = await tx
      .select({ n: count() })
      .from(organization)
      .where(and(eq(organization.isDemo, true), gt(organization.demoExpiresAt, now)));
    if (live!.n >= limits.maxLiveDemos) return { status: "demo-cap" } as const;

    await tx.insert(demoLaunch).values({ ipHash, createdAt: now });

    const orgId = newId();
    const expiresAt = new Date(now.getTime() + DEMO_LIFETIME_MS);
    await tx.insert(organization).values({
      id: orgId,
      name: fixture.org.name,
      slug: `demo-${newId(12).toLowerCase()}`,
      createdAt: now,
      isDemo: true,
      demoExpiresAt: expiresAt,
    });

    const people = [
      { name: fixture.owner.name, role: "owner" as const, signsIn: true },
      { name: fixture.caretaker.name, role: "caretaker" as const, signsIn: true },
      ...fixture.tenants.map((t, i) => ({ name: t.name, role: "tenant" as const, signsIn: i === fixture.featuredTenant })),
    ].map((p) => ({ ...p, userId: newId(), memberId: newId() }));

    await tx.insert(user).values(
      people.map((p) => ({
        id: p.userId,
        name: p.name,
        email: demoEmail(p.signsIn ? p.role : undefined),
        emailVerified: true,
        isDemo: true,
        lastOrgId: orgId,
        createdAt: now,
        updatedAt: now,
      })),
    );
    await tx
      .insert(member)
      .values(people.map((p) => ({ id: p.memberId, organizationId: orgId, userId: p.userId, role: p.role, createdAt: now })));

    const owner = people[0]!;
    const caretaker = people[1]!;
    const tenants = people.slice(2);

    await tx.insert(memberProfile).values(people.map((p) => ({ orgId, memberId: p.memberId, displayName: p.name })));

    const kosRows = fixture.kos.map((k) => ({ ...k, id: newId(), roomTypeId: newId() }));
    await tx
      .insert(kos)
      .values(kosRows.map((k) => ({ id: k.id, orgId, name: k.name, address: k.address, timezone: k.timezone })));
    await tx.insert(roomType).values(
      kosRows.map((k) => ({ id: k.roomTypeId, orgId, kosId: k.id, name: "Standard", maxOccupants: 1, price: rupiah(1_350_000) })),
    );

    const roomRows = kosRows.flatMap((k) =>
      k.rooms.map((r) => ({ ...r, id: newId(), kosId: k.id, roomTypeId: k.roomTypeId, timezone: k.timezone })),
    );
    await tx.insert(room).values(
      roomRows.map((r) => ({
        id: r.id,
        orgId,
        kosId: r.kosId,
        roomTypeId: r.roomTypeId,
        name: r.name,
        groupLabel: r.floor,
        // "Occupied" comes from the stay; the column holds the owner's setting only.
        status: r.status === "occupied" ? ("vacant" as const) : r.status,
      })),
    );

    await tx
      .insert(caretakerAssignment)
      .values({ id: newId(), orgId, memberId: caretaker.memberId, kosId: kosRows[fixture.caretaker.kos]!.id });

    const stays = roomRows
      .filter((r) => r.tenant !== undefined)
      .map((r) => ({
        room: r,
        tenancyId: newId(),
        memberId: tenants[r.tenant!]!.memberId,
        startsOn: monthsAgoInZone(now, fixture.tenants[r.tenant!]!.monthsAgo, r.timezone),
      }));
    await tx.insert(tenancy).values(stays.map((s) => ({ id: s.tenancyId, orgId, roomId: s.room.id, startsOn: s.startsOn })));
    await tx.insert(tenancyRent).values(
      stays.map((s) => ({ orgId, tenancyId: s.tenancyId, amount: rupiah(1_350_000), fromDate: s.startsOn, reason: "start" as const })),
    );
    await tx.insert(occupancy).values(
      stays.map((s) => ({ id: newId(), orgId, roomId: s.room.id, tenancyId: s.tenancyId, memberId: s.memberId, startsOn: s.startsOn })),
    );

    return {
      status: "cloned",
      demo: {
        orgId,
        expiresAt,
        users: { owner: owner.userId, caretaker: caretaker.userId, tenant: tenants[fixture.featuredTenant]!.userId },
      },
    } as const;
  });
}
