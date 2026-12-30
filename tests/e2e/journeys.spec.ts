import { type Browser, expect, type Page, test } from "@playwright/test";
import { eq, sql } from "drizzle-orm";
import { todayIn } from "../../src/lib/dates";
import { getAdminDb } from "../../src/server/db/admin-client";
import { member, user } from "../../src/server/db/schema/auth";
import { inviteCode, kos, memberProfile, room } from "../../src/server/db/schema/huni";
import { alsoDeleteOrg, deleteTestOrgs, insertMember, insertRoom, insertStay, testInviteCode } from "../helpers/orgs";
import { mailLink, ownerWithKos, ownIp, signUp, uniqueEmail } from "./flows";

/** Whole stories through the screens, with each person in their own browser: joining as a tenant and as a caretaker, and the owner's side of it. */
const PHONE = { viewport: { width: 390, height: 844 }, reducedMotion: "reduce" } as const;
test.use(PHONE);
test.beforeEach(({ page }) => ownIp(page));
test.afterAll(deleteTestOrgs);

const SLOW = { timeout: 20_000 };
const title = (page: Page, name: string) => expect(page.getByRole("heading", { level: 1, name, exact: true })).toBeVisible(SLOW);
const section = (page: Page, name: string) => page.locator("section", { has: page.getByRole("heading", { level: 2, name, exact: true }) });

async function someoneElse(browser: Browser, baseURL: string | undefined): Promise<Page> {
  const page = await (await browser.newContext({ baseURL, ...PHONE })).newPage();
  await ownIp(page);
  return page;
}

/** What the owner's screens made for this email. */
async function orgOf(email: string) {
  const db = getAdminDb();
  const [row] = await db
    .select({ orgId: member.organizationId, memberId: member.id, kosId: kos.id })
    .from(member)
    .innerJoin(user, eq(user.id, member.userId))
    .innerJoin(kos, eq(kos.orgId, member.organizationId))
    .where(eq(sql`lower(${user.email})`, email.toLowerCase()));
  alsoDeleteOrg(row!.orgId);
  return row!;
}

/** Opens the invite link signed out, creates an account from it, and confirms the email. Ends on Join with the code filled in. */
async function signUpFromLink(page: Page, code: string, name: string): Promise<void> {
  await page.goto(`/join/${code}`);
  await page.getByRole("button", { name: "Create an account" }).click();
  await expect(page).toHaveURL(/\/sign-up$/, SLOW);
  const email = uniqueEmail("journey");
  const since = new Date();
  await signUp(page, email, name);
  await page.goto(await mailLink(email, since, /Confirm your email/));
  await expect(page).toHaveURL(new RegExp(`/join/${code}$`), SLOW);
}

/** Makes the code on the invite screen that's open, and returns it. */
async function makeCode(page: Page): Promise<string> {
  await page.getByRole("button", { name: "Make invite code" }).click();
  await expect(page).toHaveURL(/\/owner\/invites\//, SLOW);
  return (await page.getByRole("img", { name: /^QR code for / }).getAttribute("aria-label"))!.replace("QR code for ", "");
}

test("an owner sets up rooms for two and invites two people, who sign up and land in 7B, and a third code is refused", async ({ page, browser, baseURL }) => {
  test.slow();
  const org = await orgOf(await ownerWithKos(page, "journey-owner"));
  await page.goto("/owner/room-types");
  await page.getByRole("link", { name: "New room type" }).click();
  await title(page, "New room type");
  await page.getByLabel("Name", { exact: true }).fill("Deluxe");
  await page.getByText("2 people", { exact: true }).click();
  await page.getByLabel("Monthly price").fill("1750000");
  await page.getByRole("button", { name: "Add room type" }).click();
  await title(page, "Room types");
  await page.goto("/owner/rooms");
  await page.getByRole("link", { name: "Add rooms" }).click();
  await title(page, "Add rooms");
  await page.getByLabel("First room").fill("7A");
  await page.getByLabel("Last room").fill("7B");
  await page.getByLabel("Rent").fill("1650000");
  await page.getByRole("button", { name: "Add 2 rooms" }).click();
  await expect(page).toHaveURL(/\/owner\/rooms$/, SLOW);
  await page.getByRole("link", { name: /^7B\b/ }).click();
  await title(page, "Room 7B");
  const roomUrl = page.url();

  const occupants = ["Rani Pratiwi", "Ayu Kartika"];
  for (const [i, name] of occupants.entries()) {
    await page.goto(roomUrl);
    await page.getByRole("link", { name: "Invite a tenant" }).click();
    await title(page, "Invite to 7B");
    const code = await makeCode(page);

    const theirs = await someoneElse(browser, baseURL);
    await signUpFromLink(theirs, code, name);
    await expect(theirs.getByRole("main")).toContainText(/Room 7B\s*Deluxe, from \d+ \w+\s*Rp1\.650\.000/);
    await theirs.getByLabel("Phone").fill(`0812 3456 789${i}`);
    await theirs.getByRole("button", { name: "Join Kos Melati 12" }).click();
    await expect(theirs).toHaveURL(/\/tenant$/, SLOW);
    await title(theirs, `Hi, ${name.split(" ")[0]}`);
    await expect(section(theirs, "Your room")).toContainText("Room 7BKos Melati 12");
    if (i === 1) {
      await theirs.goto("/tenant/account");
      await expect(section(theirs, "Sharing room 7B")).toContainText("Rani Pratiwi");
    }
    await theirs.context().close();
  }

  // The room is full: no more invites from the screens, and a code that's still around is refused.
  await page.goto(roomUrl);
  await expect(section(page, "Living here").getByRole("link")).toContainText([...occupants].sort());
  await expect(page.getByRole("link", { name: "Invite a tenant" })).toHaveCount(0);
  await page.goto(`${roomUrl}/invite`);
  await page.getByRole("button", { name: "Make invite code" }).click();
  await expect(page.getByText("Room 7B is full.")).toBeVisible(SLOW);

  const db = getAdminDb();
  const [seven] = await db.select({ id: room.id }).from(room).where(sql`${room.orgId} = ${org.orgId} and ${room.name} = '7B'`);
  const code = testInviteCode();
  await db.insert(inviteCode).values({ orgId: org.orgId, kind: "tenant", code, kosId: org.kosId, roomId: seven!.id, moveInOn: todayIn("Asia/Jakarta"), createdBy: org.memberId });
  const third = await someoneElse(browser, baseURL);
  await signUpFromLink(third, code, "Nadia Safitri");
  await expect(third.getByLabel("Invite code")).toHaveAccessibleDescription("Room 7B is full. Ask Sari Wulandari about another room.", SLOW);
  await expect(third.getByRole("button", { name: "Join Kos Melati 12" })).toHaveCount(0);
  await third.goto("/tenant");
  await expect(third).toHaveURL(/\/start$/);
  await third.context().close();
});

test("a caretaker joins by code, checks someone in with a photo, is given a second kos, and is removed", async ({ page, browser, baseURL }) => {
  test.slow();
  const db = getAdminDb();
  const { orgId, kosId } = await orgOf(await ownerWithKos(page, "journey-care"));
  const { roomId } = await insertRoom(db, { orgId, kosId, name: "3D" });
  const { memberId } = await insertMember(orgId, "tenant", "arriving");
  await db.update(memberProfile).set({ displayName: "Fajar Hidayat" }).where(eq(memberProfile.memberId, memberId));
  await insertStay(db, { orgId, roomId, memberIds: [memberId], startsOn: todayIn("Asia/Jakarta") });
  await page.goto("/owner/kos/new");
  await page.getByLabel("Name", { exact: true }).fill("Kos Kenanga 5");
  await page.getByLabel("Address").fill("Jl. Kenanga No. 5, Tebet");
  await page.getByRole("button", { name: "Add kos" }).click();
  await title(page, "Your kos");

  await page.goto("/owner/caretakers/invite");
  await page.getByRole("group", { name: "Kos" }).getByText("Kos Melati 12", { exact: true }).click();
  const code = await makeCode(page);
  const care = await someoneElse(browser, baseURL);
  await signUpFromLink(care, code, "Joko Susilo");
  await care.getByLabel("Phone").fill("0812 7788 9900");
  await care.getByRole("button", { name: "Join as caretaker" }).click();
  await expect(care).toHaveURL(/\/caretaker$/, SLOW);
  const switcher = care.getByRole("group", { name: "Kos" });
  await expect(section(care, "To do").getByRole("link")).toHaveText(["Check in Fajar, 3DMoving in today"]);
  await expect(switcher).toHaveCount(0);
  await expect(care.getByRole("main")).not.toContainText("Kenanga");

  await section(care, "To do").getByRole("link").click();
  await title(care, "Check-in, 3D");
  const chooser = care.waitForEvent("filechooser");
  await care.getByRole("button", { name: "Add photo, Bed and mattress" }).click();
  await (await chooser).setFiles("src/server/demo/seed-photos/bed.jpg");
  await expect(section(care, "Room check").getByRole("button", { name: /^Bed and mattress/ })).toContainText("Good", SLOW);
  await care.getByRole("button", { name: "Finish check-in" }).click();
  const keys = care.getByRole("dialog", { name: "Keys handed over" });
  await keys.getByRole("button", { name: "One key more" }).click();
  await keys.getByRole("button", { name: "Save" }).click();
  await expect(keys).toHaveCount(0, SLOW);
  await care.getByRole("button", { name: "Finish check-in" }).click();
  await care.getByRole("dialog", { name: "Finish without everything?" }).getByRole("button", { name: "Finish check-in" }).click();
  await expect(care).toHaveURL(/\/caretaker$/, SLOW);
  await expect(section(care, "To do")).toHaveCount(0, SLOW);

  // The owner sees the photos, gives them the other kos, then removes them.
  await page.goto(`/owner/rooms/${roomId}`);
  await section(page, "History").getByRole("link", { name: /^Condition photos/ }).click();
  await title(page, "Check-in, 3D");
  await expect(page.getByRole("main")).toContainText("Finished by Joko Susilo");
  await page.goto("/owner/caretakers");
  await page.getByRole("link", { name: /^Joko Susilo/ }).click();
  await title(page, "Joko Susilo");
  const kenanga = section(page, "Looks after").getByRole("switch", { name: "Kos Kenanga 5" });
  await kenanga.click();
  await expect(kenanga).toHaveAttribute("aria-checked", "true");
  // The switch turns before it's saved.
  await page.waitForLoadState("networkidle");
  await care.reload();
  await expect(switcher.getByRole("button")).toHaveText(["Kos Melati 12", "Kos Kenanga 5"]);

  await page.getByRole("button", { name: "Remove Joko Susilo" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Remove caretaker" }).click();
  await title(page, "Caretakers");
  for (const path of ["/caretaker", `/caretaker/rooms/${roomId}`, "/caretaker/contacts"]) {
    await care.goto(path);
    await expect(care, path).toHaveURL(/\/start$/);
  }
  await care.context().close();
});
