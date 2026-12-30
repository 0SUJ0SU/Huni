import "server-only";
import { and, eq, inArray, isNull, sql } from "drizzle-orm";
import type { KosTimeZone } from "@/i18n/format";
import { notification } from "../db/schema/huni";
import { withOrg } from "../db/with-org";
import { FORMER_TENANT_ACCESS_DAYS } from "../auth/standing";
import { assertCan } from "../errors";
import { type Actor, can } from "../permissions/can";
import { NOTIFICATION_KINDS, type NotificationKind, type NotificationParams } from "./notify";

/** How far back Updates goes. Older ones stay in the table and are never shown or counted. */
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

/** The screen an Update is about. Null when it's gone, or this member can't open it any more. */
export type Opens = { screen: "tenant" | "caretaker" | "notice" | "room"; id: string } | { screen: "home" } | null;

export type UpdateRow = Update & { opens: Opens };

/** What's true now of the things an Update names, to decide what it opens. */
type Facts = {
  roomId: string | null;
  roomKosId: string | null;
  roomArchived: boolean | null;
  /** The tenant still has a stay, or left within the days they keep access. */
  tenantHere: boolean;
  /** The caretaker hasn't been removed. */
  caretakerHere: boolean;
  noticeKosId: string | null;
  noticeConfirmed: boolean;
  /** The notice or the last day belongs to the stay this member's Home shows. */
  ownStay: boolean;
};

/** The same rules as the screens' own readers, so a row never leads to a page that refuses. */
function opensFor(actor: Actor, update: Update, facts: Facts): Opens {
  const room = (): Opens => {
    const { roomId, roomKosId, roomArchived } = facts;
    if (!roomId || !roomKosId || roomArchived) return null;
    const action = roomId === actor.tenantRoomId ? "room.read" : "room.browse";
    return can(actor, action, roomKosId, { roomId }) ? { screen: "room", id: roomId } : null;
  };
  switch (update.kind) {
    case "tenant.joined":
      return facts.tenantHere ? { screen: "tenant", id: update.params.memberId } : null;
    case "caretaker.joined":
      return facts.caretakerHere ? { screen: "caretaker", id: update.params.memberId } : null;
    case "moveOut.sent":
    case "moveOut.withdrawn":
      return facts.noticeKosId && can(actor, "moveOut.confirm", facts.noticeKosId) ? { screen: "notice", id: update.params.noticeId } : null;
    case "moveOut.confirmed":
      return facts.ownStay && facts.noticeConfirmed ? { screen: "home" } : null;
    case "stay.ended":
      return facts.ownStay ? { screen: "home" } : null;
    case "price.changed":
      // Another room's page shows what new tenants pay, not this change.
      return facts.roomId === actor.tenantRoomId ? room() : null;
    case "moveRequest.decided":
    case "room.freed":
    case "moveOut.cancelled":
    case "stay.moved":
      return room();
  }
}

/** This member's Updates that show: a kind this version knows, from the last 60 days. */
const shown = (actor: Actor, now: Date) => sql`
  n.member_id = ${actor.memberId}
  and n.kind = any(${sql.param([...NOTIFICATION_KINDS])}::text[])
  and n.created_at > ${now.toISOString()}::timestamptz - make_interval(days => ${UPDATES_DAYS})`;

/** How many of them are unread, as a scalar subquery for a count on another statement. */
export const unreadSql = (actor: Actor, now: Date) => sql`(select count(*)::int from notification n where n.read_at is null and ${shown(actor, now)})`;

/** Of those, the ones about a notice still waiting to be confirmed in these kos, which is ownerTodo()'s rule. */
export const unreadNoticesSql = (actor: Actor, kosIds: readonly string[], now: Date) => sql`(
  select count(*)::int from notification n
    join move_out_notice w on w.id = n.params->>'noticeId'
    join occupancy wo on wo.id = w.occupancy_id
    join room wr on wr.id = wo.room_id
   where n.kind = 'moveOut.sent' and w.status = 'sent' and wr.kos_id = any(${sql.param([...kosIds])}::text[])
     and n.read_at is null and ${shown(actor, now)})`;

/**
 * The signed-in member's own Updates, newest first, in one statement. Rows
 * keep ids only, so names come from the member, room and notice as they are
 * now, and so does what each row opens.
 */
export async function updatesOf(actor: Actor, now: Date = new Date()): Promise<UpdateRow[]> {
  assertCan(actor, "notification.read", undefined, { memberId: actor.memberId });
  return withOrg({ orgId: actor.orgId, userId: actor.userId }, async (tx) => {
    const { rows } = await tx.execute<Update & { facts: Facts }>(sql`
      select n.id, n.kind, n.params, k.name as "kosName", k.timezone as "timeZone", n.created_at as "at", n.read_at is null as "unread",
        json_build_object('person', p.display_name, 'room', r.name, 'fromRoom', fr.name,
          'moveRoom', mr.name, 'roommate', wp.display_name) as "names",
        json_build_object(
          'roomId', r.id, 'roomKosId', r.kos_id, 'roomArchived', r.archived_at is not null,
          'tenantHere', n.kind = 'tenant.joined' and exists (
            select 1 from occupancy s join room sr on sr.id = s.room_id join kos sk on sk.id = sr.kos_id
             where s.member_id = p.member_id and (s.ends_on is null
               or s.ends_on >= (${now.toISOString()}::timestamptz at time zone sk.timezone::text)::date - ${sql.raw(String(FORMER_TENANT_ACCESS_DAYS))})),
          'caretakerHere', p.member_id is not null and p.removed_at is null,
          'noticeKosId', case when mo.id is not null then r.kos_id end,
          'noticeConfirmed', coalesce(mo.status = 'confirmed', false),
          'ownStay', exists (
            select 1 from occupancy s
             where s.member_id = n.member_id and s.tenancy_id = ${actor.tenancyId}
               and (s.id = mo.occupancy_id or (n.kind = 'stay.ended' and s.room_id = r.id and s.ends_on is not null)))
        ) as "facts"
        from notification n
        join kos k on k.id = n.kos_id
        left join move_out_notice mo on mo.id = n.params->>'noticeId'
        left join occupancy o on o.id = mo.occupancy_id
        left join member_profile p on p.member_id = n.params->>'memberId'
        left join room r on r.id = coalesce(n.params->>'toRoomId', n.params->>'roomId', o.room_id)
        left join room fr on fr.id = n.params->>'fromRoomId'
        left join room mr on mr.id = n.params->>'moveRoomId'
        left join member_profile wp on wp.member_id = n.params->>'withMemberId'
       where ${shown(actor, now)}
       order by n.created_at desc, n.id`);
    return rows.map(({ facts, ...update }) => ({ ...update, opens: opensFor(actor, update as Update, facts) }) as UpdateRow);
  });
}

/** Marks these Updates read. Ids that aren't this member's own change nothing. */
export async function markUpdatesRead(actor: Actor, ids: readonly string[], now: Date = new Date()): Promise<void> {
  assertCan(actor, "notification.read", undefined, { memberId: actor.memberId });
  if (ids.length === 0) return;
  await withOrg({ orgId: actor.orgId, userId: actor.userId }, (tx) =>
    tx
      .update(notification)
      .set({ readAt: now })
      .where(and(eq(notification.memberId, actor.memberId), inArray(notification.id, [...ids]), isNull(notification.readAt))),
  );
}
