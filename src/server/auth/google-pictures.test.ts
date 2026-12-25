import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { getAdminDb } from "@/server/db/admin-client";
import { account, user } from "@/server/db/schema/auth";
import { deleteAuthTestUsers, testEmail, useAuthTestMail, verifiedUser } from "../../../tests/helpers/auth";
import { auth, ensureAuthReady } from "./better-auth";
import { clearGooglePictures } from "./google-pictures";

beforeAll(useAuthTestMail);
afterAll(deleteAuthTestUsers);

const PICTURE = "https://lh3.googleusercontent.com/a/test";
const saved = async (userId: string) => {
  const [u] = await getAdminDb().select({ image: user.image }).from(user).where(eq(user.id, userId));
  const accounts = await getAdminDb().select({ idToken: account.idToken, accessToken: account.accessToken }).from(account).where(eq(account.userId, userId));
  return { image: u!.image, accounts };
};

describe("Google pictures", () => {
  it("aren't saved when Google signs someone up or in again, nor is the ID token", async () => {
    await ensureAuthReady();
    const { internalAdapter } = await auth.$context;
    const created = await internalAdapter.createOAuthUser(
      { name: "Sari Wulandari", email: testEmail("google"), emailVerified: true, image: PICTURE },
      { providerId: "google", accountId: `test-${Date.now()}`, idToken: "header.payload.signature", accessToken: "access" },
    );
    const userId = created.user.id;
    expect(await saved(userId)).toEqual({ image: null, accounts: [{ idToken: null, accessToken: "access" }] });

    await internalAdapter.updateAccount(created.account.id, { idToken: "newer", accessToken: "access2" });
    await internalAdapter.updateUser(userId, { image: PICTURE });
    expect(await saved(userId)).toEqual({ image: null, accounts: [{ idToken: null, accessToken: "access2" }] });
  });

  it("saved earlier are cleared, and nothing else on the account changes", async () => {
    const { userId } = await verifiedUser("old-picture");
    await getAdminDb().update(user).set({ image: PICTURE }).where(eq(user.id, userId));
    await getAdminDb().update(account).set({ idToken: "old", accessToken: "kept" }).where(eq(account.userId, userId));
    expect(await clearGooglePictures()).toBeGreaterThanOrEqual(2);
    expect(await saved(userId)).toEqual({ image: null, accounts: [{ idToken: null, accessToken: "kept" }] });
  });
});
