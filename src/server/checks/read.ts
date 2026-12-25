import "server-only";
import { sql } from "drizzle-orm";
import type { KosTimeZone } from "@/i18n/format";
import type { IsoDate } from "@/lib/dates";
import { withOrg } from "../db/with-org";
import { assertCan, NotFound } from "../errors";
import { type Actor, can } from "../permissions/can";
import type { CheckKind } from "./checks";

export type CheckArea = {
  id: string;
  /** A default area's key, or the text someone typed when `custom`. */
  area: string;
  custom: boolean;
  note: string | null;
  flagged: boolean;
  /** Changes with every new photo, for the image's URL. Null without one. The storage path stays on the server. */
  photo: string | null;
};

export type CheckDetail = {
  id: string;
  kind: CheckKind;
  kosId: string;
  timeZone: KosTimeZone;
  today: IsoDate;
  roomId: string;
  roomName: string;
  memberId: string;
  name: string;
  /** The move-in day for a check-in, the last day for a check-out. */
  date: IsoDate | null;
  /** Default areas in their usual order, then added ones as they were added. */
  areas: CheckArea[];
  keysCount: number | null;
  /** Check-out: the keys given at move-in. */
  keysTotal: number | null;
  /** Null while it's in progress. */
  doneAt: string | null;
  doneBy: string;
  /** Check-out: the same person's finished check-in, to compare with. */
  moveIn: { id: string; doneAt: string; areas: CheckArea[] } | null;
  /** It's open and the viewer may work on it. */
  editable: boolean;
};

type Raw = Omit<CheckDetail, "editable"> & { occupantIds: string[] };

const areasOf = (checkId: ReturnType<typeof sql>) => sql`coalesce((
  select json_agg(json_build_object('id', i.id, 'area', i.area, 'custom', i.custom, 'note', i.note, 'flagged', i.flagged,
           'photo', left(md5(i.photo_path), 12))
           order by i.custom, array_position(array['bed', 'wardrobe', 'bathroom', 'ac_lights'], i.area), i.created_at, i.id)
    from condition_item i where i.check_id = ${checkId}), '[]'::json)`;

/**
 * One check-in or check-out, in one statement: for whoever does it, and
 * afterwards for the owner, the kos's caretakers and the people of that stay.
 * An unfinished one is only for those who can do it.
 */
export async function checkDetail(actor: Actor, checkId: string, now: Date = new Date()): Promise<CheckDetail> {
  const raw = await withOrg({ orgId: actor.orgId, userId: actor.userId }, async (tx) => {
    const { rows } = await tx.execute<Raw>(sql`
      select c.id, c.kind, r.kos_id as "kosId", k.timezone as "timeZone",
        (${now.toISOString()}::timestamptz at time zone k.timezone::text)::date::text as "today",
        r.id as "roomId", r.name as "roomName", o.member_id as "memberId", p.display_name as "name",
        (case when c.kind = 'move_in' then o.starts_on else o.ends_on end)::text as "date",
        ${areasOf(sql`c.id`)} as "areas",
        c.keys_count as "keysCount", c.keys_total as "keysTotal", c.done_at as "doneAt", d.display_name as "doneBy",
        (
          select json_build_object('id', m.id, 'doneAt', m.done_at, 'areas', ${areasOf(sql`m.id`)})
            from condition_check m
           where c.kind = 'move_out' and m.occupancy_id = c.occupancy_id and m.kind = 'move_in' and m.done_at is not null
        ) as "moveIn",
        (select json_agg(x.member_id) from occupancy x where x.tenancy_id = c.tenancy_id) as "occupantIds"
      from condition_check c
      join occupancy o on o.id = c.occupancy_id
      join room r on r.id = c.room_id
      join kos k on k.id = r.kos_id
      join member_profile p on p.member_id = o.member_id
      join member_profile d on d.member_id = c.done_by
      where c.id = ${checkId}`);
    return rows[0];
  });
  if (!raw) throw new NotFound("conditionCheck");
  const { occupantIds, ...check } = raw;
  assertCan(actor, "check.read", check.kosId, { occupantIds });
  const perform = can(actor, "check.perform", check.kosId);
  if (!check.doneAt && !perform) throw new NotFound("conditionCheck");
  return { ...check, editable: perform && !check.doneAt };
}
