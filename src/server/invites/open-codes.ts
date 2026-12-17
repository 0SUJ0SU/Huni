import { and, eq, gt, isNull, type SQL, sql } from "drizzle-orm";
import { inviteCode } from "../db/schema/huni";
import type { OrgTx } from "../db/with-org";

/** Not used, not revoked and not expired. */
export const openCode: SQL = and(isNull(inviteCode.usedAt), isNull(inviteCode.revokedAt), gt(inviteCode.expiresAt, sql`now()`))!;

/** For archiving a room or a kos. Returns how many were revoked. */
export async function revokeOpenCodes(tx: OrgTx, where: { roomId: string } | { kosId: string }): Promise<number> {
  const scope = "roomId" in where ? eq(inviteCode.roomId, where.roomId) : eq(inviteCode.kosId, where.kosId);
  const revoked = await tx
    .update(inviteCode)
    .set({ revokedAt: new Date() })
    .where(and(scope, openCode))
    .returning({ id: inviteCode.id });
  return revoked.length;
}
