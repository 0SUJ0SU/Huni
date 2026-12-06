import { expect, test } from "@playwright/test";

const html = (page: import("@playwright/test").Page) => page.locator("html");
const bodyBackground = (page: import("@playwright/test").Page) =>
  page.evaluate(() => getComputedStyle(document.body).backgroundColor);

test.describe("theme", () => {
  test("follows the system when signed out with no cookie", async ({ page }) => {
    await page.emulateMedia({ colorScheme: "dark" });
    await page.goto("/");
    await expect(html(page)).toHaveAttribute("data-theme", "dark");
    expect(await bodyBackground(page)).toBe("rgb(11, 12, 13)");

    await page.emulateMedia({ colorScheme: "light" });
    await expect(html(page)).toHaveAttribute("data-theme", "light");
    expect(await bodyBackground(page)).toBe("rgb(243, 244, 246)");
  });

  test("the cookie pins a theme when signed out", async ({ page, context, baseURL }) => {
    await context.addCookies([{ name: "huni_theme", value: "light", url: baseURL! }]);
    await page.emulateMedia({ colorScheme: "dark" });
    await page.goto("/");
    await expect(html(page)).toHaveAttribute("data-theme", "light");
    await expect(html(page)).toHaveAttribute("data-theme-pref", "light");
  });

  test("sets the theme before the first paint", async ({ page }) => {
    await page.emulateMedia({ colorScheme: "dark" });
    // Record the theme at the first point the body exists, before anything paints.
    await page.addInitScript(() => {
      new MutationObserver((_, observer) => {
        if (!document.body) return;
        (window as unknown as { firstTheme?: string }).firstTheme = document.documentElement.dataset.theme;
        observer.disconnect();
      }).observe(document, { childList: true, subtree: true });
    });
    await page.goto("/");
    expect(await page.evaluate(() => (window as unknown as { firstTheme?: string }).firstTheme)).toBe("dark");
  });

  test("loads both fonts with tabular numbers", async ({ page }) => {
    await page.goto("/");
    const style = await page.evaluate(() => {
      const css = getComputedStyle(document.body);
      return { family: css.fontFamily, numeric: css.fontVariantNumeric };
    });
    expect(style.family).toMatch(/Instrument Sans/);
    expect(style.numeric).toBe("tabular-nums");
    const display = await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue("--font-bricolage"));
    expect(display).toMatch(/Bricolage Grotesque/);
  });
});
