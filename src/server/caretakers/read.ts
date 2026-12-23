import "server-only";
import { sql } from "drizzle-orm";
import { orgMemberIdsWithRole, orgMemberRole } from "../auth/better-auth";
import { withOrg } from "../db/with-org";
import { NotAllowed, NotFound } from "../errors";
import type { IsoDate } from "@/lib/dates";
import type { Actor } from "../permissions/can";

export type CaretakerKos = { id: string; name: string; canPost: boolean; canBroadcast: boolean; canRecordCash: boolean };

export type CaretakerRow = {
  memberId: string;
  name: string;
  phone: string | null;
  /** Assigned kos, oldest kos first. */
  kos: { id: string; name: string }[];
};

/** An open caretaker code. A caretaker code has no name on it, so the list is how the owner finds it again. */
export type OpenCaretakerCode = { id: string; kosName: string; expiresOn: IsoDate };

export type Caretakers = {
  /** Caretakers who haven't been removed, by name. */
  caretakers: CaretakerRow[];
  /** The owner's active kos, each with its three toggles: "Caretakers at Kos Melati 12 can". */
  kos: CaretakerKos[];
  /** Oldest first. The expiry is a day in its kos's time zone. */
  openCodes: OpenCaretakerCode[];
};

type Raw = Caretakers;

const byName = new Intl.Collator("en", { numeric: true, sensitivity: "base" });

/** Owners only: the reader backs caretaker management, which is org-wide. */
function requireOwner(actor: Actor): void {
  if (actor.role !== "owner") throw new NotAllowed("caretaker.manage");
}

/**
 * The Caretakers page. Roles live in Better Auth's member table, so the
 * caretakers' member ids come through its adapter first. Profiles, assignments
 * and kos come in one statement after that.
 */
export async function caretakersOf(actor: Actor): Promise<Caretakers> {
  requireOwner(actor);
  const ids = await orgMemberIdsWithRole(actor.orgId, "caretaker");
  const raw = await withOrg({ orgId: actor.orgId, userId: actor.userId }, async (tx) => {
    const { rows } = await tx.execute<Raw>(sql`
      select
        coalesce((
          select json_agg(json_build_object('memberId', p.member_id, 'name', p.display_name, 'phone', p.phone,
            'kos', coalesce((
              select json_agg(json_build_object('id', k.id, 'name', k.name) order by k.created_at, k.name)
                from caretaker_assignment a join kos k on k.id = a.kos_id
               where a.member_id = p.member_id and k.archived_at is null
            ), '[]'::json)))
            from member_profile p
           where p.member_id = any(${sql.param(ids)}::text[]) and p.removed_at is null
        ), '[]'::json) as "caretakers",
        coalesce((
          select json_agg(json_build_object('id', k.id, 'name', k.name, 'canPost', k.caretaker_can_post,
                   'canBroadcast', k.caretaker_can_broadcast, 'canRecordCash', k.caretaker_can_record_cash)
                   order by k.created_at, k.name)
            from kos k where k.archived_at is null
        ), '[]'::json) as "kos",
        coalesce((
          select json_agg(json_build_object('id', i.id, 'kosName', k.name,
                   'expiresOn', to_char((i.expires_at at time zone k.timezone::text)::date, 'YYYY-MM-DD'))
                   order by i.created_at)
            from invite_code i join kos k on k.id = i.kos_id
           where i.kind = 'caretaker' and i.used_at is null and i.revoked_at is null and i.expires_at > now()
             and k.archived_at is null
        ), '[]'::json) as "openCodes"`);
    return rows[0]!;
  });
  return { ...raw, caretakers: raw.caretakers.sort((a, b) => byName.compare(a.name, b.name)) };
}

export type CaretakerDetail = CaretakerRow & {
  /** Every active kos, for the switches. */
  allKos: { id: string; name: string }[];
  /** The day they joined, in the time zone of the org's first kos. */
  since: IsoDate;
};

/**
 * Caretaker detail: phone, since when, and every active kos with whether
 * they're assigned. A removed caretaker is NotFound. A caretaker can work
 * across kos, so "since" reads in the first kos's time zone.
 */
export async function caretakerDetail(actor: Actor, memberId: string): Promise<CaretakerDetail> {
  requireOwner(actor);
  if ((await orgMemberRole(actor.orgId, memberId)) !== "caretaker") throw new NotFound("caretaker");
  const row = await withOrg({ orgId: actor.orgId, userId: actor.userId }, async (tx) => {
    const { rows } = await tx.execute<CaretakerDetail>(sql`
      select p.member_id as "memberId", p.display_name as "name", p.phone,
        coalesce((
          select json_agg(json_build_object('id', k.id, 'name', k.name) order by k.created_at, k.name)
            from caretaker_assignment a join kos k on k.id = a.kos_id
           where a.member_id = p.member_id and k.archived_at is null
        ), '[]'::json) as "kos",
        coalesce((
          select json_agg(json_build_object('id', k.id, 'name', k.name) order by k.created_at, k.name)
            from kos k where k.archived_at is null
        ), '[]'::json) as "allKos",
        to_char((p.created_at at time zone coalesce(
          (select k.timezone::text from kos k order by k.created_at, k.id limit 1), 'Asia/Jakarta'))::date, 'YYYY-MM-DD') as "since"
        from member_profile p
       where p.member_id = ${memberId} and p.removed_at is null`);
    return rows[0];
  });
  if (!row) throw new NotFound("caretaker");
  return row;
}
