import { expect, type Page } from "@playwright/test";
import { and, eq } from "drizzle-orm";
import { getAdminDb } from "../../src/server/db/admin-client";
import { memberProfile, moveOutNotice, occupancy, tenancy, tenancyRent } from "../../src/server/db/schema/huni";
import { confirmedUser } from "./flows";
import { joinOrg, type JoinOrg, tenantCode } from "./join-org";

export type TenantSetup = { org: JoinOrg; email: string; tenancyId: string; occupancyId: string; memberId: string };

/** Signs someone up and joins them to Kos Melati 12's room 7B from `moveIn`. Ends on their Home. */
export async function joinedTenant(page: Page, label: string, moveIn: string): Promise<TenantSetup> {
  const db = getAdminDb();
  const org = await joinOrg(label);
  await db.update(memberProfile).set({ displayName: "Pak Joko" }).where(eq(memberProfile.memberId, org.caretakerMemberId));
  const code = await tenantCode(org, moveIn);
  const email = await confirmedUser(page, label);
  await page.goto(`/join/${code}`);
  await page.getByLabel("Phone").fill("0812 3456 7890");
  await page.getByRole("button", { name: "Join Kos Melati 12" }).click();
  await expect(page).toHaveURL(/\/tenant$/, { timeout: 20_000 });
  const [row] = await db.select().from(occupancy).where(eq(occupancy.roomId, org.freeRoomId));
  return { org, email, tenancyId: row!.tenancyId, occupancyId: row!.id, memberId: row!.memberId };
}

/** Changes the stay's dates behind the app's back, as if days had passed. */
export async function setStay({ tenancyId, occupancyId }: TenantSetup, dates: { startsOn: string; endsOn: string | null }): Promise<void> {
  await getAdminDb().transaction(async (tx) => {
    await tx.update(tenancy).set(dates).where(eq(tenancy.id, tenancyId));
    await tx.update(occupancy).set(dates).where(eq(occupancy.id, occupancyId));
    await tx.update(tenancyRent).set({ fromDate: dates.startsOn }).where(eq(tenancyRent.tenancyId, tenancyId));
  });
}

/** The tenant's notice. The screens for sending and confirming one have their own specs. */
export async function sendNotice({ org, occupancyId, memberId }: TenantSetup, lastDay: string): Promise<void> {
  await getAdminDb().insert(moveOutNotice).values({ orgId: org.orgId, occupancyId, memberId, lastDay });
}

/** Confirms a notice in a shared room, where the stay goes on for whoever's left. */
export async function confirmSharedNotice({ org, occupancyId }: TenantSetup, lastDay: string): Promise<void> {
  const db = getAdminDb();
  await db.update(occupancy).set({ endsOn: lastDay }).where(eq(occupancy.id, occupancyId));
  await db
    .update(moveOutNotice)
    .set({ status: "confirmed", confirmedAt: new Date(), confirmedBy: org.ownerMemberId })
    .where(and(eq(moveOutNotice.occupancyId, occupancyId), eq(moveOutNotice.status, "sent")));
}

export async function confirmNotice(setup: TenantSetup, dates: { startsOn: string; endsOn: string }): Promise<void> {
  await getAdminDb()
    .update(moveOutNotice)
    .set({ status: "confirmed", confirmedAt: new Date(), confirmedBy: setup.org.ownerMemberId })
    .where(eq(moveOutNotice.occupancyId, setup.occupancyId));
  await setStay(setup, dates);
}
