import { expect, test } from "@playwright/test";

const motionVar = (page: import("@playwright/test").Page, name: string) =>
  page.evaluate((n) => getComputedStyle(document.documentElement).getPropertyValue(n).trim(), name);

test.describe("motion fallbacks", () => {
  test("use the design system's timings", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "no-preference" });
    await page.goto("/");
    expect(await motionVar(page, "--motion-default-duration")).toBe("350ms");
    expect(await motionVar(page, "--motion-snappy-ease")).toBe("cubic-bezier(0.2, 0.9, 0.3, 1.2)");
    expect(await motionVar(page, "--motion-count-duration")).toBe("600ms");
  });

  test("become short cross-fades, and numbers final values, with reduced motion", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto("/");
    expect(await motionVar(page, "--motion-default-duration")).toBe("150ms");
    expect(await motionVar(page, "--motion-gentle-ease")).toBe("ease-out");
    expect(await motionVar(page, "--motion-count-duration")).toBe("0ms");
    expect(await motionVar(page, "--motion-fade-duration")).toBe("180ms");
  });
});
