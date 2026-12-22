import "server-only";
import { and, eq, gte, isNull, or, sql } from "drizzle-orm";
import { KOS_TIME_ZONES, type KosTimeZone } from "@/i18n/format";
import type { IsoDate } from "@/lib/dates";
import { caretakerAssignment, kos, occupancy, room } from "../db/schema/huni";
import { type OrgTx, withOrg } from "../db/with-org";
import { assertCan, Refused } from "../errors";
import { invalid, requiredText } from "../input";
import { revokeOpenCodes } from "../invites/open-codes";
import { KOS_ADDRESS_MAX, KOS_NAME_MAX } from "../onboarding/limits";
import type { Actor } from "../permissions/can";
import { kosToday, loadKos } from "./load";

export const NOTICE_PERIOD_MAX = 90;

export type KosDetails = {
  name: string;
  address: string;
  timeZone: KosTimeZone;
  /** 0 to 90, and 30 when not given. */
  noticePeriodDays?: number;
};

const scopeOf = (actor: Actor) => ({ orgId: actor.orgId, userId: actor.userId });

function checkDetails(input: KosDetails) {
  const address = input.address.trim();
  if ([...address].length > KOS_ADDRESS_MAX) throw invalid("address");
  if (!(KOS_TIME_ZONES as readonly string[]).includes(input.timeZone)) throw invalid("timeZone");
  const notice = input.noticePeriodDays ?? 30;
  if (!Number.isInteger(notice) || notice < 0 || notice > NOTICE_PERIOD_MAX) throw invalid("noticePeriodDays");
  return { name: requiredText(input.name, KOS_NAME_MAX, "name"), address, timezone: input.timeZone, noticePeriodDays: notice };
}

/** Your kos → Add a kos: the Set up form plus the notice period. */
export async function createKos(actor: Actor, input: KosDetails): Promise<{ kosId: string }> {
  assertCan(actor, "kos.create");
  const values = checkDetails(input);
  return withOrg(scopeOf(actor), async (tx) => {
    const [row] = await tx
      .insert(kos)
      .values({ orgId: actor.orgId, ...values })
      .returning({ id: kos.id });
    return { kosId: row!.id };
  });
}

/**
 * Kos detail: name, address, time zone and notice period. An open move-out
 * notice keeps the date it was given.
 */
export async function updateKos(actor: Actor, kosId: string, input: KosDetails): Promise<void> {
  assertCan(actor, "kos.update", kosId);
  const values = checkDetails(input);
  await withOrg(scopeOf(actor), async (tx) => {
    await loadKos(tx, kosId, { lock: true });
    await tx.update(kos).set(values).where(eq(kos.id, kosId));
  });
}

/** People living in the kos or moving in: what stops it being archived. Kos detail shows the same count. */
export async function peopleIn(tx: OrgTx, kosId: string, today: IsoDate): Promise<number> {
  const [row] = await tx
    .select({ count: sql<number>`count(distinct ${occupancy.memberId})::int` })
    .from(occupancy)
    .innerJoin(room, and(eq(room.id, occupancy.roomId), eq(room.orgId, occupancy.orgId)))
    .where(and(eq(room.kosId, kosId), or(isNull(occupancy.endsOn), gte(occupancy.endsOn, today))));
  return row!.count;
}

/**
 * Refused while anyone lives there or is moving in (`kos-has-tenants`, with
 * the count). Revokes the kos's open codes and ends its caretaker assignments
 * in the same step. Restoring doesn't bring the assignments back.
 */
export async function archiveKos(actor: Actor, kosId: string, now: Date = new Date()): Promise<{ revokedCodes: number; endedAssignments: number }> {
  assertCan(actor, "kos.archive", kosId);
  return withOrg(scopeOf(actor), async (tx) => {
    const row = await loadKos(tx, kosId, { lock: true });
    if (row.archivedAt) return { revokedCodes: 0, endedAssignments: 0 };
    const count = await peopleIn(tx, kosId, kosToday(row, now));
    if (count > 0) throw new Refused("kos-has-tenants", { count });

    const revokedCodes = await revokeOpenCodes(tx, { kosId });
    const ended = await tx.delete(caretakerAssignment).where(eq(caretakerAssignment.kosId, kosId)).returning({ id: caretakerAssignment.id });
    await tx.update(kos).set({ archivedAt: new Date() }).where(eq(kos.id, kosId));
    return { revokedCodes, endedAssignments: ended.length };
  });
}

/** Caretaker assignments ended by the archive stay ended. */
export async function restoreKos(actor: Actor, kosId: string): Promise<void> {
  assertCan(actor, "kos.restore", kosId);
  await withOrg(scopeOf(actor), async (tx) => {
    const row = await loadKos(tx, kosId, { lock: true });
    if (!row.archivedAt) return;
    await tx.update(kos).set({ archivedAt: null }).where(eq(kos.id, kosId));
  });
}
