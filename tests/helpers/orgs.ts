/**
 * Test fixtures: real orgs on the test branch, created with the admin client.
 * Each org gets an owner, a caretaker and a tenant, with users and members (the
 * member trigger adds their profiles), one kos with a room type and one room,
 * the caretaker's assignment, and the tenant's stay with its start rent and
 * occupancy.
 */
import { randomInt } from "node:crypto";
import { inArray } from "drizzle-orm";
import { getAdminDb } from "@/server/db/admin-client";
import { newId } from "@/server/db/id";
import { member, organization, user } from "@/server/db/schema/auth";
import {
  caretakerAssignment,
  kos,
  memberProfile,
  occupancy,
  room,
  roomType,
  tenancy,
  tenancyRent,
} from "@/server/db/schema/huni";
import { rupiah } from "@/i18n/format";

export type TestOrg = {
  orgId: string;
  ownerUserId: string;
  caretakerUserId: string;
  tenantUserId: string;
  ownerMemberId: string;
  caretakerMemberId: string;
  tenantMemberId: string;
  kosId: string;
  roomTypeId: string;
  roomId: string;
  assignmentId: string;
  tenancyId: string;
  occupancyId: string;
};

/** Anything with `insert` on the admin client or inside one of its transactions. */
type Db = Pick<ReturnType<typeof getAdminDb>, "insert">;

const CODE_ALPHABET = "23456789ABCDEFGHJKMNPQRSTUVWXYZ";

/** A random code in the invite format, with the TST prefix. */
export function testInviteCode(): string {
  let tail = "";
  for (let i = 0; i < 6; i++) tail += CODE_ALPHABET[randomInt(CODE_ALPHABET.length)];
  return `TST-${tail}`;
}

const created = { orgIds: [] as string[], userIds: [] as string[] };

/** For an org made through the screens, so deleteTestOrgs() takes it too. */
export const alsoDeleteOrg = (orgId: string) => void created.orgIds.push(orgId);

/** A room type in a kos. Every room needs one. */
export async function insertRoomType(
  db: Db,
  opts: { orgId: string; kosId: string; name?: string; maxOccupants?: number; price?: number },
): Promise<string> {
  const id = newId();
  await db.insert(roomType).values({
    id,
    orgId: opts.orgId,
    kosId: opts.kosId,
    name: opts.name ?? `Type ${id.slice(0, 6)}`,
    maxOccupants: opts.maxOccupants ?? 1,
    price: rupiah(opts.price ?? 1_350_000),
  });
  return id;
}

/** A room, with a new type of its own unless one is given. */
export async function insertRoom(
  db: Db,
  opts: { orgId: string; kosId: string; name?: string; roomTypeId?: string; maxOccupants?: number },
): Promise<{ roomId: string; roomTypeId: string }> {
  const roomTypeId =
    opts.roomTypeId ?? (await insertRoomType(db, { orgId: opts.orgId, kosId: opts.kosId, maxOccupants: opts.maxOccupants }));
  const roomId = newId();
  await db.insert(room).values({ id: roomId, orgId: opts.orgId, kosId: opts.kosId, roomTypeId, name: opts.name ?? roomId.slice(0, 6) });
  return { roomId, roomTypeId };
}

/** A stay in a room: the tenancy, its start rent, and one occupancy per member over the same dates. */
export async function insertStay(
  db: Db,
  opts: { orgId: string; roomId: string; memberIds: string[]; startsOn: string; endsOn?: string | null; amount?: number },
): Promise<{ tenancyId: string; occupancyIds: string[] }> {
  const tenancyId = newId();
  const endsOn = opts.endsOn ?? null;
  await db.insert(tenancy).values({ id: tenancyId, orgId: opts.orgId, roomId: opts.roomId, startsOn: opts.startsOn, endsOn });
  await db.insert(tenancyRent).values({
    orgId: opts.orgId,
    tenancyId,
    amount: rupiah(opts.amount ?? 1_350_000),
    fromDate: opts.startsOn,
    reason: "start",
  });
  const occupancyIds = opts.memberIds.map(() => newId());
  if (occupancyIds.length) {
    await db.insert(occupancy).values(
      opts.memberIds.map((memberId, i) => ({
        id: occupancyIds[i]!,
        orgId: opts.orgId,
        roomId: opts.roomId,
        tenancyId,
        memberId,
        startsOn: opts.startsOn,
        endsOn,
      })),
    );
  }
  return { tenancyId, occupancyIds };
}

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
    assignmentId: newId(),
  };
  created.orgIds.push(orgId);
  created.userIds.push(ids.ownerUserId, ids.caretakerUserId, ids.tenantUserId);

  const roles = ["owner", "caretaker", "tenant"] as const;
  await db.insert(organization).values({ id: orgId, name: `Test ${tag}`, slug: `test-${tag}`, createdAt: now });
  await db.insert(user).values(
    roles.map((role) => ({
      id: ids[`${role}UserId`],
      name: `${role} ${tag}`,
      email: `${role}-${tag}@test.invalid`,
      emailVerified: true,
    })),
  );
  await db.insert(member).values(
    roles.map((role) => ({
      id: ids[`${role}MemberId`],
      organizationId: orgId,
      userId: ids[`${role}UserId`],
      role,
      createdAt: now,
    })),
  );
  // The member trigger made their profiles. Tenants and caretakers join with a phone.
  await db
    .update(memberProfile)
    .set({ phone: "+6281234567890" })
    .where(inArray(memberProfile.memberId, [ids.caretakerMemberId, ids.tenantMemberId]));
  await db.insert(kos).values({ id: ids.kosId, orgId, name: `Kos ${tag}`.slice(0, 60), address: "Jl. Test 1" });
  const { roomId, roomTypeId } = await insertRoom(db, { orgId, kosId: ids.kosId, name: "7B" });
  await db
    .insert(caretakerAssignment)
    .values({ id: ids.assignmentId, orgId, memberId: ids.caretakerMemberId, kosId: ids.kosId });
  const stay = await insertStay(db, { orgId, roomId, memberIds: [ids.tenantMemberId], startsOn: "2026-01-01" });
  return { orgId, ...ids, roomId, roomTypeId, tenancyId: stay.tenancyId, occupancyId: stay.occupancyIds[0]! };
}

/**
 * Another member of a test org: a user and member row (the trigger adds the
 * profile), with a phone for tenants and caretakers.
 */
export async function insertMember(
  orgId: string,
  role: "owner" | "caretaker" | "tenant",
  label: string,
): Promise<{ userId: string; memberId: string }> {
  const db = getAdminDb();
  const userId = newId();
  const memberId = newId();
  const tag = `${label}-${newId(8)}`.toLowerCase();
  created.userIds.push(userId);
  await db.insert(user).values({ id: userId, name: `${role} ${tag}`, email: `${role}-${tag}@test.invalid`, emailVerified: true });
  await db.insert(member).values({ id: memberId, organizationId: orgId, userId, role, createdAt: new Date() });
  if (role !== "owner") await db.update(memberProfile).set({ phone: "+6281234567890" }).where(inArray(memberProfile.memberId, [memberId]));
  return { userId, memberId };
}

/** Deletes every org and user this file created. Orgs first: their rows cascade. */
export async function deleteTestOrgs(): Promise<void> {
  const db = getAdminDb();
  const orgIds = created.orgIds.splice(0);
  const userIds = created.userIds.splice(0);
  if (orgIds.length) await db.delete(organization).where(inArray(organization.id, orgIds));
  if (userIds.length) await db.delete(user).where(inArray(user.id, userIds));
}
