import "server-only";
import { and, eq } from "drizzle-orm";
import { orgMemberRole } from "../auth/better-auth";
import { caretakerAssignment, kos, memberProfile } from "../db/schema/huni";
import { type OrgTx, withOrg } from "../db/with-org";
import { assertCan, NotAllowed, NotFound, Refused } from "../errors";
import { invalid } from "../input";
import { loadKos } from "../kos/load";
import type { Actor } from "../permissions/can";

const scopeOf = (actor: Actor) => ({ orgId: actor.orgId, userId: actor.userId });

/** A caretaker of the actor's org, or NotFound. Read before the transaction, since roles live in Better Auth's table. */
async function requireCaretaker(actor: Actor, memberId: string): Promise<void> {
  if ((await orgMemberRole(actor.orgId, memberId)) !== "caretaker") throw new NotFound("caretaker");
}

async function removedAt(tx: OrgTx, memberId: string): Promise<Date | null> {
  const [row] = await tx.select({ removedAt: memberProfile.removedAt }).from(memberProfile).where(eq(memberProfile.memberId, memberId)).for("update");
  if (!row) throw new NotFound("caretaker");
  return row.removedAt;
}

/** Caretaker detail's kos switch, on. A removed caretaker comes back only through a new code. */
export async function assignCaretaker(actor: Actor, memberId: string, kosId: string): Promise<void> {
  assertCan(actor, "caretaker.manage", kosId);
  await requireCaretaker(actor, memberId);
  await withOrg(scopeOf(actor), async (tx) => {
    await loadKos(tx, kosId);
    if (await removedAt(tx, memberId)) throw new Refused("caretaker-removed");
    await tx.insert(caretakerAssignment).values({ orgId: actor.orgId, memberId, kosId }).onConflictDoNothing();
  });
}

/**
 * Caretaker detail's kos switch, off. A caretaker left with no kos keeps their
 * membership and sees "no kos yet".
 */
export async function unassignCaretaker(actor: Actor, memberId: string, kosId: string): Promise<void> {
  assertCan(actor, "caretaker.manage", kosId);
  await withOrg(scopeOf(actor), async (tx) => {
    await tx.delete(caretakerAssignment).where(and(eq(caretakerAssignment.memberId, memberId), eq(caretakerAssignment.kosId, kosId)));
  });
}

/**
 * Removes a caretaker from the org: `removed_at` is set and every assignment
 * goes, so their access ends with the next request. The member row stays for
 * history. Owner only, and allowed on each kos they're assigned to.
 */
export async function removeCaretaker(actor: Actor, memberId: string, now: Date = new Date()): Promise<void> {
  if (actor.role !== "owner") throw new NotAllowed("caretaker.manage");
  await requireCaretaker(actor, memberId);
  await withOrg(scopeOf(actor), async (tx) => {
    if (await removedAt(tx, memberId)) return;
    const assigned = await tx
      .select({ kosId: caretakerAssignment.kosId })
      .from(caretakerAssignment)
      .where(eq(caretakerAssignment.memberId, memberId));
    for (const { kosId } of assigned) assertCan(actor, "caretaker.manage", kosId);
    await tx.delete(caretakerAssignment).where(eq(caretakerAssignment.memberId, memberId));
    await tx.update(memberProfile).set({ removedAt: now }).where(eq(memberProfile.memberId, memberId));
  });
}

export type CaretakerToggles = {
  canPost?: boolean;
  canBroadcast?: boolean;
  canRecordCash?: boolean;
};

/** "Caretakers at Kos Melati 12 can": the three toggles, for everyone caretaking that kos. */
export async function setCaretakerToggles(actor: Actor, kosId: string, toggles: CaretakerToggles): Promise<void> {
  assertCan(actor, "caretaker.manage", kosId);
  const changes: Partial<Record<"caretakerCanPost" | "caretakerCanBroadcast" | "caretakerCanRecordCash", boolean>> = {};
  for (const [key, column] of [
    ["canPost", "caretakerCanPost"],
    ["canBroadcast", "caretakerCanBroadcast"],
    ["canRecordCash", "caretakerCanRecordCash"],
  ] as const) {
    const value = toggles[key];
    if (value === undefined) continue;
    if (typeof value !== "boolean") throw invalid(key);
    changes[column] = value;
  }
  if (Object.keys(changes).length === 0) return;
  await withOrg(scopeOf(actor), async (tx) => {
    await loadKos(tx, kosId, { lock: true });
    await tx.update(kos).set(changes).where(eq(kos.id, kosId));
  });
}
