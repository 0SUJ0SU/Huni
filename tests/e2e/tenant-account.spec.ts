import { expect, type Page, test } from "@playwright/test";
import { and, eq } from "drizzle-orm";
import { formatDay, formatDayLong, formatDayMonth } from "../../src/i18n/format";
import { addDays, todayIn } from "../../src/lib/dates";
import { getAdminDb } from "../../src/server/db/admin-client";
import { memberProfile, moveOutNotice, moveRequest, occupancy, roomType, tenancy } from "../../src/server/db/schema/huni";
import { deleteTestOrgs, insertMember, insertRoom, insertStay } from "../helpers/orgs";
import { ownIp } from "./flows";
import { confirmSharedNotice, joinedTenant, setStay, type TenantSetup } from "./tenant-stay";

/** A tenant's Account and Move out: phone, who they share with, and a notice from sending it to the owner confirming. */
test.use({ viewport: { width: 390, height: 844 }, reducedMotion: "reduce" });
test.beforeEach(({ page }) => ownIp(page));
test.afterAll(deleteTestOrgs);

const today = () => todayIn("Asia/Jakarta");
const day = (date: string) => formatDay(date, "en");
const section = (page: Page, title: string) => page.locator("section", { has: page.getByRole("heading", { level: 2, name: title, exact: true }) });
const main = (page: Page) => page.getByRole("main");
const fits = async (page: Page) => expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);

async function livingThere(page: Page, label: string) {
  const setup = await joinedTenant(page, label, today());
  const startsOn = addDays(today(), -60);
  await setStay(setup, { startsOn, endsOn: null });
  return { setup, startsOn };
}

/** Ayu shares the tenant's stay. */
async function shareWithAyu({ org, tenancyId }: TenantSetup, startsOn: string): Promise<void> {
  const db = getAdminDb();
  await db.update(roomType).set({ maxOccupants: 2 }).where(and(eq(roomType.orgId, org.orgId), eq(roomType.name, "Deluxe")));
  const { memberId } = await insertMember(org.orgId, "tenant", "ayu");
  await db.update(memberProfile).set({ displayName: "Ayu Kartika" }).where(eq(memberProfile.memberId, memberId));
  await db.insert(occupancy).values({ orgId: org.orgId, roomId: org.freeRoomId, tenancyId, memberId, startsOn });
}

test("Account: name and phone, who you share with, and a notice sent, withdrawn, and confirmed while it's open", async ({ page }) => {
  test.slow();
  const { setup, startsOn } = await livingThere(page, "acc-notice");
  await shareWithAyu(setup, startsOn);
  await page.goto("/tenant/account");

  await page.getByRole("button", { name: /0812 3456 7890/ }).click();
  const profile = page.getByRole("dialog", { name: "Your name and phone" });
  await expect(profile).toContainText(`You sign in with ${setup.email}`);
  await profile.getByLabel("Name").fill("Sari Dewanti");
  await profile.getByLabel("Phone").fill("123");
  await profile.getByRole("button", { name: "Save" }).click();
  await expect(profile.getByLabel("Phone")).toHaveAccessibleDescription(/Enter a phone number like/);
  await profile.getByLabel("Phone").fill("0812 2556 3019");
  await profile.getByRole("button", { name: "Save" }).click();
  // The name and the phone are two writes, and the name goes to every place they live in.
  await expect(profile).toBeHidden({ timeout: 20_000 });
  await expect(page.getByRole("button", { name: /Sari Dewanti.*0812 2556 3019/ })).toBeVisible();
  await expect(section(page, "Sharing room 7B")).toContainText("Ayu KartikaSince");
  await expect(page.getByRole("link", { name: /Join with a code/ })).toBeVisible();
  await fits(page);

  await page.getByRole("link", { name: "Give move-out notice" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Move out" })).toBeVisible();
  const earliest = addDays(today(), 30);
  const lastDay = page.getByLabel("Last day");
  await expect(lastDay).toHaveValue(earliest);
  await expect(lastDay).toHaveAccessibleDescription(`At least 30 days from today. The earliest is ${formatDayLong(earliest, "en")}.`);
  await expect(section(page, "What happens next")).toContainText("Ibu Sari confirms your date");
  await expect(section(page, "What happens next")).toContainText("With Pak Joko, about 15 minutes");
  await expect(main(page)).toContainText("Ayu stays in 7B. This notice is only for you.");
  await fits(page);
  await lastDay.fill(addDays(earliest, -1));
  await page.getByRole("button", { name: "Send notice" }).click();
  await expect(lastDay).toHaveAccessibleDescription(new RegExp(`Pick ${day(earliest)} or later\\.`));
  const chosen = addDays(earliest, 5);
  await lastDay.fill(chosen);
  await page.getByText("New job", { exact: true }).click();
  await page.getByRole("button", { name: "Send notice" }).click();
  await expect(page).toHaveURL(/\/tenant$/, { timeout: 20_000 });
  await expect(main(page)).toContainText(`Your last day${day(chosen)}`);

  await page.goto("/tenant/account");
  const out = section(page, "Moving out");
  await expect(out).toContainText(`Last day ${day(chosen)}Waiting for Ibu Sari to confirm`);
  await expect(page.getByRole("link", { name: "Give move-out notice" })).toHaveCount(0);
  await out.getByRole("button", { name: "Withdraw notice" }).click();
  const sheet = page.getByRole("dialog", { name: "Withdraw your notice?" });
  await sheet.getByRole("button", { name: "Withdraw notice" }).click();
  await expect(page.getByRole("link", { name: "Give move-out notice" })).toBeVisible();
  await expect(out).toHaveCount(0);

  await getAdminDb().insert(moveOutNotice).values({ orgId: setup.org.orgId, occupancyId: setup.occupancyId, memberId: setup.memberId, lastDay: chosen });
  await page.reload();
  await out.getByRole("button", { name: "Withdraw notice" }).click();
  // Ibu Sari confirms while the sheet is open.
  await confirmSharedNotice(setup, chosen);
  await sheet.getByRole("button", { name: "Withdraw notice" }).click();
  await expect(main(page)).toContainText("Ibu Sari has confirmed this date. To change it, ask Ibu Sari.");
  await expect(out).toContainText("Confirmed by Ibu Sari");
  await expect(page.getByRole("button", { name: "Withdraw notice" })).toHaveCount(0);

  await page.reload();
  await expect(main(page)).toContainText("To change the date, ask Ibu Sari.");
  await page.goto("/tenant/move-out");
  await expect(page).toHaveURL(/\/tenant\/account$/);
});

test("Move out says what the notice undoes: a request, an approved move, and nothing while the owner has booked one", async ({ page }) => {
  test.slow();
  const { setup, startsOn } = await livingThere(page, "acc-move");
  const { org, memberId } = setup;
  const db = getAdminDb();
  const { roomId: free } = await insertRoom(db, { orgId: org.orgId, kosId: org.kosId, name: "2C" });
  const base = { orgId: org.orgId, kosId: org.kosId, memberId, fromRoomId: org.freeRoomId, toRoomId: free, position: 1 };
  const [request] = await db.insert(moveRequest).values({ ...base, status: "pending" }).returning();
  const update = (values: Partial<typeof moveRequest.$inferInsert>) => db.update(moveRequest).set(values).where(eq(moveRequest.id, request!.id));
  await page.goto("/tenant/move-out");
  await expect(main(page)).toContainText("Sending this withdraws your request to move to 2C.");

  // Approved while the page is open: refused once, and the page then says what it cancels.
  const moveOn = addDays(today(), 7);
  await setStay(setup, { startsOn, endsOn: addDays(moveOn, -1) });
  await insertStay(db, { orgId: org.orgId, roomId: free, memberIds: [memberId], startsOn: moveOn });
  await update({ status: "approved", moveOn, decidedBy: org.ownerMemberId, decidedAt: new Date() });
  await page.getByRole("button", { name: "Send notice" }).click();
  await expect(main(page)).toContainText("Ibu Sari has just approved your move. Check what your notice changes, then send it again.");
  await expect(main(page)).toContainText(`Sending this cancels your move to 2C on ${day(moveOn)}.`);

  await update({ byOwner: true });
  await page.reload();
  await expect(main(page)).toContainText(`Ibu Sari has booked your move to 2C on ${day(moveOn)}. To move out instead, ask Ibu Sari.`);
  await expect(page.getByRole("button", { name: "Send notice" })).toHaveCount(0);

  await update({ byOwner: false });
  await page.reload();
  await page.getByRole("button", { name: "Send notice" }).click();
  await expect(page).toHaveURL(/\/tenant$/, { timeout: 20_000 });
  await expect(main(page)).toContainText(`Your last day${day(addDays(today(), 30))}`);
  await expect(main(page)).toContainText(`Notice sent ${formatDayMonth(today(), "en")}`);
  const [after] = await db.select().from(moveRequest).where(eq(moveRequest.id, request!.id));
  expect(after!.status).toBe("withdrawn");
  expect(await db.select().from(tenancy).where(eq(tenancy.roomId, free))).toHaveLength(0);
});
