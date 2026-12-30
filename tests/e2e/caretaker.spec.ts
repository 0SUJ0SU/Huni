import { expect, type Page, test } from "@playwright/test";
import { and, eq } from "drizzle-orm";
import { formatDay, formatDayMonth, rupiah } from "../../src/i18n/format";
import { addDays, todayIn } from "../../src/lib/dates";
import { getAdminDb } from "../../src/server/db/admin-client";
import { caretakerAssignment, kos, memberProfile, moveRequest, room, roomType, tenancyRent } from "../../src/server/db/schema/huni";
import { deleteTestOrgs, insertMember, insertRoom, insertStay } from "../helpers/orgs";
import { confirmedUser, ownIp } from "./flows";
import { caretakerCode, joinOrg, type JoinOrg } from "./join-org";

/** The caretaker's Today, Rooms, room page and Tenant contacts, and who can open them. */
test.use({ viewport: { width: 390, height: 844 }, reducedMotion: "reduce" });
test.beforeEach(({ page }) => ownIp(page));
test.afterAll(deleteTestOrgs);

const SLOW = { timeout: 20_000 };
const today = () => todayIn("Asia/Jakarta");
const day = (date: string) => formatDay(date, "en");
const main = (page: Page) => page.getByRole("main");
const section = (page: Page, title: string) => page.locator("section", { has: page.getByRole("heading", { level: 2, name: title, exact: true }) });
const title = (page: Page, name: string) => expect(page.getByRole("heading", { level: 1, name, exact: true })).toBeVisible();
const fits = async (page: Page) => expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);

type Care = { org: JoinOrg; memberId: string };

/** Signs up a caretaker who joins Kos Melati 12 with a code. Ends on their Today. */
async function joinedCaretaker(page: Page, label: string, before?: (org: JoinOrg) => Promise<void>): Promise<Care> {
  const db = getAdminDb();
  const org = await joinOrg(label);
  await before?.(org);
  const code = await caretakerCode(org);
  await confirmedUser(page, label);
  await page.goto(`/join/${code}`);
  await page.getByLabel("Phone").fill("0812 7788 9900");
  await page.getByRole("button", { name: "Join as caretaker" }).click();
  await expect(page).toHaveURL(/\/caretaker$/, SLOW);
  const rows = await db.select({ memberId: caretakerAssignment.memberId }).from(caretakerAssignment).where(eq(caretakerAssignment.kosId, org.kosId));
  return { org, memberId: rows.find((r) => r.memberId !== org.caretakerMemberId)!.memberId };
}

async function person(org: JoinOrg, name: string, phone: string, roomId: string, dates: { startsOn: string; endsOn?: string }): Promise<string> {
  const { memberId } = await insertMember(org.orgId, "tenant", "person");
  await getAdminDb().update(memberProfile).set({ displayName: name, phone }).where(eq(memberProfile.memberId, memberId));
  await insertStay(getAdminDb(), { orgId: org.orgId, roomId, memberIds: [memberId], ...dates });
  return memberId;
}

test("today, rooms, a room and contacts for the kos they joined, and never a price, rent or emergency contact", async ({ page }) => {
  test.slow();
  const db = getAdminDb();
  // Everything the server sends the browser: pages, page data and scripts' answers.
  const bodies: Promise<string>[] = [];
  page.on("response", (r) => {
    if (/text\/(html|x-component)|json/.test(r.headers()["content-type"] ?? "")) bodies.push(r.text().catch(() => ""));
  });

  let rooms!: { arriving: string; leaving: string; later: string };
  await joinedCaretaker(page, "care-day", async (org) => {
    const at = { orgId: org.orgId, kosId: org.kosId, roomTypeId: org.roomTypeId };
    const make = async (name: string) => (await insertRoom(db, { ...at, name })).roomId;
    rooms = { arriving: await make("3D"), leaving: await make("1B"), later: await make("2C") };
    await db.update(roomType).set({ price: rupiah(1_111_000) }).where(eq(roomType.orgId, org.orgId));
    await db.update(room).set({ rentOverride: rupiah(2_222_000), groupLabel: "Floor 3" }).where(eq(room.id, rooms.arriving));
    await db.update(room).set({ status: "maintenance" }).where(eq(room.id, org.freeRoomId));
    await person(org, "Fajar Hidayat", "+6281229906843", rooms.arriving, { startsOn: today() });
    await person(org, "Budi Santoso", "+6281904438126", rooms.leaving, { startsOn: "2026-01-01", endsOn: addDays(today(), -2) });
    await person(org, "Sinta Anggraini", "+6287838125509", rooms.later, { startsOn: addDays(today(), 5) });
    await db.update(tenancyRent).set({ amount: rupiah(3_333_000) }).where(eq(tenancyRent.orgId, org.orgId));
    await db
      .update(memberProfile)
      .set({ emergencyName: "Wati Darurat", emergencyRelation: "Bibi", emergencyPhone: "+6281999888777" })
      .where(eq(memberProfile.orgId, org.orgId));
  });

  await expect(main(page)).toContainText("You're the caretaker at Kos Melati 12Ibu Sari added you today.");
  const todo = section(page, "To do").getByRole("link");
  await expect(todo).toHaveText([
    `Check out Budi, 1BOverdue, last day was ${day(addDays(today(), -2))}`,
    "Check in Fajar, 3DMoving in today",
  ]);
  await expect(section(page, "Kos Melati 12").getByRole("link")).toHaveText(["Rooms5 rooms", "Tenant contacts3 people"]);
  await fits(page);

  await section(page, "Kos Melati 12").getByRole("link", { name: /^Rooms/ }).click();
  await title(page, "Rooms");
  await expect(section(page, "Coming up").getByRole("link")).toHaveText([`Check-in, 2CSinta${day(addDays(today(), 5))}`]);
  await expect(section(page, "Floor 3").getByRole("link")).toHaveText(["3DFajar HidayatOccupied"]);
  await expect(page.getByRole("link", { name: /^7B/ })).toHaveText("7BDeluxeUnder repair");
  await expect(page.getByRole("link", { name: /^1B/ })).toContainText("Free nowVacant");
  await fits(page);

  await section(page, "Floor 3").getByRole("link", { name: /^3D/ }).click();
  await title(page, "Room 3D");
  await expect(section(page, "Room check due")).toContainText("Check-in for FajarMoving in today");
  await expect(section(page, "Living here")).toContainText("Fajar Hidayat0812 2990 6843");
  await expect(page.getByRole("link", { name: "Call Fajar Hidayat" })).toHaveAttribute("href", "tel:+6281229906843");
  // The check screens aren't built yet, so nothing here offers to start one.
  await expect(main(page).getByRole("button")).toHaveCount(0);
  await fits(page);

  await page.goto("/caretaker/contacts");
  await title(page, "Tenant contacts");
  await expect(main(page)).toContainText(`Sinta Anggraini2C, 0878 3812 5509, from ${formatDayMonth(addDays(today(), 5), "en")}`);
  await expect(main(page)).not.toContainText("Budi");
  await page.getByLabel("Search by name or room").fill("3d");
  await expect(main(page)).toContainText("Fajar Hidayat3D, 0812 2990 6843");
  await expect(main(page)).not.toContainText("Sinta");
  await page.getByLabel("Search by name or room").fill("zz");
  await expect(page.getByRole("status").filter({ hasText: "No one matches zz." })).toBeVisible();
  await fits(page);

  await page.goto("/caretaker/inbox");
  await expect(main(page).getByRole("link", { name: /^Check in Fajar, 3D/ })).toBeVisible();

  await page.waitForLoadState("networkidle");
  const sent = (await Promise.all(bodies)).join("\n");
  // The names and phones prove the pages were caught.
  expect(sent).toContain("Fajar Hidayat");
  expect(sent).toContain("+6281229906843");
  expect(sent).not.toMatch(/1[.]?111[.]?000|2[.]?222[.]?000|3[.]?333[.]?000|Darurat|Bibi|819 ?9988 ?8777|81999888777/);
});

test("the chosen kos only, Not allowed in another, no kos left, and no access once removed", async ({ page }) => {
  test.slow();
  const db = getAdminDb();
  const { org, memberId } = await joinedCaretaker(page, "care-access");
  const [other] = await db.insert(kos).values({ orgId: org.orgId, name: "Kos Kenanga 5" }).returning({ id: kos.id });
  const { roomId: otherRoom } = await insertRoom(db, { orgId: org.orgId, kosId: other!.id, name: "8X" });
  await person(org, "Wulan Sari", "+6289630152247", otherRoom, { startsOn: today() });

  await page.goto(`/caretaker/rooms/${otherRoom}`);
  await title(page, "Not allowed");
  await expect(main(page)).toContainText("Ibu Sari hasn't given you this kos");
  await expect(main(page)).not.toContainText("Wulan");
  await expect(main(page)).not.toContainText("8X");
  await page.getByRole("link", { name: "Back" }).click();
  await title(page, "Rooms");

  // Given a second kos, each one's Today has its own checks.
  await db.insert(caretakerAssignment).values({ orgId: org.orgId, kosId: other!.id, memberId });
  await page.goto("/caretaker");
  const chip = (name: string) => page.getByRole("group", { name: "Kos" }).getByRole("button", { name, exact: true });
  await expect(chip("Kos Melati 12")).toHaveAttribute("aria-pressed", "true");
  await expect(section(page, "To do")).toHaveCount(0);
  await chip("Kos Kenanga 5").click();
  await expect(chip("Kos Kenanga 5")).toHaveAttribute("aria-pressed", "true");
  await expect(section(page, "To do")).toContainText("Check in Wulan, 8X");
  await page.goto("/caretaker/inbox");
  await expect(main(page)).toContainText("Kos Kenanga 5. Moving in today");

  await db.delete(caretakerAssignment).where(eq(caretakerAssignment.memberId, memberId));
  for (const path of ["/caretaker", "/caretaker/rooms", "/caretaker/contacts"]) {
    await page.goto(path);
    await expect(main(page), path).toContainText("Ibu Sari hasn't given you a kos yet.");
  }

  await db.update(memberProfile).set({ removedAt: new Date() }).where(eq(memberProfile.memberId, memberId));
  for (const path of ["/caretaker", `/caretaker/rooms/${otherRoom}`, "/caretaker/contacts"]) {
    await page.goto(path);
    await expect(page, path).toHaveURL(/\/start$/);
  }
});

test("a room with a booked move shows the move, and one with a last day shows the day", async ({ page }) => {
  test.slow();
  const db = getAdminDb();
  const moveOn = addDays(today(), 6);
  let from!: string;
  await joinedCaretaker(page, "care-moves", async (org) => {
    from = (await insertRoom(db, { orgId: org.orgId, kosId: org.kosId, name: "5B", roomTypeId: org.roomTypeId })).roomId;
    const { roomId: to } = await insertRoom(db, { orgId: org.orgId, kosId: org.kosId, name: "2C", roomTypeId: org.roomTypeId });
    const memberId = await person(org, "Sinta Anggraini", "+6287838125509", from, { startsOn: "2026-01-01", endsOn: addDays(moveOn, -1) });
    await insertStay(db, { orgId: org.orgId, roomId: to, memberIds: [memberId], startsOn: moveOn });
    await db.insert(moveRequest).values({ orgId: org.orgId, kosId: org.kosId, memberId, fromRoomId: from, toRoomId: to, status: "approved", position: 1, moveOn });
    await person(org, "Budi Santoso", "+6281904438126", org.freeRoomId, { startsOn: "2026-01-01", endsOn: addDays(today(), 9) });
    const rows = await db.select({ id: moveRequest.id }).from(moveRequest).where(and(eq(moveRequest.fromRoomId, from), eq(moveRequest.status, "approved")));
    expect(rows).toHaveLength(1);
  });
  await page.goto("/caretaker/rooms");
  await expect(section(page, "Coming up").getByRole("link")).toHaveText([
    `Check-out, 5BSinta${day(addDays(moveOn, -1))}`,
    `Check-in, 2CSinta, moving from 5B${day(moveOn)}`,
    `Check-out, 7BBudi${day(addDays(today(), 9))}`,
  ]);
  await page.goto(`/caretaker/rooms/${from}`);
  await expect(section(page, "Moving out")).toContainText(`Sinta is moving to 2C${day(moveOn)}`);
  await page.goto("/caretaker/rooms");
  await page.getByRole("link", { name: /^7B/ }).click();
  await expect(section(page, "Moving out")).toContainText(`Budi's last day${day(addDays(today(), 9))}`);
});
