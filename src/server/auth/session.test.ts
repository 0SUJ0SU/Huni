import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { addDays, todayIn } from "@/lib/dates";
import { getAdminDb } from "@/server/db/admin-client";
import { newId } from "@/server/db/id";
import { caretakerAssignment, kos, memberProfile } from "@/server/db/schema/huni";
import { insertRoom, insertStay } from "../../../tests/helpers/orgs";
import { can } from "@/server/permissions/can";
import {
  createOrgAs,
  deleteAuthTestUsers,
  landlord,
  type TestUser,
  useAuthTestMail,
  verifiedUser,
} from "../../../tests/helpers/auth";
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
  return (await insertRoom(getAdminDb(), { orgId, kosId })).roomId;
}

async function join(owner: TestUser, orgId: string, label: string, role: "caretaker" | "tenant") {
  const user = await verifiedUser(label);
  const added = await auth.api.addMember({ body: { organizationId: orgId, userId: user.userId, role } });
  await auth.api.setActiveOrganization({ body: { organizationId: orgId }, headers: user.headers });
  return { ...user, memberId: added!.id };
}

/** Days from today in Jakarta, where test kos are. */
const day = (offset: number) => addDays(todayIn("Asia/Jakarta"), offset);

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
    const owner = await landlord();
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
    const owner = await landlord();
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
    const owner = await landlord();
    const orgId = await createOrgAs(owner);
    const oldKos = await addKos(orgId);
    const homeKos = await addKos(orgId);
    const oldRoom = await addRoom(orgId, oldKos);
    const homeRoom = await addRoom(orgId, homeKos);
    const tenant = await join(owner, orgId, "tenant", "tenant");
    const db = getAdminDb();
    await insertStay(db, { orgId, roomId: oldRoom, memberIds: [tenant.memberId], startsOn: "2026-01-01", endsOn: "2026-06-30" });
    await insertStay(db, { orgId, roomId: homeRoom, memberIds: [tenant.memberId], startsOn: "2026-07-01" });

    const actor = await actorOf(tenant.headers);
    expect(actor).toMatchObject({
      role: "tenant",
      tenantState: "current",
      tenantKosId: homeKos,
      tenantRoomId: homeRoom,
      accessUntil: null,
    });
    expect(Object.keys(actor.kos)).toEqual([homeKos]);
    expect(can(actor, "kos.read", homeKos)).toBe(true);
    expect(can(actor, "kos.read", oldKos)).toBe(false);
    expect(can(actor, "room.read", homeKos, { roomId: homeRoom })).toBe(true);
    expect(can(actor, "room.read", oldKos, { roomId: oldRoom })).toBe(false);
    expect(can(actor, "moveOut.create", homeKos)).toBe(true);
  });

  it("loads an upcoming tenant with the room they're moving into", async () => {
    const owner = await landlord();
    const orgId = await createOrgAs(owner);
    const homeKos = await addKos(orgId);
    const homeRoom = await addRoom(orgId, homeKos);
    const tenant = await join(owner, orgId, "upcoming", "tenant");
    const { tenancyId } = await insertStay(getAdminDb(), { orgId, roomId: homeRoom, memberIds: [tenant.memberId], startsOn: day(5) });

    const actor = await actorOf(tenant.headers);
    expect(actor).toMatchObject({ tenantState: "upcoming", tenantKosId: homeKos, tenantRoomId: homeRoom, tenancyId });
    expect(can(actor, "room.read", homeKos, { roomId: homeRoom })).toBe(true);
    expect(can(actor, "moveOut.create", homeKos)).toBe(false);
  });

  it("keeps a former tenant inside the 90 days, with their kos and no room", async () => {
    const owner = await landlord();
    const orgId = await createOrgAs(owner);
    const homeKos = await addKos(orgId);
    const homeRoom = await addRoom(orgId, homeKos);
    const tenant = await join(owner, orgId, "former", "tenant");
    const { tenancyId } = await insertStay(getAdminDb(), {
      orgId,
      roomId: homeRoom,
      memberIds: [tenant.memberId],
      startsOn: day(-400),
      endsOn: day(-90),
    });

    const actor = await actorOf(tenant.headers);
    expect(actor).toMatchObject({ tenantState: "former", tenantKosId: homeKos, tenantRoomId: null, tenancyId, accessUntil: day(0) });
    expect(Object.keys(actor.kos)).toEqual([homeKos]);
    expect(can(actor, "kos.read", homeKos)).toBe(true);
    expect(can(actor, "room.read", homeKos, { roomId: homeRoom })).toBe(false);
  });

  it("treats a former tenant past the 90 days, or a tenant with no stay, as no membership", async () => {
    const owner = await landlord();
    const orgId = await createOrgAs(owner);
    const homeRoom = await addRoom(orgId, await addKos(orgId));
    const gone = await join(owner, orgId, "past-window", "tenant");
    await insertStay(getAdminDb(), { orgId, roomId: homeRoom, memberIds: [gone.memberId], startsOn: day(-400), endsOn: day(-91) });
    const roomless = await join(owner, orgId, "roomless", "tenant");

    await expect(lookupMember(gone.headers)).resolves.toEqual({ status: "no-membership", userId: gone.userId });
    await expect(lookupMember(roomless.headers)).resolves.toEqual({ status: "no-membership", userId: roomless.userId });
  });

  it("drops archived kos from a caretaker's assignments", async () => {
    const owner = await landlord();
    const orgId = await createOrgAs(owner);
    const open = await addKos(orgId);
    const archived = await addKos(orgId, { archived: true });
    const caretaker = await join(owner, orgId, "care-archived", "caretaker");
    await getAdminDb()
      .insert(caretakerAssignment)
      .values([open, archived].map((kosId) => ({ id: newId(), orgId, memberId: caretaker.memberId, kosId })));

    const actor = await actorOf(caretaker.headers);
    expect(actor.caretakerKosIds).toEqual([open]);
    expect(can(actor, "kos.read", archived)).toBe(false);
  });

  it("treats a removed caretaker as no membership, or sends them to the chooser with another place", async () => {
    const owner = await landlord();
    const orgId = await createOrgAs(owner);
    const caretaker = await join(owner, orgId, "care-removed", "caretaker");
    await expect(lookupMember(caretaker.headers)).resolves.toMatchObject({ status: "member" });

    const db = getAdminDb();
    await db.update(memberProfile).set({ removedAt: new Date() }).where(eq(memberProfile.memberId, caretaker.memberId));
    await expect(lookupMember(caretaker.headers)).resolves.toEqual({ status: "no-membership", userId: caretaker.userId });

    await auth.api.addMember({ body: { organizationId: await createOrgAs(await landlord()), userId: caretaker.userId, role: "caretaker" } });
    await expect(lookupMember(caretaker.headers)).resolves.toEqual({ status: "choose-place", userId: caretaker.userId });
  });

  it("sends a member with no active org to the chooser", async () => {
    const owner = await landlord();
    const orgId = await createOrgAs(owner);
    const caretaker = await verifiedUser("inactive");
    await auth.api.addMember({ body: { organizationId: orgId, userId: caretaker.userId, role: "caretaker" } });
    await expect(lookupMember(caretaker.headers)).resolves.toEqual({
      status: "choose-place",
      userId: caretaker.userId,
    });
  });

  it("sends someone removed from their only org to No kos yet", async () => {
    const owner = await landlord();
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
    const ownerA = await landlord();
    const ownerB = await landlord();
    const orgA = await createOrgAs(ownerA);
    const orgB = await createOrgAs(ownerB);
    const caretaker = await join(ownerA, orgA, "two-places", "caretaker");
    await auth.api.addMember({ body: { organizationId: orgB, userId: caretaker.userId, role: "caretaker" } });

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
