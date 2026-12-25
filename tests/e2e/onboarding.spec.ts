import { expect, test } from "@playwright/test";
import { confirmedUser, ownIp } from "./flows";

/**
 * Onboarding: No kos yet, Set up your kos, Choose a place.
 */
test.use({ reducedMotion: "reduce" });
test.beforeEach(({ page }) => ownIp(page));

test("no kos yet greets by first name, shows the account, and leads to joining with a code", async ({ page }) => {
  const email = await confirmedUser(page, "start");
  await expect(page.getByRole("heading", { level: 1, name: "Welcome, Sari" })).toBeVisible();
  await expect(page.getByRole("link", { name: /I own a kos/ })).toBeVisible();
  await expect(page.getByText(email, { exact: true })).toBeVisible();
  await page.getByRole("link", { name: /I have a code from my kos/ }).click();
  await expect(page).toHaveURL(/\/join$/);
  await expect(page.getByRole("heading", { level: 1, name: "Join your kos" })).toBeVisible();
  await page.goBack();

  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page).toHaveURL(/\/sign-in$/);
  await page.goto("/start");
  await expect(page).toHaveURL(/\/sign-in$/);
});

test("set up your kos: errors, the time zone follows the address until picked, then owner home", async ({ page }) => {
  await confirmedUser(page, "setup");
  await page.getByRole("link", { name: /I own a kos/ }).click();
  await expect(page).toHaveURL(/\/start\/kos$/);
  await expect(page.getByRole("heading", { level: 1, name: "Set up your kos" })).toBeVisible();

  const zones = page.getByRole("group", { name: "Time zone" });
  await expect(zones.getByRole("radio", { name: /WIB/ })).toBeChecked();
  const hint = page.getByText("Picked from the address. Due dates and late fees follow it.");
  // No address yet, so nothing was picked from it.
  await expect(hint).toHaveCount(0);

  await page.getByRole("button", { name: "Create kos" }).click();
  const name = page.getByLabel("Kos name");
  await expect(name).toBeFocused();
  await expect(name).toHaveAccessibleDescription("Enter the kos name");

  const address = page.getByLabel("Address");
  // No place name in it yet.
  await address.fill("Jl. Raya No. 8");
  await expect(hint).toHaveCount(0);
  await address.fill("Jl. Raya Kuta No. 8, Badung, Bali");
  await expect(zones.getByRole("radio", { name: /WITA/ })).toBeChecked();
  await expect(hint).toBeVisible();
  await expect(zones).toHaveAccessibleDescription(/Picked from the address/);
  // Picking one by hand wins over the address from then on.
  await zones.getByText("WIT", { exact: true }).click();
  await expect(hint).toHaveCount(0);
  await address.fill("Jl. Melati No. 12, Tebet, Jakarta Selatan");
  await expect(zones.getByRole("radio", { name: /^WIT\b/ })).toBeChecked();
  // Arrow keys move the choice, like any radio group.
  await zones.getByRole("radio", { name: /^WIT\b/ }).focus();
  await page.keyboard.press("ArrowUp");
  await expect(zones.getByRole("radio", { name: /WITA/ })).toBeChecked();
  await expect(zones.getByRole("radio", { name: /WITA/ })).toBeFocused();
  await zones.getByText("WIB", { exact: true }).click();
  await expect(zones.getByRole("radio", { name: /WIB/ })).toBeChecked();

  await name.fill("Kos Melati 12");
  await page.getByRole("button", { name: "Create kos" }).click();
  await expect(page).toHaveURL(/\/owner$/);

  // Now a member: onboarding sends them home, and the chooser lists the one place.
  await page.goto("/start");
  await expect(page).toHaveURL(/\/owner$/);
  await page.goto("/choose-place");
  await expect(page.getByRole("heading", { level: 1, name: "Choose a place" })).toBeVisible();
  const row = page.getByRole("button", { name: /Kos Melati 12/ });
  await expect(row).toContainText("Owner");
  await row.click();
  await expect(page).toHaveURL(/\/owner$/);
});

test("the chooser sends someone with no place to no kos yet", async ({ page }) => {
  await confirmedUser(page, "chooser-empty");
  await page.goto("/choose-place");
  await expect(page).toHaveURL(/\/start$/);
});
