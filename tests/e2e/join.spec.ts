import { expect, type Page, test } from "@playwright/test";
import { deleteTestOrgs } from "../helpers/orgs";
import { demoOrgOf } from "./demo-db";
import { confirmedUser, mailLink, ownerWithKos, ownIp, PASSWORD, signUp, uniqueEmail } from "./flows";
import { caretakerCode, demoCode, fillRoom, joinOrg, phonesOf, tenantCode } from "./join-org";

/** Joining with a code: Join, JoinSignedOut, JoinCaretaker and StatesJoin. */
test.use({ reducedMotion: "reduce" });
test.beforeEach(({ page }) => ownIp(page));
test.afterAll(deleteTestOrgs);

const codeField = (page: Page) => page.getByLabel("Invite code");
const card = (page: Page) => page.locator("section", { has: page.getByRole("heading", { level: 2, name: "You're joining" }) });
// The lookup and the join each reach Neon several times, which under the full suite's load can pass expect's default.
const DEMO_CODE = "This is a demo code, so it can't be used to join.";
const SLOW = { timeout: 20_000 };

test("an invite link: sign up, confirm the email, and join without seeing No kos yet", async ({ page, context }) => {
  test.slow();
  const org = await joinOrg("e2e-join-link");
  const code = await tenantCode(org, "2027-01-01");
  await page.goto(`/join/${code}`);
  await expect(page.getByRole("heading", { level: 1, name: "Join your kos" })).toBeVisible();
  await expect(card(page)).toContainText(/Kos Melati 12\s*Jl\. Melati No\. 12, Tebet/);
  await expect(card(page)).toContainText(/Room 7B\s*Deluxe, from 1 January\s*Rp1\.750\.000/);
  await expect(card(page)).toContainText(/Owner\s*Ibu Sari/);
  await expect(codeField(page)).toHaveCount(0);

  await page.getByRole("button", { name: "Create an account" }).click();
  await expect(page).toHaveURL(/\/sign-up$/);
  const cookie = (await context.cookies()).find((c) => c.name === "huni_join");
  expect(cookie).toMatchObject({ httpOnly: true, sameSite: "Lax" });
  const email = uniqueEmail("join-link");
  const since = new Date();
  await signUp(page, email);

  // The link opens in a second tab, as it does from a mail app. Both tabs end on Join.
  const tab = await context.newPage();
  await ownIp(tab);
  await tab.goto(await mailLink(email, since, /Confirm your email/));
  await expect(tab).toHaveURL(new RegExp(`/join/${code}$`), SLOW);
  await expect(page).toHaveURL(new RegExp(`/join/${code}$`), SLOW);

  await expect(codeField(tab)).toHaveValue(code);
  await expect(tab.getByText("From Ibu Sari. Each code works once.")).toBeVisible();
  const join = tab.getByRole("button", { name: "Join Kos Melati 12" });
  await join.click();
  const phone = tab.getByLabel("Phone");
  await expect(phone).toBeFocused(SLOW);
  await expect(phone).toHaveAccessibleDescription(/Enter a phone number like 0812 3456 7890\./);
  await phone.fill("0812 3456 7890");
  await join.click();
  await expect(tab).toHaveURL(/\/tenant$/, SLOW);
  expect(await phonesOf(org, ["Sari Wulandari"])).toEqual(["+6281234567890"]);

  // The kept code is spent, so "/" is their home again.
  await tab.goto("/");
  await expect(tab).toHaveURL(/\/tenant$/);

  // Opening the old link again.
  await tab.goto(`/join/${code}`);
  await expect(codeField(tab)).toHaveAccessibleDescription("You're already part of Kos Melati 12 as a tenant.");
  await tab.getByRole("button", { name: "Go to Home" }).click();
  await expect(tab).toHaveURL(/\/tenant$/, SLOW);
  await expect(tab.getByRole("heading", { level: 1, name: "Hi, Sari" })).toBeVisible();
});

test("signing in to join: someone with a place already comes back to Join once, then has two places", async ({ page }) => {
  test.slow();
  const org = await joinOrg("e2e-join-signin");
  const code = await tenantCode(org, "2027-01-01");
  const email = await ownerWithKos(page, "join-signin");
  await page.goto("/owner/account");
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page).toHaveURL(/\/sign-in$/);

  await page.goto(`/join/${code}`);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/sign-in\/email$/);
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(PASSWORD);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(new RegExp(`/join/${code}$`), SLOW);
  await expect(card(page)).toBeVisible();

  // They look around first: "/" opens their own home, not Join again.
  await page.goto("/");
  await expect(page).toHaveURL(/\/owner$/);

  await page.goto("/owner/account");
  await page.getByRole("link", { name: /^Join with a code/ }).click();
  await expect(page).toHaveURL(/\/join$/);
  await codeField(page).pressSequentially(code);
  await expect(card(page)).toBeVisible(SLOW);
  await page.getByLabel("Phone").fill("+62 812-3456-7890");
  await page.getByRole("button", { name: "Join Kos Melati 12" }).click();
  await expect(page).toHaveURL(/\/tenant$/, SLOW);
  await page.goto("/choose-place");
  await expect(page.getByRole("button", { name: /Kos Melati 12/ })).toHaveCount(2);
});

test("typing a code: the dash, pasted links, and every refusal under the field", async ({ page }) => {
  test.slow();
  const org = await joinOrg("e2e-join-errors");
  const open = await tenantCode(org, "2027-01-01");
  const past = new Date(Date.now() - 60_000);
  const expired = await tenantCode(org, "2027-01-01", { expiresAt: past });
  const used = await tenantCode(org, "2027-01-01", { usedAt: past });
  const revoked = await tenantCode(org, "2027-01-01", { revokedAt: past });
  await confirmedUser(page, "join-errors");
  await page.goto("/join");
  const field = codeField(page);
  const says = async (text: string) => {
    await expect(field).toHaveAccessibleDescription(text, SLOW);
    await expect(field).toHaveAttribute("aria-invalid", "true");
    await expect(card(page)).toHaveCount(0);
  };

  await field.pressSequentially("mlt7b");
  await expect(field).toHaveValue("MLT-7B");
  // Editing before the dash keeps the caret there.
  await field.press("Home");
  await field.press("Delete");
  await field.pressSequentially("k");
  await expect(field).toHaveValue("KLT-7B");
  expect(await field.evaluate((el: HTMLInputElement) => el.selectionStart)).toBe(1);
  await field.press("Enter");
  await says("Enter the whole code, like MLT-7B4K2Q.");

  await field.fill("zzz 222222");
  await says("No kos has this code. Check it against the one you were sent.");
  await expect(field).toHaveValue("ZZZ-222222");
  await field.fill(expired);
  await says("This code has expired. Ask Ibu Sari for a new one.");
  await field.fill(used);
  await says("This code has been used. Each code works once, so ask Ibu Sari for a new one.");
  await field.fill(revoked);
  await says("This code was cancelled. Ask Ibu Sari for a new one.");

  await field.fill(`https://huni.example/join/${open.toLowerCase()}`);
  await expect(field).toHaveValue(open);
  await expect(card(page)).toBeVisible(SLOW);
  await expect(field).toHaveAccessibleDescription("From Ibu Sari. Each code works once.");

  // The room fills up between the card and the button.
  await fillRoom(org);
  await page.getByLabel("Phone").fill("0812 3456 7890");
  await page.getByRole("button", { name: "Join Kos Melati 12" }).click();
  await says("Room 7B is full. Ask Ibu Sari about another room.");
  await expect(field).toHaveValue(open);
  await expect(field).toBeFocused();
});

test("a caretaker joins by code", async ({ page }) => {
  test.slow();
  const org = await joinOrg("e2e-join-care");
  const code = await caretakerCode(org);
  await confirmedUser(page, "join-care");
  await page.goto(`/join/${code}`);
  await expect(card(page)).toContainText(/Caretaker\s*Kos Melati 12/);
  await expect(card(page)).not.toContainText("Rp");
  const phone = page.getByLabel("Phone");
  await expect(phone).toHaveAccessibleDescription("Ibu Sari uses this to reach you.");
  await phone.fill("0812 7788 9900");
  await phone.press("Enter");
  await expect(page).toHaveURL(/\/caretaker$/, SLOW);
  // The address changes before Today has loaded, and afterAll deletes the kos it's reading.
  await expect(page.getByText("You're the caretaker at Kos Melati 12")).toBeVisible();
});

test("a demo code can't be used to join, and a demo user signs out before using a real one", async ({ page, context }) => {
  test.slow();
  const org = await joinOrg("e2e-join-demo");
  const real = await tenantCode(org, "2027-01-01");
  await page.goto("/sign-in");
  await page.getByRole("button", { name: /^As an owner/ }).click();
  await expect(page).toHaveURL(/\/owner$/, SLOW);
  await page.goto("/owner/account");
  await expect(page.getByRole("heading", { level: 1, name: "Account" })).toBeVisible();
  await expect(page.getByRole("link", { name: /^Join with a code/ })).toHaveCount(0);
  const demo = (await context.cookies()).find((c) => c.name === "huni_demo")!;

  await page.goto(`/join/${await demoCode(demoOrgOf(decodeURIComponent(demo.value)))}`);
  await expect(codeField(page)).toHaveAccessibleDescription(DEMO_CODE);
  await page.getByRole("button", { name: "Try the demo as Rani" }).click();
  await expect(page).toHaveURL(/\/tenant$/, SLOW);

  await page.goto(`/join/${real}`);
  await expect(card(page)).toBeVisible();
  await expect(page.getByLabel("Phone")).toHaveCount(0);
  await expect(page.getByText("You're in the demo. Sign out of it first, then join with your own account.")).toBeVisible();
  await page.getByRole("button", { name: "Sign out of the demo" }).click();
  await expect(page.getByRole("button", { name: "Create an account" })).toBeVisible(SLOW);
  await expect(page).toHaveURL(new RegExp(`/join/${real}$`));
});

test("a demo code offers the demo to someone signed out, and only says so to someone with an account", async ({ page, browser, baseURL }) => {
  test.slow();
  const visitor = await browser.newContext({ baseURL });
  const theirs = await visitor.newPage();
  await ownIp(theirs);
  await theirs.goto("/sign-in");
  await theirs.getByRole("button", { name: /^As an owner/ }).click();
  await expect(theirs).toHaveURL(/\/owner$/, SLOW);
  const demo = (await visitor.cookies()).find((c) => c.name === "huni_demo")!;
  await visitor.close();
  const code = await demoCode(demoOrgOf(decodeURIComponent(demo.value)));
  const tryDemo = page.getByRole("button", { name: "Try the demo as Rani" });

  await page.goto(`/join/${code}`);
  await expect(codeField(page)).toHaveAccessibleDescription(DEMO_CODE);
  await expect(tryDemo).toBeVisible();

  await confirmedUser(page, "join-demo-code");
  await page.goto(`/join/${code}`);
  await expect(codeField(page)).toHaveAccessibleDescription(DEMO_CODE);
  await expect(tryDemo).toHaveCount(0);
});

test("scanning reads the invite's QR code where the browser can", async ({ page }) => {
  const org = await joinOrg("e2e-join-scan");
  const code = await tenantCode(org, "2027-01-01");
  // A stand-in reader and camera: a menu's QR code first, then the invite's.
  await page.addInitScript((invite) => {
    let reads = 0;
    class Reader {
      static getSupportedFormats = async () => ["qr_code"];
      detect = async () => [{ rawValue: reads++ < 4 ? "https://example.com/menu" : `https://huni.example/join/${invite}` }];
    }
    Object.assign(window, { BarcodeDetector: Reader });
    navigator.mediaDevices.getUserMedia = async () => {
      const canvas = document.createElement("canvas");
      const draw = canvas.getContext("2d")!;
      window.setInterval(() => draw.fillRect(0, 0, 10, 10), 50);
      return canvas.captureStream(20);
    };
  }, code);
  await page.goto("/join");
  await page.getByRole("button", { name: "Scan the QR code instead" }).click();
  const sheet = page.getByRole("dialog", { name: "Scan the QR code" });
  await expect(sheet.getByText("That QR code isn't a Huni invite.")).toBeVisible();
  // Signed out, the code opens its own page with Create an account.
  await expect(page).toHaveURL(new RegExp(`/join/${code}$`), SLOW);
  await expect(page.getByRole("button", { name: "Create an account" })).toBeVisible();
});

test("without a QR reader, scanning points to the phone's camera app", async ({ page }) => {
  await page.addInitScript(() => Reflect.deleteProperty(window, "BarcodeDetector"));
  await page.goto("/join");
  await page.getByRole("button", { name: "Scan the QR code instead" }).click();
  await expect(page.getByText(/^Open your phone's camera app/)).toBeVisible();
  await expect(page.getByRole("dialog")).toHaveCount(0);
});
