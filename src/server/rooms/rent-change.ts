import { and, gt, gte, inArray, isNull, ne, or, sql } from "drizzle-orm";
import { type IsoDate, maxDate } from "@/lib/dates";
import type { Rupiah } from "@/i18n/format";
import { occupancy, tenancy, tenancyRent, type tenancyRentReason } from "../db/schema/huni";
import type { OrgTx } from "../db/with-org";
import { type Notice, notify } from "../notifications/notify";
import { rentOn } from "./price";

export type RentReason = Exclude<(typeof tenancyRentReason.enumValues)[number], "start">;

/** One stay's new rent. */
export type StayRent = { tenancyId: string; roomId: string; kosId: string; amount: Rupiah };

export type RentChangeResult = {
  /** Stays whose rent from that date changed: a new row, or a pending one replaced. */
  tenancyIds: string[];
  /** Members sent `price.changed`. */
  notified: string[];
};

/**
 * Stays in these rooms that a change dated `from` reaches: open, or ending on
 * or after `from` (an upcoming stay included).
 */
export async function staysReachedFrom(
  tx: OrgTx,
  roomIds: readonly string[],
  from: IsoDate,
): Promise<{ tenancyId: string; roomId: string }[]> {
  if (roomIds.length === 0) return [];
  return tx
    .select({ tenancyId: tenancy.id, roomId: tenancy.roomId })
    .from(tenancy)
    .where(and(inArray(tenancy.roomId, [...roomIds]), or(isNull(tenancy.endsOn), gte(tenancy.endsOn, from))));
}

/** The members living in these stays on or after `from`. */
export async function occupantsFrom(tx: OrgTx, tenancyIds: readonly string[], from: IsoDate): Promise<{ tenancyId: string; memberId: string }[]> {
  if (tenancyIds.length === 0) return [];
  return tx
    .select({ tenancyId: occupancy.tenancyId, memberId: occupancy.memberId })
    .from(occupancy)
    .where(and(inArray(occupancy.tenancyId, [...tenancyIds]), or(isNull(occupancy.endsOn), gte(occupancy.endsOn, from))));
}

/**
 * Gives stays a new rent from a date, for a type's price change, a room
 * changing type, or a room's own rent being set, changed or cleared. For each
 * stay, in the transaction of the change itself:
 *
 * 1. Rows not yet in effect (after `today`), other than the stay's `start`
 *    row, are dropped, so a second change before the first's date replaces it.
 *    Rows already in effect stay.
 * 2. A change dated on or before an upcoming stay's first day updates its
 *    `start` row. A change dated after a stay began, upcoming or current, is
 *    its own row from that date.
 * 3. A stay already paying that amount gets no row.
 *
 * Each occupant of a stay that got a row, or lost one not yet in effect, gets
 * `price.changed` with what they'll pay from that date. The caller checks that
 * `from` isn't before `today` in the kos.
 */
export async function writeRentChanges(
  tx: OrgTx,
  scope: { orgId: string; memberId: string },
  stays: readonly StayRent[],
  change: { from: IsoDate; today: IsoDate; reason: RentReason },
): Promise<RentChangeResult> {
  if (stays.length === 0) return { tenancyIds: [], notified: [] };
  const ids = stays.map((s) => s.tenancyId);
  // Locks the stays, so two changes at once apply one after the other.
  const locked = await tx
    .select({ id: tenancy.id, startsOn: tenancy.startsOn, endsOn: tenancy.endsOn })
    .from(tenancy)
    .where(inArray(tenancy.id, ids))
    .for("update");
  const byId = new Map(locked.map((t) => [t.id, t]));

  const replaced = await tx
    .delete(tenancyRent)
    .where(and(inArray(tenancyRent.tenancyId, ids), gt(tenancyRent.fromDate, change.today), ne(tenancyRent.reason, "start")))
    .returning({ tenancyId: tenancyRent.tenancyId });
  const hadPending = new Set(replaced.map((r) => r.tenancyId));
  const rows = await tx
    .select({ tenancyId: tenancyRent.tenancyId, fromDate: tenancyRent.fromDate, amount: tenancyRent.amount })
    .from(tenancyRent)
    .where(inArray(tenancyRent.tenancyId, ids));

  const changed: StayRent[] = [];
  const effective = new Map<string, IsoDate>();
  for (const stay of stays) {
    const t = byId.get(stay.tenancyId);
    if (!t || (t.endsOn !== null && t.endsOn < change.from)) continue;
    const from = maxDate(change.from, t.startsOn);
    const current = rentOn(
      rows.filter((r) => r.tenancyId === stay.tenancyId),
      from,
    );
    effective.set(stay.tenancyId, from);
    if (current === stay.amount) {
      if (hadPending.has(stay.tenancyId)) changed.push(stay);
      continue;
    }
    await tx
      .insert(tenancyRent)
      .values({ orgId: scope.orgId, tenancyId: stay.tenancyId, amount: stay.amount, fromDate: from, reason: change.reason, createdBy: scope.memberId })
      .onConflictDoUpdate({
        target: [tenancyRent.tenancyId, tenancyRent.fromDate],
        set: { amount: stay.amount, createdBy: scope.memberId, updatedAt: sql`now()` },
      });
    changed.push(stay);
  }

  const occupants = await occupantsFrom(
    tx,
    changed.map((s) => s.tenancyId),
    change.from,
  );
  const notices: Notice[] = occupants.map((o) => {
    const stay = changed.find((s) => s.tenancyId === o.tenancyId)!;
    return {
      kind: "price.changed",
      memberId: o.memberId,
      kosId: stay.kosId,
      params: { tenancyId: stay.tenancyId, roomId: stay.roomId, amount: stay.amount, fromDate: effective.get(stay.tenancyId)! },
    };
  });
  await notify(tx, scope.orgId, notices);
  return { tenancyIds: changed.map((s) => s.tenancyId), notified: occupants.map((o) => o.memberId) };
}
