import { expect, type Page, test } from "@playwright/test";
import { addDays, todayIn } from "../../src/lib/dates";
import { ownIp } from "./flows";

/**
 * The owner's side of moves, notices and check-out, on a fresh demo's Kos
 * Anggrek: Agus waits on a decision for 2C, Nadia and Sinta wait for 2D, Budi
 * in 2D has sent a notice, and Rani and Ayu share 7B.
 */
test.use({ reducedMotion: "reduce" });
test.beforeEach(({ page }) => ownIp(page));

const section = (page: Page, title: string) => page.locator("section", { has: page.getByRole("heading", { level: 2, name: title, exact: true }) });
// A write, its redirect and the next page each reach Neon in Singapore, which under the full suite's load can pass expect's default.
const title = (page: Page, text: string) => expect(page.getByRole("heading", { level: 1, name: text, exact: true })).toBeVisible({ timeout: 20_000 });

async function ownerOnAnggrek(page: Page): Promise<void> {
  await page.goto("/sign-in");
  await page.getByRole("button", { name: /^As an owner/ }).click();
  await expect(page).toHaveURL(/\/owner$/, { timeout: 20_000 });
  await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Rooms" }).click();
  await page.getByRole("group", { name: "Kos" }).getByRole("button", { name: "Kos Anggrek", exact: true }).click();
  await expect(page.getByRole("group", { name: "Kos" }).getByRole("button", { name: "Kos Anggrek", exact: true })).toHaveAttribute("aria-pressed", "true");
}

const openRoom = async (page: Page, name: string) => {
  await page.goto("/owner/rooms");
  await page.getByRole("link", { name: new RegExp(`^${name}\\b`) }).click();
  await title(page, `Room ${name}`);
};

test("the waitlist page opens a request to approve, then a notice is confirmed, cancelled, and the tenant checked out", async ({ page }) => {
  test.slow();
  await ownerOnAnggrek(page);

  await page.getByRole("link", { name: /^Waiting for a room/ }).click();
  await title(page, "Waiting for a room");
  await expect(section(page, "Room 2C").getByRole("link")).toContainText(["Agus Setiawan"]);
  await expect(section(page, "Room 2C")).toContainText("To decide");
  await expect(section(page, "Room 2D").getByRole("link")).toContainText(["Nadia Safitri", "Sinta Anggraini"]);

  await section(page, "Room 2C").getByRole("link", { name: /Agus Setiawan/ }).click();
  await title(page, "Move request");
  await expect(page.getByText("Wants room 2C")).toBeVisible();
  await expect(page.getByText("Standard, free now")).toBeVisible();
  await page.getByRole("button", { name: "Approve" }).click();
  await title(page, "Room 2C");
  await expect(section(page, "Living here")).toContainText("Agus Setiawan");

  await openRoom(page, "2D");
  await section(page, "Moving out").getByRole("link", { name: /^Last day/ }).click();
  await title(page, "Move-out notice");
  await expect(page.getByText("Finished studies")).toBeVisible();
  await expect(page.getByText(/the 2 people waiting for 2D that it's free from/)).toBeVisible();
  await page.getByRole("button", { name: "Confirm last day" }).click();
  await title(page, "Room 2D");
  await expect(section(page, "Moving out")).toContainText("You confirmed this on");

  await section(page, "Moving out").getByRole("button", { name: /^Cancel notice/ }).click();
  const sheet = page.getByRole("dialog", { name: "Cancel Budi's notice?" });
  await sheet.getByRole("button", { name: "Cancel notice" }).click();
  await expect(section(page, "Moving out")).toHaveCount(0);

  await page.getByRole("link", { name: "Check out Budi" }).click();
  await title(page, "Check out");
  await expect(page.getByText(/^Today\. Pick an earlier date/)).toBeVisible();
  await page.getByRole("button", { name: "Check out Budi" }).click();
  await title(page, "Room 2D");
  await expect(section(page, "Moving out")).toContainText("Last day");
});

test("a request for a room under repair can't be approved, and declining it leads back to the room, keeps Agus in 2A and leaves the waiting list", async ({ page }) => {
  test.slow();
  await ownerOnAnggrek(page);
  await page.getByRole("link", { name: /^Waiting for a room/ }).click();
  await title(page, "Waiting for a room");
  await section(page, "Room 2C").getByRole("link", { name: /Agus Setiawan/ }).click();
  await title(page, "Move request");

  // Under repair since they asked: the request says so, and approving is refused with what to do first.
  const request = page.url();
  await page.getByRole("link", { name: "Back" }).click();
  await title(page, "Room 2C");
  await page.getByRole("link", { name: /^Edit room/ }).click();
  await page.getByText("Under repair", { exact: true }).click();
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await title(page, "Room 2C");
  await page.goto(request);
  await expect(page.getByText("Standard, under repair")).toBeVisible();
  await page.getByRole("button", { name: "Approve" }).click();
  await expect(page.getByText("Room 2C is under repair. Set it to Vacant in Edit room first.")).toBeVisible();

  await page.getByRole("button", { name: "Decline" }).click();
  await title(page, "Room 2C");
  await expect(section(page, "Waiting for this room")).toHaveCount(0);
  await expect(section(page, "Living here")).toHaveCount(0);

  await page.goto("/owner/rooms/waiting");
  await title(page, "Waiting for a room");
  await expect(section(page, "Room 2C")).toHaveCount(0);
  await openRoom(page, "2A");
  await expect(section(page, "Living here")).toContainText("Agus Setiawan");
});

test("moving one of two sharing a room, rooms for one drop out when both move, and the move is cancelled before its day", async ({ page }) => {
  test.slow();
  await ownerOnAnggrek(page);
  await openRoom(page, "7B");

  await page.getByRole("link", { name: "Move Rani to another room" }).click();
  await title(page, "Move Rani");
  const rooms = page.getByRole("group", { name: "To room" });
  await expect(rooms.getByRole("radio", { name: "2C" })).toHaveCount(1);

  const both = page.getByRole("switch", { name: "Move Ayu too" });
  await both.click();
  await expect(both).toHaveAttribute("aria-checked", "true");
  await expect(page.getByText(/^No room is free on that date/)).toBeVisible();
  await expect(page.getByRole("button", { name: "Move Rani and Ayu" })).toBeVisible();
  await both.click();

  await page.getByLabel("Move date").fill(addDays(todayIn("Asia/Jakarta"), 1));
  await rooms.getByText("2C", { exact: true }).click();
  await expect(page.getByText("Standard, rent for new tenants")).toBeVisible();
  await page.getByRole("button", { name: "Move Rani", exact: true }).click();
  await title(page, "Room 7B");

  await section(page, "Moving out").getByRole("link", { name: /^Rani Pratiwi, moving to 2C/ }).click();
  await title(page, "Move request");
  await page.getByRole("button", { name: /^Cancel move/ }).click();
  await page.getByRole("dialog", { name: "Cancel this move?" }).getByRole("button", { name: "Cancel move" }).click();
  await title(page, "Room 7B");
  await expect(section(page, "Moving out")).toHaveCount(0);
});
