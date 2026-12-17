import { eq, sql } from "drizzle-orm";
import { getAdminDb } from "../../src/server/db/admin-client";
import { newId } from "../../src/server/db/id";
import { member, organization, user } from "../../src/server/db/schema/auth";
import { kos, occupancy, room, roomType, tenancy, tenancyRent } from "../../src/server/db/schema/huni";
import { addDays, todayIn } from "../../src/lib/dates";
import { rupiah } from "../../src/i18n/format";

/**
 * Setup the UI can't do yet. There's no way to join a second place until the
 * join screens in Phase 1 Session 3, so this adds a membership with the admin
 * client, as the Vitest database tests do. The tenant moved out yesterday, so
 * they're a former tenant within the 90 days: the place is live and has no
 * room. Returns a function that removes what it added.
 */
export async function addTenantPlace(email: string, orgName: string): Promise<() => Promise<void>> {
  const db = getAdminDb();
  const [row] = await db.select({ id: user.id }).from(user).where(eq(sql`lower(${user.email})`, email.toLowerCase()));
  if (!row) throw new Error(`No user ${email}`);
  const orgId = newId();
  await db.insert(organization).values({ id: orgId, name: orgName, slug: `e2e-${orgId.toLowerCase()}`, createdAt: new Date() });
  const memberId = newId();
  await db.insert(member).values({ id: memberId, organizationId: orgId, userId: row.id, role: "tenant", createdAt: new Date() });
  const kosId = newId();
  const roomTypeId = newId();
  const roomId = newId();
  const tenancyId = newId();
  const startsOn = "2026-01-01";
  const endsOn = addDays(todayIn("Asia/Jakarta"), -1);
  await db.insert(kos).values({ id: kosId, orgId, name: orgName, address: "" });
  await db.insert(roomType).values({ id: roomTypeId, orgId, kosId, name: "Standard", price: rupiah(1_350_000) });
  await db.insert(room).values({ id: roomId, orgId, kosId, roomTypeId, name: "1A" });
  await db.insert(tenancy).values({ id: tenancyId, orgId, roomId, startsOn, endsOn });
  await db.insert(tenancyRent).values({ orgId, tenancyId, amount: rupiah(1_350_000), fromDate: startsOn, reason: "start" });
  await db.insert(occupancy).values({ orgId, roomId, tenancyId, memberId, startsOn, endsOn });
  return async () => {
    await db.delete(organization).where(eq(organization.id, orgId));
  };
}
