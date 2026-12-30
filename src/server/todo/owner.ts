import "server-only";
import { sql } from "drizzle-orm";
import type { IsoDate } from "@/lib/dates";
import type { FirstDayTicks } from "@/lib/first-day";
import { type CheckDue, checksDueSql } from "../checks/due";
import type { moveOutReason } from "../db/schema/huni";
import { withOrg } from "../db/with-org";
import { assertCan, NotAllowed } from "../errors";
import { type Actor, can } from "../permissions/can";

export type PendingRequest = {
  id: string;
  memberId: string;
  name: string;
  withName: string | null;
  fromRoomId: string;
  fromRoomName: string;
  toRoomId: string;
  toRoomName: string;
  toTypeName: string;
  /** Others waiting for the same room or pending on it: "1 other waiting". */
  othersWaiting: number;
  kosId: string;
  kosName: string;
  askedAt: string;
};

export type NoticeToConfirm = {
  id: string;
  memberId: string;
  name: string;
  roomId: string;
  roomName: string;
  lastDay: IsoDate;
  reason: (typeof moveOutReason.enumValues)[number] | null;
  kosId: string;
  kosName: string;
  sentAt: string;
};

export type OwnerTodo = {
  moveRequests: PendingRequest[];
  notices: NoticeToConfirm[];
  /** Overdue ones, and today's in a kos with no caretaker to do them. */
  checks: CheckDue[];
};

const NOTHING: OwnerTodo = { moveRequests: [], notices: [], checks: [] };

/** The To do lists as SQL, shared with the count on the Inbox button so the two always agree. */
export const ownerTodoSql = (ids: readonly string[], at: string) => sql`
  select
    coalesce((
      select json_agg(json_build_object(
        'id', m.id, 'memberId', m.member_id, 'name', p.display_name, 'withName', wp.display_name,
        'fromRoomId', m.from_room_id, 'fromRoomName', fr.name, 'toRoomId', m.to_room_id, 'toRoomName', tr.name,
        'toTypeName', tt.name, 'kosId', k.id, 'kosName', k.name, 'askedAt', m.created_at,
        'othersWaiting', (select count(*) from move_request o
                           where o.to_room_id = m.to_room_id and o.id <> m.id and o.status in ('waiting', 'pending'))
      ) order by m.created_at)
        from move_request m
        join member_profile p on p.member_id = m.member_id
        left join member_profile wp on wp.member_id = m.with_member_id
        join room fr on fr.id = m.from_room_id
        join room tr on tr.id = m.to_room_id
        join room_type tt on tt.id = tr.room_type_id
        join kos k on k.id = m.kos_id
       where m.status = 'pending' and m.kos_id = any(${sql.param([...ids])}::text[])
    ), '[]'::json) as "moveRequests",
    coalesce((
      select json_agg(json_build_object(
        'id', n.id, 'memberId', n.member_id, 'name', p.display_name, 'roomId', r.id, 'roomName', r.name,
        'lastDay', n.last_day, 'reason', n.reason, 'kosId', k.id, 'kosName', k.name, 'sentAt', n.created_at
      ) order by n.last_day, n.created_at)
        from move_out_notice n
        join occupancy o on o.id = n.occupancy_id
        join room r on r.id = o.room_id
        join kos k on k.id = r.kos_id
        join member_profile p on p.member_id = n.member_id
       where n.status = 'sent' and r.kos_id = any(${sql.param([...ids])}::text[])
    ), '[]'::json) as "notices",
    coalesce((
      select json_agg(c) from (${checksDueSql(ids, at)}) c
         where c."overdue" or not exists (select 1 from caretaker_assignment a where a.kos_id = c."kosId")
    ), '[]'::json) as "checks"`;

/**
 * The owner's To do, for Home and the Inbox, built from live data so it can't
 * go stale: move requests to decide, move-out notices to confirm, and
 * check-ins and check-outs past their day, today's too where the kos has no
 * caretaker. One statement for every kos given.
 */
export async function ownerTodo(actor: Actor, kosIds: readonly string[], now: Date = new Date()): Promise<OwnerTodo> {
  if (actor.role !== "owner") throw new NotAllowed("moveRequest.decide");
  const ids = kosIds.filter((id) => can(actor, "moveRequest.decide", id));
  if (ids.length === 0) return NOTHING;
  const at = now.toISOString();
  return withOrg({ orgId: actor.orgId, userId: actor.userId }, async (tx) => {
    const { rows } = await tx.execute<OwnerTodo>(ownerTodoSql(ids, at));
    return rows[0] ?? NOTHING;
  });
}

/** Rooms: the kos has a room. Tenants: someone has lived or is moving in here. Caretaker: one joined with a code for it, or is assigned to it. */
export type FirstDaySteps = FirstDayTicks;

/** Ticks for Home's first-day list, for one kos. */
export async function firstDaySteps(actor: Actor, kosId: string): Promise<FirstDaySteps> {
  assertCan(actor, "invite.tenant.create", kosId);
  return withOrg({ orgId: actor.orgId, userId: actor.userId }, async (tx) => {
    const { rows } = await tx.execute<FirstDaySteps>(sql`
      select
        exists (select 1 from room where kos_id = ${kosId} and archived_at is null) as "rooms",
        exists (select 1 from occupancy o join room r on r.id = o.room_id where r.kos_id = ${kosId}) as "tenants",
        exists (select 1 from caretaker_assignment where kos_id = ${kosId})
          or exists (select 1 from invite_code where kos_id = ${kosId} and kind = 'caretaker' and used_at is not null) as "caretaker"`);
    return rows[0]!;
  });
}
