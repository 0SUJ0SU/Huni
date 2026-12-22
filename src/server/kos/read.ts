import "server-only";
import { sql } from "drizzle-orm";
import type { KosTimeZone } from "@/i18n/format";
import type { IsoDate } from "@/lib/dates";
import { areaFromAddress } from "@/lib/kos-area";
import { withOrg } from "../db/with-org";
import { assertCan, NotAllowed } from "../errors";
import type { Actor } from "../permissions/can";
import { peopleIn } from "./kos";
import { kosToday, loadKos } from "./load";

export type KosListRow = {
  id: string;
  name: string;
  /** Active rooms. */
  rooms: number;
  /** From the address: "Tebet". Null when there's no address. */
  area: string | null;
};

export type ArchivedKosRow = { id: string; name: string; archivedOn: IsoDate };

export type KosList = {
  /** Oldest first, as the kos switcher orders them. */
  active: KosListRow[];
  /** Most recently archived first. */
  archived: ArchivedKosRow[];
};

export type KosDetail = {
  id: string;
  name: string;
  address: string;
  timeZone: KosTimeZone;
  noticePeriodDays: number;
  /** The kos's own date it was archived on, or null while it's active. */
  archivedOn: IsoDate | null;
  /** Living there or moving in. Archive is disabled while this is above 0. */
  people: number;
};

/** Your kos and kos detail are where owners manage the org's kos. */
function requireOwner(actor: Actor): void {
  if (actor.role !== "owner") throw new NotAllowed("kos.update");
}

type RawKos = { id: string; name: string; address: string; rooms: number; archivedOn: IsoDate | null };

/** Your kos: every kos in the org with its active rooms, in one statement. */
export async function kosList(actor: Actor): Promise<KosList> {
  requireOwner(actor);
  const rows = await withOrg({ orgId: actor.orgId, userId: actor.userId }, async (tx) => {
    const { rows } = await tx.execute<RawKos>(sql`
      select k.id, k.name, k.address,
             (select count(*)::int from room r where r.kos_id = k.id and r.archived_at is null) as "rooms",
             to_char((k.archived_at at time zone k.timezone::text)::date, 'YYYY-MM-DD') as "archivedOn"
        from kos k
       order by k.created_at, k.name`);
    return rows;
  });
  return shapeKosList(rows);
}

export function shapeKosList(rows: readonly RawKos[]): KosList {
  return {
    active: rows.filter((k) => k.archivedOn === null).map((k) => ({ id: k.id, name: k.name, rooms: k.rooms, area: areaFromAddress(k.address) })),
    archived: rows
      .filter((k): k is RawKos & { archivedOn: IsoDate } => k.archivedOn !== null)
      .map((k) => ({ id: k.id, name: k.name, archivedOn: k.archivedOn }))
      .sort((a, b) => b.archivedOn.localeCompare(a.archivedOn)),
  };
}

/** Kos detail: the fields the form edits, and what Archive or Restore needs. */
export async function kosDetail(actor: Actor, kosId: string, now: Date = new Date()): Promise<KosDetail> {
  requireOwner(actor);
  assertCan(actor, "kos.read", kosId);
  return withOrg({ orgId: actor.orgId, userId: actor.userId }, async (tx) => {
    const row = await loadKos(tx, kosId);
    const today = kosToday(row, now);
    return {
      id: row.id,
      name: row.name,
      address: row.address,
      timeZone: row.timezone,
      noticePeriodDays: row.noticePeriodDays,
      archivedOn: row.archivedAt ? kosToday(row, row.archivedAt) : null,
      // An archived kos was empty when it was archived and nobody can join it since.
      people: row.archivedAt ? 0 : await peopleIn(tx, kosId, today),
    };
  });
}
