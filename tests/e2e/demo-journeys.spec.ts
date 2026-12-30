import { expect, type Page, test } from "@playwright/test";
import { formatDay } from "../../src/i18n/format";
import { addDays, todayIn } from "../../src/lib/dates";
import { demoAs } from "./fit";
import { ownIp } from "./flows";

/**
 * Moves and notices from both sides, in one demo: Rani asks or sends, "See this
 * demo as" switches to Ibu Sari, who answers, and Rani reads it in Updates.
 */
test.use({ viewport: { width: 390, height: 844 }, reducedMotion: "reduce" });
test.beforeEach(({ page }) => ownIp(page));

const SLOW = { timeout: 20_000 };
const today = () => todayIn("Asia/Jakarta");
const day = (date: string) => formatDay(date, "en");
const main = (page: Page) => page.getByRole("main");
const title = (page: Page, name: string) => expect(page.getByRole("heading", { level: 1, name, exact: true })).toBeVisible(SLOW);
const section = (page: Page, name: string) => page.locator("section", { has: page.getByRole("heading", { level: 2, name, exact: true }) });

async function seeAs(page: Page, role: "owner" | "tenant"): Promise<void> {
  await page.goto(role === "owner" ? "/tenant/account" : "/owner/account");
  await section(page, "See this demo as").getByRole("button", { name: role === "owner" ? "Owner" : "Tenant", exact: true }).click();
  await expect(page).toHaveURL(new RegExp(`/${role}$`), SLOW);
}

/** Opens a room on the tenant's Kos tab. */
async function openStandardRoom(page: Page, name: string): Promise<void> {
  await page.goto("/tenant/kos");
  await page.getByRole("link", { name: /^Standard room/ }).click();
  await page.getByRole("link", { name: new RegExp(`^Room ${name}`) }).click();
  await title(page, `Room ${name}`);
}

test("a request on a taken room waits and hears when it's free, and one on a free room is approved", async ({ page }) => {
  test.slow();
  await demoAs(page, "tenant");
  await openStandardRoom(page, "2D");
  await page.getByRole("button", { name: "Join the waitlist" }).click();
  // Nadia and Sinta asked before.
  await expect(section(page, "Your request")).toContainText("Ibu Sari decides once 2D is free", SLOW);

  await seeAs(page, "owner");
  await section(page, "To do").getByRole("link", { name: /^Budi .* is moving out$/ }).click();
  await title(page, "Move-out notice");
  await expect(main(page)).toContainText("the 3 people waiting for 2D");
  await page.getByRole("button", { name: "Confirm last day" }).click();
  await title(page, "Room 2D");

  await seeAs(page, "tenant");
  await page.goto("/tenant/inbox?tab=updates");
  await section(page, "Today").getByRole("link", { name: `2D is free from ${day(addDays(today(), 22))}` }).click();
  await title(page, "Room 2D");
  await page.getByRole("button", { name: "Withdraw request" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Withdraw request" }).click();
  await expect(page.getByRole("button", { name: "Join the waitlist" })).toBeVisible(SLOW);

  await openStandardRoom(page, "2C");
  await page.getByRole("button", { name: "Ask to move to 2C" }).click();
  await expect(section(page, "Your request")).toContainText("Waiting for Ibu Sari to answer", SLOW);
  await seeAs(page, "owner");
  await section(page, "To do").getByRole("link", { name: /^Rani wants to move to 2C/ }).click();
  await title(page, "Move request");
  await page.getByRole("button", { name: "Approve" }).click();
  await title(page, "Room 2C");
  await expect(section(page, "Living here")).toContainText("Rani Pratiwi");

  await seeAs(page, "tenant");
  await expect(section(page, "Your room")).toContainText("Room 2C");
  await page.goto("/tenant/inbox?tab=updates");
  await expect(section(page, "Today")).toContainText(`Ibu Sari approved your move to 2C on ${day(today())}`);
});

test("a notice: withdrawn while it's only sent, not once confirmed, and the owner cancels the confirmed one", async ({ page }) => {
  test.slow();
  await demoAs(page, "tenant");
  const lastDay = addDays(today(), 30);
  const send = async () => {
    await page.goto("/tenant/move-out");
    await expect(page.getByLabel("Last day")).toHaveValue(lastDay);
    await page.getByRole("button", { name: "Send notice" }).click();
    await expect(page).toHaveURL(/\/tenant$/, SLOW);
    await expect(main(page)).toContainText(`Your last day${day(lastDay)}`);
  };
  const out = section(page, "Moving out");
  const giveNotice = page.getByRole("link", { name: "Give move-out notice" });
  await send();
  await page.goto("/tenant/account");
  await out.getByRole("button", { name: "Withdraw notice" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Withdraw notice" }).click();
  await expect(giveNotice).toBeVisible(SLOW);

  await send();
  await seeAs(page, "owner");
  await section(page, "To do").getByRole("link", { name: /^Rani .* is moving out$/ }).click();
  await title(page, "Move-out notice");
  await page.getByRole("button", { name: "Confirm last day" }).click();
  await title(page, "Room 7B");
  const room = page.url();

  await seeAs(page, "tenant");
  await page.goto("/tenant/account");
  await expect(out).toContainText("Confirmed by Ibu Sari");
  await expect(page.getByRole("button", { name: "Withdraw notice" })).toHaveCount(0);

  await seeAs(page, "owner");
  await page.goto(room);
  await out.getByRole("button", { name: /^Cancel Rani's notice/ }).click();
  await page.getByRole("dialog", { name: "Cancel Rani's notice?" }).getByRole("button", { name: "Cancel notice" }).click();
  await expect(out).toHaveCount(0, SLOW);

  await seeAs(page, "tenant");
  await expect(main(page)).not.toContainText("Your last day");
  await page.goto("/tenant/inbox?tab=updates");
  await expect(section(page, "Today")).toContainText("Ibu Sari cancelled your move-out notice");
  await page.goto("/tenant/account");
  await expect(giveNotice).toBeVisible();
});
