/**
 * `pnpm demo:measure`: times the server side of "Try the demo" against the
 * branch in DATABASE_URL_ADMIN (spec section 11 targets: a clone under 2 s, a
 * reused demo under 1 s, warm database). One warm-up run is discarded.
 * Everything it creates is deleted at the end. Refuses to run against main.
 */
import { inArray } from "drizzle-orm";
import { auth, ensureAuthReady } from "../auth/better-auth";
import { closeAdminPool, getAdminDb } from "../db/admin-client";
import { newId } from "../db/id";
import { demoLaunch } from "../db/schema/admin";
import { member, organization, user } from "../db/schema/auth";
import { hashIp } from "./clone";
import { launchDemo } from "./launch";

const CLONES = 5;

/** What signInDemoUser() does, without the Next.js request helpers session.ts imports. */
async function signInDemoUser(userId: string): Promise<void> {
  await ensureAuthReady();
  await auth.api.demoSignIn({ body: { userId }, returnHeaders: true });
}
const REUSES = 10;

function refuseMain(): void {
  const admin = process.env.DATABASE_URL_ADMIN;
  const main = process.env.DATABASE_URL_ADMIN_MAIN;
  if (admin && main && new URL(admin).hostname === new URL(main).hostname) {
    throw new Error("DATABASE_URL_ADMIN points at main. Measure on dev.");
  }
}

function stats(ms: number[]): string {
  const sorted = [...ms].sort((a, b) => a - b);
  const median = sorted[Math.floor(sorted.length / 2)]!;
  return `median ${median.toFixed(0)} ms, max ${sorted.at(-1)!.toFixed(0)} ms (n=${ms.length})`;
}

async function timed<T>(fn: () => Promise<T>): Promise<[T, number]> {
  const start = performance.now();
  const result = await fn();
  return [result, performance.now() - start];
}

async function main(): Promise<void> {
  refuseMain();
  const orgIds: string[] = [];
  const ips: string[] = [];
  const freshIp = () => {
    const ip = `measure-${newId(12)}`;
    ips.push(ip);
    return ip;
  };

  try {
    const clone = async () => {
      const result = await launchDemo({ role: "tenant", cookie: undefined, ip: freshIp() });
      if (result.status !== "ready") throw new Error(`Clone refused: ${result.status}`);
      orgIds.push(result.orgId);
      await signInDemoUser(result.userId);
      return result;
    };

    const [warm] = await timed(clone); // warm-up: connections, JIT, Neon compute
    const cloneTimes: number[] = [];
    for (let i = 0; i < CLONES; i++) cloneTimes.push((await timed(clone))[1]);

    const reuseTimes: number[] = [];
    const roles = ["owner", "caretaker", "tenant"] as const;
    for (let i = 0; i < REUSES; i++) {
      const [, ms] = await timed(async () => {
        const result = await launchDemo({ role: roles[i % 3]!, cookie: warm.cookie!.value, ip: freshIp() });
        if (result.status !== "ready" || !result.reused) throw new Error("Expected to reuse the demo");
        await signInDemoUser(result.userId);
      });
      reuseTimes.push(ms);
    }

    console.log(`Clone + sign-in:  ${stats(cloneTimes)}  (target < 2000 ms)`);
    console.log(`Reuse + sign-in:  ${stats(reuseTimes)}  (target < 1000 ms)`);
  } finally {
    const db = getAdminDb();
    if (orgIds.length) {
      const users = await db.select({ id: member.userId }).from(member).where(inArray(member.organizationId, orgIds));
      await db.delete(organization).where(inArray(organization.id, orgIds));
      if (users.length) await db.delete(user).where(inArray(user.id, users.map((u) => u.id)));
    }
    await db.delete(demoLaunch).where(inArray(demoLaunch.ipHash, ips.map((ip) => hashIp(ip))));
    await closeAdminPool();
  }
}

main().then(
  () => process.exit(0),
  (error: unknown) => {
    console.error(error);
    process.exit(1);
  },
);
