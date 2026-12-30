import { createHmac } from "node:crypto";
import { and, eq, inArray, sql } from "drizzle-orm";
import { getAdminDb } from "../../src/server/db/admin-client";
import { member, organization, user } from "../../src/server/db/schema/auth";
import { memberProfile, notification, occupancy, room, tenancy, tenancyRent } from "../../src/server/db/schema/huni";

/**
 * Database and cookie steps the demo e2e tests can't do through the UI. The
 * cookie is signed as src/server/demo/cookie.ts signs it, since that module is
 * server-only. cookie.test.ts checks the two agree.
 */
export function signDemoCookie(orgId: string, expiresAt: Date, secret = process.env.BETTER_AUTH_SECRET): string {
  if (!secret) throw new Error("BETTER_AUTH_SECRET must be set for the demo e2e tests");
  const payload = `${orgId}.${expiresAt.getTime()}`;
  return `${payload}.${createHmac("sha256", `huni-demo-cookie:${secret}`).update(payload).digest("base64url")}`;
}

/** The demo org a `huni_demo` cookie names. */
export const demoOrgOf = (cookie: string): string => cookie.split(".")[0]!;

/**
 * Where a price change landed in a demo org: the rooms whose stays got a rent
 * row at `amount`, and the people sent `price.changed` for it. The screens
 * show neither, since tenants see their rent in Session 3.
 */
export async function priceChangeReach(orgId: string, amount: number): Promise<{ rooms: string[]; told: string[] }> {
  const db = getAdminDb();
  const rents = await db
    .selectDistinct({ name: room.name })
    .from(tenancyRent)
    .innerJoin(tenancy, eq(tenancy.id, tenancyRent.tenancyId))
    .innerJoin(room, eq(room.id, tenancy.roomId))
    .where(and(eq(tenancyRent.orgId, orgId), sql`${tenancyRent.amount} = ${amount}`));
  const notes = await db
    .select({ name: memberProfile.displayName })
    .from(notification)
    .innerJoin(memberProfile, eq(memberProfile.memberId, notification.memberId))
    .where(and(eq(notification.orgId, orgId), eq(notification.kind, "price.changed"), sql`(${notification.params}->>'amount')::int = ${amount}`));
  return { rooms: rents.map((r) => r.name).sort(), told: notes.map((n) => n.name).sort() };
}

/**
 * Deletes a demo org alone, as if cleanup removed it while someone was signed
 * in, and returns a function that deletes its users afterwards (cleanup finds
 * users through their membership, so it would never see these).
 */
export async function deleteDemoOrg(orgId: string): Promise<() => Promise<void>> {
  const db = getAdminDb();
  const rows = await db
    .select({ id: user.id })
    .from(member)
    .innerJoin(user, eq(user.id, member.userId))
    .where(and(eq(member.organizationId, orgId), eq(user.isDemo, true)));
  await db.delete(organization).where(eq(organization.id, orgId));
  const ids = rows.map((r) => r.id);
  return async () => {
    if (ids.length) await db.delete(user).where(and(inArray(user.id, ids), eq(user.isDemo, true)));
  };
}

/** The stay of someone living alone in a demo. */
async function demoStay(orgId: string, name: string) {
  const [row] = await getAdminDb()
    .select({ id: occupancy.id, tenancyId: occupancy.tenancyId })
    .from(occupancy)
    .innerJoin(memberProfile, eq(memberProfile.memberId, occupancy.memberId))
    .where(and(eq(occupancy.orgId, orgId), eq(memberProfile.displayName, name)));
  return row!;
}

/** Gives someone living alone in a demo a last day, as a check-out would. */
export async function setDemoLastDay(orgId: string, name: string, endsOn: string): Promise<void> {
  const stay = await demoStay(orgId, name);
  await getAdminDb().transaction(async (tx) => {
    await tx.update(occupancy).set({ endsOn }).where(eq(occupancy.id, stay.id));
    await tx.update(tenancy).set({ endsOn }).where(eq(tenancy.id, stay.tenancyId));
  });
}

/** Moves the first day of someone living alone in a demo. */
export async function setDemoFirstDay(orgId: string, name: string, startsOn: string): Promise<void> {
  const stay = await demoStay(orgId, name);
  await getAdminDb().transaction(async (tx) => {
    await tx.update(tenancy).set({ startsOn }).where(eq(tenancy.id, stay.tenancyId));
    await tx.update(occupancy).set({ startsOn }).where(eq(occupancy.id, stay.id));
  });
}
