import { type BrowserContext, expect, type Page, test } from "@playwright/test";
import { deleteDemoOrg, demoOrgOf, signDemoCookie } from "./demo-db";
import { ownIp } from "./flows";

/**
 * The demo: each "Try the demo" row opens a fresh copy on the right home, one
 * copy per browser for every role, "See this demo as", "Start a fresh demo",
 * tampered and expired cookies, an org deleted mid-session, and the launch
 * limit and live demo cap.
 */
test.use({ reducedMotion: "reduce" });
test.beforeEach(({ page }) => ownIp(page));

const HOMES = [
  { row: "As a tenant", path: "/tenant", greeting: "Hi, Rani", tabs: ["Home", "Bills", "Board", "Kos"] },
  { row: "As an owner", path: "/owner", greeting: "Hi, Sari", tabs: ["Home", "Money", "Rooms", "Board"] },
  { row: "As a caretaker", path: "/caretaker", greeting: "Hi, Joko", tabs: ["Today", "Requests", "Rooms", "Board"] },
] as const;

async function demoCookie(context: BrowserContext): Promise<string | undefined> {
  return (await context.cookies()).find((c) => c.name === "huni_demo")?.value;
}

/** A clone is many writes to Neon, which takes seconds from CI's runners. Allow for it from tap to home. */
async function openRow(page: Page, row: string, path: string): Promise<void> {
  await page.getByRole("button", { name: new RegExp(`^${row}`) }).click();
  await expect(page).toHaveURL(new RegExp(`${path}$`), { timeout: 20_000 });
}

async function signOut(page: Page): Promise<void> {
  await page.getByRole("link", { name: "Account" }).click();
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page).toHaveURL(/\/sign-in$/);
}

for (const scheme of ["light", "dark"] as const) {
  for (const home of HOMES) {
    test(`"${home.row}" opens a fresh demo on its home, in ${scheme}`, async ({ page, context }) => {
      await page.emulateMedia({ colorScheme: scheme });
      await page.goto("/sign-in");
      await expect(page.getByRole("heading", { level: 2, name: "Try the demo" })).toBeVisible();
      await openRow(page, home.row, home.path);
      expect(await demoCookie(context)).toBeTruthy();
      await expect(page.locator("html")).toHaveAttribute("data-theme", scheme);
      await expect(page.getByRole("heading", { level: 1, name: home.greeting })).toBeVisible();
      await expect(page.getByRole("navigation", { name: "Main" }).getByRole("link")).toHaveText([...home.tabs]);
    });
  }
}

test("another role after signing out, and See this demo as, stay in the same demo", async ({ page, context }) => {
  await page.goto("/sign-in");
  await openRow(page, "As a tenant", "/tenant");
  const demo = await demoCookie(context);

  await signOut(page);
  await expect(page.getByRole("heading", { level: 2, name: "Continue your demo" })).toBeVisible();
  await expect(page.getByText(/^You started this demo at \d{2}:\d{2}\./)).toBeVisible();
  await openRow(page, "As an owner", "/owner");
  expect(await demoCookie(context)).toBe(demo);
  // Ibu Sari's demo has two kos.
  await expect(page.getByRole("group", { name: "Kos" })).toBeVisible();

  await page.getByRole("link", { name: "Account" }).click();
  // Demo users: no email row, and the other two roles to switch to.
  await expect(page.getByText("Email", { exact: true })).toHaveCount(0);
  const seeAs = page.locator("section", { has: page.getByRole("heading", { name: "See this demo as" }) });
  await expect(seeAs.getByRole("button")).toHaveText(["Caretaker", "Tenant"]);
  await seeAs.getByRole("button", { name: "Caretaker" }).click();
  await expect(page).toHaveURL(/\/caretaker$/, { timeout: 20_000 });
  await expect(page.getByRole("heading", { level: 1, name: "Hi, Joko" })).toBeVisible();
  expect(await demoCookie(context)).toBe(demo);
});

test("Start a fresh demo makes a new copy, and the old one is out of reach", async ({ page, context }) => {
  test.slow();
  await page.goto("/sign-in");
  await openRow(page, "As an owner", "/owner");
  const first = await demoCookie(context);

  // From Account: a new copy, as the same role.
  await page.getByRole("link", { name: "Account" }).click();
  await page.getByRole("button", { name: /^Start a fresh demo/ }).click();
  const sheet = page.getByRole("dialog", { name: "Start a fresh demo?" });
  await sheet.getByRole("button", { name: "Keep my demo" }).click();
  await expect(sheet).toHaveCount(0);
  await page.getByRole("button", { name: /^Start a fresh demo/ }).click();
  await sheet.getByRole("button", { name: "Start fresh" }).click();
  await expect(page).toHaveURL(/\/owner$/, { timeout: 20_000 });
  const second = await demoCookie(context);
  expect(second).toBeTruthy();
  expect(second).not.toBe(first);

  // From sign-in: a new copy again, as the tenant.
  await signOut(page);
  await page.getByRole("button", { name: /^Start a fresh demo/ }).click();
  await page.getByRole("dialog", { name: "Start a fresh demo?" }).getByRole("button", { name: "Start fresh" }).click();
  await expect(page).toHaveURL(/\/tenant$/, { timeout: 20_000 });
  const third = await demoCookie(context);
  expect(third).not.toBe(second);
  expect(third).not.toBe(first);
});

test("a tampered demo cookie counts as no demo and leads to a fresh copy", async ({ page, context, baseURL }) => {
  await page.goto("/sign-in");
  await openRow(page, "As a tenant", "/tenant");
  const real = (await demoCookie(context))!;
  await signOut(page);

  const tampered = `${real.slice(0, -2)}${real.endsWith("AA") ? "BB" : "AA"}`;
  await context.addCookies([{ name: "huni_demo", value: tampered, url: baseURL!, httpOnly: true }]);
  await page.goto("/sign-in");
  await expect(page.getByRole("heading", { level: 2, name: "Try the demo" })).toBeVisible();
  await openRow(page, "As a tenant", "/tenant");
  const fresh = await demoCookie(context);
  expect(fresh).not.toBe(tampered);
  expect(fresh).not.toBe(real);
});

test("past five launches from one connection, the rows say so and offer Try again", async ({ page, context }) => {
  for (let launch = 0; launch < 5; launch += 1) {
    await context.clearCookies();
    await page.goto("/sign-in");
    await openRow(page, "As a tenant", "/tenant");
  }
  await context.clearCookies();
  await page.goto("/sign-in");
  await page.getByRole("button", { name: /^As a tenant/ }).click();
  await expect(page.getByText("Too many demos from this connection. Try again in 10 minutes.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Try again" })).toBeVisible();
  await expect(page).toHaveURL(/\/sign-in$/);
});

test("an expired demo cookie shows Demo ended, and a row there starts a fresh copy, never the old org", async ({ page, context, baseURL }) => {
  await page.goto("/sign-in");
  await openRow(page, "As a tenant", "/tenant");
  const oldOrg = demoOrgOf((await demoCookie(context))!);
  await signOut(page);

  // Correctly signed, naming a demo org that still exists, but past its time.
  await context.addCookies([{ name: "huni_demo", value: signDemoCookie(oldOrg, new Date(Date.now() - 60_000)), url: baseURL!, httpOnly: true }]);
  await page.goto("/sign-in");
  await expect(page).toHaveURL(/\/demo-ended$/);
  await expect(page.getByText("Your last demo ended after 24 hours. Pick a role to start a fresh one.")).toBeVisible();
  await openRow(page, "As a tenant", "/tenant");
  expect(demoOrgOf((await demoCookie(context))!)).not.toBe(oldOrg);
});

test("an org deleted mid-session shows Demo ended, and a row there starts a fresh copy", async ({ page, context }) => {
  await page.goto("/sign-in");
  await openRow(page, "As an owner", "/owner");
  const oldOrg = demoOrgOf((await demoCookie(context))!);
  const removeUsers = await deleteDemoOrg(oldOrg);
  try {
    await page.reload();
    await expect(page).toHaveURL(/\/demo-ended$/);
    await expect(page.getByText("Your last demo ended after 24 hours. Pick a role to start a fresh one.")).toBeVisible();
    await openRow(page, "As an owner", "/owner");
    expect(demoOrgOf((await demoCookie(context))!)).not.toBe(oldOrg);
  } finally {
    await removeUsers();
  }
});

test("at the live demo cap, the rows say so and offer Try again", async ({ page }) => {
  // The second web server runs with DEMO_MAX_LIVE_DEMOS=0 (playwright.config.ts).
  const capServer = `http://localhost:${Number(process.env.PORT ?? 3000) + 1}`;
  await page.goto(`${capServer}/sign-in`);
  await page.getByRole("button", { name: /^As a tenant/ }).click();
  await expect(page.getByText("Lots of people are trying Huni right now. Try again in a few minutes.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Try again" })).toBeVisible();
  await expect(page).toHaveURL(`${capServer}/sign-in`);
});
