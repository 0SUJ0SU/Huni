import type { IsoDate } from "@/lib/dates";
import type { Rupiah } from "@/i18n/format";

/**
 * A room's monthly price for new tenants (spec section 5): its own rent if it
 * has one, else its type's price. The one place this rule lives.
 */
export function roomPrice(room: { rentOverride: Rupiah | null }, type: { price: Rupiah }): Rupiah {
  return room.rentOverride ?? type.price;
}

/** One `tenancy_rent` row: the rent a stay pays from a date on. */
export type RentRow = { fromDate: IsoDate; amount: Rupiah };

/**
 * The rent a stay pays on `date`: the row with the latest `fromDate` on or
 * before it. Null before the first row (a stay always has a `start` row on
 * its first day, so only a date before the stay gets null). Rows can come in
 * any order; `fromDate` is unique per stay.
 */
export function rentOn(rows: readonly RentRow[], date: IsoDate): Rupiah | null {
  let best: RentRow | null = null;
  for (const row of rows) {
    if (row.fromDate <= date && (best === null || row.fromDate > best.fromDate)) best = row;
  }
  return best?.amount ?? null;
}
