import { expect, type Page, test } from "@playwright/test";
import { demoOrgOf, priceChangeReach } from "./demo-db";
import { ownIp } from "./flows";

/**
 * Room types and invite codes on a fresh demo's Kos Anggrek. Deluxe rooms: 7B
 * where Rani and Ayu share one stay, 8B with Nadia, 9A with Eko on its own
 * rent, 9B empty, and 8A reserved by hand.
 */
test.use({ reducedMotion: "reduce" });
test.beforeEach(({ page }) => ownIp(page));

// A write, its redirect and the next page each reach Neon in Singapore, which under the full suite's load can pass expect's default.
const title = (page: Page, text: string) => expect(page.getByRole("heading", { level: 1, name: text, exact: true })).toBeVisible({ timeout: 20_000 });

async function ownerOnAnggrek(page: Page): Promise<void> {
  await page.goto("/sign-in");
  await page.getByRole("button", { name: /^As an owner/ }).click();
  await expect(page).toHaveURL(/\/owner$/, { timeout: 20_000 });
  await page.goto("/owner/rooms");
  const chip = page.getByRole("group", { name: "Kos" }).getByRole("button", { name: "Kos Anggrek", exact: true });
  await chip.click();
  await expect(chip).toHaveAttribute("aria-pressed", "true");
}

test("a new Deluxe price reaches current stays only, skips 9A's own rent, and notifies exactly those tenants", async ({ page, context }) => {
  test.slow();
  await ownerOnAnggrek(page);
  await page.getByRole("link", { name: /^Room types/ }).click();
  await title(page, "Room types");
  await page.getByRole("link", { name: /^Deluxe\b(?! plus)/ }).click();
  await title(page, "Deluxe");

  await page.getByLabel("New price").fill("1900000");
  await expect(page.getByText(/^New tenants pay Rp1\.900\.000 straight away\. The 3 people living in Deluxe rooms pay it from/)).toBeVisible();
  await expect(page.getByText("9A keeps its own rent.")).toBeVisible();
  await expect(page.getByLabel("They pay it from")).toBeVisible();
  await page.getByRole("button", { name: "Save and notify 3 tenants" }).click();
  await title(page, "Room types");
  await expect(page.getByRole("link", { name: /^Deluxe\b(?! plus)/ })).toContainText("Rp1.900.000");

  const demo = (await context.cookies()).find((c) => c.name === "huni_demo");
  const reach = await priceChangeReach(demoOrgOf(demo!.value), 1_900_000);
  expect(reach.rooms).toEqual(["7B", "8B"]);
  expect(reach.told).toEqual(["Ayu Kartika", "Nadia Safitri", "Rani Pratiwi"]);
});

test("a tenant code made for an empty room, made again with the old one stopped, then cancelled", async ({ page }) => {
  test.slow();
  await ownerOnAnggrek(page);
  await page.getByRole("link", { name: /^9B\b/ }).click();
  await title(page, "Room 9B");
  await page.getByRole("link", { name: "Invite a tenant" }).click();
  await title(page, "Invite to 9B");
  await page.getByRole("button", { name: "Make invite code" }).click();
  await expect(page).toHaveURL(/\/owner\/invites\//, { timeout: 20_000 });

  const qr = page.getByRole("img", { name: /^QR code for / });
  const codeOf = async () => (await qr.getAttribute("aria-label"))!.replace("QR code for ", "");
  const first = await codeOf();
  await expect(page.getByText(first, { exact: true })).toBeVisible();
  await expect(page.getByText("Room 9B shows as Reserved until the code is used or cancelled.")).toBeVisible();
  const firstUrl = page.url();

  await page.getByRole("button", { name: /^Make a new code/ }).click();
  await expect(page).not.toHaveURL(firstUrl, { timeout: 20_000 });
  const second = await codeOf();
  expect(second).not.toBe(first);
  await page.goto(firstUrl);
  await expect(page.getByText("This code was cancelled.")).toBeVisible();

  await page.goBack();
  await expect(page.getByText(second, { exact: true })).toBeVisible();

  // Prints on one A6 page, 105 by 148 mm in points.
  const invite = page.url();
  await page.goto(`${invite}/print`);
  await expect(page.getByText(second, { exact: true })).toBeVisible();
  const pages = (await page.pdf({ preferCSSPageSize: true })).toString("latin1").match(/\/MediaBox\s*\[[^\]]*\]/g)!.map((box) => box.match(/[\d.]+/g)!.map(Number));
  expect(pages).toHaveLength(1);
  expect(Math.abs(pages[0]![2]! - 297.6)).toBeLessThan(2);
  expect(Math.abs(pages[0]![3]! - 419.5)).toBeLessThan(2);
  await page.goto(invite);
  await page.getByRole("button", { name: "Cancel code" }).click();
  await page.getByRole("dialog", { name: "Cancel this code?" }).getByRole("button", { name: "Cancel code" }).click();
  await title(page, "Room 9B");
  await expect(page.getByRole("link", { name: new RegExp(`^${second}`) })).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Invite a tenant" })).toBeVisible();
});
