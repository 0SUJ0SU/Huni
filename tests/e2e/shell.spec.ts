import { expect, type Page, test } from "@playwright/test";
import { ownerWithKos, ownIp, PASSWORD } from "./flows";

/**
 * The role shells (spec section 10): tab bars, headers, Inbox, Account and
 * role routing, as a new owner. Tenant and caretaker shells are covered with
 * the demo logins.
 */
test.use({ reducedMotion: "reduce" });
test.beforeEach(({ page }) => ownIp(page));

test("owner home: greeting, first-day list and a tab bar with four tabs", async ({ page }) => {
  await ownerWithKos(page, "shell-tabs");
  await expect(page.getByRole("heading", { level: 1, name: "Hi, Sari" })).toBeVisible();
  // One kos: no switcher.
  await expect(page.getByRole("group", { name: "Kos" })).toHaveCount(0);
  const steps = page.locator("section", { has: page.getByRole("heading", { name: "Get set up" }) });
  await expect(steps).toContainText("Add your kos");
  await expect(steps).toContainText("Done");
  await expect(steps).toContainText("Kos Melati 12");

  const tabs = page.getByRole("navigation", { name: "Main" });
  await expect(tabs.getByRole("link")).toHaveText(["Home", "Money", "Rooms", "Board"]);
  await expect(tabs.getByRole("link", { name: "Home" })).toHaveAttribute("aria-current", "page");

  await tabs.getByRole("link", { name: "Money" }).click();
  await expect(page).toHaveURL(/\/owner\/money$/);
  await expect(page.getByRole("heading", { level: 1, name: "Money" })).toBeVisible();
  await expect(tabs.getByRole("link", { name: "Money" })).toHaveAttribute("aria-current", "page");

  await tabs.getByRole("link", { name: "Rooms" }).click();
  await expect(page.getByRole("heading", { level: 2, name: "No rooms in Kos Melati 12" })).toBeVisible();

  await tabs.getByRole("link", { name: "Board" }).click();
  await expect(page.getByRole("heading", { level: 2, name: "No posts yet" })).toBeVisible();
});

test("another role's pages send the owner to their own home", async ({ page }) => {
  await ownerWithKos(page, "shell-routing");
  for (const path of ["/tenant", "/tenant/bills", "/caretaker/rooms", "/caretaker/account"]) {
    await page.goto(path);
    await expect(page).toHaveURL(/\/owner$/);
  }
});

test("inbox: To do and Updates, each with its empty state", async ({ page }) => {
  await ownerWithKos(page, "shell-inbox");
  await page.getByRole("link", { name: "Inbox" }).click();
  await expect(page).toHaveURL(/\/owner\/inbox$/);
  const views = page.getByRole("navigation", { name: "Inbox" });
  await expect(views.getByRole("link", { name: "To do" })).toHaveAttribute("aria-current", "page");
  await expect(page.getByRole("heading", { level: 2, name: "You're all caught up" })).toBeVisible();
  await views.getByRole("link", { name: "Updates" }).click();
  await expect(page).toHaveURL(/tab=updates/);
  await expect(page.getByRole("heading", { level: 2, name: "No updates yet" })).toBeVisible();
  await page.getByRole("link", { name: "Back" }).click();
  await expect(page).toHaveURL(/\/owner$/);
});

test("account: change the name, pick a theme that sticks, and sign out", async ({ page }) => {
  const email = await ownerWithKos(page, "shell-account");
  await page.getByRole("link", { name: "Account" }).click();
  await expect(page).toHaveURL(/\/owner\/account$/);
  await expect(page.getByText(email, { exact: true })).toBeVisible();
  // One membership: nothing to switch to. Not a demo: no demo rows.
  await expect(page.getByText("Switch place")).toHaveCount(0);
  await expect(page.getByText("See this demo as")).toHaveCount(0);

  await page.getByRole("button", { name: /^Name/ }).click();
  const sheet = page.getByRole("dialog", { name: "Change your name" });
  const field = sheet.getByLabel("Name");
  await field.fill("   ");
  await sheet.getByRole("button", { name: "Save" }).click();
  await expect(field).toHaveAccessibleDescription("Enter your name");
  await field.fill("Ibu Sari Wijaya");
  await sheet.getByRole("button", { name: "Save" }).click();
  await expect(sheet).toHaveCount(0);
  await expect(page.getByRole("button", { name: /^Name/ })).toContainText("Ibu Sari Wijaya");

  const theme = page.getByRole("group", { name: "Theme" });
  await theme.getByText("Dark", { exact: true }).click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await expect(theme.getByRole("radio", { name: "Dark" })).toBeChecked();
  // Saved on the user: a reload keeps it, and the cookie keeps it after sign-out.
  await expect.poll(async () => (await page.context().cookies()).find((c) => c.name === "huni_theme")?.value).toBe("dark");
  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("data-theme-pref", "dark");

  await page.getByRole("link", { name: "Back" }).click();
  // The greeting skips the honorific.
  await expect(page.getByRole("heading", { level: 1, name: "Hi, Sari" })).toBeVisible();

  await page.getByRole("link", { name: "Account" }).click();
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page).toHaveURL(/\/sign-in$/);
  await expect(page.locator("html")).toHaveAttribute("data-theme-pref", "dark");
  await page.goto("/owner");
  // Signed out: sign-in, keeping the page that was asked for.
  await expect(page).toHaveURL(/\/sign-in\?next=%2Fowner$/);
});

async function signOutThenOpen(page: Page, path: string): Promise<void> {
  await page.getByRole("link", { name: "Account" }).click();
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page).toHaveURL(/\/sign-in$/);
  await page.goto(path);
}

async function signInWithEmail(page: Page, email: string): Promise<void> {
  await page.getByRole("link", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/sign-in\/email\?next=/);
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(PASSWORD);
  await page.getByRole("button", { name: "Sign in" }).click();
}

test("a page asked for while signed out opens after signing in", async ({ page }) => {
  const email = await ownerWithKos(page, "shell-next");
  await signOutThenOpen(page, "/owner/inbox?tab=updates");
  await expect(page).toHaveURL(/\/sign-in\?next=%2Fowner%2Finbox%3Ftab%3Dupdates$/);
  await signInWithEmail(page, email);
  await expect(page).toHaveURL(/\/owner\/inbox\?tab=updates$/);
  await expect(page.getByRole("heading", { level: 2, name: "No updates yet" })).toBeVisible();
});

test("another role's page asked for while signed out gives way to the person's own home", async ({ page }) => {
  const email = await ownerWithKos(page, "shell-next-other");
  await signOutThenOpen(page, "/tenant/bills");
  await expect(page).toHaveURL(/\/sign-in\?next=%2Ftenant%2Fbills$/);
  await signInWithEmail(page, email);
  await expect(page).toHaveURL(/\/owner$/);
});

test("a path that doesn't exist says so and leads home", async ({ page }) => {
  const response = await page.goto("/owner/nothing-here");
  expect(response?.status()).toBe(404);
  await expect(page.getByRole("heading", { level: 1, name: "This page doesn't exist" })).toBeVisible();
  await page.getByRole("link", { name: "Go home" }).click();
  await expect(page).toHaveURL(/\/sign-in$/);
});

test("going offline shows when the page was saved, under the header, and coming back clears it", async ({ page, context }) => {
  await ownerWithKos(page, "shell-offline");
  const note = page.getByRole("status").filter({ hasText: "You're offline" });
  await expect(note).toHaveCount(0);
  await context.setOffline(true);
  await expect(note).toHaveText(/^You're offline\. Saved at \d{2}:\d{2}$/);
  await expect(page.locator("header").getByText(/You're offline/)).toBeVisible();
  await context.setOffline(false);
  await expect(note).toHaveCount(0);
});
