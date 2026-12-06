/**
 * Real users for auth tests: signed up and verified through Better Auth's API,
 * with session headers. Mail goes to a temp log, never to Gmail.
 */
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { inArray } from "drizzle-orm";
import { vi } from "vitest";
import { auth } from "@/server/auth/better-auth";
import { getAdminDb } from "@/server/db/admin-client";
import { newId } from "@/server/db/id";
import { member, organization, user } from "@/server/db/schema/auth";
import { firstLink, latestMailTo } from "@/server/email/mail-log";
import { setEmailTransport } from "@/server/email/send";
import { logTransport } from "@/server/email/transport";

// CI runs in the US against a Neon project in Singapore: a sign-up there takes
// seconds, not the fraction of one it takes nearby. Files importing this get a
// longer per-test timeout.
vi.setConfig({ testTimeout: 90_000 });

export const testPassword = "correct horse 8";
export const mailDir = mkdtempSync(path.join(tmpdir(), "huni-auth-"));

const emails: string[] = [];

export type TestUser = { email: string; userId: string; headers: Headers };

/** Call in beforeAll. */
export function useAuthTestMail(): void {
  // auth.api calls in tests have no request to take an origin from, so email links need it.
  if (!process.env.BETTER_AUTH_URL) throw new Error("BETTER_AUTH_URL must be set to run the auth tests");
  setEmailTransport(logTransport(mailDir));
}

export function testEmail(label: string): string {
  // example.com, not .invalid: sendEmail skips .invalid, and these tests read the mail log.
  const email = `auth-${label}-${newId(8)}@example.com`.toLowerCase();
  emails.push(email);
  return email;
}

export function sessionHeaders(res: Response): Headers {
  return new Headers({ cookie: res.headers.getSetCookie().map((c) => c.split(";")[0]).join("; ") });
}

/** Signs up, confirms the email through the link in the log, signs in. */
export async function verifiedUser(label: string): Promise<TestUser> {
  const email = testEmail(label);
  const since = new Date();
  const { user: created } = await auth.api.signUpEmail({ body: { name: `Test ${label}`, email, password: testPassword } });
  const mail = await latestMailTo(email, { since, dir: mailDir });
  if (!mail) throw new Error(`No verification email for ${email}`);
  const token = new URL(firstLink(mail)!).searchParams.get("token")!;
  await auth.api.verifyEmail({ query: { token } });
  return { email, userId: created.id, headers: await signIn(email) };
}

export async function signIn(email: string): Promise<Headers> {
  const res = await auth.api.signInEmail({ body: { email, password: testPassword }, asResponse: true });
  return sessionHeaders(res);
}

let landlordUser: Promise<TestUser> | undefined;

/**
 * One owner per test file who owns every org its tests need (any user may
 * create several), so each test signs up only the people it's about.
 */
export function landlord(): Promise<TestUser> {
  landlordUser ??= verifiedUser("landlord");
  return landlordUser;
}

/** Creates an org with the user as owner and makes it the session's active org. */
export async function createOrgAs(owner: TestUser): Promise<string> {
  const org = await auth.api.createOrganization({
    body: { name: "Kos Test", slug: `kos-test-${newId(8).toLowerCase()}` },
    headers: owner.headers,
  });
  return org!.id;
}

/** Call in afterAll: deletes the users this file signed up and every org they belong to. */
export async function deleteAuthTestUsers(): Promise<void> {
  setEmailTransport(undefined);
  landlordUser = undefined;
  const list = emails.splice(0);
  if (!list.length) return;
  const db = getAdminDb();
  const users = await db.select({ id: user.id }).from(user).where(inArray(user.email, list));
  const userIds = users.map((u) => u.id);
  if (!userIds.length) return;
  const orgs = await db.select({ id: member.organizationId }).from(member).where(inArray(member.userId, userIds));
  const orgIds = [...new Set(orgs.map((o) => o.id))];
  if (orgIds.length) await db.delete(organization).where(inArray(organization.id, orgIds));
  await db.delete(user).where(inArray(user.id, userIds));
}
