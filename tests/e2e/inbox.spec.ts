import { expect, type Page, test } from "@playwright/test";
import { and, eq } from "drizzle-orm";
import { formatDay, formatDayMonth, rupiah } from "../../src/i18n/format";
import { addDays, todayIn } from "../../src/lib/dates";
import { getAdminDb } from "../../src/server/db/admin-client";
import { caretakerAssignment, memberProfile, notification, occupancy, room, roomType } from "../../src/server/db/schema/huni";
import { deleteTestOrgs, insertMember, insertRoom, insertStay } from "../helpers/orgs";
import { demoOrgOf, setDemoLastDay } from "./demo-db";
import { checkFit, type Problems } from "./fit";
import { confirmedUser, ownIp } from "./flows";
import { caretakerCode, joinOrg } from "./join-org";
import { joinedTenant, setStay } from "./tenant-stay";

/** Inbox Updates for each role, the count on the Inbox button, and the owner's To do without a caretaker. */
test.use({ viewport: { width: 390, height: 844 }, reducedMotion: "reduce" });
test.beforeEach(({ page }) => ownIp(page));
test.afterAll(deleteTestOrgs);

const SLOW = { timeout: 20_000 };
const DAY = 86_400_000;
const today = () => todayIn("Asia/Jakarta");
const day = (date: string) => formatDay(date, "en");
const title = (page: Page, name: string) => expect(page.getByRole("heading", { level: 1, name, exact: true })).toBeVisible(SLOW);
const section = (page: Page, name: string) => page.locator("section", { has: page.getByRole("heading", { level: 2, name, exact: true }) });
const inbox = (page: Page, name: string) => page.locator("header").getByRole("link", { name, exact: true });
const segment = (page: Page, name: string) => page.getByRole("navigation", { name: "Inbox" }).getByRole("link", { name, exact: true });
const dots = (page: Page) => page.getByRole("img", { name: "Unread", exact: true });
const fits = async (page: Page) => expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);

/** Every Update from the last 60 days has been marked read. */
const allRead = (memberId: string) =>
  expect
    .poll(async () => {
      const rows = await getAdminDb().select({ readAt: notification.readAt, at: notification.createdAt }).from(notification).where(eq(notification.memberId, memberId));
      return rows.filter((r) => r.readAt === null && r.at.getTime() > Date.now() - 60 * DAY).length;
    }, SLOW)
    .toBe(0);

test("a tenant's updates: counted, newest first, read once opened, each to its screen, and still there after moving out", async ({ page }) => {
  test.slow();
  const db = getAdminDb();
  const setup = await joinedTenant(page, "inbox-tenant", today());
  const { org, memberId } = setup;
  const { roomId: gone } = await insertRoom(db, { orgId: org.orgId, kosId: org.kosId, name: "9C" });
  await db.update(room).set({ archivedAt: new Date() }).where(eq(room.id, gone));
  const row = { orgId: org.orgId, memberId, kosId: org.kosId };
  const ago = (days: number, extraMs = 0) => new Date(Date.now() - days * DAY - extraMs);
  const from = addDays(today(), 20);
  await db.insert(notification).values([
    { ...row, kind: "price.changed", params: { tenancyId: setup.tenancyId, roomId: org.freeRoomId, amount: rupiah(1_900_000), fromDate: from }, createdAt: ago(0) },
    { ...row, kind: "moveRequest.decided", params: { requestId: "gone", toRoomId: org.roomId, outcome: "declined", moveOn: null }, createdAt: ago(0, 1000) },
    { ...row, kind: "moveRequest.decided", params: { requestId: "gone", toRoomId: gone, outcome: "approved", moveOn: from }, createdAt: ago(1) },
    { ...row, kind: "moveRequest.decided", params: { requestId: "gone", toRoomId: org.roomId, outcome: "cancelled", moveOn: from }, readAt: new Date(), createdAt: ago(10) },
    { ...row, kind: "room.freed", params: { roomId: org.roomId, freeFrom: from }, createdAt: ago(61) },
    // The owner's own. A tenant never sees it.
    { ...row, memberId: org.ownerMemberId, kind: "tenant.joined", params: { memberId, roomId: org.freeRoomId } },
  ]);

  await page.reload();
  // Nothing to do, so the button goes straight to what's new.
  await inbox(page, "Inbox, 3 new").click();
  await expect(page).toHaveURL(/\/tenant\/inbox\?tab=updates$/);
  await title(page, "Inbox");
  const main = page.getByRole("main");
  await expect(section(page, "Today").getByRole("link")).toHaveText([/^New rent for 7BRp1\.900\.000 a month from/, /^Ibu Sari declined your move to 2A/]);
  await expect(section(page, "Yesterday")).toContainText(`Ibu Sari approved your move to 9C on ${day(from)}${formatDayMonth(addDays(today(), -1), "en")}`);
  await expect(section(page, "Earlier")).toContainText(`Your move to 2A on ${day(from)} is cancelled`);
  await expect(main).not.toContainText("is free from");
  await expect(main).not.toContainText("joined");
  await expect(main).toContainText("Updates older than 60 days aren't shown.");
  // The room it was about is archived: the row reads the same and opens nothing.
  await expect(section(page, "Yesterday").getByRole("link")).toHaveCount(0);
  await fits(page);

  // Read once it's on screen. The dots stay until the page is left.
  await allRead(memberId);
  await expect(segment(page, "Updates, 3 unread")).toBeVisible();
  await expect(dots(page)).toHaveCount(3);
  await segment(page, "To do").click();
  await expect(segment(page, "Updates")).toBeVisible();
  await segment(page, "Updates").click();
  await expect(section(page, "Today").getByRole("link")).toHaveCount(2);
  await expect(dots(page)).toHaveCount(0);
  await section(page, "Today").getByRole("link", { name: /^Ibu Sari declined your move to 2A/ }).click();
  await title(page, "Room 2A");
  await page.goBack();
  await title(page, "Inbox");
  await section(page, "Today").getByRole("link", { name: /^New rent for 7B/ }).click();
  await title(page, "Room 7B");
  await page.goto("/tenant");
  await expect(inbox(page, "Inbox")).toBeVisible();
  await page.goto("/tenant/inbox?tab=updates");
  await expect(section(page, "Today").getByRole("link")).toHaveCount(2);
  await expect(dots(page)).toHaveCount(0);

  await setStay(setup, { startsOn: addDays(today(), -60), endsOn: addDays(today(), -1) });
  await db.insert(notification).values({ ...row, kind: "stay.ended", params: { roomId: org.freeRoomId, lastDay: addDays(today(), -1) } });
  await page.goto("/tenant");
  await expect(page.getByRole("main")).toContainText("Former tenant");
  await inbox(page, "Inbox, 1 new").click();
  await expect(section(page, "Today")).toContainText("Ibu Sari checked you out of 7B");
  // They can't open rooms any more, so only the end of the stay leads anywhere.
  await expect(section(page, "Today").getByRole("link")).toHaveCount(1);
  await section(page, "Today").getByRole("link").click();
  await expect(page).toHaveURL(/\/tenant$/);
});

test("a caretaker has To do counted and an empty Updates that says where their work is", async ({ page }) => {
  test.slow();
  const db = getAdminDb();
  const org = await joinOrg("inbox-care");
  const { memberId } = await insertMember(org.orgId, "tenant", "arriving");
  await db.update(memberProfile).set({ displayName: "Fajar Hidayat" }).where(eq(memberProfile.memberId, memberId));
  await insertStay(db, { orgId: org.orgId, roomId: org.freeRoomId, memberIds: [memberId], startsOn: today() });
  const code = await caretakerCode(org);
  await confirmedUser(page, "inbox-care");
  await page.goto(`/join/${code}`);
  await page.getByLabel("Phone").fill("0812 7788 9900");
  await page.getByRole("button", { name: "Join as caretaker" }).click();
  await expect(page).toHaveURL(/\/caretaker$/, SLOW);

  await inbox(page, "Inbox, 1 to do").click();
  await expect(page).toHaveURL(/\/caretaker\/inbox$/);
  await expect(page.getByRole("link", { name: /^Check in Fajar, 7B/ })).toBeVisible();
  await expect(segment(page, "To do, 1")).toHaveAttribute("aria-current", "page");
  await segment(page, "Updates").click();
  await expect(page.getByRole("heading", { level: 2, name: "No updates yet" })).toBeVisible();
  await expect(page.getByRole("main")).toContainText("Your check-ins and check-outs are in To do.");
  await fits(page);
});

test("an owner's updates name the kos, and the button counts To do and what's new, today's checks too without a caretaker", async ({ page, context }) => {
  test.slow();
  const db = getAdminDb();
  await page.goto("/sign-in");
  await page.getByRole("button", { name: /^As an owner/ }).click();
  await expect(page).toHaveURL(/\/owner$/, SLOW);
  const orgId = demoOrgOf((await context.cookies()).find((c) => c.name === "huni_demo")!.value);
  const button = page.locator("header").getByRole("link", { name: /^Inbox, \d+ to do and \d+ new$/ });
  const counts = async () => (await button.getAttribute("aria-label"))!.match(/\d+/g)!.map(Number) as [number, number];
  await expect(button).toBeVisible();
  const [todo, fresh] = await counts();
  // Budi's notice waits in To do, so its update being unread adds nothing here. Updates still shows it as new.
  await db.update(notification).set({ readAt: null }).where(and(eq(notification.orgId, orgId), eq(notification.kind, "moveOut.sent")));
  const unread = fresh + 1;

  // Wulan moves in today. With Pak Joko there it's on the caretaker's list, not here.
  await expect(section(page, "To do")).not.toContainText("Wulan");
  await db.delete(caretakerAssignment).where(eq(caretakerAssignment.orgId, orgId));
  await page.reload();
  await expect(section(page, "To do").getByRole("link", { name: /^Check in Wulan, 1B/ })).toContainText("Kos Anggrek. Moving in today");
  await expect(button).toBeVisible();
  expect(await counts()).toEqual([todo + 1, fresh]);

  await button.click();
  await expect(page).toHaveURL(/\/owner\/inbox$/);
  await expect(page.getByRole("link", { name: /^Check in Wulan, 1B/ })).toBeVisible();
  await segment(page, `Updates, ${unread} unread`).click();
  await expect(page).toHaveURL(/tab=updates/);
  await expect(dots(page)).toHaveCount(unread);
  await expect(page.getByRole("main")).toContainText("Budi Santoso is moving outKos Anggrek. 2D, last day");
  await fits(page);

  await page.getByRole("link", { name: /^Budi Santoso is moving out/ }).click();
  await title(page, "Move-out notice");
  await page.goBack();
  await page.getByRole("link", { name: /^Ayu Kartika joined/ }).click();
  await title(page, "Ayu Kartika");
});

test("an owner changes a last day: later, refused when someone's booked by then, and back to today", async ({ page, context }) => {
  test.slow();
  const db = getAdminDb();
  await page.goto("/sign-in");
  await page.getByRole("button", { name: /^As an owner/ }).click();
  await expect(page).toHaveURL(/\/owner$/, SLOW);
  const orgId = demoOrgOf((await context.cookies()).find((c) => c.name === "huni_demo")!.value);
  const [budi] = await db
    .select({ roomId: occupancy.roomId })
    .from(occupancy)
    .innerJoin(memberProfile, eq(memberProfile.memberId, occupancy.memberId))
    .where(and(eq(memberProfile.displayName, "Budi Santoso"), eq(occupancy.orgId, orgId)));

  await page.goto(`/owner/rooms/${budi!.roomId}/check-out`);
  await page.getByLabel("Last day").fill(addDays(today(), 5));
  await page.getByRole("button", { name: "Check out Budi" }).click();
  await title(page, "Room 2D");
  const manage = section(page, "Manage");
  await expect(manage.getByRole("link", { name: /^Check out/ })).toHaveCount(0);

  // A booking alone, so there's no extra person for the demo's cleanup to miss.
  await insertStay(db, { orgId, roomId: budi!.roomId, memberIds: [], startsOn: addDays(today(), 12) });
  const change = async (lastDay: string) => {
    await manage.getByRole("link", { name: /^Change last day/ }).click();
    await title(page, "Change last day");
    await page.getByLabel("Last day").fill(lastDay);
    await page.getByRole("button", { name: "Change last day" }).click();
  };
  await change(addDays(today(), 12));
  const reason = `Someone else is booked into room 2D from ${day(addDays(today(), 12))}. Pick an earlier last day, or change their booking first.`;
  await expect(page.getByLabel("Last day")).toHaveAccessibleDescription(new RegExp(reason));
  await fits(page);
  await page.getByLabel("Last day").fill(addDays(today(), 11));
  await page.getByRole("button", { name: "Change last day" }).click();
  await title(page, "Room 2D");
  await expect(manage.getByRole("link", { name: /^Change last day/ })).toContainText(`Budi, ${day(addDays(today(), 11))}`);

  await change(today());
  await title(page, "Room 2D");
  await expect(manage.getByRole("link", { name: /^Change last day/ })).toContainText(`Budi, ${day(today())}`);
  await change(addDays(today(), -1));
  await title(page, "Room 2D");
  await expect(section(page, "Living here")).toHaveCount(0);
});

test("changing a last day warns before saving when an open invite code would stop working, and still saves", async ({ page, context }) => {
  test.slow();
  const db = getAdminDb();
  await page.goto("/sign-in");
  await page.getByRole("button", { name: /^As an owner/ }).click();
  await expect(page).toHaveURL(/\/owner$/, SLOW);
  const orgId = demoOrgOf((await context.cookies()).find((c) => c.name === "huni_demo")!.value);
  await setDemoLastDay(orgId, "Budi Santoso", addDays(today(), 5));
  const [budi] = await db
    .select({ roomId: occupancy.roomId })
    .from(occupancy)
    .innerJoin(memberProfile, eq(memberProfile.memberId, occupancy.memberId))
    .where(and(eq(memberProfile.displayName, "Budi Santoso"), eq(occupancy.orgId, orgId)));
  const moveIn = addDays(today(), 8);
  const roomPath = `/owner/rooms/${budi!.roomId}`;
  await page.goto(`${roomPath}/invite`);
  await page.getByLabel("Move-in date").fill(moveIn);
  await page.getByRole("button", { name: "Make invite code" }).click();
  await expect(page).toHaveURL(/\/owner\/invites\//, SLOW);

  await page.goto(roomPath);
  await section(page, "Manage").getByRole("link", { name: /^Change last day/ }).click();
  await title(page, "Change last day");
  const warning = page.getByRole("status").filter({ hasText: "invite code" });
  await expect(warning).toHaveCount(0);
  await page.getByLabel("Last day").fill(addDays(moveIn, -1));
  await expect(warning).toHaveCount(0);
  await page.getByLabel("Last day").fill(moveIn);
  await expect(warning).toHaveText(`The open invite code with move-in date ${day(moveIn)} won't work, because Budi still lives here then. Cancel that code and make a new one.`);
  await fits(page);
  await page.getByRole("button", { name: "Change last day" }).click();
  await title(page, "Room 2D");
  await expect(section(page, "Manage").getByRole("link", { name: /^Change last day/ })).toContainText(`Budi, ${day(moveIn)}`);

  // Saved like that, the page opens with the warning. It fits with longer text too.
  const problems: Problems = {};
  const href = (await section(page, "Manage").getByRole("link", { name: /^Change last day/ }).getAttribute("href"))!;
  await page.goto(href);
  await expect(warning).toBeVisible();
  await checkFit(page, href, problems);
  expect(problems).toEqual({});
  await page.goto(roomPath);

  // Room for a second person: the code still works, so there's nothing to say.
  await db.update(roomType).set({ maxOccupants: 2 }).where(and(eq(roomType.orgId, orgId), eq(roomType.name, "Standard")));
  await section(page, "Manage").getByRole("link", { name: /^Change last day/ }).click();
  await title(page, "Change last day");
  await page.getByLabel("Last day").fill(addDays(moveIn, 5));
  await expect(warning).toHaveCount(0);
});
