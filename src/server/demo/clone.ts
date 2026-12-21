import "server-only";
import { createHmac } from "node:crypto";
import { and, count, eq, gt, sql } from "drizzle-orm";
import { getAdminDb } from "../db/admin-client";
import { newId } from "../db/id";
import { demoLaunch } from "../db/schema/admin";
import { member, organization, user } from "../db/schema/auth";
import {
  caretakerAssignment,
  conditionCheck,
  conditionItem,
  inviteCode,
  kos,
  moveOutNotice,
  moveRequest,
  notification,
  occupancy,
  room,
  roomType,
  tenancy,
  tenancyRent,
} from "../db/schema/huni";
import { type DemoFixture, demoFixture } from "./fixture";
import { buildDemoRows, type DemoRole } from "./seed";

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

export type { DemoRole };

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
 * them even after a rename. Demo users can't change their email.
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
 * Makes a fresh demo org from the fixture, in one admin transaction:
 *
 * 1. Rate check: at most 5 launches per IP per 10 minutes, under an advisory
 *    lock on the hashed IP so one IP's launches can't both slip under it. And
 *    at most 300 live demo orgs, a plain count, which simultaneous launches
 *    from different IPs may pass by a few. Over either limit nothing is
 *    created.
 * 2. The org (`is_demo`, expires in 24 hours) and a `demo_launch` row.
 * 3. Demo users (`is_demo`, `demo-<random>@huni.invalid`, verified, no account
 *    row so no password), their members and profiles, then every row
 *    buildDemoRows() makes from the fixture, all with fresh ids. One insert per
 *    table, so a launch costs the same round trips however big the seed gets.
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
  /** Tests lower these. The app always uses DEMO_LIMITS. */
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

    const rows = buildDemoRows(fixture, orgId, now);
    await tx.insert(user).values(
      rows.people.map((p) => ({
        id: p.userId,
        name: p.name,
        email: demoEmail(p.signsInAs),
        emailVerified: true,
        isDemo: true,
        lastOrgId: orgId,
        createdAt: now,
        updatedAt: now,
      })),
    );
    await tx
      .insert(member)
      .values(rows.people.map((p) => ({ id: p.memberId, organizationId: orgId, userId: p.userId, role: p.role, createdAt: now })));

    // The member trigger (migration 0009) made each profile with the name. This adds the rest.
    await tx.execute(sql`
      update member_profile p
         set phone = v.phone, emergency_name = v.emergency_name,
             emergency_relation = v.emergency_relation, emergency_phone = v.emergency_phone
        from (values ${sql.join(
          rows.profiles.map(
            (f) =>
              sql`(${f.memberId}::text, ${f.phone ?? null}::text, ${f.emergencyName ?? null}::text, ${f.emergencyRelation ?? null}::text, ${f.emergencyPhone ?? null}::text)`,
          ),
          sql`, `,
        )}) as v(member_id, phone, emergency_name, emergency_relation, emergency_phone)
       where p.member_id = v.member_id`);

    await tx.insert(kos).values(rows.kos);
    await tx.insert(roomType).values(rows.roomTypes);
    await tx.insert(room).values(rows.rooms);
    await tx.insert(caretakerAssignment).values(rows.caretakerAssignments);
    await tx.insert(tenancy).values(rows.tenancies);
    await tx.insert(tenancyRent).values(rows.rents);
    await tx.insert(occupancy).values(rows.occupancies);
    await tx.insert(moveOutNotice).values(rows.moveOutNotices);
    await tx.insert(moveRequest).values(rows.moveRequests);
    await tx.insert(inviteCode).values(rows.inviteCodes);
    await tx.insert(conditionCheck).values(rows.checks);
    await tx.insert(conditionItem).values(rows.checkItems);
    await tx.insert(notification).values(rows.notifications);

    const signsInAs = (role: DemoRole) => rows.people.find((p) => p.signsInAs === role)!.userId;
    return {
      status: "cloned",
      demo: {
        orgId,
        expiresAt,
        users: { owner: signsInAs("owner"), caretaker: signsInAs("caretaker"), tenant: signsInAs("tenant") },
      },
    } as const;
  });
}
