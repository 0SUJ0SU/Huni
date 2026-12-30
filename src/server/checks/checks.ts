import "server-only";
import { and, eq, isNotNull } from "drizzle-orm";
import { conditionCheck, type conditionCheckKind, conditionItem, DEFAULT_CHECK_AREAS } from "../db/schema/huni";
import { type OrgTx, withOrg } from "../db/with-org";
import { assertCan, NotFound, Refused } from "../errors";
import { invalid, optionalText, requiredText } from "../input";
import type { Actor } from "../permissions/can";
import { loadOccupancy } from "../stays/booking";

export type CheckKind = (typeof conditionCheckKind.enumValues)[number];
type CheckRow = typeof conditionCheck.$inferSelect;
type ItemRow = typeof conditionItem.$inferSelect;

export const CHECK_AREA_MAX = 40;
export const CHECK_NOTE_MAX = 200;
export const KEYS_MAX = 20;

const scopeOf = (actor: Actor) => ({ orgId: actor.orgId, userId: actor.userId });

/** A check with its room's kos, locked, refused once finished. */
async function openCheck(tx: OrgTx, actor: Actor, checkId: string): Promise<CheckRow> {
  const [row] = await tx.select().from(conditionCheck).where(eq(conditionCheck.id, checkId)).for("update");
  if (!row) throw new NotFound("conditionCheck");
  const occ = await loadOccupancy(tx, row.occupancyId);
  assertCan(actor, "check.perform", occ.kosId);
  if (row.doneAt) throw new Refused("check-done");
  return row;
}

/** An area of a check that's still open, which the actor may work on. */
export async function itemOfOpenCheck(tx: OrgTx, actor: Actor, itemId: string, options: { lock?: boolean } = {}): Promise<ItemRow> {
  const query = tx.select().from(conditionItem).where(eq(conditionItem.id, itemId));
  const [item] = options.lock ? await query.for("update") : await query;
  if (!item) throw new NotFound("conditionItem");
  await openCheck(tx, actor, item.checkId);
  return item;
}

/**
 * Starts a check-in or check-out for one occupancy, with a row for each
 * default area, or returns the one already started. A check-out needs the
 * stay to have a last day (a confirmed notice or a check-out), and takes its
 * keys total from the check-in's keys.
 */
export async function startCheck(actor: Actor, occupancyId: string, kind: CheckKind): Promise<{ checkId: string; doneAt: Date | null }> {
  if (kind !== "move_in" && kind !== "move_out") throw invalid("kind");
  return withOrg(scopeOf(actor), async (tx) => {
    const occ = await loadOccupancy(tx, occupancyId, { lock: true });
    assertCan(actor, "check.perform", occ.kosId);
    const [existing] = await tx
      .select({ id: conditionCheck.id, doneAt: conditionCheck.doneAt })
      .from(conditionCheck)
      .where(and(eq(conditionCheck.occupancyId, occ.id), eq(conditionCheck.kind, kind)));
    if (existing) return { checkId: existing.id, doneAt: existing.doneAt };
    if (kind === "move_out" && occ.endsOn === null) throw new Refused("no-last-day");

    let keysTotal: number | null = null;
    if (kind === "move_out") {
      const [checkIn] = await tx
        .select({ keysCount: conditionCheck.keysCount })
        .from(conditionCheck)
        .where(and(eq(conditionCheck.occupancyId, occ.id), eq(conditionCheck.kind, "move_in"), isNotNull(conditionCheck.doneAt)));
      keysTotal = checkIn?.keysCount ?? null;
    }
    const [created] = await tx
      .insert(conditionCheck)
      .values({ orgId: actor.orgId, roomId: occ.roomId, tenancyId: occ.tenancyId, occupancyId: occ.id, kind, keysTotal, doneBy: actor.memberId })
      .returning({ id: conditionCheck.id });
    await tx
      .insert(conditionItem)
      .values(DEFAULT_CHECK_AREAS.map((area) => ({ orgId: actor.orgId, checkId: created!.id, area })));
    return { checkId: created!.id, doneAt: null };
  });
}

/** "Add an area": the person's own text, 1 to 40 characters. */
export async function addCheckArea(actor: Actor, checkId: string, area: string): Promise<{ itemId: string }> {
  const text = requiredText(area, CHECK_AREA_MAX, "area");
  return withOrg(scopeOf(actor), async (tx) => {
    await openCheck(tx, actor, checkId);
    const [row] = await tx
      .insert(conditionItem)
      .values({ orgId: actor.orgId, checkId, area: text, custom: true })
      .returning({ id: conditionItem.id });
    return { itemId: row!.id };
  });
}

/** Removes an area someone added. The default ones stay. */
export async function removeCheckArea(actor: Actor, itemId: string): Promise<void> {
  await withOrg(scopeOf(actor), async (tx) => {
    const item = await itemOfOpenCheck(tx, actor, itemId);
    if (!item.custom) throw new Refused("default-area");
    await tx.delete(conditionItem).where(eq(conditionItem.id, itemId));
  });
}

/** An area's note (up to 200 characters, empty clears it) and flag. */
export async function updateCheckItem(actor: Actor, itemId: string, input: { note?: string | null; flagged?: boolean }): Promise<void> {
  const changes: Partial<Pick<ItemRow, "note" | "flagged">> = {};
  if (input.note !== undefined) changes.note = optionalText(input.note, CHECK_NOTE_MAX, "note");
  if (input.flagged !== undefined) changes.flagged = input.flagged;
  await withOrg(scopeOf(actor), async (tx) => {
    await itemOfOpenCheck(tx, actor, itemId);
    if (Object.keys(changes).length > 0) await tx.update(conditionItem).set(changes).where(eq(conditionItem.id, itemId));
  });
}

function keys(count: number): number {
  if (!Number.isInteger(count) || count < 0 || count > KEYS_MAX) throw invalid("keysCount");
  return count;
}

/** The keys counted so far, kept while the check is open so closing the page doesn't lose them. */
export async function setCheckKeys(actor: Actor, checkId: string, keysCount: number): Promise<void> {
  const counted = keys(keysCount);
  await withOrg(scopeOf(actor), async (tx) => {
    await openCheck(tx, actor, checkId);
    await tx.update(conditionCheck).set({ keysCount: counted }).where(eq(conditionCheck.id, checkId));
  });
}

/** "Finish check-in" or "Finish check-out", with the keys handed over or returned. Finished checks are read-only. */
export async function finishCheck(actor: Actor, checkId: string, input: { keysCount: number }, now: Date = new Date()): Promise<void> {
  const keysCount = keys(input.keysCount);
  await withOrg(scopeOf(actor), async (tx) => {
    await openCheck(tx, actor, checkId);
    await tx
      .update(conditionCheck)
      .set({ keysCount, doneBy: actor.memberId, doneAt: now })
      .where(eq(conditionCheck.id, checkId));
  });
}
