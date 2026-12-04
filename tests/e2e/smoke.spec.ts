import { expect, test } from "@playwright/test";

test("the built app serves the home page", async ({ page }) => {
  const response = await page.goto("/");
  expect(response?.status()).toBe(200);
  await expect(page.locator("main")).toBeAttached();
});
