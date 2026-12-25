import { eq, inArray } from "drizzle-orm";
import { afterAll, afterEach, describe, expect, it, vi } from "vitest";
import { getAdminDb } from "@/server/db/admin-client";
import { cronRun } from "@/server/db/schema/admin";

const capture = vi.hoisted(() => vi.fn());
const cleanup = vi.hoisted(() => vi.fn());
const prune = vi.hoisted(() => vi.fn());
const emptyStorage = vi.hoisted(() => vi.fn());
const pruneJoins = vi.hoisted(() => vi.fn());
const clearPictures = vi.hoisted(() => vi.fn());

vi.mock("@sentry/nextjs", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@sentry/nextjs")>()),
  captureException: capture,
}));
// The cleanup itself is tested in server/demo/cleanup.test.ts. Running it here
// too would race that file's tests (both delete every expired demo on the branch).
vi.mock("@/server/demo/cleanup", () => ({ cleanUpExpiredDemos: cleanup, emptyDeletedDemoStorage: emptyStorage }));
emptyStorage.mockResolvedValue({ emptiedPrefixes: 2, deletedFiles: 5, failedPrefixes: 0 });
// Tested in ../join-attempts.test.ts.
vi.mock("../join-attempts", () => ({ pruneJoinAttempts: pruneJoins }));
pruneJoins.mockResolvedValue(7);
cleanup.mockResolvedValue({ orgIds: ["org_a", "org_b"], deletedOrgs: 2, deletedUsers: 6, deletedOrphanUsers: 3, deletedLaunches: 1 });
// Pruning is tested in server/auth/rate-limit.test.ts.
vi.mock("@/server/auth/rate-limit", () => ({ pruneRateLimits: prune }));
prune.mockResolvedValue(4);
// Tested in server/auth/google-pictures.test.ts.
vi.mock("@/server/auth/google-pictures", () => ({ clearGooglePictures: clearPictures }));
clearPictures.mockResolvedValue(3);

const { GET } = await import("./route");

const SECRET = "test-cron-secret-0123456789";
const url = "http://localhost:3000/api/cron/daily";
const runIds: string[] = [];

function call(authorization?: string): Promise<Response> {
  return GET(new Request(url, { headers: authorization ? { authorization } : {} }));
}

async function runRow(id: string) {
  const [row] = await getAdminDb().select().from(cronRun).where(eq(cronRun.id, id));
  return row!;
}

afterEach(() => {
  vi.unstubAllEnvs();
  capture.mockClear();
});

afterAll(async () => {
  if (runIds.length) await getAdminDb().delete(cronRun).where(inArray(cronRun.id, runIds));
});

describe("GET /api/cron/daily", () => {
  it("refuses requests without the cron secret", async () => {
    vi.stubEnv("CRON_SECRET", SECRET);
    expect((await call()).status).toBe(401);
    expect((await call("Bearer wrong")).status).toBe(401);
    expect((await call(SECRET)).status).toBe(401);
    expect(cleanup).not.toHaveBeenCalled();
  });

  it("refuses everything when no cron secret is configured", async () => {
    vi.stubEnv("CRON_SECRET", "");
    expect((await call("Bearer ")).status).toBe(401);
  });

  it("runs the cleanup and records a succeeded cron_run", async () => {
    vi.stubEnv("CRON_SECRET", SECRET);
    const res = await call(`Bearer ${SECRET}`);
    expect(res.status).toBe(200);
    const body = (await res.json()) as { ok: boolean; runId: string; deletedOrgs: number };
    runIds.push(body.runId);
    expect(body).toMatchObject({
      ok: true,
      deletedOrgs: 2,
      deletedUsers: 6,
      deletedOrphanUsers: 3,
      deletedLaunches: 1,
      emptiedPrefixes: 2,
      deletedFiles: 5,
      failedPrefixes: 0,
      deletedRateLimits: 4,
      deletedJoinAttempts: 7,
      clearedGooglePictures: 3,
    });
    expect(prune).toHaveBeenCalledOnce();
    expect(emptyStorage.mock.invocationCallOrder[0]).toBeGreaterThan(cleanup.mock.invocationCallOrder.at(-1)!);
    expect(body).not.toHaveProperty("orgIds");
    expect(await runRow(body.runId)).toMatchObject({
      job: "daily",
      status: "succeeded",
      finishedAt: expect.any(Date),
      error: null,
    });
  });

  it("records a failed cron_run without personal data, reports it, and answers 500", async () => {
    vi.stubEnv("CRON_SECRET", SECRET);
    const failure = new Error("connection lost while deleting demo for sari@example.com");
    cleanup.mockRejectedValueOnce(failure);

    const res = await call(`Bearer ${SECRET}`);
    expect(res.status).toBe(500);
    const body = (await res.json()) as { ok: boolean; runId: string };
    runIds.push(body.runId);

    const row = await runRow(body.runId);
    expect(row).toMatchObject({ job: "daily", status: "failed", finishedAt: expect.any(Date) });
    expect(row.error).toBe("Error: connection lost while deleting demo for [redacted]");
    expect(capture).toHaveBeenCalledWith(failure, { tags: { area: "cron", job: "daily" } });
  });
});
