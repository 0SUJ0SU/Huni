import { expect, type Page, test } from "@playwright/test";
import { addDays, todayIn } from "../../src/lib/dates";
import { deleteTestOrgs } from "../helpers/orgs";
import { demoOrgOf, setDemoFirstDay } from "./demo-db";
import { demoAs, PHONE, type Problems, readyToFit, roomHref, visit, visitSheet } from "./fit";
import { ownerWithKos } from "./flows";
import { joinOrg, tenantCode } from "./join-org";

/** The owner's sheets and Account's, at 390px. owner-fit.spec.ts opens the screens under them. See fit.ts for how it's checked. */
test.use(PHONE);
test.beforeEach(({ page }) => readyToFit(page));
test.afterAll(deleteTestOrgs);

const SLOW = { timeout: 20_000 };
const title = (page: Page, name: string) => expect(page.getByRole("heading", { level: 1, name, exact: true })).toBeVisible(SLOW);
const linkTo = async (page: Page, name: RegExp) => (await page.getByRole("link", { name }).first().getAttribute("href"))!;

/** Presses the button in the sheet that's open, and waits for the page it leads to. */
async function confirm(page: Page, button: string, next: string): Promise<void> {
  await page.getByRole("dialog").getByRole("button", { name: button }).click();
  await title(page, next);
}

test("the owner's sheets fit 390px in both themes with longer text", async ({ page, context }) => {
  test.setTimeout(8 * 60_000);
  await demoAs(page, "owner");
  const today = todayIn("Asia/Jakarta");
  // Wulan moves in tomorrow, for Cancel move-in.
  await setDemoFirstDay(demoOrgOf((await context.cookies()).find((c) => c.name === "huni_demo")!.value), "Wulan Sari", addDays(today, 1));
  const problems: Problems = {};

  await page.goto("/owner/rooms");
  const kos = page.getByRole("group", { name: "Kos" }).getByRole("button", { name: "Kos Anggrek", exact: true });
  await kos.click();
  await expect(kos).toHaveAttribute("aria-pressed", "true");
  const [r1B, r2D, r7B, r9B] = [await roomHref(page, "1B"), await roomHref(page, "2D"), await roomHref(page, "7B"), await roomHref(page, "9B")];
  await visitSheet(page, r1B, /^Cancel Wulan's move-in/, problems);
  await visitSheet(page, r9B, "Archive room", problems);
  await page.goto(r9B);
  await visitSheet(page, await linkTo(page, /^ANG-/), "Cancel code", problems);

  await page.goto("/owner/caretakers");
  await visitSheet(page, await linkTo(page, /^Pak Joko/), "Remove Pak Joko", problems);

  // Budi's notice, confirmed.
  await page.goto(r2D);
  await page.getByRole("link", { name: /^Last day/ }).click();
  await title(page, "Move-out notice");
  await page.getByRole("button", { name: "Confirm last day" }).click();
  await title(page, "Room 2D");
  await visitSheet(page, r2D, /^Cancel notice/, problems);

  // Rani moves tomorrow.
  await page.goto(r7B);
  await page.getByRole("link", { name: "Move Rani to another room" }).click();
  await title(page, "Move Rani");
  await page.getByLabel("Move date").fill(addDays(today, 1));
  await page.getByRole("group", { name: "To room" }).getByText("2C", { exact: true }).click();
  await page.getByRole("button", { name: "Move Rani", exact: true }).click();
  await title(page, "Room 7B");
  await visitSheet(page, await linkTo(page, /^Rani Pratiwi, moving to 2C/), /^Cancel move/, problems);

  // A type no room uses, then a room whose type was archived after it.
  await page.goto("/owner/room-types");
  await visitSheet(page, await linkTo(page, /^Standard/), "Duplicate", problems);
  await page.goto("/owner/room-types");
  await page.getByRole("link", { name: "New room type" }).click();
  await title(page, "New room type");
  await page.getByLabel("Name", { exact: true }).fill("Suite");
  await page.getByLabel("Monthly price").fill("2500000");
  await page.getByRole("button", { name: "Add room type" }).click();
  await title(page, "Room types");
  const suite = await linkTo(page, /^Suite/);
  await visitSheet(page, suite, "Archive type", problems);

  await page.goto("/owner/rooms");
  await page.getByRole("link", { name: "Add rooms" }).click();
  await title(page, "Add rooms");
  await page.getByRole("group", { name: "Room type" }).getByText("Suite", { exact: true }).click();
  await page.getByLabel("First room").fill("12F");
  // Later floors are folded, and a folded room has no link.
  await page.getByLabel("Floor").fill("Floor 1");
  await page.getByRole("button", { name: "Add 1 room" }).click();
  await expect(page).toHaveURL(/\/owner\/rooms$/, SLOW);
  const r12F = await roomHref(page, "12F");
  await page.goto(r12F);
  await page.getByRole("button", { name: "Archive room" }).click();
  await confirm(page, "Archive room", "Rooms");
  await page.goto(suite);
  await page.getByRole("button", { name: "Archive type" }).click();
  await confirm(page, "Archive type", "Room types");
  await visit(page, r12F, problems);
  await visitSheet(page, r12F, /^Restore room/, problems);

  await page.goto("/owner/kos/new");
  await page.getByLabel("Name", { exact: true }).fill("Kos Kenanga Residence");
  await page.getByLabel("Address").fill("Jl. Kenanga No. 5, Tebet");
  await page.getByRole("button", { name: "Add kos" }).click();
  await title(page, "Your kos");
  await visitSheet(page, await linkTo(page, /^Kos Kenanga Residence/), "Archive kos", problems);

  await visitSheet(page, "/owner/account", /^Start a fresh demo/, problems);
  expect(problems).toEqual({});
});

test("Switch place and Change your name fit 390px in both themes with longer text", async ({ page }) => {
  test.setTimeout(5 * 60_000);
  const org = await joinOrg("fit-places");
  const code = await tenantCode(org, todayIn("Asia/Jakarta"));
  await ownerWithKos(page, "fit-places");
  await page.goto(`/join/${code}`);
  await page.getByLabel("Phone").fill("0812 3456 7890");
  await page.getByRole("button", { name: "Join Kos Melati 12" }).click();
  await expect(page).toHaveURL(/\/tenant$/, SLOW);

  const problems: Problems = {};
  await visitSheet(page, "/tenant/account", /^Switch place/, problems);
  await page.goto("/choose-place");
  await page.getByRole("button", { name: /Owner/ }).click();
  await expect(page).toHaveURL(/\/owner$/, SLOW);
  await visitSheet(page, "/owner/account", /^Switch place/, problems);
  await visitSheet(page, "/owner/account", /^Name/, problems);
  await visit(page, "/choose-place", problems);
  expect(problems).toEqual({});
});
