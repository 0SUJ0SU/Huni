import { expect, type Page, test } from "@playwright/test";
import { formatDay, formatDayMonth } from "../../src/i18n/format";
import { addDays, todayIn } from "../../src/lib/dates";
import { deleteTestOrgs } from "../helpers/orgs";
import { ownIp } from "./flows";
import { confirmNotice, joinedTenant, sendNotice, setStay } from "./tenant-stay";

/** Tenant Home before move-in, on the first day, moving out and moved out. */
test.use({ viewport: { width: 390, height: 844 }, reducedMotion: "reduce" });
test.beforeEach(({ page }) => ownIp(page));
test.afterAll(deleteTestOrgs);

const today = () => todayIn("Asia/Jakarta");
const day = (date: string) => formatDay(date, "en");
const tabs = (page: Page) => page.getByRole("navigation", { name: "Main" });
const section = (page: Page, title: string) => page.locator("section", { has: page.getByRole("heading", { level: 2, name: title, exact: true }) });

test("before move-in: the day, room, rent and check-in, and an emergency contact to add", async ({ page }) => {
  test.slow();
  const moveIn = addDays(today(), 9);
  await joinedTenant(page, "home-before", moveIn);
  await expect(page.getByRole("heading", { level: 1, name: "Hi, Sari" })).toBeVisible();
  const main = page.getByRole("main");
  await expect(main).toContainText(`Moving in${day(moveIn)}Room 7B, Kos Melati 12`);
  await expect(main).toContainText("RentRp1.750.000");
  await expect(main).toContainText("Check-in with Pak JokoOn the day, about 15 minutes");
  await expect(section(page, "Your room")).toHaveCount(0);

  await page.getByRole("button", { name: /Add an emergency contact/ }).click();
  const sheet = page.getByRole("dialog", { name: "Emergency contact" });
  await sheet.getByRole("button", { name: "Save" }).click();
  await expect(sheet.getByLabel("Name")).toHaveAccessibleDescription("Enter their name.");
  await sheet.getByLabel("Name").fill("Ibu Wati");
  await sheet.getByLabel("Relation").fill("Mother");
  await sheet.getByLabel("Phone").fill("123");
  await sheet.getByRole("button", { name: "Save" }).click();
  await expect(sheet.getByLabel("Phone")).toHaveAccessibleDescription(/Enter a phone number like 0812 3456 7890\./);
  await expect(sheet.getByLabel("Name")).toHaveValue("Ibu Wati");
  await sheet.getByLabel("Phone").fill("0812 2556 3019");
  await sheet.getByRole("button", { name: "Save" }).click();
  await expect(sheet).toBeHidden();
  const row = section(page, "Get set up").getByRole("button", { name: /Done.*Emergency contact.*Ibu Wati/ });
  await row.click();
  await expect(sheet.getByLabel("Phone")).toHaveValue("0812 2556 3019");
});

test("first day: Get set up and your room, with a button only where there's something to open", async ({ page }) => {
  test.slow();
  await joinedTenant(page, "home-first", today());
  const list = section(page, "Get set up");
  for (const row of ["Turn on notifications", "Add Huni to your home screen", "Read the house rules"]) await expect(list.getByText(row)).toBeVisible();
  await expect(list.getByRole("button")).toHaveCount(1);
  await expect(list.getByRole("link")).toHaveCount(0);
  await expect(section(page, "Your room")).toContainText("Room 7BKos Melati 12");
  await expect(tabs(page).getByRole("link")).toHaveCount(4);
});

test("moving out: waiting for the owner, then confirmed, and moved out with only Home and Sign out left", async ({ page }) => {
  test.slow();
  const setup = await joinedTenant(page, "home-out", today());
  const startsOn = addDays(today(), -60);
  const lastDay = addDays(today(), 15);
  await setStay(setup, { startsOn, endsOn: null });
  await sendNotice(setup, lastDay);
  await page.reload();
  const main = page.getByRole("main");
  await expect(main).toContainText(`Your last day${day(lastDay)}In 15 days`);
  const steps = section(page, "Before you go");
  await expect(steps).toContainText(`Waiting for Ibu Sari to confirmNotice sent ${formatDayMonth(today(), "en")}`);
  await expect(page.getByRole("img", { name: "0 of 2 steps done" })).toBeVisible();
  await expect(section(page, "Get set up")).toHaveCount(0);

  await confirmNotice(setup, { startsOn, endsOn: lastDay });
  await page.reload();
  await expect(steps).toContainText(`Notice confirmedBy Ibu Sari on ${formatDayMonth(today(), "en")}`);
  await expect(steps).toContainText(`Room checkWith Pak Joko${day(lastDay)}`);
  await expect(page.getByRole("img", { name: "1 of 2 steps done" })).toBeVisible();

  const left = addDays(today(), -1);
  await setStay(setup, { startsOn, endsOn: left });
  await page.reload();
  await expect(main).toContainText("Former tenant, Kos Melati 12");
  await expect(main).toContainText(`You moved out on ${formatDayMonth(left, "en")}Your receipts stay here until ${formatDayMonth(addDays(left, 90), "en")}. After that you lose access.`);
  await expect(tabs(page)).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Account" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: /^Switch place/ })).toHaveCount(0);
  for (const path of ["/tenant/bills", "/tenant/board", "/tenant/kos"]) {
    await page.goto(path);
    await expect(page, path).toHaveURL(/\/tenant$/);
  }

  // The 90th day still opens. The day after doesn't.
  await setStay(setup, { startsOn: addDays(today(), -200), endsOn: addDays(today(), -90) });
  await page.reload();
  await expect(main).toContainText("Former tenant");
  await setStay(setup, { startsOn: addDays(today(), -200), endsOn: addDays(today(), -91) });
  await page.goto("/tenant");
  await expect(page).toHaveURL(/\/start$/);
});

test("Sign out on the moved-out Home", async ({ page }) => {
  test.slow();
  const setup = await joinedTenant(page, "home-signout", today());
  await setStay(setup, { startsOn: addDays(today(), -60), endsOn: addDays(today(), -1) });
  await page.reload();
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page).toHaveURL(/\/sign-in$/);
});
