import "server-only";
import { sql } from "drizzle-orm";
import type { IsoDate } from "@/lib/dates";
import { withOrg } from "../db/with-org";
import { assertCan } from "../errors";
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
 * day, both for `CHECK_DUE_DAYS`. Dates are the kos's own. `roomId` keeps it to
 * one room.
 */
export function checksDueSql(kosIds: readonly string[], at: string, roomId?: string) {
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
     where c.done_at is null ${roomId === undefined ? sql`` : sql`and d.room_id = ${roomId}`}
     order by d.day, r.name, p.display_name`;
}

/** The check-ins and check-outs due in these kos, or in one of their rooms, the ones the actor may perform. */
export async function checksDue(
  actor: Actor,
  kosIds: readonly string[],
  now: Date = new Date(),
  options: { roomId?: string } = {},
): Promise<CheckDue[]> {
  const allowed = kosIds.filter((id) => can(actor, "check.perform", id));
  if (allowed.length === 0) return [];
  return withOrg({ orgId: actor.orgId, userId: actor.userId }, async (tx) => {
    const { rows } = await tx.execute<CheckDue>(checksDueSql(allowed, now.toISOString(), options.roomId));
    return rows;
  });
}

export type CheckAhead = {
  kind: "move_in" | "move_out";
  occupancyId: string;
  memberId: string;
  name: string;
  roomId: string;
  roomName: string;
  date: IsoDate;
  /** Check-in: the room they're moving from, when a booked move brings them. */
  fromRoomName: string | null;
};

/** "Coming up" on the caretaker's Rooms: check-ins and check-outs after today in one kos, soonest first. */
export async function checksAhead(actor: Actor, kosId: string, now: Date = new Date()): Promise<CheckAhead[]> {
  assertCan(actor, "check.perform", kosId);
  return withOrg({ orgId: actor.orgId, userId: actor.userId }, async (tx) => {
    const { rows } = await tx.execute<CheckAhead>(sql`
      with k as (select id, (${now.toISOString()}::timestamptz at time zone timezone::text)::date as today from kos where id = ${kosId}),
      ahead as (
        select v.kind, v.day, o.*, r.name as room_name
          from k join room r on r.kos_id = k.id join occupancy o on o.room_id = r.id
         cross join lateral (values ('move_in', o.starts_on), ('move_out', o.ends_on)) as v(kind, day)
         where v.day > k.today
      )
      select a.kind, a.id as "occupancyId", a.member_id as "memberId", p.display_name as "name", a.room_id as "roomId",
             a.room_name as "roomName", a.day::text as "date",
             (select fr.name from move_request m join room fr on fr.id = m.from_room_id
               where a.kind = 'move_in' and m.status = 'approved' and m.to_room_id = a.room_id and m.move_on = a.starts_on
                 and a.member_id in (m.member_id, m.with_member_id) limit 1) as "fromRoomName"
        from ahead a join member_profile p on p.member_id = a.member_id
       order by a.day, a.kind desc, a.room_name, p.display_name`);
    return rows;
  });
}

export type CareToday = {
  todo: CheckDue[];
  /** Active rooms. */
  rooms: number;
  /** Everyone in Tenant contacts. */
  people: number;
  /** They were put on this kos today, so Today says so. */
  addedToday: boolean;
};

/** The caretaker's Today for the selected kos: what's due, and the counts on its rows, in one statement. */
export async function careToday(actor: Actor, kosId: string, now: Date = new Date()): Promise<CareToday> {
  assertCan(actor, "check.perform", kosId);
  const at = now.toISOString();
  return withOrg({ orgId: actor.orgId, userId: actor.userId }, async (tx) => {
    const { rows } = await tx.execute<CareToday>(sql`
      with today as (select timezone::text as tz, (${at}::timestamptz at time zone timezone::text)::date as day from kos where id = ${kosId})
      select
        coalesce((select json_agg(c) from (${checksDueSql([kosId], at)}) c), '[]'::json) as "todo",
        (select count(*)::int from room where kos_id = ${kosId} and archived_at is null) as "rooms",
        (select count(distinct o.member_id)::int from occupancy o join room r on r.id = o.room_id
          where r.kos_id = ${kosId} and (o.ends_on is null or o.ends_on >= today.day)) as "people",
        exists (select 1 from caretaker_assignment a where a.kos_id = ${kosId} and a.member_id = ${actor.memberId}
                  and (a.created_at at time zone today.tz)::date = today.day) as "addedToday"
      from today`);
    return rows[0]!;
  });
}
