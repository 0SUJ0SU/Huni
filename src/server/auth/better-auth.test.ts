import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { getAdminDb } from "@/server/db/admin-client";
import { member } from "@/server/db/schema/auth";
import { firstLink, latestMailTo } from "@/server/email/mail-log";
import {
  createOrgAs,
  deleteAuthTestUsers,
  mailDir,
  testEmail,
  testPassword,
  useAuthTestMail,
  verifiedUser,
} from "../../../tests/helpers/auth";
import { auth } from "./better-auth";

beforeAll(useAuthTestMail);
afterAll(deleteAuthTestUsers);

describe("email and password", () => {
  it("sends a verification email and refuses sign-in until it is confirmed", async () => {
    const email = testEmail("unverified");
    const since = new Date();
    await auth.api.signUpEmail({ body: { name: "Sari Wulandari", email, password: testPassword } });

    const mail = await latestMailTo(email, { since, dir: mailDir });
    expect(mail?.subject).toBe("Confirm your email for Huni");
    await expect(auth.api.signInEmail({ body: { email, password: testPassword } })).rejects.toMatchObject({
      status: "FORBIDDEN",
    });
  });

  it("signs in once the email is confirmed", async () => {
    const { headers, email } = await verifiedUser("verified");
    const session = await auth.api.getSession({ headers });
    expect(session?.user.email).toBe(email);
    expect(session?.user.emailVerified).toBe(true);
  });

  it("rejects passwords shorter than 8 characters", async () => {
    await expect(
      auth.api.signUpEmail({ body: { name: "Short", email: testEmail("short"), password: "1234567" } }),
    ).rejects.toMatchObject({ status: "BAD_REQUEST" });
  });

  it("emails a reset link", async () => {
    const { email } = await verifiedUser("reset");
    const since = new Date();
    await auth.api.requestPasswordReset({ body: { email, redirectTo: "/reset-password" } });
    const mail = await latestMailTo(email, { since, dir: mailDir });
    expect(mail?.subject).toBe("Set a new password for Huni");
    expect(firstLink(mail!)).toContain("/reset-password/");
  });
});

describe("organization roles", () => {
  it("makes the creator the owner", async () => {
    const owner = await verifiedUser("creator");
    const orgId = await createOrgAs(owner);
    const rows = await getAdminDb().select().from(member).where(eq(member.organizationId, orgId));
    expect(rows).toEqual([expect.objectContaining({ userId: owner.userId, role: "owner" })]);
  });

  it("refuses a second owner, by adding, by role change or by invitation", async () => {
    const owner = await verifiedUser("owner");
    const other = await verifiedUser("other");
    const orgId = await createOrgAs(owner);

    await expect(
      auth.api.addMember({ body: { organizationId: orgId, userId: other.userId, role: "owner" } }),
    ).rejects.toMatchObject({ status: "FORBIDDEN" });

    const added = await auth.api.addMember({ body: { organizationId: orgId, userId: other.userId, role: "caretaker" } });
    await expect(
      auth.api.updateMemberRole({
        body: { organizationId: orgId, memberId: added!.id, role: "owner" },
        headers: owner.headers,
      }),
    ).rejects.toMatchObject({ status: "FORBIDDEN" });

    await expect(
      auth.api.createInvitation({
        body: { organizationId: orgId, email: testEmail("invitee"), role: "owner" },
        headers: owner.headers,
      }),
    ).rejects.toMatchObject({ status: "FORBIDDEN" });
  });

  it("lets only the owner use the member endpoints", async () => {
    const owner = await verifiedUser("boss");
    const caretaker = await verifiedUser("staff");
    const orgId = await createOrgAs(owner);
    await auth.api.addMember({ body: { organizationId: orgId, userId: caretaker.userId, role: "caretaker" } });

    await expect(
      auth.api.createInvitation({
        body: { organizationId: orgId, email: testEmail("new-tenant"), role: "tenant" },
        headers: caretaker.headers,
      }),
    ).rejects.toMatchObject({ status: "FORBIDDEN" });
    await expect(
      auth.api.createInvitation({
        body: { organizationId: orgId, email: testEmail("tenant"), role: "tenant" },
        headers: owner.headers,
      }),
    ).resolves.toMatchObject({ role: "tenant" });
  });
});
