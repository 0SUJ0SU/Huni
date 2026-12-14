/**
 * Database rules that live in the schema and migrations rather than in code.
 */
import { eq, inArray } from "drizzle-orm";
import { afterAll, describe, expect, it } from "vitest";
import { createTestOrg, deleteTestOrgs, insertRoom, insertStay } from "../../../tests/helpers/orgs";
import { closeAdminPool, getAdminDb } from "./admin-client";
import { newId } from "./id";
import { member, organization, user } from "./schema/auth";
import { caretakerAssignment, kos, occupancy, room } from "./schema/huni";

afterAll(async () => {
  await deleteTestOrgs();
  await closeAdminPool();
});

async function failure(promise: Promise<unknown>): Promise<string> {
  const e = (await promise.then(
    () => undefined,
    (err: unknown) => err,
  )) as { message?: string; cause?: { message?: string; constraint?: string } } | undefined;
  expect(e, "expected the statement to fail").toBeDefined();
  return `${e?.message ?? ""} ${e?.cause?.message ?? ""} ${e?.cause?.constraint ?? ""}`;
}

describe("org deletion", () => {
  it("cascades to members, kos, rooms, assignments and occupancies, and leaves users", async () => {
    const o = await createTestOrg("cascade");
    const db = getAdminDb();
    await db.delete(organization).where(eq(organization.id, o.orgId));

    const left = {
      members: await db.select().from(member).where(eq(member.organizationId, o.orgId)),
      kos: await db.select().from(kos).where(eq(kos.orgId, o.orgId)),
      rooms: await db.select().from(room).where(eq(room.orgId, o.orgId)),
      assignments: await db.select().from(caretakerAssignment).where(eq(caretakerAssignment.orgId, o.orgId)),
      occupancies: await db.select().from(occupancy).where(eq(occupancy.orgId, o.orgId)),
    };
    expect(left).toEqual({ members: [], kos: [], rooms: [], assignments: [], occupancies: [] });

    // Users aren't owned by an org: demo cleanup deletes them separately.
    const users = await db
      .select({ id: user.id })
      .from(user)
      .where(inArray(user.id, [o.ownerUserId, o.caretakerUserId, o.tenantUserId]));
    expect(users).toHaveLength(3);
  });
});

describe("member rules", () => {
  it("won't delete a member who still has occupancy history", async () => {
    const o = await createTestOrg("member-history");
    const message = await failure(getAdminDb().delete(member).where(eq(member.id, o.tenantMemberId)));
    expect(message).toMatch(/occupancy_member_fk|foreign key/);
  });

  it("deleting a caretaker member removes their assignments", async () => {
    const o = await createTestOrg("caretaker-gone");
    const db = getAdminDb();
    await db.delete(member).where(eq(member.id, o.caretakerMemberId));
    expect(await db.select().from(caretakerAssignment).where(eq(caretakerAssignment.id, o.assignmentId))).toEqual([]);
  });

  it("allows one owner per org", async () => {
    const o = await createTestOrg("one-owner");
    const message = await failure(
      getAdminDb()
        .update(member)
        .set({ role: "owner" })
        .where(eq(member.id, o.caretakerMemberId)),
    );
    expect(message).toMatch(/member_one_owner_per_org|duplicate key/);
  });

  it("only accepts owner, caretaker and tenant as roles", async () => {
    const o = await createTestOrg("role-check");
    const message = await failure(
      getAdminDb().update(member).set({ role: "admin" }).where(eq(member.id, o.tenantMemberId)),
    );
    expect(message).toMatch(/member_role_check|check constraint/);
  });

  it("allows one membership per user per org", async () => {
    const o = await createTestOrg("one-membership");
    const message = await failure(
      getAdminDb()
        .insert(member)
        .values({ id: newId(), organizationId: o.orgId, userId: o.tenantUserId, role: "caretaker", createdAt: new Date() }),
    );
    expect(message).toMatch(/member_organization_id_user_id_unique|duplicate key/);
  });
});

describe("room and occupancy rules", () => {
  it("never lets one member's stays overlap", async () => {
    const o = await createTestOrg("one-room");
    const db = getAdminDb();
    const other = await insertRoom(db, { orgId: o.orgId, kosId: o.kosId });
    const message = await failure(
      insertStay(db, { orgId: o.orgId, roomId: other.roomId, memberIds: [o.tenantMemberId], startsOn: "2026-02-01" }),
    );
    expect(message).toMatch(/occupancy_member_no_overlap|conflicting key/);
  });

  it("keeps active room names unique per kos, and frees a name once archived", async () => {
    const o = await createTestOrg("room-names");
    const db = getAdminDb();
    const typed = { orgId: o.orgId, kosId: o.kosId, roomTypeId: o.roomTypeId };
    const message = await failure(db.insert(room).values({ ...typed, name: "7B" }));
    expect(message).toMatch(/room_kos_id_name_active_unique|duplicate key/);
    await db.update(room).set({ archivedAt: new Date() }).where(eq(room.id, o.roomId));
    await expect(db.insert(room).values({ ...typed, name: "7B" })).resolves.toBeDefined();
  });

  it("rejects empty and too-long kos and room names", async () => {
    const o = await createTestOrg("names");
    const db = getAdminDb();
    expect(await failure(db.insert(kos).values({ orgId: o.orgId, name: "   " }))).toMatch(/kos_name_length/);
    expect(await failure(db.insert(kos).values({ orgId: o.orgId, name: "x".repeat(61) }))).toMatch(/kos_name_length/);
    expect(await failure(db.insert(room).values({ orgId: o.orgId, kosId: o.kosId, roomTypeId: o.roomTypeId, name: "x".repeat(21) }))).toMatch(
      /room_name_length/,
    );
  });
});
