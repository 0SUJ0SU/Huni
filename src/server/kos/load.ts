import { eq } from "drizzle-orm";
import { type IsoDate, todayIn } from "@/lib/dates";
import { kos } from "../db/schema/huni";
import type { OrgTx } from "../db/with-org";
import { NotFound } from "../errors";

export type KosRow = typeof kos.$inferSelect;

/** A kos of the org withOrg() set, locked for the rest of the transaction when `lock` is set. */
export async function loadKos(tx: OrgTx, kosId: string, options: { lock?: boolean } = {}): Promise<KosRow> {
  const query = tx.select().from(kos).where(eq(kos.id, kosId));
  const [row] = options.lock ? await query.for("update") : await query;
  if (!row) throw new NotFound("kos");
  return row;
}

/** Today in the kos's own time zone (spec section 8). */
export function kosToday(row: Pick<KosRow, "timezone">, now: Date = new Date()): IsoDate {
  return todayIn(row.timezone, now);
}
