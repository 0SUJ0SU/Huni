import { expect, type Page, test } from "@playwright/test";
import { and, eq } from "drizzle-orm";
import { formatDay, formatDayMonth, rupiah } from "../../src/i18n/format";
import { addDays, todayIn } from "../../src/lib/dates";
import { getAdminDb } from "../../src/server/db/admin-client";
import { memberProfile, moveRequest, occupancy, room, roomType, tenancy } from "../../src/server/db/schema/huni";
import { deleteTestOrgs, insertMember, insertRoom, insertRoomType, insertStay } from "../helpers/orgs";
import { ownIp } from "./flows";
import { joinedTenant, setStay, type TenantSetup } from "./tenant-stay";

/** The Kos tab's rooms, one room, and asking to move, joining a waitlist and withdrawing. */
test.use({ viewport: { width: 390, height: 844 }, reducedMotion: "reduce" });
test.beforeEach(({ page }) => ownIp(page));
test.afterAll(deleteTestOrgs);

const today = () => todayIn("Asia/Jakarta");
const day = (date: string) => formatDay(date, "en");
const section = (page: Page, title: string) => page.locator("section", { has: page.getByRole("heading", { level: 2, name: title, exact: true }) });
const main = (page: Page) => page.getByRole("main");
const fits = async (page: Page) => expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);

/** Standard rooms for one: 2C is free with its own rent, someone lives in 2D until `ends`. */
async function standardRooms({ org }: TenantSetup, ends: string | null) {
  const db = getAdminDb();
  const { orgId, kosId } = org;
  // The kos's first room has a type of its own, out of the way here.
  await db.update(roomType).set({ name: "Large", price: rupiah(2_100_000) }).where(eq(roomType.id, org.roomTypeId));
  const typeId = await insertRoomType(db, { orgId, kosId, name: "Standard", price: 1_250_000 });
  await db.update(roomType).set({ sizeLabel: "3 × 3 m", facilities: ["fan", "desk"] }).where(eq(roomType.id, typeId));
  const { roomId: free } = await insertRoom(db, { orgId, kosId, name: "2C", roomTypeId: typeId });
  const { roomId: taken } = await insertRoom(db, { orgId, kosId, name: "2D", roomTypeId: typeId });
  await db.update(room).set({ rentOverride: rupiah(1_350_000), groupLabel: "2nd floor" }).where(eq(room.id, free));
  const { memberId } = await insertMember(orgId, "tenant", "neighbour");
  await insertStay(db, { orgId, roomId: taken, memberIds: [memberId], startsOn: "2026-01-01", endsOn: ends });
  return { typeId, free, taken };
}

/** Ayu shares the tenant's stay. */
async function shareWithAyu({ org, tenancyId }: TenantSetup, startsOn: string): Promise<string> {
  const db = getAdminDb();
  await db.update(roomType).set({ maxOccupants: 2 }).where(and(eq(roomType.orgId, org.orgId), eq(roomType.name, "Deluxe")));
  const { memberId } = await insertMember(org.orgId, "tenant", "ayu");
  await db.update(memberProfile).set({ displayName: "Ayu Kartika" }).where(eq(memberProfile.memberId, memberId));
  await db.insert(occupancy).values({ orgId: org.orgId, roomId: org.freeRoomId, tenancyId, memberId, startsOn });
  return memberId;
}

test("before move-in: room types with prices and your own room, and nothing to ask for", async ({ page }) => {
  test.slow();
  const setup = await joinedTenant(page, "rooms-before", addDays(today(), 9));
  const { free } = await standardRooms(setup, null);
  await page.getByRole("link", { name: "Kos", exact: true }).click();
  await expect(section(page, "Your room")).toContainText("Room 7BDeluxe");
  await expect(section(page, "Rooms")).toContainText("Standard room3 × 3 m, Fan, DeskRp1.250.000");
  await expect(main(page)).not.toContainText("free");

  await page.getByRole("link", { name: /^Standard room/ }).click();
  await expect(main(page)).toContainText("Rp1.250.000Per month");
  await expect(main(page)).not.toContainText("2C");

  await page.goto(`/tenant/rooms/${free}`);
  await expect(page.getByRole("heading", { name: "This page doesn't exist" })).toBeVisible();
  await page.goto(`/tenant/rooms/${setup.org.freeRoomId}`);
  await expect(page.getByRole("heading", { level: 1, name: "Room 7B" })).toBeVisible();
  await expect(page.getByRole("button", { name: /Ask to move|Join the waitlist/ })).toHaveCount(0);
});

test("a free room: its own rent, asking with a roommate, one request at a time, and withdrawing", async ({ page }) => {
  test.slow();
  const setup = await joinedTenant(page, "rooms-free", today());
  const startsOn = addDays(today(), -60);
  await setStay(setup, { startsOn, endsOn: null });
  await shareWithAyu(setup, startsOn);
  const { typeId, free } = await standardRooms(setup, addDays(today(), 10));
  await page.getByRole("link", { name: "Kos", exact: true }).click();
  const types = section(page, "Rooms").getByRole("link");
  await expect(types).toHaveText([/^Standard room2C is free nowRp1\.250\.000/, /^Deluxe roomYour room, 7BRp1\.750\.000/, /^Large room/]);
  await expect(page.getByRole("link", { name: "Open in Maps" })).toHaveAttribute("href", /google\.com\/maps\/search\/.*Kos%20Melati%2012/);
  await fits(page);

  await types.first().click();
  await expect(section(page, "Rooms").getByRole("link")).toHaveText([/^Room 2CFree nowRp1\.350\.000/, new RegExp(`^Room 2DFree from ${day(addDays(today(), 11))}$`)]);
  await page.getByRole("link", { name: /^Room 2C/ }).click();
  await expect(main(page)).toContainText("Standard room, 2nd floorRp1.350.000Per month, Rp400.000 less than 7B");
  await expect(section(page, "If you move from 7B")).toContainText("Ayu stays in 7B2C is for one person");
  await expect(page.getByRole("switch")).toHaveCount(0);

  // Made for two, Ayu can come along.
  await getAdminDb().update(roomType).set({ maxOccupants: 2 }).where(eq(roomType.id, typeId));
  await page.reload();
  await page.getByRole("switch", { name: "Ayu moves too" }).click();
  await fits(page);
  await page.getByRole("button", { name: "Ask to move to 2C" }).click();
  await expect(section(page, "Your request")).toContainText(`Waiting for Ibu Sari to answerWith Ayu, asked ${day(today())}`);
  const [row] = await getAdminDb().select().from(moveRequest).where(eq(moveRequest.toRoomId, free));
  expect(row).toMatchObject({ status: "pending", memberId: setup.memberId, withMemberId: expect.any(String) });

  // Another room points back to the one asked for.
  await page.getByRole("link", { name: "Back" }).click();
  await page.getByRole("link", { name: /^Room 2D/ }).click();
  await expect(page.getByRole("button", { name: "Join the waitlist" })).toHaveCount(0);
  await page.getByRole("link", { name: /You asked to move to 2C/ }).click();

  await page.getByRole("button", { name: "Withdraw request" }).click();
  const sheet = page.getByRole("dialog", { name: "Withdraw your request?" });
  await sheet.getByRole("button", { name: "Keep it" }).click();
  await expect(sheet).toBeHidden();
  await page.getByRole("button", { name: "Withdraw request" }).click();
  await sheet.getByRole("button", { name: "Withdraw request" }).click();
  await expect(page.getByRole("button", { name: "Ask to move to 2C" })).toBeVisible();
});

test("a taken room: joining its waitlist, and a request the roommate made", async ({ page }) => {
  test.slow();
  const setup = await joinedTenant(page, "rooms-wait", today());
  const startsOn = addDays(today(), -60);
  await setStay(setup, { startsOn, endsOn: null });
  const lastDay = addDays(today(), 10);
  const { taken } = await standardRooms(setup, lastDay);
  await page.goto(`/tenant/rooms/${taken}`);
  await expect(section(page, "The room")).toContainText(`AvailableFree from ${day(addDays(lastDay, 1))}`);
  await page.getByRole("button", { name: "Join the waitlist" }).click();
  const request = section(page, "Your request");
  await expect(request).toContainText(`You're first on the waitlistAsked ${day(today())}`);
  await expect(request).toContainText("Ibu Sari decides once 2D is freeYou'll hear in your Inbox");
  await expect(main(page)).toContainText("Rent in 2D would be Rp1.250.000, split by the day in the month you move.");
  await fits(page);

  // The same request, had Ayu made it for both of them.
  const ayu = await shareWithAyu(setup, startsOn);
  await getAdminDb().update(moveRequest).set({ memberId: ayu, withMemberId: setup.memberId }).where(eq(moveRequest.memberId, setup.memberId));
  await page.reload();
  await expect(request).toContainText(`Ayu asked for you both on ${day(today())}`);
  await expect(main(page)).toContainText("Only Ayu can withdraw this request.");
  await expect(page.getByRole("button", { name: "Withdraw request" })).toHaveCount(0);
});

test("a booked move shows on your own room, not on Home, and someone leaving can't ask", async ({ page }) => {
  test.slow();
  const setup = await joinedTenant(page, "rooms-booked", today());
  const { org, memberId, tenancyId } = setup;
  const { free, taken } = await standardRooms(setup, null);
  const startsOn = addDays(today(), -60);
  const moveOn = addDays(today(), 7);
  await setStay(setup, { startsOn, endsOn: addDays(moveOn, -1) });
  // As moveTenant() leaves it when the owner books the move.
  const db = getAdminDb();
  await insertStay(db, { orgId: org.orgId, roomId: free, memberIds: [memberId], startsOn: moveOn });
  await db.insert(moveRequest).values({
    orgId: org.orgId, kosId: org.kosId, memberId, fromRoomId: org.freeRoomId, toRoomId: free, status: "approved", position: 1, moveOn,
    decidedBy: org.ownerMemberId, decidedAt: new Date(),
  });
  await page.goto("/tenant");
  await expect(section(page, "Your room")).toContainText("Room 7B");
  await expect(main(page)).not.toContainText("2C");
  await page.getByRole("link", { name: "Kos", exact: true }).click();
  await section(page, "Your room").getByRole("link", { name: /^Room 7B/ }).click();
  const move = section(page, "Your move");
  await expect(move).toContainText(`Moving to 2C on ${day(moveOn)}To change it, ask Ibu Sari`);
  await move.getByRole("link").click();
  await expect(move).toContainText(`You move here on ${day(moveOn)}`);
  await expect(page.getByRole("button", { name: "Withdraw request" })).toHaveCount(0);

  // The move is cancelled and the owner has set a last day instead.
  await db.delete(moveRequest).where(eq(moveRequest.memberId, memberId));
  await db.delete(tenancy).where(eq(tenancy.roomId, free));
  await page.goto(`/tenant/rooms/${taken}`);
  await expect(main(page)).toContainText("You're moving out of 7B, so you can't ask for another room.");
  await expect(page.getByRole("button", { name: "Join the waitlist" })).toHaveCount(0);
  await setStay({ ...setup, tenancyId }, { startsOn, endsOn: addDays(today(), -1) });
  await page.goto(`/tenant/rooms/${taken}`);
  await expect(page).toHaveURL(/\/tenant$/);
  await expect(main(page)).toContainText(`You moved out on ${formatDayMonth(addDays(today(), -1), "en")}`);
});
