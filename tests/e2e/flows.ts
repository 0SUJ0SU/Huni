import { expect, type Page } from "@playwright/test";
import { firstLink, latestMailTo } from "../../src/server/email/mail-log";
import { noteDemos } from "./demo-cleanup";

/** Shared steps for the e2e specs, with the mail log standing in for the inbox. */
export const PASSWORD = "correct horse battery";

export const uniqueEmail = (label: string) => `e2e-${label}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}@example.com`;

export async function mailLink(to: string, since: Date, subject: RegExp): Promise<string> {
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

export async function signUp(page: Page, email: string, name = "Sari Wulandari") {
  await page.goto("/sign-up");
  await page.getByLabel("Your name").fill(name);
  await page.getByLabel("Email").fill(`  ${email.toUpperCase()} `);
  await page.getByLabel("Password", { exact: true }).fill(PASSWORD);
  await page.getByRole("button", { name: "Create an account" }).click();
  await expect(page).toHaveURL(/\/check-email$/);
}

/** Signs up, opens the confirmation link, and ends on "No kos yet". */
export async function confirmedUser(page: Page, label: string): Promise<string> {
  const email = uniqueEmail(label);
  const since = new Date();
  await signUp(page, email);
  await page.goto(await mailLink(email, since, /Confirm your email/));
  await expect(page).toHaveURL(/\/start$/);
  return email;
}

/** Better Auth rate-limits sign-up and sign-in per IP. Call this in beforeEach so each test gets its own. It also notes the demos opened, to delete after the run. */
export async function ownIp(page: Page) {
  noteDemos(page);
  const octet = () => Math.floor(Math.random() * 254) + 1;
  await page.setExtraHTTPHeaders({ "x-forwarded-for": `10.${octet()}.${octet()}.${octet()}` });
}

/** Signs up, sets up "Kos Melati 12" and ends on owner Home. */
export async function ownerWithKos(page: Page, label: string): Promise<string> {
  const email = await confirmedUser(page, label);
  await page.goto("/start/kos");
  await page.getByLabel("Kos name").fill("Kos Melati 12");
  await page.getByLabel("Address").fill("Jl. Melati No. 12, Tebet, Jakarta Selatan");
  await page.getByRole("button", { name: "Create kos" }).click();
  await expect(page).toHaveURL(/\/owner$/);
  return email;
}
