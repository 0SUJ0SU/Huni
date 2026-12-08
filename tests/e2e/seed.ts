import { eq, sql } from "drizzle-orm";
import { getAdminDb } from "../../src/server/db/admin-client";
import { newId } from "../../src/server/db/id";
import { member, organization, user } from "../../src/server/db/schema/auth";

/**
 * Setup the UI can't do yet. Until invites (Phase 1) there's no way to join a
 * second place, so this adds a membership with the admin client, as the
 * Vitest database tests do. Returns a function that removes what it added.
 */
export async function addTenantPlace(email: string, orgName: string): Promise<() => Promise<void>> {
  const db = getAdminDb();
  const [row] = await db.select({ id: user.id }).from(user).where(eq(sql`lower(${user.email})`, email.toLowerCase()));
  if (!row) throw new Error(`No user ${email}`);
  const orgId = newId();
  await db.insert(organization).values({ id: orgId, name: orgName, slug: `e2e-${orgId.toLowerCase()}`, createdAt: new Date() });
  await db.insert(member).values({ id: newId(), organizationId: orgId, userId: row.id, role: "tenant", createdAt: new Date() });
  return async () => {
    await db.delete(organization).where(eq(organization.id, orgId));
  };
}
