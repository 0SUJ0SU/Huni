import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { getAdminDb } from "@/server/db/admin-client";
import { newId } from "@/server/db/id";
import { caretakerAssignment, kos, occupancy, room } from "@/server/db/schema/huni";
import { can } from "@/server/permissions/can";
import { createOrgAs, deleteAuthTestUsers, type TestUser, useAuthTestMail, verifiedUser } from "../../../tests/helpers/auth";
import { auth } from "./better-auth";
import { lookupMember } from "./session";

beforeAll(useAuthTestMail);
afterAll(deleteAuthTestUsers);

async function addKos(orgId: string, opts: { archived?: boolean; canPost?: boolean } = {}): Promise<string> {
  const id = newId();
  await getAdminDb()
    .insert(kos)
    .values({
      id,
      orgId,
      name: `Kos ${id.slice(0, 6)}`,
      caretakerCanPost: opts.canPost ?? true,
      archivedAt: opts.archived ? new Date() : null,
    });
  return id;
}

async function addRoom(orgId: string, kosId: string): Promise<string> {
  const id = newId();
  await getAdminDb().insert(room).values({ id, orgId, kosId, name: id.slice(0, 6) });
  return id;
}

async function join(owner: TestUser, orgId: string, label: string, role: "caretaker" | "tenant") {
  const user = await verifiedUser(label);
  const added = await auth.api.addMember({ body: { organizationId: orgId, userId: user.userId, role } });
  await auth.api.setActiveOrganization({ body: { organizationId: orgId }, headers: user.headers });
  return { ...user, memberId: added!.id };
}

async function actorOf(headers: Headers) {
  const result = await lookupMember(headers);
  if (result.status !== "member") throw new Error(`Expected a member, got ${result.status}`);
  return result.actor;
}

describe("lookupMember", () => {
  it("is signed-out without a session", async () => {
    await expect(lookupMember(new Headers())).resolves.toEqual({ status: "signed-out" });
  });

  it("has no membership when signed in with no org", async () => {
    const user = await verifiedUser("loner");
    await expect(lookupMember(user.headers)).resolves.toEqual({ status: "no-membership", userId: user.userId });
  });

  it("loads every kos of the org for the owner, archived ones flagged", async () => {
    const owner = await verifiedUser("owner");
    const orgId = await createOrgAs(owner);
    await auth.api.setActiveOrganization({ body: { organizationId: orgId }, headers: owner.headers });
    const open = await addKos(orgId);
    const archived = await addKos(orgId, { archived: true });

    const actor = await actorOf(owner.headers);
    expect(actor).toMatchObject({ userId: owner.userId, orgId, role: "owner", caretakerKosIds: [], tenantKosId: null });
    expect(Object.keys(actor.kos).sort()).toEqual([open, archived].sort());
    expect(actor.kos[archived]!.archived).toBe(true);
    expect(can(actor, "kos.update", open)).toBe(true);
    expect(can(actor, "kos.update", archived)).toBe(false);
  });

  it("loads only assigned kos for a caretaker, with their toggles", async () => {
    const owner = await verifiedUser("owner2");
    const orgId = await createOrgAs(owner);
    const assigned = await addKos(orgId, { canPost: false });
    const other = await addKos(orgId);
    const caretaker = await join(owner, orgId, "caretaker", "caretaker");
    await getAdminDb()
      .insert(caretakerAssignment)
      .values({ id: newId(), orgId, memberId: caretaker.memberId, kosId: assigned });

    const actor = await actorOf(caretaker.headers);
    expect(actor).toMatchObject({ role: "caretaker", memberId: caretaker.memberId, caretakerKosIds: [assigned] });
    expect(Object.keys(actor.kos)).toEqual([assigned]);
    expect(can(actor, "room.read", assigned)).toBe(true);
    expect(can(actor, "room.read", other)).toBe(false);
    expect(can(actor, "board.post", assigned)).toBe(false);
  });

  it("loads the current room for a tenant and ignores ended stays", async () => {
    const owner = await verifiedUser("owner3");
    const orgId = await createOrgAs(owner);
    const oldKos = await addKos(orgId);
    const homeKos = await addKos(orgId);
    const oldRoom = await addRoom(orgId, oldKos);
    const homeRoom = await addRoom(orgId, homeKos);
    const tenant = await join(owner, orgId, "tenant", "tenant");
    await getAdminDb()
      .insert(occupancy)
      .values([
        { id: newId(), orgId, roomId: oldRoom, memberId: tenant.memberId, startsOn: "2026-01-01", endsOn: "2026-06-30" },
        { id: newId(), orgId, roomId: homeRoom, memberId: tenant.memberId, startsOn: "2026-07-01" },
      ]);

    const actor = await actorOf(tenant.headers);
    expect(actor).toMatchObject({ role: "tenant", tenantKosId: homeKos, tenantRoomId: homeRoom });
    expect(Object.keys(actor.kos)).toEqual([homeKos]);
    expect(can(actor, "kos.read", homeKos)).toBe(true);
    expect(can(actor, "kos.read", oldKos)).toBe(false);
    expect(can(actor, "room.read", homeKos, homeRoom)).toBe(true);
    expect(can(actor, "room.read", oldKos, oldRoom)).toBe(false);
  });

  it("gives a tenant with no current room no kos", async () => {
    const owner = await verifiedUser("owner4");
    const orgId = await createOrgAs(owner);
    const tenant = await join(owner, orgId, "roomless", "tenant");
    const actor = await actorOf(tenant.headers);
    expect(actor).toMatchObject({ role: "tenant", tenantKosId: null, tenantRoomId: null, kos: {} });
  });

  it("sends a member with no active org to the chooser", async () => {
    const owner = await verifiedUser("owner6");
    const orgId = await createOrgAs(owner);
    const caretaker = await verifiedUser("inactive");
    await auth.api.addMember({ body: { organizationId: orgId, userId: caretaker.userId, role: "caretaker" } });
    await expect(lookupMember(caretaker.headers)).resolves.toEqual({
      status: "choose-place",
      userId: caretaker.userId,
    });
  });

  it("sends someone removed from their only org to No kos yet", async () => {
    const owner = await verifiedUser("owner5");
    const orgId = await createOrgAs(owner);
    const caretaker = await join(owner, orgId, "removed", "caretaker");
    await expect(lookupMember(caretaker.headers)).resolves.toMatchObject({ status: "member" });

    await auth.api.removeMember({
      body: { memberIdOrEmail: caretaker.memberId, organizationId: orgId },
      headers: owner.headers,
    });
    await expect(lookupMember(caretaker.headers)).resolves.toEqual({
      status: "no-membership",
      userId: caretaker.userId,
    });
  });

  it("sends someone removed from one of two orgs to the chooser", async () => {
    const ownerA = await verifiedUser("owner-a");
    const ownerB = await verifiedUser("owner-b");
    const orgA = await createOrgAs(ownerA);
    const orgB = await createOrgAs(ownerB);
    const caretaker = await join(ownerA, orgA, "two-places", "caretaker");
    await auth.api.addMember({ body: { organizationId: orgB, userId: caretaker.userId, role: "tenant" } });

    await auth.api.removeMember({
      body: { memberIdOrEmail: caretaker.memberId, organizationId: orgA },
      headers: ownerA.headers,
    });
    await expect(lookupMember(caretaker.headers)).resolves.toEqual({
      status: "choose-place",
      userId: caretaker.userId,
    });
  });
});
