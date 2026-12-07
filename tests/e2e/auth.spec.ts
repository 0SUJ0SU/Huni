import { expect, type Page, test } from "@playwright/test";
import { firstLink, latestMailTo } from "../../src/server/email/mail-log";

/**
 * The public auth screens (spec section 10): sign up, check your email,
 * sign in, forgot password and set a new password, with the mail log
 * standing in for the inbox.
 */
const PASSWORD = "correct horse battery";
const uniqueEmail = (label: string) => `e2e-${label}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}@example.com`;

async function mailLink(to: string, since: Date, subject: RegExp): Promise<string> {
  let link: string | undefined;
  await expect
    .poll(async () => {
      const mail = await latestMailTo(to, { since });
      link = mail && subject.test(mail.subject) ? firstLink(mail) : undefined;
      return link;
    })
    .toBeTruthy();
  return link!;
}

async function signUp(page: Page, email: string) {
  await page.goto("/sign-up");
  await page.getByLabel("Your name").fill("Sari Wulandari");
  await page.getByLabel("Email").fill(`  ${email.toUpperCase()} `);
  await page.getByLabel("Password", { exact: true }).fill(PASSWORD);
  await page.getByRole("button", { name: "Create an account" }).click();
  await expect(page).toHaveURL(/\/check-email$/);
}

test.use({ reducedMotion: "reduce" });

// Better Auth rate-limits sign-up and sign-in per IP; each test gets its own.
test.beforeEach(async ({ page }) => {
  const octet = () => Math.floor(Math.random() * 254) + 1;
  await page.setExtraHTTPHeaders({ "x-forwarded-for": `10.${octet()}.${octet()}.${octet()}` });
});

test("sign up, confirm by the emailed link, land in onboarding", async ({ page }) => {
  const email = uniqueEmail("signup");
  const since = new Date();
  await signUp(page, email);
  await expect(page.getByRole("heading", { level: 1, name: "Check your email" })).toBeVisible();
  // The email was trimmed and lower-cased.
  await expect(page.getByText(email, { exact: true })).toBeVisible();
  const resend = page.getByRole("button", { name: /Send it again/ });
  await expect(resend).toHaveAttribute("aria-disabled", "true");
  await expect(resend).toContainText(/Available in 0:[0-5]\d/);

  const link = await mailLink(email, since, /Confirm your email/);
  await page.goto(link);
  await expect(page).toHaveURL(/\/start$/);
});

test("check your email moves on by itself once confirmed in another browser", async ({ page, browser }) => {
  const email = uniqueEmail("watch");
  const since = new Date();
  await signUp(page, email);
  const link = await mailLink(email, since, /Confirm your email/);

  const other = await browser.newContext();
  await (await other.newPage()).goto(link);
  await other.close();

  await expect(page).toHaveURL(/\/sign-in\/email\?confirmed=1$/, { timeout: 15_000 });
  await expect(page.getByText("Your email is confirmed. Sign in to carry on.")).toBeVisible();
  await expect(page.getByLabel("Email")).toHaveValue(email);

  await page.getByLabel("Password", { exact: true }).fill(PASSWORD);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page).toHaveURL(/\/start$/);
});

test("signing in before confirming sends a new link and shows check your email", async ({ page }) => {
  const email = uniqueEmail("unconfirmed");
  await signUp(page, email);
  await page.context().clearCookies();
  const since = new Date();
  await page.goto("/sign-in/email");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(PASSWORD);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page).toHaveURL(/\/check-email$/);
  await expect(page.getByText(email, { exact: true })).toBeVisible();
  await mailLink(email, since, /Confirm your email/);
});

test("a sign-up for an existing email looks the same and tells the owner instead", async ({ page }) => {
  const email = uniqueEmail("dupe");
  await signUp(page, email);
  const since = new Date();
  await page.context().clearCookies();
  await signUp(page, email);
  await expect(page.getByRole("heading", { level: 1, name: "Check your email" })).toBeVisible();
  await expect.poll(async () => (await latestMailTo(email, { since }))?.subject).toBe("You already have a Huni account");
});

test("sign-up errors sit under their fields and the password check updates live", async ({ page }) => {
  await page.goto("/sign-up");
  await page.getByRole("button", { name: "Create an account" }).click();
  const name = page.getByLabel("Your name");
  await expect(name).toBeFocused();
  await expect(name).toHaveAttribute("aria-invalid", "true");
  await expect(page.getByText("Enter your name.")).toBeVisible();
  await expect(page.getByText("Enter your email.")).toBeVisible();

  const rule = page.getByText(/At least 8 characters/);
  await expect(rule).toContainText("not yet");
  await page.getByLabel("Password", { exact: true }).fill("12345678");
  await expect(rule).toContainText("done");
});

test("a wrong password says so under the password field", async ({ page }) => {
  await page.goto("/sign-in/email");
  await page.getByLabel("Email").fill(uniqueEmail("nobody"));
  await page.getByLabel("Password", { exact: true }).fill(PASSWORD);
  await page.getByLabel("Password", { exact: true }).press("Enter");
  const password = page.getByLabel("Password", { exact: true });
  await expect(page.getByText("That email and password don't match.")).toBeVisible();
  await expect(password).toBeFocused();
  await expect(password).toHaveAttribute("aria-describedby", /-error/);
});

test("forgot password needs the email first", async ({ page }) => {
  await page.goto("/sign-in/email");
  await page.getByRole("button", { name: "Forgot password?" }).click();
  await expect(page.getByText("Enter your email, then tap Forgot password? again.")).toBeVisible();
  await expect(page.getByLabel("Email")).toBeFocused();
});

test("reset a password by the emailed link and get signed in", async ({ page }) => {
  const email = uniqueEmail("reset");
  await signUp(page, email);
  await page.context().clearCookies();

  const since = new Date();
  await page.goto("/sign-in/email");
  await page.getByLabel("Email").fill(email);
  await page.getByRole("button", { name: "Forgot password?" }).click();
  await expect(page).toHaveURL(/\/check-email$/);
  await expect(page.getByText("Open the link to set a new password. It works for 1 hour.")).toBeVisible();

  const link = await mailLink(email, since, /Set a new password/);
  await page.goto(link);
  await expect(page).toHaveURL(/\/new-password\?token=/);
  await expect(page.getByText(email, { exact: true })).toBeVisible();
  await page.getByLabel("New password").fill("a brand new password");
  await page.getByRole("button", { name: "Save and sign in" }).click();
  // The link proved the inbox, so the unconfirmed account is confirmed and signed in.
  // Two password hashes and a reset: give it longer than a page load.
  await expect(page).toHaveURL(/\/start$/, { timeout: 15_000 });

  // The link works once.
  await page.context().clearCookies();
  await page.goto(link);
  await expect(page.getByRole("heading", { name: "This link has expired" })).toBeVisible();
});

test("an unknown reset link shows the expired state", async ({ page }) => {
  await page.goto("/new-password?token=not-a-real-token");
  await expect(page.getByRole("heading", { name: "This link has expired" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Go to sign in" })).toHaveAttribute("href", "/sign-in/email");
});

test("check your email without a pending email goes to sign in", async ({ page }) => {
  await page.goto("/check-email");
  await expect(page).toHaveURL(/\/sign-in\/email$/);
});

test("the sign-in page leads with the demo and keeps its h1 on the tagline", async ({ page }) => {
  await page.goto("/");
  await expect(page).toHaveURL(/\/sign-in$/);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Bills, notices and packages for your kos, in one place");
  await expect(page.getByRole("heading", { level: 2, name: "Try the demo" })).toBeVisible();
  for (const role of ["As a tenant", "As an owner", "As a caretaker"]) await expect(page.getByRole("button", { name: new RegExp(role) })).toBeVisible();
  await expect(page.getByRole("link", { name: "Sign in" })).toHaveAttribute("href", "/sign-in/email");
});

test("demo ended announces its note first", async ({ page }) => {
  await page.goto("/demo-ended");
  const note = page.getByRole("status");
  await expect(note).toContainText("Your last demo ended after 24 hours.");
});

test.describe("the intro", () => {
  test.use({ reducedMotion: "no-preference" });

  test("plays once per tab, on a cold start of sign in", async ({ page }) => {
    await page.goto("/sign-in");
    await expect(page.locator("html")).toHaveAttribute("data-intro", "play");
    await expect(page.locator("[data-intro-splash]")).toBeVisible();
    await expect(page.locator("html")).not.toHaveAttribute("data-intro", /.*/, { timeout: 5000 });
    await expect(page.locator("[data-intro-splash]")).toBeHidden();
    await expect(page.getByRole("button", { name: /As a tenant/ })).toBeVisible();

    await page.reload();
    await expect(page.locator("html")).not.toHaveAttribute("data-intro", /.*/);
  });

  test("is skipped with reduced motion", async ({ browser }) => {
    const context = await browser.newContext({ reducedMotion: "reduce" });
    const page = await context.newPage();
    await page.goto("/sign-in");
    await expect(page.locator("html")).not.toHaveAttribute("data-intro", /.*/);
    await expect(page.locator("[data-intro-splash]")).toBeHidden();
    await context.close();
  });
});
