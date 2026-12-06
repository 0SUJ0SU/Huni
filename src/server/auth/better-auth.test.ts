import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { eq, inArray } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { getAdminDb } from "@/server/db/admin-client";
import { newId } from "@/server/db/id";
import { member, organization, user } from "@/server/db/schema/auth";
import { firstLink, latestMailTo } from "@/server/email/mail-log";
import { setEmailTransport } from "@/server/email/send";
import { logTransport } from "@/server/email/transport";
import { auth } from "./better-auth";

const dir = mkdtempSync(path.join(tmpdir(), "huni-auth-"));
const password = "correct horse 8";
const emails: string[] = [];

function testEmail(label: string): string {
  // example.com, not .invalid: sendEmail skips .invalid, and these tests read the mail log.
  const email = `auth-${label}-${newId(8)}@example.com`.toLowerCase();
  emails.push(email);
  return email;
}

/** Signs up, confirms the email through the link in the log, and returns session headers. */
async function verifiedUser(label: string): Promise<{ email: string; userId: string; headers: Headers }> {
  const email = testEmail(label);
  const since = new Date();
  const { user: created } = await auth.api.signUpEmail({ body: { name: `Test ${label}`, email, password } });
  const mail = await latestMailTo(email, { since, dir });
  const token = new URL(firstLink(mail!)!).searchParams.get("token")!;
  await auth.api.verifyEmail({ query: { token } });
  const res = await auth.api.signInEmail({ body: { email, password }, asResponse: true });
  const headers = new Headers({ cookie: res.headers.getSetCookie().map((c) => c.split(";")[0]).join("; ") });
  return { email, userId: created.id, headers };
}

async function newOrg(headers: Headers): Promise<string> {
  const org = await auth.api.createOrganization({
    body: { name: "Kos Test", slug: `kos-test-${newId(8).toLowerCase()}` },
    headers,
  });
  return org!.id;
}

beforeAll(() => {
  // auth.api calls here have no request to take an origin from, so email links need it.
  if (!process.env.BETTER_AUTH_URL) throw new Error("BETTER_AUTH_URL must be set to run the auth tests");
  setEmailTransport(logTransport(dir));
});

afterAll(async () => {
  setEmailTransport(undefined);
  if (!emails.length) return;
  const db = getAdminDb();
  const users = await db.select({ id: user.id }).from(user).where(inArray(user.email, emails));
  const userIds = users.map((u) => u.id);
  if (userIds.length) {
    const orgs = await db
      .select({ id: member.organizationId })
      .from(member)
      .where(inArray(member.userId, userIds));
    const orgIds = [...new Set(orgs.map((o) => o.id))];
    if (orgIds.length) await db.delete(organization).where(inArray(organization.id, orgIds));
    await db.delete(user).where(inArray(user.id, userIds));
  }
});

describe("email and password", () => {
  it("sends a verification email and refuses sign-in until it is confirmed", async () => {
    const email = testEmail("unverified");
    const since = new Date();
    await auth.api.signUpEmail({ body: { name: "Sari Wulandari", email, password } });

    const mail = await latestMailTo(email, { since, dir });
    expect(mail?.subject).toBe("Confirm your email for Huni");
    await expect(auth.api.signInEmail({ body: { email, password } })).rejects.toMatchObject({ status: "FORBIDDEN" });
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
    const mail = await latestMailTo(email, { since, dir });
    expect(mail?.subject).toBe("Set a new password for Huni");
    expect(firstLink(mail!)).toContain("/reset-password/");
  });
});

describe("organization roles", () => {
  it("makes the creator the owner", async () => {
    const { headers, userId } = await verifiedUser("creator");
    const orgId = await newOrg(headers);
    const rows = await getAdminDb().select().from(member).where(eq(member.organizationId, orgId));
    expect(rows).toEqual([expect.objectContaining({ userId, role: "owner" })]);
  });

  it("refuses a second owner, by adding, by role change or by invitation", async () => {
    const owner = await verifiedUser("owner");
    const other = await verifiedUser("other");
    const orgId = await newOrg(owner.headers);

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
    const orgId = await newOrg(owner.headers);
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
