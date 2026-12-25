import { expect, type Page, test } from "@playwright/test";
import { ownIp } from "./flows";

test.use({ viewport: { width: 390, height: 844 }, reducedMotion: "reduce" });
test.beforeEach(({ page }) => ownIp(page));

async function showsPrivacy(page: Page): Promise<void> {
  await expect(page).toHaveURL(/\/privacy$/);
  await expect(page.getByRole("heading", { level: 1, name: "Privacy" })).toBeVisible();
  await expect(page.getByRole("link", { name: "hunikos.app@gmail.com" })).toHaveAttribute("href", "mailto:hunikos.app@gmail.com");
}

test("Privacy opens signed out, from the foot of sign in, and fits 390px", async ({ page }) => {
  await page.goto("/sign-in");
  await page.getByRole("link", { name: "Privacy" }).click();
  await showsPrivacy(page);
  await expect(page.getByRole("heading", { level: 2 })).toHaveText(["What Huni keeps", "Signing in with Google", "Why", "Who sees it", "Services Huni uses", "The demo", "After you leave", "Questions"]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
  // Google's reviewers and crawlers open it directly.
  expect((await page.request.get("/privacy", { maxRedirects: 0 })).status()).toBe(200);
});

for (const [row, home] of [
  ["As a tenant", "/tenant"],
  ["As an owner", "/owner"],
  ["As a caretaker", "/caretaker"],
] as const) {
  test(`${row.toLowerCase()}, Privacy opens from Account`, async ({ page }) => {
    await page.goto("/sign-in");
    await page.getByRole("button", { name: new RegExp(`^${row}`) }).click();
    await expect(page).toHaveURL(new RegExp(`${home}$`), { timeout: 20_000 });
    await page.goto(`${home}/account`);
    await page.getByRole("link", { name: "Privacy" }).click();
    await showsPrivacy(page);
  });
}
