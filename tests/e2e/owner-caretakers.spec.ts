import { expect, type Page, test } from "@playwright/test";
import { ownIp } from "./flows";

/**
 * The owner's caretakers, on a fresh demo: Pak Joko looks after Kos Anggrek
 * and Bu Ani Kos Melati.
 */
test.use({ reducedMotion: "reduce" });
test.beforeEach(({ page }) => ownIp(page));

const section = (page: Page, title: string) => page.locator("section", { has: page.getByRole("heading", { level: 2, name: title, exact: true }) });
// A write, its redirect and the next page each reach Neon in Singapore, which under the full suite's load can pass expect's default.
const title = (page: Page, text: string) => expect(page.getByRole("heading", { level: 1, name: text, exact: true })).toBeVisible({ timeout: 20_000 });

async function ownerOnCaretakers(page: Page): Promise<void> {
  await page.goto("/sign-in");
  await page.getByRole("button", { name: /^As an owner/ }).click();
  await expect(page).toHaveURL(/\/owner$/, { timeout: 20_000 });
  await page.goto("/owner/account");
  await title(page, "Account");
  await expect(section(page, "Your kos").getByRole("link")).toContainText(["Kos Anggrek", "Kos Melati", "Add a kos"]);
  await section(page, "People").getByRole("link", { name: /^Caretakers Bu Ani and Pak Joko/ }).click();
  await title(page, "Caretakers");
}

test("Account leads to Caretakers, a toggle saves, and a caretaker gets a second kos and is then removed", async ({ page }) => {
  test.slow();
  await ownerOnCaretakers(page);
  await expect(page.getByRole("link", { name: /^Bu Ani Kos Melati/ })).toBeVisible();
  await expect(page.getByRole("link", { name: /^Pak Joko Kos Anggrek/ })).toBeVisible();

  const melati = section(page, "At Kos Melati, caretakers can");
  const broadcasts = melati.getByRole("switch", { name: "Send urgent broadcasts" });
  await expect(broadcasts).toHaveAttribute("aria-checked", "true");
  await broadcasts.click();
  await expect(broadcasts).toHaveAttribute("aria-checked", "false");
  // The switch saves as it moves, so wait for the save before reading the page again.
  await page.waitForLoadState("networkidle");
  await page.reload();
  await expect(section(page, "At Kos Melati, caretakers can").getByRole("switch", { name: "Send urgent broadcasts" })).toHaveAttribute("aria-checked", "false");
  await expect(section(page, "At Kos Anggrek, caretakers can").getByRole("switch", { name: "Send urgent broadcasts" })).toHaveAttribute("aria-checked", "true");

  await page.getByRole("link", { name: /^Pak Joko/ }).click();
  await title(page, "Pak Joko");
  await expect(page.getByRole("link", { name: "Call Pak Joko" })).toHaveAttribute("href", /^tel:\+62/);
  const looksAfter = section(page, "Looks after");
  await expect(looksAfter.getByRole("switch", { name: "Kos Anggrek" })).toHaveAttribute("aria-checked", "true");
  await looksAfter.getByRole("switch", { name: "Kos Melati" }).click();
  await expect(looksAfter.getByRole("switch", { name: "Kos Melati" })).toHaveAttribute("aria-checked", "true");
  await page.waitForLoadState("networkidle");
  await page.getByRole("link", { name: "Back" }).click();
  await title(page, "Caretakers");
  await expect(page.getByRole("link", { name: /^Pak Joko Kos Anggrek and Kos Melati/ })).toBeVisible();

  await page.getByRole("link", { name: /^Pak Joko/ }).click();
  await title(page, "Pak Joko");
  await page.getByRole("button", { name: "Remove Pak Joko" }).click();
  await page.getByRole("dialog", { name: "Remove Pak Joko?" }).getByRole("button", { name: "Remove caretaker" }).click();
  await title(page, "Caretakers");
  await expect(page.getByRole("link", { name: /^Pak Joko/ })).toHaveCount(0);
  await expect(page.getByRole("link", { name: /^Bu Ani/ })).toBeVisible();
});

test("a caretaker code for the kos picked, found again on Caretakers, then cancelled", async ({ page }) => {
  test.slow();
  await ownerOnCaretakers(page);

  await page.getByRole("link", { name: "Invite a caretaker" }).click();
  await title(page, "Invite a caretaker");
  await page.getByRole("group", { name: "Kos" }).getByText("Kos Melati", { exact: true }).click();
  await page.getByRole("button", { name: "Make invite code" }).click();
  await expect(page).toHaveURL(/\/owner\/invites\//, { timeout: 20_000 });
  await title(page, "Invite a caretaker");
  await expect(page.getByText("Caretaker code")).toBeVisible();
  await expect(page.getByText(/^For one person\. Works once, until /)).toBeVisible();
  await expect(page.getByLabel("Move-in date")).toHaveCount(0);
  await expect(page.getByText(/shows as Reserved/)).toHaveCount(0);

  await page.getByRole("link", { name: "Back" }).click();
  await title(page, "Caretakers");
  await page.getByRole("link", { name: /^Open code for Kos Melati/ }).click();
  await title(page, "Invite a caretaker");

  await page.getByRole("button", { name: "Cancel code" }).click();
  await page.getByRole("dialog", { name: "Cancel this code?" }).getByRole("button", { name: "Cancel code" }).click();
  await title(page, "Caretakers");
  await expect(page.getByRole("link", { name: /^Open code for/ })).toHaveCount(0);
});
