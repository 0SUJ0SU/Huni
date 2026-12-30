import { expect, test } from "@playwright/test";
import { todayIn } from "../../src/lib/dates";
import { demoOrgOf, setDemoLastDay } from "./demo-db";
import { crawl, demoAs, PHONE, type Problems, readyToFit, roomHref } from "./fit";
import { ownerWithKos } from "./flows";

/**
 * Every owner screen, found by following links from Home, one page per screen
 * (rooms 7B, 2D, 9B, 1B and 9A as well: two people, a notice, an empty room, a
 * check-in due and a last day). See fit.ts for how it's checked.
 */
test.use(PHONE);
test.beforeEach(({ page }) => readyToFit(page));

/** The owner's screens, by route. The demo reaches all of them. */
const SCREENS = [
  "/owner",
  "/owner/inbox",
  "/owner/account",
  "/owner/kos",
  "/owner/kos/new",
  "/owner/kos/:id",
  "/owner/room-types",
  "/owner/room-types/new",
  "/owner/room-types/:id",
  "/owner/rooms",
  "/owner/rooms/new",
  "/owner/rooms/waiting",
  "/owner/rooms/:id",
  "/owner/rooms/:id/edit",
  "/owner/rooms/:id/invite",
  "/owner/rooms/:id/move",
  "/owner/rooms/:id/check-out",
  "/owner/invites/:id",
  "/owner/invites/:id/print",
  "/owner/tenants",
  "/owner/tenants?show=upcoming",
  "/owner/tenants?show=former",
  "/owner/tenants/:id",
  "/owner/moves/:id",
  "/owner/notices/:id",
  "/owner/caretakers",
  "/owner/caretakers/:id",
  "/owner/caretakers/invite",
  "/owner/money",
  "/owner/board",
  "/owner/inbox?tab=updates",
  "/owner/rooms/:id/last-day",
  "/owner/stays/:id/check-in",
  "/owner/stays/:id/check-out",
  "/owner/checks/:id",
];

test("the demo owner's screens fit 390px in both themes with longer text", async ({ page, context }) => {
  test.setTimeout(15 * 60_000);
  await demoAs(page, "owner");
  // Eko leaves 9A today, for Change last day and a check-out.
  const demo = (await context.cookies()).find((c) => c.name === "huni_demo")!;
  await setDemoLastDay(demoOrgOf(demo.value), "Eko Prasetyo", todayIn("Asia/Jakarta"));

  await page.goto("/owner/rooms");
  const kos = page.getByRole("group", { name: "Kos" });
  await kos.getByRole("button", { name: "Kos Anggrek", exact: true }).click();
  await expect(kos.getByRole("button", { name: "Kos Anggrek", exact: true })).toHaveAttribute("aria-pressed", "true");
  const rooms: string[] = [];
  for (const name of ["7B", "2D", "9B", "1B", "9A"]) rooms.push(await roomHref(page, name));
  // Back to All kos, so Home and the Inbox show the kos at the start of each line. Only Home offers it.
  await page.goto("/owner");
  await kos.getByRole("button", { name: "All kos", exact: true }).click();
  await expect(kos.getByRole("button", { name: "All kos", exact: true })).toHaveAttribute("aria-pressed", "true");

  const problems: Problems = {};
  const seen = await crawl(page, "/owner", ["/owner", ...rooms], problems);
  expect(SCREENS.filter((screen) => !seen.includes(screen))).toEqual([]);
  expect(problems).toEqual({});
});

test("a new owner's screens, before there are rooms, fit 390px in both themes with longer text", async ({ page }) => {
  test.setTimeout(10 * 60_000);
  await ownerWithKos(page, "fit-new");
  const problems: Problems = {};
  await crawl(page, "/owner", ["/owner"], problems);
  expect(problems).toEqual({});
});
