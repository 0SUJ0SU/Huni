import "server-only";
import { sql } from "drizzle-orm";
import type { IsoDate } from "@/lib/dates";
import { withOrg } from "../db/with-org";
import { type Actor, can } from "../permissions/can";

/**
 * How far back a missing check still counts as due. Stays from before Phase 1
 * have no checks at all, and a list that never empties stops being read.
 */
export const CHECK_DUE_DAYS = 30;

export type CheckDue = {
  kind: "move_in" | "move_out";
  occupancyId: string;
  /** A check already started and not finished, to carry on with. */
  checkId: string | null;
  memberId: string;
  name: string;
  roomId: string;
  roomName: string;
  kosId: string;
  kosName: string;
  /** The move-in day or the last day. */
  date: IsoDate;
  /** The date is before today in the kos. */
  overdue: boolean;
};

/**
 * Check-ins and check-outs not finished yet, as SQL: a check-in from the
 * move-in day while the tenant still lives there, a check-out from the last
 * day, both for `CHECK_DUE_DAYS`. Dates are the kos's own.
 */
export function checksDueSql(kosIds: readonly string[], at: string) {
  return sql`
    with k as (
      select id, name, (${at}::timestamptz at time zone timezone::text)::date as today
        from kos where id = any(${sql.param([...kosIds])}::text[]) and archived_at is null
    ), due as (
      select 'move_in' as kind, o.*, o.starts_on as day, k.today, k.name as kos_name, k.id as kos_id
        from occupancy o join room r on r.id = o.room_id join k on k.id = r.kos_id
       where o.starts_on <= k.today and o.starts_on > k.today - ${sql.raw(String(CHECK_DUE_DAYS))}
         and (o.ends_on is null or o.ends_on >= k.today)
      union all
      select 'move_out', o.*, o.ends_on, k.today, k.name, k.id
        from occupancy o join room r on r.id = o.room_id join k on k.id = r.kos_id
       where o.ends_on <= k.today and o.ends_on > k.today - ${sql.raw(String(CHECK_DUE_DAYS))}
    )
    select d.kind, d.id as "occupancyId", c.id as "checkId", d.member_id as "memberId", p.display_name as "name",
           d.room_id as "roomId", r.name as "roomName", d.kos_id as "kosId", d.kos_name as "kosName",
           d.day::text as "date", d.day < d.today as "overdue"
      from due d
      join room r on r.id = d.room_id
      join member_profile p on p.member_id = d.member_id
      left join condition_check c on c.occupancy_id = d.id and c.kind::text = d.kind
     where c.done_at is null
     order by d.day, r.name, p.display_name`;
}

/** The check-ins and check-outs due in these kos, the ones the actor may perform. */
export async function checksDue(actor: Actor, kosIds: readonly string[], now: Date = new Date()): Promise<CheckDue[]> {
  const allowed = kosIds.filter((id) => can(actor, "check.perform", id));
  if (allowed.length === 0) return [];
  return withOrg({ orgId: actor.orgId, userId: actor.userId }, async (tx) => {
    const { rows } = await tx.execute<CheckDue>(checksDueSql(allowed, now.toISOString()));
    return rows;
  });
}
