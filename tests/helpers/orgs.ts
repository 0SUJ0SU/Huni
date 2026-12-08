/**
 * Test fixtures: real orgs on the test branch, created with the admin client.
 * Each org gets an owner, a caretaker and a tenant (users and members), one kos,
 * one room, the caretaker's assignment and the tenant's occupancy.
 */
import { inArray } from "drizzle-orm";
import { getAdminDb } from "@/server/db/admin-client";
import { newId } from "@/server/db/id";
import { member, organization, user } from "@/server/db/schema/auth";
import { caretakerAssignment, kos, occupancy, room } from "@/server/db/schema/huni";

export type TestOrg = {
  orgId: string;
  ownerUserId: string;
  caretakerUserId: string;
  tenantUserId: string;
  ownerMemberId: string;
  caretakerMemberId: string;
  tenantMemberId: string;
  kosId: string;
  roomId: string;
  assignmentId: string;
  occupancyId: string;
};

const created = { orgIds: [] as string[], userIds: [] as string[] };

export async function createTestOrg(label: string): Promise<TestOrg> {
  const db = getAdminDb();
  const tag = `${label}-${newId(8)}`.toLowerCase();
  const now = new Date();
  const orgId = newId();
  const ids = {
    ownerUserId: newId(),
    caretakerUserId: newId(),
    tenantUserId: newId(),
    ownerMemberId: newId(),
    caretakerMemberId: newId(),
    tenantMemberId: newId(),
    kosId: newId(),
    roomId: newId(),
    assignmentId: newId(),
    occupancyId: newId(),
  };
  created.orgIds.push(orgId);
  created.userIds.push(ids.ownerUserId, ids.caretakerUserId, ids.tenantUserId);

  await db.insert(organization).values({ id: orgId, name: `Test ${tag}`, slug: `test-${tag}`, createdAt: now });
  await db.insert(user).values(
    (["owner", "caretaker", "tenant"] as const).map((role) => ({
      id: ids[`${role}UserId`],
      name: `${role} ${tag}`,
      email: `${role}-${tag}@test.invalid`,
      emailVerified: true,
    })),
  );
  await db.insert(member).values(
    (["owner", "caretaker", "tenant"] as const).map((role) => ({
      id: ids[`${role}MemberId`],
      organizationId: orgId,
      userId: ids[`${role}UserId`],
      role,
      createdAt: now,
    })),
  );
  await db.insert(kos).values({ id: ids.kosId, orgId, name: `Kos ${tag}`.slice(0, 60), address: "Jl. Test 1" });
  await db.insert(room).values({ id: ids.roomId, orgId, kosId: ids.kosId, name: "7B", status: "occupied" });
  await db
    .insert(caretakerAssignment)
    .values({ id: ids.assignmentId, orgId, memberId: ids.caretakerMemberId, kosId: ids.kosId });
  await db.insert(occupancy).values({
    id: ids.occupancyId,
    orgId,
    roomId: ids.roomId,
    memberId: ids.tenantMemberId,
    startsOn: "2026-01-01",
  });
  return { orgId, ...ids };
}

/** Deletes every org and user this file created. Orgs first: their rows cascade. */
export async function deleteTestOrgs(): Promise<void> {
  const db = getAdminDb();
  const orgIds = created.orgIds.splice(0);
  const userIds = created.userIds.splice(0);
  if (orgIds.length) await db.delete(organization).where(inArray(organization.id, orgIds));
  if (userIds.length) await db.delete(user).where(inArray(user.id, userIds));
}
