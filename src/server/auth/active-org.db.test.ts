import { and, eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { getAdminDb } from "@/server/db/admin-client";
import { addDays, todayIn } from "@/lib/dates";
import { member, user } from "@/server/db/schema/auth";
import { kos } from "@/server/db/schema/huni";
import { insertRoom, insertStay } from "../../../tests/helpers/orgs";
import {
  createOrgAs,
  deleteAuthTestUsers,
  landlord,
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

/**
 * A new org of the landlord's, with `who` added as caretaker or tenant. A
 * tenant gets a stay in a new room, current unless `endedDaysAgo` is given.
 */
async function orgWith(who: TestUser, role: "caretaker" | "tenant", endedDaysAgo?: number): Promise<string> {
  const orgId = await createOrgAs(await landlord());
  const added = await auth.api.addMember({ body: { organizationId: orgId, userId: who.userId, role } });
  if (role === "tenant") {
    const db = getAdminDb();
    const [k] = await db.insert(kos).values({ orgId, name: "Kos Test", address: "" }).returning({ id: kos.id });
    const { roomId } = await insertRoom(db, { orgId, kosId: k!.id });
    const today = todayIn("Asia/Jakarta");
    const endsOn = endedDaysAgo === undefined ? null : addDays(today, -endedDaysAgo);
    await insertStay(db, { orgId, roomId, memberIds: [added!.id], startsOn: addDays(today, -400), endsOn });
  }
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
    const orgId = await orgWith(tenant, "tenant");
    const headers = await signIn(tenant.email);
    expect(await activeOrg(headers)).toBe(orgId);
    expect(await lastOrgId(tenant.userId)).toBe(orgId);
    await expect(lookupMember(headers)).resolves.toMatchObject({ status: "member", actor: { orgId, role: "tenant" } });
  });

  it("uses last_org_id when it's still one of several memberships", async () => {
    const person = await verifiedUser("two-places");
    await orgWith(person, "caretaker");
    const orgB = await orgWith(person, "tenant");
    await expect(switchOrg(await signIn(person.email), orgB)).resolves.toMatchObject({ ok: true });

    expect(await activeOrg(await signIn(person.email))).toBe(orgB);
  });

  it("asks with the chooser when last_org_id is no longer a membership", async () => {
    const person = await verifiedUser("left-one");
    await orgWith(person, "caretaker");
    await orgWith(person, "caretaker");
    const owner = await landlord();
    const orgE = await createOrgAs(owner);
    await auth.api.addMember({ body: { organizationId: orgE, userId: person.userId, role: "caretaker" } });
    await switchOrg(await signIn(person.email), orgE);
    expect(await lastOrgId(person.userId)).toBe(orgE);

    // Removed from E while signed out: last_org_id now points at an org they left.
    const [memberInE] = await getAdminDb()
      .select({ id: member.id })
      .from(member)
      .where(and(eq(member.organizationId, orgE), eq(member.userId, person.userId)));
    await auth.api.removeMember({ body: { memberIdOrEmail: memberInE!.id, organizationId: orgE }, headers: owner.headers });

    const headers = await signIn(person.email);
    expect(await activeOrg(headers)).toBeNull();
    await expect(lookupMember(headers)).resolves.toMatchObject({ status: "choose-place" });
  });

  it("skips a membership that has ended", async () => {
    const person = await verifiedUser("ended-one");
    await orgWith(person, "tenant", 91);
    const live = await orgWith(person, "caretaker");
    const headers = await signIn(person.email);
    expect(await activeOrg(headers)).toBe(live);
  });

  it("sends someone whose only membership has ended to No kos yet", async () => {
    const person = await verifiedUser("all-ended");
    await orgWith(person, "tenant", 91);
    const headers = await signIn(person.email);
    expect(await activeOrg(headers)).toBeNull();
    await expect(lookupMember(headers)).resolves.toMatchObject({ status: "no-membership" });
  });
});

describe("switchOrg", () => {
  it("switches, updates last_org_id and returns the role's home", async () => {
    const person = await verifiedUser("switcher");
    const orgA = await orgWith(person, "caretaker");
    const orgB = await orgWith(person, "tenant");
    const headers = await signIn(person.email);

    await expect(switchOrg(headers, orgA)).resolves.toMatchObject({ ok: true, home: "/caretaker", actor: { orgId: orgA } });
    expect(await lastOrgId(person.userId)).toBe(orgA);

    await expect(switchOrg(headers, orgB)).resolves.toMatchObject({ ok: true, home: "/tenant", actor: { orgId: orgB } });
    expect(await activeOrg(headers)).toBe(orgB);
    expect(await lastOrgId(person.userId)).toBe(orgB);
  });

  it("refuses an org the user doesn't belong to and leaves the session alone", async () => {
    const person = await verifiedUser("intruder");
    const own = await orgWith(person, "tenant");
    const otherOrg = await createOrgAs(await landlord());
    const headers = await signIn(person.email);

    await expect(switchOrg(headers, otherOrg)).resolves.toEqual({ ok: false, reason: "not-a-member" });
    expect(await activeOrg(headers)).toBe(own);
    expect(await lastOrgId(person.userId)).toBe(own);
  });

  it("refuses a membership that has ended and leaves the session alone", async () => {
    const person = await verifiedUser("switch-ended");
    const live = await orgWith(person, "caretaker");
    const ended = await orgWith(person, "tenant", 91);
    const headers = await signIn(person.email);
    expect(await activeOrg(headers)).toBe(live);

    await expect(switchOrg(headers, ended)).resolves.toEqual({ ok: false, reason: "not-a-member" });
    expect(await activeOrg(headers)).toBe(live);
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
