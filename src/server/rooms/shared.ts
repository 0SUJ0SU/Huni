import { sql } from "drizzle-orm";
import type { IsoDate } from "@/lib/dates";
import type { OrgTx } from "../db/with-org";

/**
 * Rooms where two people live at once on some day from `today` on: two
 * overlapping occupancies of one stay, neither ended before today. Used to name
 * the room when lowering max occupants to 1 or changing to a type with max 1.
 * Migration 0006's constraint triggers check the same thing at commit.
 */
export async function sharedRoomsFrom(
  tx: OrgTx,
  where: { roomTypeId: string } | { roomId: string },
  today: IsoDate,
): Promise<{ id: string; name: string }[]> {
  const filter = "roomTypeId" in where ? sql`r.room_type_id = ${where.roomTypeId}` : sql`r.id = ${where.roomId}`;
  const { rows } = await tx.execute<{ id: string; name: string }>(sql`
    select distinct r.id, r.name
      from occupancy a
      join occupancy b on b.tenancy_id = a.tenancy_id and b.id > a.id
       and daterange(a.starts_on, a.ends_on, '[]') && daterange(b.starts_on, b.ends_on, '[]')
      join room r on r.id = a.room_id
     where ${filter} and r.archived_at is null
       and coalesce(a.ends_on, 'infinity'::date) >= ${today}::date
       and coalesce(b.ends_on, 'infinity'::date) >= ${today}::date
     order by r.name`);
  return rows;
}
