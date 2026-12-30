import { expect, type Page, test } from "@playwright/test";
import { ownerWithKos, ownIp } from "./flows";

/**
 * An owner's kos, room types and rooms from nothing, and what each one needs
 * before it can be archived. A new owner starts with Kos Melati 12 and nothing
 * in it. The demo has people in Kos Anggrek's rooms for the refusals.
 */
test.use({ reducedMotion: "reduce" });
test.beforeEach(({ page }) => ownIp(page));

const section = (page: Page, title: string) => page.locator("section", { has: page.getByRole("heading", { level: 2, name: title, exact: true }) });
// A write, its redirect and the next page each reach Neon in Singapore, which under the full suite's load can pass expect's default.
const title = (page: Page, text: string) => expect(page.getByRole("heading", { level: 1, name: text, exact: true })).toBeVisible({ timeout: 20_000 });

/** With one kos there's no switcher, and that kos is the one in view. */
async function pickKos(page: Page, name: string): Promise<void> {
  const group = page.getByRole("group", { name: "Kos" });
  if ((await group.count()) === 0) return;
  const chip = group.getByRole("button", { name, exact: true });
  await chip.click();
  await expect(chip).toHaveAttribute("aria-pressed", "true");
}

async function openRoomsTab(page: Page, kos: string): Promise<void> {
  await page.goto("/owner/rooms");
  // The switcher arrives with the title. Counted any sooner, there would seem to be one kos.
  await title(page, "Rooms");
  await pickKos(page, kos);
}

async function addType(page: Page, kos: string, name: string, price: string): Promise<void> {
  await openRoomsTab(page, kos);
  await page.getByRole("link", { name: /^Room types/ }).click();
  await title(page, "Room types");
  await page.getByRole("link", { name: "New room type" }).click();
  await title(page, "New room type");
  await page.getByLabel("Name", { exact: true }).fill(name);
  await page.getByLabel("Monthly price").fill(price);
  await page.getByRole("button", { name: "Add room type" }).click();
  await title(page, "Room types");
  await expect(page.getByRole("link", { name: new RegExp(`^${name}\\b`) })).toBeVisible();
}

async function addRooms(page: Page, from: string, to: string): Promise<void> {
  await page.getByLabel("First room").fill(from);
  await page.getByLabel("Last room").fill(to);
}

test("an owner adds a kos, a room type and rooms in bulk, some with their own rent", async ({ page }) => {
  test.slow();
  await ownerWithKos(page, "setup-bulk");

  await page.goto("/owner/account");
  await section(page, "Your kos").getByRole("link", { name: "Add a kos" }).click();
  await title(page, "Add a kos");
  await page.getByLabel("Name", { exact: true }).fill("Kos Anggrek 7");
  await page.getByLabel("Address").fill("Jl. Kaliurang Km 7, Ngaglik, Sleman");
  await page.getByRole("button", { name: "Add kos" }).click();
  await title(page, "Your kos");
  await expect(page.getByRole("link", { name: /^Kos Anggrek 7/ })).toBeVisible();

  await addType(page, "Kos Anggrek 7", "Standard", "1500000");
  await expect(page.getByRole("link", { name: /^Standard/ })).toContainText("Rp1.500.000");

  await openRoomsTab(page, "Kos Anggrek 7");
  await page.getByRole("link", { name: "Add rooms" }).click();
  await title(page, "Add rooms");
  await addRooms(page, "3A", "3C");
  await expect(page.getByRole("list", { name: "Rooms to add" }).getByRole("listitem")).toHaveText(["3A", "3B", "3C"]);
  await page.getByLabel("Floor").fill("Floor 3");
  await page.getByRole("button", { name: "Add 3 rooms" }).click();
  await expect(page).toHaveURL(/\/owner\/rooms$/, { timeout: 20_000 });

  await page.getByRole("link", { name: "Add rooms" }).click();
  await title(page, "Add rooms");
  await addRooms(page, "3C", "3E");
  await expect(page.getByText("There's already a room 3C.")).toBeVisible();
  await addRooms(page, "3D", "3E");
  await expect(page.getByText("There's already a room 3C.")).toHaveCount(0);
  await page.getByLabel("Floor").fill("Floor 3");
  await page.getByLabel("Rent").fill("1650000");
  await page.getByRole("button", { name: "Add 2 rooms" }).click();
  await expect(page).toHaveURL(/\/owner\/rooms$/, { timeout: 20_000 });
  for (const name of ["3A", "3B", "3C", "3D", "3E"]) await expect(page.getByRole("link", { name: new RegExp(`^${name}\\b`) })).toBeVisible();

  await page.getByRole("link", { name: /^3D\b/ }).click();
  await title(page, "Room 3D");
  await expect(page.getByText("Its own rent")).toBeVisible();
  await expect(page.getByText("Standard rooms pay Rp1.500.000")).toBeVisible();
  await expect(page.getByText("Rp1.650.000")).toBeVisible();

  await page.goto("/owner/rooms");
  await page.getByRole("link", { name: /^3A\b/ }).click();
  await title(page, "Room 3A");
  await expect(page.getByText("Its own rent")).toHaveCount(0);
  await expect(page.getByText("Rp1.500.000")).toBeVisible();
});

test("an empty room, a type no room uses and a kos with no one in it can be archived, and the kos restored", async ({ page }) => {
  test.slow();
  await ownerWithKos(page, "setup-archive");
  await addType(page, "Kos Melati 12", "Standard", "1350000");
  await addType(page, "Kos Melati 12", "Suite", "2500000");

  await openRoomsTab(page, "Kos Melati 12");
  await page.getByRole("link", { name: "Add rooms" }).click();
  await title(page, "Add rooms");
  await page.getByRole("group", { name: "Room type" }).getByText("Standard", { exact: true }).click();
  await addRooms(page, "1A", "1B");
  await page.getByRole("button", { name: "Add 2 rooms" }).click();
  await expect(page).toHaveURL(/\/owner\/rooms$/, { timeout: 20_000 });

  await page.getByRole("link", { name: /^Room types/ }).click();
  await page.getByRole("link", { name: /^Standard/ }).click();
  await title(page, "Standard");
  const inUse = page.getByRole("button", { name: /^Archive type/ });
  await expect(inUse).toHaveAttribute("aria-disabled", "true");
  await expect(inUse).toContainText("2 rooms use this type. Give them another type or archive them first.");

  await page.goto("/owner/room-types");
  await page.getByRole("link", { name: /^Suite/ }).click();
  await title(page, "Suite");
  await page.getByRole("button", { name: "Archive type" }).click();
  await page.getByRole("dialog", { name: "Archive Suite?" }).getByRole("button", { name: "Archive type" }).click();
  await title(page, "Room types");
  await expect(page.getByRole("link", { name: /^Suite/ })).toHaveCount(0);
  await expect(page.getByRole("link", { name: /^Standard/ })).toBeVisible();

  await page.goto("/owner/rooms");
  await page.getByRole("link", { name: /^1B\b/ }).click();
  await title(page, "Room 1B");
  await page.getByRole("button", { name: "Archive room" }).click();
  await page.getByRole("dialog", { name: "Archive room 1B?" }).getByRole("button", { name: "Archive room" }).click();
  await expect(page).toHaveURL(/\/owner\/rooms$/, { timeout: 20_000 });
  await expect(section(page, "Archived").getByRole("link", { name: /^1B\b/ })).toBeVisible();

  await page.goto("/owner/kos");
  await page.getByRole("link", { name: /^Kos Melati 12/ }).click();
  await title(page, "Kos Melati 12");
  await page.getByRole("button", { name: "Archive kos" }).click();
  await page.getByRole("dialog", { name: "Archive Kos Melati 12?" }).getByRole("button", { name: "Archive kos" }).click();
  await title(page, "Your kos");
  await section(page, "Archived").getByRole("link", { name: /^Kos Melati 12/ }).click();
  await title(page, "Kos Melati 12");
  await page.getByRole("button", { name: /^Restore kos/ }).click();
  await expect(page.getByRole("button", { name: "Save" })).toBeVisible({ timeout: 20_000 });
  await expect(page.getByRole("button", { name: "Archive kos" })).toBeVisible();
});

test("a kos, a room type and a room with people in them can't be archived, and each says why", async ({ page }) => {
  test.slow();
  await page.goto("/sign-in");
  await page.getByRole("button", { name: /^As an owner/ }).click();
  await expect(page).toHaveURL(/\/owner$/, { timeout: 20_000 });

  await page.goto("/owner/kos");
  await page.getByRole("link", { name: /^Kos Anggrek/ }).click();
  await title(page, "Kos Anggrek");
  const kos = page.getByRole("button", { name: /^Archive kos/ });
  await expect(kos).toHaveAttribute("aria-disabled", "true");
  await expect(kos).toContainText(/people live here or are moving in\. Only an empty kos can be archived\./);

  await openRoomsTab(page, "Kos Anggrek");
  await page.getByRole("link", { name: /^7B\b/ }).click();
  await title(page, "Room 7B");
  const room = page.getByRole("button", { name: /^Archive room/ });
  await expect(room).toHaveAttribute("aria-disabled", "true");
  await expect(room).toContainText("Only an empty room can be archived.");
  // Playwright won't click a disabled control unless forced, and a tap there must open nothing.
  await room.click({ force: true });
  await expect(page.getByRole("dialog")).toHaveCount(0);

  await page.goto("/owner/room-types");
  await page.getByRole("link", { name: /^Standard/ }).click();
  await title(page, "Standard");
  const type = page.getByRole("button", { name: /^Archive type/ });
  await expect(type).toHaveAttribute("aria-disabled", "true");
  await expect(type).toContainText(/rooms use this type/);
});
