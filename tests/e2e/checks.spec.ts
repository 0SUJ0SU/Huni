import { readFileSync } from "node:fs";
import { expect, type Page, test } from "@playwright/test";
import { eq } from "drizzle-orm";
import { formatDay, formatDayWithYear } from "../../src/i18n/format";
import { addDays, todayIn } from "../../src/lib/dates";
import { getAdminDb } from "../../src/server/db/admin-client";
import { member } from "../../src/server/db/schema/auth";
import { caretakerAssignment, conditionCheck, conditionItem, DEFAULT_CHECK_AREAS, memberProfile } from "../../src/server/db/schema/huni";
import { deleteTestOrgs, insertMember, insertRoom, insertStay } from "../helpers/orgs";
import { confirmedUser, ownIp } from "./flows";
import { caretakerCode, joinOrg, type JoinOrg } from "./join-org";
import { confirmNotice, joinedTenant, sendNotice, setStay } from "./tenant-stay";

/** Check-ins and check-outs in the browser: photos, notes, keys, finishing, comparing, and who sees the photos after. */
test.use({ viewport: { width: 390, height: 844 }, reducedMotion: "reduce" });
test.beforeEach(({ page }) => ownIp(page));
test.afterAll(deleteTestOrgs);

const SLOW = { timeout: 20_000 };
const today = () => todayIn("Asia/Jakarta");
const main = (page: Page) => page.getByRole("main");
const title = (page: Page, name: string) => expect(page.getByRole("heading", { level: 1, name, exact: true })).toBeVisible(SLOW);
const section = (page: Page, name: string) => page.locator("section", { has: page.getByRole("heading", { level: 2, name, exact: true }) });
const fits = async (page: Page) => expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
const area = (page: Page, name: string) => section(page, "Room check").getByRole("button", { name: new RegExp(`^${name}`) });

/** Width over height of the photos in seed-photos. */
const SEED_SHAPE = 1200 / 900;
const GPS = "GPS -6.2088 106.8456";
/** One EXIF entry: the phone was held sideways (orientation 6). */
const SIDEWAYS = Buffer.from([0x49, 0x49, 0x2a, 0, 8, 0, 0, 0, 1, 0, 0x12, 1, 3, 0, 1, 0, 0, 0, 6, 0, 0, 0, 0, 0, 0, 0]);
/** A real photo, as a phone saves one: turned by its EXIF, with where it was taken. `damaged` leaves the EXIF unreadable. */
function phonePhoto(name: (typeof DEFAULT_CHECK_AREAS)[number], damaged = false) {
  const photo = readFileSync(`src/server/demo/seed-photos/${name}.jpg`);
  const exif = Buffer.concat([Buffer.from("Exif\0\0"), damaged ? Buffer.alloc(0) : SIDEWAYS, Buffer.from(GPS)]);
  const head = Buffer.from([0xff, 0xe1, 0, exif.length + 2]);
  return { name: "IMG_0001.jpg", mimeType: "image/jpeg", buffer: Buffer.concat([photo.subarray(0, 2), head, exif, photo.subarray(2)]) };
}
type Picked = { name: string; mimeType: string; buffer: Buffer };

async function pick(page: Page, button: string | RegExp, file: Picked) {
  const chooser = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: button }).click();
  await (await chooser).setFiles(file);
}

/** Someone signed up and joined to Kos Melati 12 with a caretaker code, on their Today. `owner` makes them its owner instead. */
async function joined(page: Page, label: string, options: { owner?: boolean; before?: (org: JoinOrg) => Promise<void> } = {}) {
  const db = getAdminDb();
  const org = await joinOrg(label);
  await options.before?.(org);
  const code = await caretakerCode(org);
  await confirmedUser(page, label);
  await page.goto(`/join/${code}`);
  await page.getByLabel("Phone").fill("0812 7788 9900");
  await page.getByRole("button", { name: "Join as caretaker" }).click();
  await expect(page).toHaveURL(/\/caretaker$/, SLOW);
  const rows = await db.select({ memberId: caretakerAssignment.memberId }).from(caretakerAssignment).where(eq(caretakerAssignment.kosId, org.kosId));
  const memberId = rows.find((r) => r.memberId !== org.caretakerMemberId)!.memberId;
  if (options.owner) {
    await db.delete(caretakerAssignment).where(eq(caretakerAssignment.memberId, memberId));
    // An org has one owner, so Ibu Sari steps down first.
    await db.update(member).set({ role: "caretaker" }).where(eq(member.id, org.ownerMemberId));
    await db.update(member).set({ role: "owner" }).where(eq(member.id, memberId));
  }
  return { org, memberId };
}

/** A tenant in a room of their own. Returns the room and stay. */
async function living(org: JoinOrg, name: string, roomName: string, dates: { startsOn: string; endsOn?: string }) {
  const db = getAdminDb();
  const { memberId } = await insertMember(org.orgId, "tenant", "living");
  await db.update(memberProfile).set({ displayName: name }).where(eq(memberProfile.memberId, memberId));
  const { roomId } = await insertRoom(db, { orgId: org.orgId, kosId: org.kosId, name: roomName });
  const stay = await insertStay(db, { orgId: org.orgId, roomId, memberIds: [memberId], ...dates });
  return { roomId, occupancyId: stay.occupancyIds[0]!, tenancyId: stay.tenancyId };
}

test("a caretaker does a check-in: photos, one that fails, a file that isn't one, a note, an area, keys, finish, then the photos", async ({ page }) => {
  test.slow();
  let room!: Awaited<ReturnType<typeof living>>;
  await joined(page, "check-in", { before: async (org) => void (room = await living(org, "Fajar Nugroho", "3D", { startsOn: today() })) });
  const checksOf = () => getAdminDb().select().from(conditionCheck).where(eq(conditionCheck.occupancyId, room.occupancyId));

  await section(page, "To do").getByRole("link", { name: /^Check in Fajar, 3D/ }).click();
  await title(page, "Check-in, 3D");
  await expect(main(page)).toContainText("Fajar NugrohoMoving in today");
  await expect(main(page)).toContainText("Fajar can see these photos. They're compared at the move-out check.");
  await expect(area(page, "AC and lights")).toContainText("Not checked yet");
  await expect(area(page, "Bed and mattress")).toBeVisible();
  await fits(page);
  // Looking doesn't start one.
  expect(await checksOf()).toHaveLength(0);

  // Every upload that leaves the browser, to look for the location in.
  const sent: Promise<Buffer>[] = [];
  let uploads = 0;
  let fail = false;
  await page.route("**/api/checks/items/*/photo", async (route) => {
    if (route.request().method() !== "POST") return route.fallback();
    uploads += 1;
    if (fail) return route.abort("connectionfailed");
    const body = route.request().postDataBuffer();
    if (body) sent.push(Promise.resolve(body));
    return route.fallback();
  });

  // Not photos: a PDF, and a file that only says it's a JPEG.
  await pick(page, "Add photo, Bathroom", { name: "bill.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.7") });
  await expect(area(page, "Bathroom")).toContainText("That file isn't a photo we can open. Try another one.");
  await pick(page, "Add photo, Wardrobe", { name: "x.jpg", mimeType: "image/jpeg", buffer: Buffer.from("not a photo") });
  await expect(area(page, "Wardrobe")).toContainText("That file isn't a photo we can open. Try another one.");
  expect(uploads).toBe(0);

  await pick(page, "Add photo, Bed and mattress", phonePhoto("bed"));
  await expect(area(page, "Bed and mattress")).toContainText("Good", SLOW);

  // The connection drops: this row says so and keeps the photo, and the one before stays.
  fail = true;
  await pick(page, "Add photo, Bathroom", phonePhoto("bathroom"));
  await expect(area(page, "Bathroom")).toContainText("Didn't upload", SLOW);
  await expect(area(page, "Bed and mattress")).toContainText("Good");
  fail = false;
  await page.getByRole("button", { name: "Try again, Bathroom" }).click();
  await expect(area(page, "Bathroom")).toContainText("Good", SLOW);

  await area(page, "Bathroom").click();
  const sheet = page.getByRole("dialog", { name: "Bathroom" });
  await expect(sheet.getByRole("img", { name: "Photo of Bathroom" })).toBeVisible();
  await sheet.getByLabel("Note").fill("Small crack in the mirror");
  await sheet.getByRole("switch", { name: "Something's wrong" }).click();
  await sheet.getByRole("button", { name: "Save" }).click();
  await expect(sheet).toHaveCount(0, SLOW);
  await expect(area(page, "Bathroom")).toContainText("Small crack in the mirror");
  await expect(area(page, "Bathroom").getByRole("img", { name: "Something's wrong" })).toBeVisible();

  await page.getByRole("button", { name: "Add an area" }).click();
  await page.getByRole("dialog").getByLabel("Name").fill("Balcony");
  await page.getByRole("dialog").getByRole("button", { name: "Add an area" }).click();
  await expect(area(page, "Balcony")).toContainText("Not checked yet", SLOW);

  // Finish asks for the keys first.
  await page.getByRole("button", { name: "Finish check-in" }).click();
  const keys = page.getByRole("dialog", { name: "Keys handed over" });
  await keys.getByRole("button", { name: "One key more" }).click();
  await keys.getByRole("button", { name: "Save" }).click();
  await expect(keys).toHaveCount(0, SLOW);

  // Closing the page loses nothing.
  await page.goto("/caretaker");
  await section(page, "To do").getByRole("link", { name: /^Check in Fajar, 3D/ }).click();
  await expect(area(page, "Bed and mattress")).toContainText("Good", SLOW);
  await expect(area(page, "Bathroom")).toContainText("Small crack in the mirror");
  await expect(page.getByRole("button", { name: /^Keys handed over/ })).toHaveText(/2$/);
  await fits(page);

  await page.getByRole("button", { name: "Finish check-in" }).click();
  const anyway = page.getByRole("dialog", { name: "Finish without everything?" });
  await expect(anyway).toContainText("Not checked yet: Wardrobe, AC and lights and Balcony.");
  await anyway.getByRole("button", { name: "Finish check-in" }).click();
  await expect(page).toHaveURL(/\/caretaker$/, SLOW);
  await expect(section(page, "To do")).toHaveCount(0, SLOW);
  const saved = await checksOf();
  expect(saved).toHaveLength(1);
  expect(saved[0]).toMatchObject({ keysCount: 2, doneAt: expect.any(Date) });

  // The old address opens the finished check.
  await page.goto(`/caretaker/stays/${room.occupancyId}/check-in`);
  await expect(page).toHaveURL(/\/caretaker\/checks\//, SLOW);
  await page.goto(`/caretaker/rooms/${room.roomId}`);
  await expect(section(page, "Room check due")).toHaveCount(0);
  await section(page, "History").getByRole("link", { name: /^Condition photos/ }).click();
  await title(page, "Check-in, 3D");
  await expect(main(page)).toContainText("Finished by Sari Wulandari");
  await expect(page.getByRole("button", { name: "Finish check-in" })).toHaveCount(0);
  await fits(page);
  await area(page, "Bed and mattress").click();
  const viewer = page.getByRole("dialog", { name: "Bed and mattress" });
  await expect(viewer).toContainText("1 of 2");
  await expect.poll(() => viewer.getByRole("img").first().evaluate((img: HTMLImageElement) => img.naturalWidth), SLOW).toBeGreaterThan(100);
  // Turned upright, though the EXIF that said so is gone.
  const shape = await viewer.getByRole("img").first().evaluate((img: HTMLImageElement) => img.naturalWidth / img.naturalHeight);
  expect(shape).toBeCloseTo(1 / SEED_SHAPE, 1);
  await viewer.getByRole("button", { name: "Next area" }).click();
  await expect(page.getByRole("dialog", { name: "Bathroom" })).toContainText("Small crack in the mirror");
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);

  const bodies = await Promise.all(sent);
  for (const body of bodies) expect(body.includes(GPS)).toBe(false);
  const [bed] = await getAdminDb().select().from(conditionItem).where(eq(conditionItem.checkId, saved[0]!.id)).orderBy(conditionItem.photoPath).limit(1);
  const stored = await (await page.request.get(`/api/checks/items/${bed!.id}/photo`)).body();
  expect(stored.length).toBeGreaterThan(1000);
  expect(stored.length).toBeLessThan(400 * 1024);
  expect(stored.includes("GPS")).toBe(false);
});

test("an owner checks out from the room and compares with move-in, and someone finishing first gives one check", async ({ page }) => {
  test.slow();
  const db = getAdminDb();
  let room!: Awaited<ReturnType<typeof living>>;
  const { org } = await joined(page, "check-out", {
    owner: true,
    before: async (o) => void (room = await living(o, "Budi Santoso", "2D", { startsOn: "2026-01-01", endsOn: today() })),
  });

  // A check-in with two photos, taken through the app and finished in January.
  const [before] = await db
    .insert(conditionCheck)
    .values({ orgId: org.orgId, roomId: room.roomId, tenancyId: room.tenancyId, occupancyId: room.occupancyId, kind: "move_in", doneBy: org.caretakerMemberId, keysCount: 2 })
    .returning({ id: conditionCheck.id });
  const items = await db.insert(conditionItem).values(DEFAULT_CHECK_AREAS.map((a) => ({ orgId: org.orgId, checkId: before!.id, area: a }))).returning();
  for (const name of ["bed", "wardrobe"] as const) {
    const posted = await page.request.post(`/api/checks/items/${items.find((i) => i.area === name)!.id}/photo`, { multipart: { photo: phonePhoto(name) } });
    expect(posted.status()).toBe(200);
  }
  await db.update(conditionCheck).set({ doneAt: new Date("2026-01-01T03:00:00Z") }).where(eq(conditionCheck.id, before!.id));

  await page.goto(`/owner/rooms/${room.roomId}`);
  await expect(section(page, "Room check due")).toContainText("Check-out for BudiLast day today");
  await expect(section(page, "History")).toContainText("Condition photosBudi's check-in, 1 Jan 2026");
  await fits(page);
  await page.getByRole("link", { name: "Check out Budi Santoso" }).click();
  await title(page, "Check-out, 2D");
  await expect(main(page)).toContainText(`Last day ${formatDay(today(), "en")}`);
  await expect(main(page)).not.toContainText(/deduction|deposit/i);

  await page.getByRole("button", { name: /^Compare with move-in photos/ }).click();
  const viewer = page.getByRole("dialog", { name: "Bed and mattress" });
  await expect(viewer).toContainText("1 of 2");
  await expect(viewer).toContainText("Move-in, 1 Jan 2026");
  await page.keyboard.press("Escape");

  await pick(page, "Add photo, Bed and mattress", phonePhoto("bed"));
  await expect(area(page, "Bed and mattress")).toContainText("Same as move-in", SLOW);
  await page.getByRole("switch", { name: "All keys returned" }).click();
  await expect(page.getByRole("button", { name: /^Keys returned/ })).toContainText("2 of 2");
  await fits(page);

  // Pak Joko finishes it on another phone first.
  await expect.poll(async () => (await db.select().from(conditionCheck).where(eq(conditionCheck.occupancyId, room.occupancyId))).find((c) => c.kind === "move_out")?.keysCount, SLOW).toBe(2);
  await db.update(memberProfile).set({ displayName: "Pak Joko" }).where(eq(memberProfile.memberId, org.caretakerMemberId));
  const outs = (await db.select().from(conditionCheck).where(eq(conditionCheck.occupancyId, room.occupancyId))).filter((c) => c.kind === "move_out");
  expect(outs).toHaveLength(1);
  await db.update(conditionCheck).set({ doneAt: new Date(), doneBy: org.caretakerMemberId, keysCount: 1 }).where(eq(conditionCheck.id, outs[0]!.id));
  await page.getByRole("button", { name: "Finish check-out" }).click();
  await page.getByRole("dialog", { name: "Finish without everything?" }).getByRole("button", { name: "Finish check-out" }).click();
  await expect(page).toHaveURL(/\/owner\/checks\//, SLOW);
  await expect(main(page)).toContainText("Finished by Pak Joko");
  await expect(main(page)).toContainText("Keys returned1 of 2");

  await area(page, "Bed and mattress").click();
  const both = page.getByRole("dialog", { name: "Bed and mattress" });
  await expect(both.getByRole("img", { name: /^Bed and mattress/ })).toHaveCount(2);
  await expect(both).toContainText(`Check-out, ${formatDayWithYear(today(), "en")}`);
});

test("an owner checks out someone who had no check-in, opened from To do", async ({ page }) => {
  test.slow();
  let room!: Awaited<ReturnType<typeof living>>;
  await joined(page, "check-out-none", {
    owner: true,
    before: async (o) => void (room = await living(o, "Sinta Anggraini", "5B", { startsOn: "2026-01-01", endsOn: addDays(today(), -1) })),
  });
  await page.goto("/owner/inbox");
  await main(page).getByRole("link", { name: /^Check-out for 5B not done/ }).click();
  await title(page, "Check-out, 5B");
  await expect(main(page)).toContainText("No move-in photosThere was no check-in");
  await pick(page, "Add photo, Wardrobe", phonePhoto("wardrobe", true));
  await expect(area(page, "Wardrobe")).toContainText("Good", SLOW);
  await page.getByRole("button", { name: /^Keys returned/ }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0, SLOW);
  // No connection: it says so where they are, and pressing again works once it's back.
  await page.getByRole("button", { name: "Finish check-out" }).click();
  await page.route("**/check-out", (route) => (route.request().method() === "POST" ? route.abort("connectionfailed") : route.fallback()));
  await page.getByRole("dialog").getByRole("button", { name: "Finish check-out" }).click();
  await expect(page.getByRole("dialog").getByRole("alert")).toHaveText("Couldn't save. Check your connection and try again.", SLOW);
  await page.unroute("**/check-out");
  await page.getByRole("dialog").getByRole("button", { name: "Finish check-out" }).click();
  await expect(page).toHaveURL(new RegExp(`/owner/rooms/${room.roomId}$`), SLOW);
  await expect(section(page, "History")).toContainText("Sinta's check-out", SLOW);
  await expect(section(page, "Room check due")).toHaveCount(0);
});

test("a tenant sees their finished checks from their room, and the moving-out bar is full once the check-out is done", async ({ page }) => {
  test.slow();
  const db = getAdminDb();
  const setup = await joinedTenant(page, "check-tenant", today());
  const { org, tenancyId, occupancyId } = setup;
  const base = { orgId: org.orgId, roomId: org.freeRoomId, tenancyId, occupancyId, doneBy: org.caretakerMemberId };
  await setStay(setup, { startsOn: "2026-01-01", endsOn: null });
  await sendNotice(setup, today());
  await confirmNotice(setup, { startsOn: "2026-01-01", endsOn: today() });
  const [checkIn] = await db.insert(conditionCheck).values({ ...base, kind: "move_in", keysCount: 1, doneAt: new Date("2026-01-01T03:00:00Z") }).returning({ id: conditionCheck.id });
  await db.insert(conditionItem).values(DEFAULT_CHECK_AREAS.map((a) => ({ orgId: org.orgId, checkId: checkIn!.id, area: a, note: a === "bed" ? "Small stain" : null })));

  await page.goto("/tenant");
  await expect(page.getByRole("img", { name: "1 of 2 steps done" })).toBeVisible();
  await db.insert(conditionCheck).values({ ...base, kind: "move_out", keysCount: 1, keysTotal: 1, doneAt: new Date() });
  await page.goto("/tenant");
  await expect(page.getByRole("img", { name: "2 of 2 steps done" })).toBeVisible();
  await fits(page);

  await page.goto(`/tenant/rooms/${org.freeRoomId}`);
  await expect(section(page, "History").getByRole("link")).toHaveCount(2);
  await section(page, "History").getByRole("link", { name: /Check-in, 1 Jan 2026/ }).click();
  await title(page, "Check-in, 7B");
  await expect(main(page)).toContainText("Finished by Pak Joko");
  await expect(main(page)).toContainText("Small stain");
  await expect(main(page).getByRole("button")).toHaveCount(0);
  // Doing one isn't theirs.
  await page.goto(`/caretaker/stays/${occupancyId}/check-in`);
  await expect(page).toHaveURL(/\/tenant$/, SLOW);
});
