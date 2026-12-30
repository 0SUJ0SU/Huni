import "server-only";
import { sql } from "drizzle-orm";
import type { KosTimeZone } from "@/i18n/format";
import type { IsoDate } from "@/lib/dates";
import { withOrg } from "../db/with-org";
import { assertCan, NotFound } from "../errors";
import { type Actor, can } from "../permissions/can";
import { DEFAULT_CHECK_AREAS } from "../db/schema/huni";
import type { CheckKind } from "./checks";

export type CheckArea = {
  /** Before the check is started, a default area's key stands in for its id. */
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
  /** Null until something is saved on it. */
  id: string | null;
  occupancyId: string;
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
  doneBy: string | null;
  /** Check-out: the same person's finished check-in, to compare with. */
  moveIn: { id: string; doneAt: string; areas: CheckArea[] } | null;
  /** It's open and the viewer may work on it. */
  editable: boolean;
};

type Raw = Omit<CheckDetail, "editable"> & { occupantIds: string[] };

type From = { checkId: string } | { occupancyId: string; kind: CheckKind };

const areasOf = (checkId: ReturnType<typeof sql>) => sql`coalesce((
  select json_agg(json_build_object('id', i.id, 'area', i.area, 'custom', i.custom, 'note', i.note, 'flagged', i.flagged,
           'photo', left(md5(i.photo_path), 12))
           order by i.custom, array_position(array['bed', 'wardrobe', 'bathroom', 'ac_lights'], i.area), i.created_at, i.id)
    from condition_item i where i.check_id = ${checkId}), '[]'::json)`;

async function load(actor: Actor, from: From, now: Date): Promise<CheckDetail> {
  const byCheck = "checkId" in from;
  const raw = await withOrg({ orgId: actor.orgId, userId: actor.userId }, async (tx) => {
    const { rows } = await tx.execute<Raw>(sql`
      select c.id, ${byCheck ? sql`c.kind` : sql`${from.kind}::text`} as "kind", o.id as "occupancyId", r.kos_id as "kosId", k.timezone as "timeZone",
        (${now.toISOString()}::timestamptz at time zone k.timezone::text)::date::text as "today",
        r.id as "roomId", r.name as "roomName", o.member_id as "memberId", p.display_name as "name",
        (case when ${byCheck ? sql`c.kind::text` : sql`${from.kind}::text`} = 'move_in' then o.starts_on else o.ends_on end)::text as "date",
        ${areasOf(sql`c.id`)} as "areas",
        c.keys_count as "keysCount", coalesce(c.keys_total, m.keys_count) as "keysTotal", c.done_at as "doneAt", d.display_name as "doneBy",
        case when m.id is not null then json_build_object('id', m.id, 'doneAt', m.done_at, 'areas', ${areasOf(sql`m.id`)}) end as "moveIn",
        (select json_agg(x.member_id) from occupancy x where x.tenancy_id = o.tenancy_id) as "occupantIds"
      from occupancy o
      left join condition_check c on c.occupancy_id = o.id and ${byCheck ? sql`c.id = ${from.checkId}` : sql`c.kind::text = ${from.kind}`}
      left join condition_check m on m.occupancy_id = o.id and m.kind = 'move_in' and m.done_at is not null
        and ${byCheck ? sql`c.kind = 'move_out'` : sql`${from.kind}::text = 'move_out'`}
      join room r on r.id = o.room_id
      join kos k on k.id = r.kos_id
      join member_profile p on p.member_id = o.member_id
      left join member_profile d on d.member_id = c.done_by
      where ${byCheck ? sql`c.id = ${from.checkId}` : sql`o.id = ${from.occupancyId}`}`);
    return rows[0];
  });
  if (!raw) throw new NotFound("conditionCheck");
  const { occupantIds, ...check } = raw;
  assertCan(actor, "check.read", check.kosId, { occupantIds });
  const perform = can(actor, "check.perform", check.kosId);
  if (!check.doneAt && !perform) throw new NotFound("conditionCheck");
  return { ...check, areas: check.id ? check.areas : notStarted(), editable: perform && !check.doneAt };
}

const notStarted = (): CheckArea[] => DEFAULT_CHECK_AREAS.map((area) => ({ id: area, area, custom: false, note: null, flagged: false, photo: null }));

/**
 * One check-in or check-out, in one statement: for whoever does it, and
 * afterwards for the owner, the kos's caretakers and the people of that stay.
 * An unfinished one is only for those who can do it.
 */
export async function checkDetail(actor: Actor, checkId: string, now: Date = new Date()): Promise<CheckDetail> {
  return load(actor, { checkId }, now);
}

/**
 * The check someone is about to do for a stay, started or not. Opening the
 * page saves nothing: the check starts with the first photo, note or key count.
 * A check-out needs a last day.
 */
export async function checkFor(actor: Actor, occupancyId: string, kind: CheckKind, now: Date = new Date()): Promise<CheckDetail> {
  const check = await load(actor, { occupancyId, kind }, now);
  if (check.date === null) throw new NotFound("lastDay");
  return check;
}
