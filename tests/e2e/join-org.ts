import { eq, inArray } from "drizzle-orm";
import { getAdminDb } from "../../src/server/db/admin-client";
import { user } from "../../src/server/db/schema/auth";
import { inviteCode, kos, memberProfile, room, roomType } from "../../src/server/db/schema/huni";
import { rupiah } from "../../src/i18n/format";
import { createTestOrg, insertMember, insertRoom, insertStay, testInviteCode, type TestOrg } from "../helpers/orgs";

/**
 * Kos Melati 12 with Ibu Sari, a room 7B anyone can be invited to, and codes
 * for it, made with the admin client. The owner's own screens for making codes
 * have their own specs. Clean up with deleteTestOrgs().
 */
export type JoinOrg = TestOrg & { freeRoomId: string };

export async function joinOrg(label: string): Promise<JoinOrg> {
  const db = getAdminDb();
  const org = await createTestOrg(label);
  await db.update(kos).set({ name: "Kos Melati 12", address: "Jl. Melati No. 12, Tebet" }).where(eq(kos.id, org.kosId));
  await db.update(user).set({ name: "Ibu Sari" }).where(eq(user.id, org.ownerUserId));
  await db.update(memberProfile).set({ displayName: "Ibu Sari" }).where(eq(memberProfile.memberId, org.ownerMemberId));
  await db.update(room).set({ name: "2A" }).where(eq(room.id, org.roomId));
  const { roomId: freeRoomId, roomTypeId } = await insertRoom(db, { orgId: org.orgId, kosId: org.kosId, name: "7B" });
  await db.update(roomType).set({ name: "Deluxe", price: rupiah(1_750_000) }).where(eq(roomType.id, roomTypeId));
  return { ...org, freeRoomId };
}

type CodeState = { expiresAt?: Date; usedAt?: Date; revokedAt?: Date };

export async function tenantCode(org: JoinOrg, moveInOn: string, state: CodeState = {}): Promise<string> {
  const code = testInviteCode();
  await getAdminDb().insert(inviteCode).values({ orgId: org.orgId, kind: "tenant", code, kosId: org.kosId, roomId: org.freeRoomId, moveInOn, createdBy: org.ownerMemberId, ...state });
  return code;
}

export async function caretakerCode(org: JoinOrg): Promise<string> {
  const code = testInviteCode();
  await getAdminDb().insert(inviteCode).values({ orgId: org.orgId, kind: "caretaker", code, kosId: org.kosId, createdBy: org.ownerMemberId });
  return code;
}

/** Someone else moves into 7B. */
export async function fillRoom(org: JoinOrg): Promise<void> {
  const { memberId } = await insertMember(org.orgId, "tenant", "filler");
  await insertStay(getAdminDb(), { orgId: org.orgId, roomId: org.freeRoomId, memberIds: [memberId], startsOn: "2026-01-01" });
}

/** The phones saved for the people named, in this org. */
export async function phonesOf(org: JoinOrg, names: string[]): Promise<(string | null)[]> {
  const rows = await getAdminDb().select({ orgId: memberProfile.orgId, phone: memberProfile.phone }).from(memberProfile).where(inArray(memberProfile.displayName, names));
  return rows.filter((r) => r.orgId === org.orgId).map((r) => r.phone);
}

/** The code of a demo org's open invite for 9B. */
export async function demoCode(orgId: string): Promise<string> {
  const [row] = await getAdminDb().select({ code: inviteCode.code }).from(inviteCode).where(eq(inviteCode.orgId, orgId));
  return row!.code;
}
