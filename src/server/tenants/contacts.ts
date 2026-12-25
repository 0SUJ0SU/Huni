import "server-only";
import { sql } from "drizzle-orm";
import type { IsoDate } from "@/lib/dates";
import { withOrg } from "../db/with-org";
import { assertCan } from "../errors";
import type { Actor } from "../permissions/can";

export type TenantContact = {
  memberId: string;
  name: string;
  phone: string | null;
  roomId: string;
  roomName: string;
  /** Their move-in day while it's still to come. Null for someone living there. */
  movesInOn: IsoDate | null;
};

const byName = new Intl.Collator("en", { numeric: true, sensitivity: "base" });

/**
 * Tenant contacts for one kos: everyone living there or moving in, once each,
 * by room. Someone moving between rooms shows in the one they live in today.
 * No money and no emergency contacts, so caretakers can have all of it.
 */
export async function tenantContacts(actor: Actor, kosId: string, now: Date = new Date()): Promise<TenantContact[]> {
  assertCan(actor, "occupant.read", kosId);
  const rows = await withOrg({ orgId: actor.orgId, userId: actor.userId }, async (tx) => {
    const { rows } = await tx.execute<TenantContact>(sql`
      with k as (select id, (${now.toISOString()}::timestamptz at time zone timezone::text)::date as today from kos where id = ${kosId})
      select distinct on (o.member_id) o.member_id as "memberId", p.display_name as "name", p.phone, r.id as "roomId", r.name as "roomName",
             case when o.starts_on > k.today then o.starts_on::text end as "movesInOn"
        from k
        join room r on r.kos_id = k.id
        join occupancy o on o.room_id = r.id and (o.ends_on is null or o.ends_on >= k.today)
        join member_profile p on p.member_id = o.member_id
       order by o.member_id, o.starts_on`);
    return rows;
  });
  return rows.sort((a, b) => byName.compare(a.roomName, b.roomName) || byName.compare(a.name, b.name));
}
