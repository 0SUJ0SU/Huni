import "server-only";
import { sql } from "drizzle-orm";
import type { KosTimeZone } from "@/i18n/format";
import { withOrg } from "../db/with-org";
import { assertCan } from "../errors";
import type { Actor } from "../permissions/can";
import { NOTIFICATION_KINDS, type NotificationKind, type NotificationParams } from "./notify";

/** How far back Updates goes. The InboxUpdates board: "Updates older than 60 days are cleared." */
export const UPDATES_DAYS = 60;

/** Names behind an Update's ids, read when it's shown. Null when the kind has none or the thing is gone. */
export type UpdateNames = {
  /** The tenant or caretaker it's about. */
  person: string | null;
  /** The room it's about: joined, wanted, freed, left or moved to. */
  room: string | null;
  /** The room a move leaves. */
  fromRoom: string | null;
  /** The room of a move that a notice cancelled, and who was moving there too. */
  moveRoom: string | null;
  roommate: string | null;
};

export type Update<K extends NotificationKind = NotificationKind> = K extends NotificationKind
  ? {
      id: string;
      kind: K;
      params: NotificationParams[K];
      names: UpdateNames;
      kosName: string;
      timeZone: KosTimeZone;
      at: string;
      unread: boolean;
    }
  : never;

/**
 * The signed-in member's own Updates, newest first, in one statement. Rows
 * keep ids only, so names come from the member, room and notice as they are
 * now. A kind this version doesn't know is left out.
 */
export async function updatesOf(actor: Actor, now: Date = new Date()): Promise<Update[]> {
  assertCan(actor, "notification.read", undefined, { memberId: actor.memberId });
  return withOrg({ orgId: actor.orgId, userId: actor.userId }, async (tx) => {
    const { rows } = await tx.execute<Update>(sql`
      select n.id, n.kind, n.params, k.name as "kosName", k.timezone as "timeZone", n.created_at as "at", n.read_at is null as "unread",
        json_build_object('person', p.display_name, 'room', r.name, 'fromRoom', fr.name,
          'moveRoom', mr.name, 'roommate', wp.display_name) as "names"
        from notification n
        join kos k on k.id = n.kos_id
        left join move_out_notice mo on mo.id = n.params->>'noticeId'
        left join occupancy o on o.id = mo.occupancy_id
        left join member_profile p on p.member_id = n.params->>'memberId'
        left join room r on r.id = coalesce(n.params->>'toRoomId', n.params->>'roomId', o.room_id)
        left join room fr on fr.id = n.params->>'fromRoomId'
        left join room mr on mr.id = n.params->>'moveRoomId'
        left join member_profile wp on wp.member_id = n.params->>'withMemberId'
       where n.member_id = ${actor.memberId}
         and n.kind = any(${sql.param([...NOTIFICATION_KINDS])}::text[])
         and n.created_at > ${now.toISOString()}::timestamptz - make_interval(days => ${UPDATES_DAYS})
       order by n.created_at desc, n.id`);
    return rows;
  });
}

/** How many of them are unread, for the count on Updates and on the Inbox button. */
export async function unreadUpdates(actor: Actor, now: Date = new Date()): Promise<number> {
  assertCan(actor, "notification.read", undefined, { memberId: actor.memberId });
  return withOrg({ orgId: actor.orgId, userId: actor.userId }, async (tx) => {
    const { rows } = await tx.execute<{ count: number }>(sql`
      select count(*)::int as "count" from notification n
       where n.member_id = ${actor.memberId} and n.read_at is null
         and n.kind = any(${sql.param([...NOTIFICATION_KINDS])}::text[])
         and n.created_at > ${now.toISOString()}::timestamptz - make_interval(days => ${UPDATES_DAYS})`);
    return rows[0]!.count;
  });
}
