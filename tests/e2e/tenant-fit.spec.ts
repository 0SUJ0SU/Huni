import { expect, test } from "@playwright/test";
import { addDays, todayIn } from "../../src/lib/dates";
import { deleteTestOrgs } from "../helpers/orgs";
import { crawl, demoAs, PHONE, type Problems, readyToFit, roomHref, visit, visitSheet } from "./fit";
import { confirmNotice, joinedTenant, sendNotice, setStay } from "./tenant-stay";

/** Every tenant screen and sheet at 390px, in each state a tenant can be in. See fit.ts for how it's checked. */
test.use(PHONE);
test.beforeEach(({ page }) => readyToFit(page));
test.afterAll(deleteTestOrgs);

const SCREENS = [
  "/tenant",
  "/tenant/account",
  "/tenant/bills",
  "/tenant/board",
  "/tenant/checks/:id",
  "/tenant/inbox",
  "/tenant/inbox?tab=updates",
  "/tenant/kos",
  "/tenant/move-out",
  "/tenant/room-types/:id",
  "/tenant/rooms/:id",
];

test("the demo tenant's screens fit 390px in both themes with longer text", async ({ page }) => {
  test.setTimeout(5 * 60_000);
  await demoAs(page, "tenant");
  await page.goto("/tenant/kos");
  // Rani's own room has the check's photos.
  const own = await roomHref(page, "Room 7B");
  await page.getByRole("link", { name: /^Standard room/ }).click();
  await expect(page).toHaveURL(/room-types/);
  const rooms = [await roomHref(page, "Room 2C"), await roomHref(page, "Room 2D")];
  const problems: Problems = {};
  const seen = await crawl(page, "/tenant", ["/tenant", own, ...rooms], problems);
  expect(SCREENS.filter((screen) => !seen.includes(screen))).toEqual([]);

  await page.goto(rooms[1]!);
  await page.getByRole("button", { name: "Join the waitlist" }).click();
  await expect(page.getByRole("heading", { name: "Your request" })).toBeVisible({ timeout: 20_000 });
  await visit(page, rooms[1]!, problems);
  await visitSheet(page, rooms[1]!, "Withdraw request", problems);
  await visitSheet(page, "/tenant/account", /0813 2884 0571/, problems);
  expect(problems).toEqual({});
});

test("a tenant's Home and Account before move-in, on the first day, moving out and moved out fit 390px", async ({ page }) => {
  test.setTimeout(5 * 60_000);
  const today = todayIn("Asia/Jakarta");
  const problems: Problems = {};
  const setup = await joinedTenant(page, "fit-tenant", addDays(today, 9));
  await crawl(page, "/tenant", ["/tenant"], problems);
  await visitSheet(page, "/tenant", /Add an emergency contact/, problems);

  await setStay(setup, { startsOn: today, endsOn: null });
  await visit(page, "/tenant", problems);

  const startsOn = addDays(today, -60);
  const lastDay = addDays(today, 15);
  await setStay(setup, { startsOn, endsOn: null });
  await sendNotice(setup, lastDay);
  await visit(page, "/tenant", problems);
  await visit(page, "/tenant/account", problems);
  await visitSheet(page, "/tenant/account", "Withdraw notice", problems);

  await confirmNotice(setup, { startsOn, endsOn: lastDay });
  await visit(page, "/tenant", problems);
  await visit(page, "/tenant/account", problems);

  await setStay(setup, { startsOn, endsOn: addDays(today, -1) });
  await visit(page, "/tenant", problems);
  await visit(page, "/tenant/inbox?tab=updates", problems);
  expect(problems).toEqual({});
});
