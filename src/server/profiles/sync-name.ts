import "server-only";
import { sql } from "drizzle-orm";
import { type OrgContext, withOrg } from "../db/with-org";

/**
 * Copies a user's new name onto their member profiles in every org they
 * belong to, through app_sync_profile_name() (migration 0008), which changes
 * only the profiles of `app.user_id`. The function ignores the org, so any
 * one of the user's memberships will do for `orgId`; a user with none has no
 * profiles to change. Returns how many profiles changed.
 */
export async function syncProfileName(ctx: OrgContext, name: string): Promise<number> {
  return withOrg(ctx, async (tx) => {
    const { rows } = await tx.execute<{ changed: number }>(sql`select app_sync_profile_name(${name}) as changed`);
    return rows[0]?.changed ?? 0;
  });
}
