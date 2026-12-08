import { drizzleAdapter } from "@better-auth/drizzle-adapter";
import { betterAuth } from "better-auth";
import { like } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { getAdminDb } from "@/server/db/admin-client";
import { ensureSafeAppRole, getAppDb } from "@/server/db/app-client";
import * as authSchema from "@/server/db/schema/auth";
import { rateLimit } from "@/server/db/schema/auth";
import { auth } from "./better-auth";
import { pruneRateLimits, RATE_LIMIT_RETENTION_MS } from "./rate-limit";
import { rateLimitSchemaOptions } from "./schema-options";

/**
 * Each Vercel instance is its own process, so the limit only holds if the
 * counters are shared. Two separate Better Auth instances stand in for two
 * instances: with Huni's database storage the third try is refused whichever
 * one it reaches, and the count is in the rate_limit table. (Better Auth's
 * memory store is per process, so it can't be compared in one test process.)
 */
const BASE = "http://localhost:3000";
const RULE = { window: 60, max: 2 };
const ipPrefix = `10.254.${Math.floor(Math.random() * 250)}.`;
let next = 1;

function instance(storage: "database" | "memory") {
  return betterAuth({
    baseURL: BASE,
    secret: "rate-limit-test-secret-rate-limit-test-secret",
    database: drizzleAdapter(getAppDb(), { provider: "pg", schema: authSchema }),
    emailAndPassword: { enabled: true },
    rateLimit: { ...rateLimitSchemaOptions, storage, enabled: true, customRules: { "/sign-in/email": RULE } },
    telemetry: { enabled: false },
    logger: { disabled: true },
  });
}

function signIn(auth: ReturnType<typeof instance>, ip: string): Promise<number> {
  return auth
    .handler(
      new Request(`${BASE}/api/auth/sign-in/email`, {
        method: "POST",
        headers: { "content-type": "application/json", origin: BASE, "x-forwarded-for": ip },
        body: JSON.stringify({ email: "nobody-rate-limit@example.com", password: "not the password" }),
      }),
    )
    .then((r) => r.status);
}

beforeAll(() => ensureSafeAppRole());
afterAll(async () => {
  await getAdminDb().delete(rateLimit).where(like(rateLimit.key, `${ipPrefix}%`));
});

describe("auth rate limits", () => {
  it("hold across two instances with the counters in the database", async () => {
    const [a, b] = [instance("database"), instance("database")];
    const ip = `${ipPrefix}${next++}`;
    expect(await signIn(a, ip)).toBe(401);
    expect(await signIn(a, ip)).toBe(401);
    expect(await signIn(b, ip)).toBe(429);
    // Another address has its own count.
    expect(await signIn(b, `${ipPrefix}${next++}`)).toBe(401);

    const rows = await getAdminDb().select().from(rateLimit).where(like(rateLimit.key, `${ip}%`));
    expect(rows).toEqual([expect.objectContaining({ count: RULE.max })]);
  });

});

describe("pruneRateLimits", () => {
  it("deletes rows older than a day and keeps the rest", async () => {
    const ctx = await auth.$context;
    const now = new Date();
    const old = `${ipPrefix}${next++}|/sign-in/email`;
    const recent = `${ipPrefix}${next++}|/sign-in/email`;
    await ctx.adapter.create({ model: "rateLimit", data: { key: old, count: 3, lastRequest: now.getTime() - RATE_LIMIT_RETENTION_MS - 60_000 } });
    await ctx.adapter.create({ model: "rateLimit", data: { key: recent, count: 3, lastRequest: now.getTime() - RATE_LIMIT_RETENTION_MS + 60_000 } });

    expect(await pruneRateLimits(now)).toBeGreaterThanOrEqual(1);
    const left = await getAdminDb().select({ key: rateLimit.key }).from(rateLimit).where(like(rateLimit.key, `${ipPrefix}%`));
    const keys = left.map((r) => r.key);
    expect(keys).not.toContain(old);
    expect(keys).toContain(recent);

    // Running it again deletes nothing more of ours.
    await pruneRateLimits(now);
    expect((await getAdminDb().select({ key: rateLimit.key }).from(rateLimit).where(like(rateLimit.key, recent))).length).toBe(1);
  });
});
