import "server-only";
import { sql } from "drizzle-orm";
import { withoutOrg } from "../db/with-org";

/**
 * Copies a user's new name onto their member profiles in every org, through
 * app_sync_profile_name() (migration 0008), which can only change the profiles
 * of the user set here. Returns how many profiles changed.
 */
export async function syncProfileName(userId: string, name: string): Promise<number> {
  return withoutOrg({ userId }, async (tx) => {
    const { rows } = await tx.execute<{ changed: number }>(sql`select app_sync_profile_name(${name}) as changed`);
    return rows[0]?.changed ?? 0;
  });
}
