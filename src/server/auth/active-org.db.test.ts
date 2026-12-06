import { and, eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { getAdminDb } from "@/server/db/admin-client";
import { member, user } from "@/server/db/schema/auth";
import {
  createOrgAs,
  deleteAuthTestUsers,
  signIn,
  type TestUser,
  useAuthTestMail,
  verifiedUser,
} from "../../../tests/helpers/auth";
import { auth } from "./better-auth";
import { lookupMember, switchOrg } from "./session";

beforeAll(useAuthTestMail);
afterAll(deleteAuthTestUsers);

async function activeOrg(headers: Headers): Promise<string | null | undefined> {
  return (await auth.api.getSession({ headers }))?.session.activeOrganizationId;
}

async function lastOrgId(userId: string): Promise<string | null> {
  const [row] = await getAdminDb().select({ lastOrgId: user.lastOrgId }).from(user).where(eq(user.id, userId));
  return row!.lastOrgId;
}

/** An owner's org, with `who` added as caretaker or tenant. */
async function orgWith(who: TestUser, role: "caretaker" | "tenant", label: string): Promise<string> {
  const owner = await verifiedUser(label);
  const orgId = await createOrgAs(owner);
  await auth.api.addMember({ body: { organizationId: orgId, userId: who.userId, role } });
  return orgId;
}

describe("active org at sign-in", () => {
  it("is empty with no membership, and requireMember sends them to No kos yet", async () => {
    const loner = await verifiedUser("loner");
    const headers = await signIn(loner.email);
    expect(await activeOrg(headers)).toBeNull();
    await expect(lookupMember(headers)).resolves.toMatchObject({ status: "no-membership" });
  });

  it("uses the only membership and remembers it", async () => {
    const tenant = await verifiedUser("one-place");
    const orgId = await orgWith(tenant, "tenant", "landlord");
    const headers = await signIn(tenant.email);
    expect(await activeOrg(headers)).toBe(orgId);
    expect(await lastOrgId(tenant.userId)).toBe(orgId);
    await expect(lookupMember(headers)).resolves.toMatchObject({ status: "member", actor: { orgId, role: "tenant" } });
  });

  it("uses last_org_id when it's still one of several memberships", async () => {
    const person = await verifiedUser("two-places");
    await orgWith(person, "caretaker", "boss-a");
    const orgB = await orgWith(person, "tenant", "boss-b");
    await expect(switchOrg(await signIn(person.email), orgB)).resolves.toMatchObject({ ok: true });

    expect(await activeOrg(await signIn(person.email))).toBe(orgB);
  });

  it("asks with the chooser when last_org_id is no longer a membership", async () => {
    const person = await verifiedUser("left-one");
    await orgWith(person, "caretaker", "boss-c");
    await orgWith(person, "caretaker", "boss-d");
    const bossE = await verifiedUser("boss-e");
    const orgE = await createOrgAs(bossE);
    await auth.api.addMember({ body: { organizationId: orgE, userId: person.userId, role: "tenant" } });
    await switchOrg(await signIn(person.email), orgE);
    expect(await lastOrgId(person.userId)).toBe(orgE);

    // Removed from E while signed out: last_org_id now points at an org they left.
    const [memberInE] = await getAdminDb()
      .select({ id: member.id })
      .from(member)
      .where(and(eq(member.organizationId, orgE), eq(member.userId, person.userId)));
    await auth.api.removeMember({ body: { memberIdOrEmail: memberInE!.id, organizationId: orgE }, headers: bossE.headers });

    const headers = await signIn(person.email);
    expect(await activeOrg(headers)).toBeNull();
    await expect(lookupMember(headers)).resolves.toMatchObject({ status: "choose-place" });
  });
});

describe("switchOrg", () => {
  it("switches, updates last_org_id and returns the role's home", async () => {
    const person = await verifiedUser("switcher");
    const orgA = await orgWith(person, "caretaker", "boss-f");
    const orgB = await orgWith(person, "tenant", "boss-g");
    const headers = await signIn(person.email);

    await expect(switchOrg(headers, orgA)).resolves.toMatchObject({ ok: true, home: "/caretaker", actor: { orgId: orgA } });
    expect(await lastOrgId(person.userId)).toBe(orgA);

    await expect(switchOrg(headers, orgB)).resolves.toMatchObject({ ok: true, home: "/tenant", actor: { orgId: orgB } });
    expect(await activeOrg(headers)).toBe(orgB);
    expect(await lastOrgId(person.userId)).toBe(orgB);
  });

  it("refuses an org the user doesn't belong to and leaves the session alone", async () => {
    const person = await verifiedUser("intruder");
    const own = await orgWith(person, "tenant", "boss-h");
    const stranger = await verifiedUser("stranger");
    const otherOrg = await createOrgAs(stranger);
    const headers = await signIn(person.email);

    await expect(switchOrg(headers, otherOrg)).resolves.toEqual({ ok: false, reason: "not-a-member" });
    expect(await activeOrg(headers)).toBe(own);
    expect(await lastOrgId(person.userId)).toBe(own);
  });

  it("says signed-out without a session", async () => {
    await expect(switchOrg(new Headers(), "org_x")).resolves.toEqual({ ok: false, reason: "signed-out" });
  });

  it("remembers a newly created org as last_org_id", async () => {
    const owner = await verifiedUser("founder");
    const orgId = await createOrgAs(owner);
    expect(await activeOrg(owner.headers)).toBe(orgId);
    expect(await lastOrgId(owner.userId)).toBe(orgId);
  });
});
