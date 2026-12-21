import "server-only";
import { and, eq, like } from "drizzle-orm";
import { getAdminDb } from "../db/admin-client";
import { member, organization, user } from "../db/schema/auth";
import { cloneDemo, DEMO_EMAIL_PREFIX, type DemoLimits, type DemoRole } from "./clone";
import { storage } from "../storage";
import { type DemoCookie, demoCookie, readDemoCookie } from "./cookie";
import { uploadSeedPhotos } from "./seed-photos";

export type LaunchResult =
  /** Sign in as `userId`, and set `cookie` when present (a new copy). */
  | { status: "ready"; orgId: string; userId: string; reused: boolean; cookie?: DemoCookie }
  /** Nothing created. `clearCookie` when the old cookie was bad. */
  | { status: "rate-limited" | "demo-cap"; clearCookie: boolean };

export type DemoOrgStatus = "live" | "expired" | "gone" | "not-a-demo";

/** Whether `orgId` is a demo that's still running. */
export async function demoOrgStatus(orgId: string, now: Date = new Date()): Promise<DemoOrgStatus> {
  const [org] = await getAdminDb()
    .select({ isDemo: organization.isDemo, expiresAt: organization.demoExpiresAt })
    .from(organization)
    .where(eq(organization.id, orgId));
  if (!org) return "gone";
  if (!org.isDemo) return "not-a-demo";
  if (!org.expiresAt || org.expiresAt.getTime() <= now.getTime()) return "expired";
  return "live";
}

/** The demo user a "Try the demo" row (or "See this demo as") signs in as. */
export async function demoUserFor(orgId: string, role: DemoRole): Promise<string | null> {
  const [row] = await getAdminDb()
    .select({ id: user.id })
    .from(member)
    .innerJoin(user, eq(user.id, member.userId))
    .where(
      and(
        eq(member.organizationId, orgId),
        eq(member.role, role),
        eq(user.isDemo, true),
        like(user.email, `${DEMO_EMAIL_PREFIX[role]}%`),
      ),
    )
    .limit(1);
  return row?.id ?? null;
}

/**
 * "Try the demo" as `role`:
 *
 * - The cookie names a live demo org → that org's user for the role. Nothing is created.
 * - No cookie, a tampered or expired one, or one naming a real org, a deleted
 *   org or anything else that isn't a live demo → a fresh clone (rate limits
 *   apply) and a new cookie, which replaces the bad one.
 *
 * `fresh` is "Start a fresh demo": always clone. The old copy is left for cleanup.
 */
export async function launchDemo(opts: {
  role: DemoRole;
  cookie: string | undefined;
  ip: string;
  fresh?: boolean;
  now?: Date;
  limits?: DemoLimits;
}): Promise<LaunchResult> {
  const now = opts.now ?? new Date();
  const check = readDemoCookie(opts.cookie, now);

  // A cookie is usable only if it's signed, unexpired and names a live demo org.
  const usable = check.status === "valid" && (await demoOrgStatus(check.orgId, now)) === "live";

  if (usable && !opts.fresh) {
    const userId = await demoUserFor(check.orgId, opts.role);
    if (userId) return { status: "ready", orgId: check.orgId, userId, reused: true };
  }

  const cloned = await cloneDemo({ ip: opts.ip, now, limits: opts.limits });
  if (cloned.status !== "cloned") {
    return { status: cloned.status, clearCookie: check.status !== "missing" && !usable };
  }
  const { demo } = cloned;
  // Blob stores get the seed photos from `pnpm demo:upload-seed-photos`. Memory storage starts empty in each process.
  const files = storage();
  if (files.name === "memory") await uploadSeedPhotos(files);
  return {
    status: "ready",
    orgId: demo.orgId,
    userId: demo.users[opts.role],
    reused: false,
    cookie: demoCookie(demo.orgId, demo.expiresAt),
  };
}
