import { expect, type Page, test } from "@playwright/test";
import { eq } from "drizzle-orm";
import { addDays, todayIn } from "../../src/lib/dates";
import { getAdminDb } from "../../src/server/db/admin-client";
import { kos, occupancy } from "../../src/server/db/schema/huni";
import { deleteTestOrgs } from "../helpers/orgs";
import { ownerWithKos, ownIp } from "./flows";
import { joinOrg, tenantCode } from "./join-org";
import { setStay } from "./tenant-stay";

/**
 * The tenant and caretaker shells, the owner's two-kos switcher and Rooms,
 * role routing for every role, and switching place with two memberships. The
 * demo provides the tenant, caretaker and a two-kos owner. shell.spec.ts
 * covers a new owner.
 */
test.use({ reducedMotion: "reduce" });
test.beforeEach(({ page }) => ownIp(page));
test.afterAll(deleteTestOrgs);

const tabs = (page: Page) => page.getByRole("navigation", { name: "Main" });
const switcher = (page: Page) => page.getByRole("group", { name: "Kos" });
const section = (page: Page, title: string) => page.locator("section", { has: page.getByRole("heading", { level: 2, name: title, exact: true }) });

async function demoAs(page: Page, row: string, path: string): Promise<void> {
  await page.goto("/sign-in");
  await page.getByRole("button", { name: new RegExp(`^${row}`) }).click();
  await expect(page).toHaveURL(new RegExp(`${path}$`), { timeout: 20_000 });
}

async function sendsHome(page: Page, paths: string[], home: string): Promise<void> {
  for (const path of paths) {
    await page.goto(path);
    await expect(page, path).toHaveURL(new RegExp(`${home}$`));
  }
}

test("tenant: your room on Home, each tab's empty state, and other roles' pages send them home", async ({ page }) => {
  await demoAs(page, "As a tenant", "/tenant");
  const room = section(page, "Your room");
  await expect(room).toContainText("Room 7B");
  await expect(room).toContainText("Kos Anggrek");
  // Tenants have one kos: no switcher.
  await expect(switcher(page)).toHaveCount(0);

  for (const [tab, empty] of [
    ["Bills", "No bills yet"],
    ["Board", "No posts yet"],
  ] as const) {
    await tabs(page).getByRole("link", { name: tab }).click();
    await expect(page.getByRole("heading", { level: 1, name: tab })).toBeVisible();
    await expect(page.getByRole("heading", { level: 2, name: empty })).toBeVisible();
  }

  await tabs(page).getByRole("link", { name: "Kos" }).click();
  await expect(section(page, "Rooms")).toContainText("Your room, 7B");

  await sendsHome(page, ["/owner", "/owner/rooms", "/caretaker", "/caretaker/account"], "/tenant");
});

test("caretaker: the assigned kos only, today's check-in, rooms by floor with their status, and other roles' pages send them home", async ({ page }) => {
  await demoAs(page, "As a caretaker", "/caretaker");
  await expect(section(page, "To do").getByRole("link", { name: /^Check in Wulan, 1B/ })).toContainText("Moving in today");
  // Pak Joko has looked after it for months.
  await expect(page.getByText("added you today")).toHaveCount(0);
  // Pak Joko has one kos: no switcher.
  await expect(switcher(page)).toHaveCount(0);

  await tabs(page).getByRole("link", { name: "Rooms" }).click();
  await expect(page).toHaveURL(/\/caretaker\/rooms$/);
  await expect(section(page, "Floor 1").getByRole("link", { name: /^3A\b/ })).toContainText("Under repair");
  await expect(section(page, "Floor 1").getByRole("link", { name: /^2D\b/ })).toContainText("Budi Santoso");
  await expect(section(page, "Floor 2").getByRole("link", { name: /^7B\b/ })).toContainText(/Rani Pratiwi and Ayu Kartika\s*Occupied/);
  // The waitlist and prices are the owner's.
  await expect(page.getByText(/waiting/)).toHaveCount(0);
  await expect(page.getByText("Rp")).toHaveCount(0);

  await tabs(page).getByRole("link", { name: "Requests" }).click();
  await expect(page.getByRole("heading", { level: 2, name: "No open requests" })).toBeVisible();

  // The caretaker header has the avatar, so Account is reachable.
  await tabs(page).getByRole("link", { name: "Today" }).click();
  await page.getByRole("link", { name: "Account" }).click();
  await expect(page).toHaveURL(/\/caretaker\/account$/);

  await sendsHome(page, ["/owner", "/owner/money", "/tenant", "/tenant/bills"], "/caretaker");
});

test("owner with two kos: All kos by default, a chosen kos sticks across tabs, and Rooms shows one kos with statuses", async ({ page }) => {
  // About a dozen page loads, and from CI's runners each one crosses the Pacific to Neon.
  test.slow();
  await demoAs(page, "As an owner", "/owner");
  const chip = (name: string) => switcher(page).getByRole("button", { name, exact: true });
  await expect(switcher(page).getByRole("button")).toHaveText(["All kos", "Kos Anggrek", "Kos Melati"]);
  await expect(chip("All kos")).toHaveAttribute("aria-pressed", "true");

  await chip("Kos Melati").click();
  await expect(chip("Kos Melati")).toHaveAttribute("aria-pressed", "true");
  await expect(chip("All kos")).toHaveAttribute("aria-pressed", "false");

  // Rooms is about one kos: no All chip, the chosen kos, its floors and statuses.
  await tabs(page).getByRole("link", { name: "Rooms" }).click();
  await expect(switcher(page).getByRole("button")).toHaveText(["Kos Anggrek", "Kos Melati"]);
  await expect(chip("Kos Melati")).toHaveAttribute("aria-pressed", "true");
  // Each row: the name, who lives there or the type, then the status or type.
  const room = (name: string) => page.getByRole("link", { name: new RegExp(`^${name}\\b`) });
  await expect(section(page, "Floor 2").getByRole("link", { name: /^5B\b/ })).toContainText("Under repair");
  await expect(section(page, "Floor 1").getByRole("link", { name: /^1C\b/ })).toContainText(/free now\s*Vacant/);
  await expect(section(page, "Floor 1").getByRole("link", { name: /^2B\b/ })).toContainText("Reserved");
  await expect(page.getByText("7B", { exact: true })).toHaveCount(0);

  await chip("Kos Anggrek").click();
  await expect(chip("Kos Anggrek")).toHaveAttribute("aria-pressed", "true");
  await expect(room("7B")).toContainText(/Rani Pratiwi and Ayu Kartika\s*Deluxe/);
  await expect(room("3A")).toContainText("Under repair");

  // The choice is kept for the other tabs.
  await tabs(page).getByRole("link", { name: "Home" }).click();
  await expect(chip("Kos Anggrek")).toHaveAttribute("aria-pressed", "true");
  await tabs(page).getByRole("link", { name: "Board" }).click();
  await expect(chip("Kos Anggrek")).toHaveAttribute("aria-pressed", "true");

  await sendsHome(page, ["/tenant", "/tenant/kos", "/caretaker", "/caretaker/requests"], "/owner");
});

test("two places: Switch place in Account and the chooser both open the other place, by its role", async ({ page }) => {
  // Four switches, each a few trips to Neon from CI.
  test.slow();
  const org = await joinOrg("roles-places");
  await getAdminDb().update(kos).set({ name: "Kos Kenanga" }).where(eq(kos.id, org.kosId));
  const code = await tenantCode(org, todayIn("Asia/Jakarta"));
  await ownerWithKos(page, "roles-places");
  // The second place comes from an invite, and joining opens it.
  await page.goto("/owner/account");
  await page.getByRole("link", { name: /^Join with a code/ }).click();
  await page.getByLabel("Invite code").pressSequentially(code);
  await page.getByLabel("Phone").fill("0812 3456 7890");
  await page.getByRole("button", { name: "Join Kos Kenanga" }).click();
  await expect(page).toHaveURL(/\/tenant$/, { timeout: 20_000 });
  await expect(section(page, "Your room")).toContainText("Room 7BKos Kenanga");
  // Moved out yesterday, so the place is live and has no room.
  const [stay] = await getAdminDb().select().from(occupancy).where(eq(occupancy.roomId, org.freeRoomId));
  await setStay({ org, email: "", tenancyId: stay!.tenancyId, occupancyId: stay!.id, memberId: stay!.memberId }, { startsOn: "2026-01-01", endsOn: addDays(todayIn("Asia/Jakarta"), -1) });
  await page.goto("/choose-place");
  await page.getByRole("button", { name: /Kos Melati 12/ }).click();
  await expect(page).toHaveURL(/\/owner$/);

  await page.getByRole("link", { name: "Account" }).click();
  await page.getByRole("button", { name: /^Switch place/ }).click();
  const sheet = page.getByRole("dialog", { name: "Switch place" });
  await expect(sheet.getByRole("button", { name: /Kos Melati 12/ })).toHaveAttribute("aria-current", "true");
  await sheet.getByRole("button", { name: /Kos Kenanga/ }).click();
  await expect(page).toHaveURL(/\/tenant$/);
  // A tenant who moved out yesterday: no "Your room".
  await expect(page.getByRole("heading", { level: 2, name: "Your room" })).toHaveCount(0);

  // The moved-out Home has no Account, so it switches from here, and the tab bar comes back.
  await page.getByRole("button", { name: /^Switch place/ }).click();
  await sheet.getByRole("button", { name: /Kos Melati 12/ }).click();
  await expect(page).toHaveURL(/\/owner$/);
  await expect(tabs(page).getByRole("link")).toHaveCount(4);
  await page.goto("/owner/account");
  await page.getByRole("button", { name: /^Switch place/ }).click();
  await sheet.getByRole("button", { name: /Kos Kenanga/ }).click();
  await expect(page).toHaveURL(/\/tenant$/);

  await page.goto("/choose-place");
  const rows = page.getByRole("button", { name: /Kos (Kenanga|Melati 12)/ });
  // Last used first.
  await expect(rows).toHaveCount(2);
  await expect(rows.first()).toContainText("Kos Kenanga");
  await expect(rows.first()).toContainText("Tenant");
  await expect(rows.nth(1)).toContainText("Owner");
  await rows.nth(1).click();
  await expect(page).toHaveURL(/\/owner$/);
});
