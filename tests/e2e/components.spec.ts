import { expect, test } from "@playwright/test";

/**
 * /dev/components at the smallest phone we design for (390px): every component,
 * in both themes, with English and Indonesian-length text, a 60-character kos name and an
 * eight-digit amount, stays inside its panel and keeps 44px tap targets.
 */
test.use({ viewport: { width: 390, height: 844 } });

const panels = (["light", "dark"] as const).flatMap((theme) => (["en", "id"] as const).map((lang) => ({ theme, lang })));

for (const { theme, lang } of panels) {
  test.describe(`${theme} ${lang} panel`, () => {
    test.beforeEach(async ({ page }) => {
      await page.goto("/dev/components");
    });

    test("nothing overflows the panel", async ({ page }) => {
      const overflowing = await page.getByTestId(`panel-${theme}-${lang}`).evaluate((panel) => {
        const edge = panel.getBoundingClientRect().right + 0.5;
        return [...panel.querySelectorAll<HTMLElement>("*")]
          .filter((el) => el.getBoundingClientRect().right > edge)
          .map((el) => `${el.tagName.toLowerCase()}.${el.className}`.slice(0, 120));
      });
      expect(overflowing).toEqual([]);
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
    });

    test("every link and button is at least 44px tall and wide", async ({ page }) => {
      const small = await page.getByTestId(`panel-${theme}-${lang}`).evaluate((panel) =>
        [...panel.querySelectorAll<HTMLElement>("a, button, label:has(input[type=radio])")]
          .map((el) => ({ el, r: el.getBoundingClientRect() }))
          .filter(({ r }) => r.height < 44 || r.width < 44)
          .map(({ el, r }) => `${el.textContent?.trim() || el.getAttribute("aria-label")} ${r.width}x${r.height}`),
      );
      expect(small).toEqual([]);
    });

    test("uses its own theme's colours", async ({ page }) => {
      const bg = await page.getByTestId(`panel-${theme}-${lang}`).evaluate((el) => getComputedStyle(el).backgroundColor);
      expect(bg).toBe(theme === "light" ? "rgb(243, 244, 246)" : "rgb(11, 12, 13)");
    });

    test("text fields use 16px text so iOS doesn't zoom", async ({ page }) => {
      const sizes = await page
        .getByTestId(`panel-${theme}-${lang}`)
        .locator("input:not([type=radio])")
        .evaluateAll((inputs) => inputs.map((i) => getComputedStyle(i).fontSize));
      expect(sizes.length).toBeGreaterThan(0);
      for (const size of sizes) expect(size).toBe("16px");
    });

    test("the password toggle shows the password and says so", async ({ page }) => {
      const panel = page.getByTestId(`panel-${theme}-${lang}`);
      const field = panel.locator("input[autocomplete=new-password]");
      const toggle = panel.getByRole("button", { name: "Show password" });
      await expect(field).toHaveAttribute("type", "password");
      await toggle.click();
      await expect(field).toHaveAttribute("type", "text");
      await expect(toggle).toHaveAttribute("aria-pressed", "true");
      await expect(field).toHaveAttribute("aria-invalid", "true");
      const describedBy = (await field.getAttribute("aria-describedby")) ?? "";
      expect(describedBy).toContain("-error");
    });

    test("the theme choice is a radio group", async ({ page }) => {
      const panel = page.getByTestId(`panel-${theme}-${lang}`);
      const radios = panel.getByRole("radio");
      await expect(radios).toHaveCount(3);
      await radios.nth(2).check({ force: true });
      await expect(radios.nth(2)).toBeChecked();
    });
  });
}
