import { expect, test } from "@playwright/test";
import { eq } from "drizzle-orm";
import { todayIn } from "../../src/lib/dates";
import { getAdminDb } from "../../src/server/db/admin-client";
import { caretakerAssignment } from "../../src/server/db/schema/huni";
import { demoOrgOf, setDemoLastDay } from "./demo-db";
import { checkFit, crawl, demoAs, PHONE, type Problems, readyToFit, roomHref, visit, visitSheet } from "./fit";

/** Every caretaker screen and sheet at 390px. See fit.ts for how it's checked. */
test.use(PHONE);
test.beforeEach(({ page }) => readyToFit(page));

const SCREENS = [
  "/caretaker",
  "/caretaker/account",
  "/caretaker/board",
  "/caretaker/checks/:id",
  "/caretaker/contacts",
  "/caretaker/inbox",
  "/caretaker/inbox?tab=updates",
  "/caretaker/requests",
  "/caretaker/rooms",
  "/caretaker/rooms/:id",
  "/caretaker/stays/:id/check-in",
  "/caretaker/stays/:id/check-out",
];

test("the demo caretaker's screens, a check's sheets, Not allowed and no kos fit 390px in both themes with longer text", async ({ page, context }) => {
  test.setTimeout(5 * 60_000);
  await demoAs(page, "caretaker");
  const orgId = demoOrgOf((await context.cookies()).find((c) => c.name === "huni_demo")!.value);
  await setDemoLastDay(orgId, "Eko Prasetyo", todayIn("Asia/Jakarta"));
  await page.goto("/caretaker/rooms");
  const rooms: string[] = [];
  for (const name of ["7B", "1B", "9A", "3A"]) rooms.push(await roomHref(page, name));

  const problems: Problems = {};
  const seen = await crawl(page, "/caretaker", ["/caretaker", ...rooms], problems);
  expect(SCREENS.filter((screen) => !seen.includes(screen))).toEqual([]);

  await page.goto("/caretaker");
  const checkIn = (await page.getByRole("link", { name: /^Check in Wulan/ }).getAttribute("href"))!;
  for (const button of [/^Bathroom/, "Add an area", /^Keys handed over/]) await visitSheet(page, checkIn, button, problems);
  await page.goto(checkIn);
  await page.getByRole("button", { name: /^Keys handed over/ }).click();
  const sheet = page.getByRole("dialog");
  await sheet.getByRole("button", { name: "One key more" }).click();
  await sheet.getByRole("button", { name: "Save" }).click();
  await expect(sheet).toHaveCount(0, { timeout: 20_000 });
  await page.getByRole("button", { name: "Finish check-in" }).click();
  await expect(page.getByRole("dialog", { name: "Finish without everything?" })).toBeVisible();
  await checkFit(page, "Finish without everything?", problems);

  await page.goto(rooms[0]!);
  const finished = (await page.getByRole("link", { name: /^Condition photos/ }).first().getAttribute("href"))!;
  await visitSheet(page, finished, /^Bathroom/, problems);

  await getAdminDb().delete(caretakerAssignment).where(eq(caretakerAssignment.orgId, orgId));
  await visit(page, rooms[0]!, problems);
  await expect(page.getByRole("heading", { level: 1 })).toContainText("Not");
  await visit(page, "/caretaker", problems);
  await visit(page, "/caretaker/rooms", problems);
  await visit(page, "/caretaker/contacts", problems);
  expect(problems).toEqual({});
});
