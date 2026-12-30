import { expect, test } from "@playwright/test";
import { deleteTestOrgs } from "../helpers/orgs";
import { checkFit, PHONE, type Problems, readyToFit, visit, visitSheet } from "./fit";
import { confirmedUser } from "./flows";
import { caretakerCode, joinOrg, tenantCode } from "./join-org";

/** Join in each of its states, Privacy and No kos yet at 390px. See fit.ts for how it's checked. */
test.use(PHONE);
test.beforeEach(({ page }) => readyToFit(page));
test.afterAll(deleteTestOrgs);

test("Join signed out and in, its errors, Privacy and No kos yet fit 390px in both themes with longer text", async ({ page }) => {
  test.setTimeout(5 * 60_000);
  const org = await joinOrg("fit-join");
  const code = await tenantCode(org, "2027-01-01");
  const care = await caretakerCode(org);
  const expired = await tenantCode(org, "2027-01-01", { expiresAt: new Date(Date.now() - 60_000) });
  const problems: Problems = {};
  for (const path of ["/privacy", "/join", `/join/${code}`, `/join/${care}`, `/join/${expired}`]) await visit(page, path, problems);

  await confirmedUser(page, "fit-join");
  for (const path of ["/start", "/join", `/join/${code}`, `/join/${care}`, `/join/${expired}`]) await visit(page, path, problems);

  await page.goto(`/join/${code}`);
  await page.getByRole("button", { name: "Join Kos Melati 12" }).click();
  await expect(page.getByLabel("Phone")).toHaveAccessibleDescription(/Enter a phone number/, { timeout: 20_000 });
  await checkFit(page, "/join/:code, no phone", problems);

  // A reader and a camera that never find a code, so the sheet stays open.
  await page.addInitScript(() => {
    class Reader {
      static getSupportedFormats = async () => ["qr_code"];
      detect = async () => [];
    }
    Object.assign(window, { BarcodeDetector: Reader });
    navigator.mediaDevices.getUserMedia = async () => {
      const canvas = document.createElement("canvas");
      canvas.getContext("2d")!.fillRect(0, 0, 10, 10);
      return canvas.captureStream(20);
    };
  });
  await visitSheet(page, "/join", "Scan the QR code instead", problems);
  expect(problems).toEqual({});
});
