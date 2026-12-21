import { inArray } from "drizzle-orm";
import { afterAll, describe, expect, it } from "vitest";
import { getAdminDb } from "@/server/db/admin-client";
import { newId } from "@/server/db/id";
import { joinAttempt } from "@/server/db/schema/admin";
import { JOIN_ATTEMPT_RETENTION_MS, pruneJoinAttempts } from "./join-attempts";

const ids: string[] = [];
afterAll(async () => {
  await getAdminDb().delete(joinAttempt).where(inArray(joinAttempt.id, ids));
});

describe("pruneJoinAttempts", () => {
  it("deletes join attempts older than a day and keeps newer ones", async () => {
    const now = new Date();
    const old = { id: newId(), keyHash: `test-${newId(8)}`, ok: false, createdAt: new Date(now.getTime() - JOIN_ATTEMPT_RETENTION_MS - 60_000) };
    const recent = { id: newId(), keyHash: old.keyHash, ok: true, createdAt: new Date(now.getTime() - JOIN_ATTEMPT_RETENTION_MS + 60_000) };
    ids.push(old.id, recent.id);
    await getAdminDb().insert(joinAttempt).values([old, recent]);

    expect(await pruneJoinAttempts(now)).toBeGreaterThanOrEqual(1);
    const left = await getAdminDb().select({ id: joinAttempt.id }).from(joinAttempt).where(inArray(joinAttempt.id, ids));
    expect(left.map((r) => r.id)).toEqual([recent.id]);
  });
});
