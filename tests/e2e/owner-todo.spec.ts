import { expect, type Page, test } from "@playwright/test";
import { ownerWithKos, ownIp } from "./flows";

/**
 * Owner Home's first-day steps for a new owner, and To do on Home and in the
 * Inbox on a fresh demo, where Budi in 2D has sent a notice and Agus waits on
 * a decision for 2C, both at Kos Anggrek.
 */
test.use({ reducedMotion: "reduce" });
test.beforeEach(({ page }) => ownIp(page));

const section = (page: Page, title: string) => page.locator("section", { has: page.getByRole("heading", { level: 2, name: title, exact: true }) });
// A write, its redirect and the next page each reach Neon in Singapore, which under the full suite's load can pass expect's default.
const title = (page: Page, text: string) => expect(page.getByRole("heading", { level: 1, name: text, exact: true })).toBeVisible({ timeout: 20_000 });

test("a new owner's first-day steps have buttons where the screen exists, and Invite tenants waits for rooms", async ({ page }) => {
  await ownerWithKos(page, "todo-first-day");
  const steps = section(page, "Get set up");
  await expect(steps.getByRole("link", { name: "Invite tenants" })).toHaveCount(0);
  await expect(steps.getByRole("link", { name: "Set up billing" })).toHaveCount(0);
  await expect(steps.getByRole("link", { name: "Add a caretaker" })).toHaveText("Invite");
  await expect(section(page, "To do")).toHaveCount(0);

  await steps.getByRole("link", { name: "Add rooms" }).click();
  await expect(page).toHaveURL(/\/owner\/rooms\/new\?kos=/);
  await page.goBack();
  await section(page, "Get set up").getByRole("link", { name: "Add a caretaker" }).click();
  await title(page, "Invite a caretaker");
  await expect(page.getByText("Kos Melati 12")).toBeVisible();
});

test("To do on Home and in the Inbox opens the notice to confirm and the move request to decide", async ({ page }) => {
  test.slow();
  await page.goto("/sign-in");
  await page.getByRole("button", { name: /^As an owner/ }).click();
  await expect(page).toHaveURL(/\/owner$/, { timeout: 20_000 });

  const todo = section(page, "To do");
  await expect(section(page, "Get set up")).toHaveCount(0);
  await expect(todo).toContainText("Budi is moving out");
  await expect(todo).toContainText(/Kos Anggrek\. 2D, last day /);
  await expect(todo.getByRole("link", { name: /^Agus wants to move to 2C/ })).toBeVisible();

  await todo.getByRole("link", { name: /^Budi .* is moving out$/ }).click();
  await title(page, "Move-out notice");
  await page.goBack();

  await page.getByRole("link", { name: "Inbox" }).click();
  await title(page, "Inbox");
  await expect(page.getByText("Budi is moving out")).toBeVisible();
  await page.getByRole("link", { name: /^Agus wants to move to 2C/ }).click();
  await title(page, "Move request");
});
