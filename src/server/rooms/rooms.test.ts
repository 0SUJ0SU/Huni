import { eq, inArray } from "drizzle-orm";
import { afterAll, describe, expect, it } from "vitest";
import { addDays, firstOfNextMonth, todayIn } from "@/lib/dates";
import { getAdminDb } from "@/server/db/admin-client";
import { inviteCode, moveRequest, notification, room, roomType, tenancyRent } from "@/server/db/schema/huni";
import { NotAllowed, NotFound, Refused } from "@/server/errors";
import { actorsOf } from "../../../tests/helpers/actors";
import {
  createTestOrg,
  deleteTestOrgs,
  insertMember,
  insertRoom,
  insertRoomType,
  insertStay,
  type TestOrg,
  testInviteCode,
} from "../../../tests/helpers/orgs";
import { addRooms, archiveRoom, restoreRoom, roomRentImpact, updateRoom } from "./rooms";

afterAll(deleteTestOrgs);

const db = () => getAdminDb();
const today = () => todayIn("Asia/Jakarta");

async function refusal(promise: Promise<unknown>): Promise<{ code: string; params: Record<string, unknown> }> {
  const error = await promise.then(
    () => null,
    (e: unknown) => e,
  );
  if (!(error instanceof Refused)) throw new Error(`Expected a refusal, got ${String(error)}`);
  return { code: error.code, params: error.params };
}

async function roomNames(kosId: string) {
  return (await db().select({ name: room.name }).from(room).where(eq(room.kosId, kosId))).map((r) => r.name).sort();
}

async function rentRows(tenancyId: string) {
  return db()
    .select({ fromDate: tenancyRent.fromDate, amount: tenancyRent.amount, reason: tenancyRent.reason })
    .from(tenancyRent)
    .where(eq(tenancyRent.tenancyId, tenancyId))
    .orderBy(tenancyRent.fromDate);
}

async function openCode(org: TestOrg, roomId: string): Promise<string> {
  const [row] = await db()
    .insert(inviteCode)
    .values({ orgId: org.orgId, kind: "tenant", code: testInviteCode(), kosId: org.kosId, roomId, moveInOn: today(), createdBy: org.ownerMemberId })
    .returning({ id: inviteCode.id });
  return row!.id;
}

describe("addRooms()", () => {
  it("adds a range of one type, with their own rent unless it's the type's price", async () => {
    const org = await createTestOrg("rooms-add");
    const { owner } = await actorsOf(org);
    const { names, roomIds } = await addRooms(owner, org.kosId, { from: "3D", to: "3F", roomTypeId: org.roomTypeId, groupLabel: "Floor 3", rentOverride: 1_500_000 });
    expect(names).toEqual(["3D", "3E", "3F"]);
    const rows = await db().select().from(room).where(inArray(room.id, roomIds));
    expect(rows.map((r) => [r.name, r.groupLabel, r.rentOverride, r.status]).sort()).toEqual([
      ["3D", "Floor 3", 1_500_000, "vacant"],
      ["3E", "Floor 3", 1_500_000, "vacant"],
      ["3F", "Floor 3", 1_500_000, "vacant"],
    ]);

    const same = await addRooms(owner, org.kosId, { from: "4A", roomTypeId: org.roomTypeId, rentOverride: 1_350_000 });
    const [plain] = await db().select({ rentOverride: room.rentOverride }).from(room).where(eq(room.id, same.roomIds[0]!));
    expect(plain!.rentOverride).toBeNull();
  });

  it("refuses the whole add when names are taken, listing them", async () => {
    const org = await createTestOrg("rooms-taken");
    const { owner } = await actorsOf(org);
    expect(await refusal(addRooms(owner, org.kosId, { from: "7A", to: "7C", roomTypeId: org.roomTypeId }))).toEqual({
      code: "names-taken",
      params: { names: ["7B"] },
    });
    expect(await roomNames(org.kosId)).toEqual(["7B"]);
  });

  it("passes on range errors and refuses another kos's or an archived type", async () => {
    const org = await createTestOrg("rooms-bad");
    const other = await createTestOrg("rooms-bad-other");
    const { owner } = await actorsOf(org);
    expect((await refusal(addRooms(owner, org.kosId, { from: "1", to: "51", roomTypeId: org.roomTypeId }))).code).toBe("range-too-many");
    expect((await refusal(addRooms(owner, org.kosId, { from: "3F", to: "3D", roomTypeId: org.roomTypeId }))).code).toBe("range-backwards");
    await expect(addRooms(owner, org.kosId, { from: "9A", roomTypeId: other.roomTypeId })).rejects.toBeInstanceOf(NotFound);

    const archived = await insertRoomType(db(), { orgId: org.orgId, kosId: org.kosId, name: "Old" });
    await db().update(roomType).set({ archivedAt: new Date() }).where(eq(roomType.id, archived));
    expect((await refusal(addRooms(owner, org.kosId, { from: "9A", roomTypeId: archived }))).code).toBe("type-archived");
  });

  it("is the owner's alone", async () => {
    const org = await createTestOrg("rooms-perm");
    const { caretaker } = await actorsOf(org);
    await expect(addRooms(caretaker, org.kosId, { from: "9A", roomTypeId: org.roomTypeId })).rejects.toBeInstanceOf(NotAllowed);
  });
});

describe("updateRoom()", () => {
  it("renames, regroups and sets the manual status, refusing a taken name", async () => {
    const org = await createTestOrg("rooms-edit");
    const { owner } = await actorsOf(org);
    const { roomId } = await insertRoom(db(), { orgId: org.orgId, kosId: org.kosId, roomTypeId: org.roomTypeId, name: "1A" });
    await updateRoom(owner, roomId, { name: "1Z", groupLabel: "Ground", status: "maintenance" });
    const [row] = await db().select().from(room).where(eq(room.id, roomId));
    expect(row).toMatchObject({ name: "1Z", groupLabel: "Ground", status: "maintenance" });
    expect(await refusal(updateRoom(owner, roomId, { name: "7B" }))).toEqual({ code: "names-taken", params: { names: ["7B"] } });
  });

  it("refuses Under repair with someone living there or moving in", async () => {
    const org = await createTestOrg("rooms-repair");
    const { owner } = await actorsOf(org);
    expect((await refusal(updateRoom(owner, org.roomId, { status: "maintenance" }))).code).toBe("room-not-empty-repair");

    const { roomId } = await insertRoom(db(), { orgId: org.orgId, kosId: org.kosId, roomTypeId: org.roomTypeId, name: "8A" });
    const t = await insertMember(org.orgId, "tenant", "upcoming");
    await insertStay(db(), { orgId: org.orgId, roomId, memberIds: [t.memberId], startsOn: addDays(today(), 10) });
    expect((await refusal(updateRoom(owner, roomId, { status: "maintenance" }))).code).toBe("room-not-empty-repair");
  });

  it("asks for a date when a type change changes the rent, then writes type_change and notifies", async () => {
    const org = await createTestOrg("rooms-type");
    const { owner } = await actorsOf(org);
    const deluxe = await insertRoomType(db(), { orgId: org.orgId, kosId: org.kosId, name: "Deluxe", price: 1_750_000, maxOccupants: 2 });

    const impact = await roomRentImpact(owner, org.roomId, { roomTypeId: deluxe });
    expect(impact).toMatchObject({ needsDate: true, newPrice: 1_750_000, tenants: 1, names: [expect.stringMatching(/^tenant rooms-type/)], defaultFrom: firstOfNextMonth(today()) });
    expect((await refusal(updateRoom(owner, org.roomId, { roomTypeId: deluxe }))).code).toBe("date-needed");
    // Refused means nothing was kept, the type included.
    const [still] = await db().select({ roomTypeId: room.roomTypeId }).from(room).where(eq(room.id, org.roomId));
    expect(still!.roomTypeId).toBe(org.roomTypeId);

    const from = firstOfNextMonth(today());
    const result = await updateRoom(owner, org.roomId, { roomTypeId: deluxe }, { rentFrom: from });
    expect(result).toEqual({ tenancyIds: [org.tenancyId], notified: [org.tenantMemberId] });
    expect(await rentRows(org.tenancyId)).toEqual([
      { fromDate: "2026-01-01", amount: 1_350_000, reason: "start" },
      { fromDate: from, amount: 1_750_000, reason: "type_change" },
    ]);
    const sent = await db().select({ kind: notification.kind }).from(notification).where(eq(notification.memberId, org.tenantMemberId));
    expect(sent).toEqual([{ kind: "price.changed" }]);
  });

  it("asks no date for a type change on a room with its own rent", async () => {
    const org = await createTestOrg("rooms-type-own");
    const { owner } = await actorsOf(org);
    await db().update(room).set({ rentOverride: 1_500_000 as never }).where(eq(room.id, org.roomId));
    const deluxe = await insertRoomType(db(), { orgId: org.orgId, kosId: org.kosId, name: "Deluxe", price: 1_750_000 });
    expect(await updateRoom(owner, org.roomId, { roomTypeId: deluxe })).toEqual({ tenancyIds: [], notified: [] });
    expect(await rentRows(org.tenancyId)).toHaveLength(1);
  });

  it("writes room_rent_change when its own rent is set, and again when cleared", async () => {
    const org = await createTestOrg("rooms-own-rent");
    const { owner } = await actorsOf(org);
    const from = firstOfNextMonth(today());
    await updateRoom(owner, org.roomId, { rentOverride: 1_600_000 }, { rentFrom: from });
    expect((await rentRows(org.tenancyId)).at(-1)).toEqual({ fromDate: from, amount: 1_600_000, reason: "room_rent_change" });

    expect((await refusal(updateRoom(owner, org.roomId, { rentOverride: null }))).code).toBe("date-needed");
    const later = firstOfNextMonth(from);
    await updateRoom(owner, org.roomId, { rentOverride: null }, { rentFrom: later });
    // The first change was not yet in effect, so clearing replaced it.
    expect(await rentRows(org.tenancyId)).toEqual([
      { fromDate: "2026-01-01", amount: 1_350_000, reason: "start" },
    ]);
  });

  it("refuses a type with max 1 while two live there", async () => {
    const org = await createTestOrg("rooms-full");
    const { owner } = await actorsOf(org);
    const shared = await insertRoomType(db(), { orgId: org.orgId, kosId: org.kosId, name: "Shared", maxOccupants: 2 });
    const { roomId } = await insertRoom(db(), { orgId: org.orgId, kosId: org.kosId, roomTypeId: shared, name: "2D" });
    const a = await insertMember(org.orgId, "tenant", "a");
    const b = await insertMember(org.orgId, "tenant", "b");
    await insertStay(db(), { orgId: org.orgId, roomId, memberIds: [a.memberId, b.memberId], startsOn: "2026-01-01" });
    expect(await refusal(updateRoom(owner, roomId, { roomTypeId: org.roomTypeId }, { rentFrom: firstOfNextMonth(today()) }))).toEqual({
      code: "room-full-for-type",
      params: { roomId, room: "2D" },
    });
  });

  it("is the owner's alone", async () => {
    const org = await createTestOrg("rooms-edit-perm");
    const { caretaker } = await actorsOf(org);
    await expect(updateRoom(caretaker, org.roomId, { name: "7C" })).rejects.toBeInstanceOf(NotAllowed);
  });
});

describe("archiveRoom() and restoreRoom()", () => {
  it("refuses a room someone lives in", async () => {
    const org = await createTestOrg("rooms-archive-full");
    const { owner } = await actorsOf(org);
    expect((await refusal(archiveRoom(owner, org.roomId))).code).toBe("room-not-empty-archive");
  });

  it("revokes its open codes and declines requests for it in the same step", async () => {
    const org = await createTestOrg("rooms-archive");
    const { owner } = await actorsOf(org);
    const { roomId } = await insertRoom(db(), { orgId: org.orgId, kosId: org.kosId, roomTypeId: org.roomTypeId, name: "5A" });
    const codeId = await openCode(org, roomId);
    const [request] = await db()
      .insert(moveRequest)
      .values({ orgId: org.orgId, kosId: org.kosId, memberId: org.tenantMemberId, fromRoomId: org.roomId, toRoomId: roomId, status: "pending", position: 1 })
      .returning({ id: moveRequest.id });

    expect(await archiveRoom(owner, roomId)).toEqual({ revokedCodes: 1, declinedRequests: 1 });
    const [code] = await db().select({ revokedAt: inviteCode.revokedAt }).from(inviteCode).where(eq(inviteCode.id, codeId));
    expect(code!.revokedAt).not.toBeNull();
    const [req] = await db().select({ status: moveRequest.status, decidedBy: moveRequest.decidedBy }).from(moveRequest).where(eq(moveRequest.id, request!.id));
    expect(req).toEqual({ status: "declined", decidedBy: org.ownerMemberId });
    const sent = await db().select({ kind: notification.kind, params: notification.params }).from(notification).where(eq(notification.memberId, org.tenantMemberId));
    expect(sent).toEqual([{ kind: "moveRequest.decided", params: { requestId: request!.id, toRoomId: roomId, outcome: "declined", moveOn: null } }]);
  });

  it("refuses to restore when the name has been reused or the type archived", async () => {
    const org = await createTestOrg("rooms-restore");
    const { owner } = await actorsOf(org);
    const { roomId } = await insertRoom(db(), { orgId: org.orgId, kosId: org.kosId, roomTypeId: org.roomTypeId, name: "3D" });
    await archiveRoom(owner, roomId);
    const reuse = await addRooms(owner, org.kosId, { from: "3D", roomTypeId: org.roomTypeId });
    expect(await refusal(restoreRoom(owner, roomId))).toEqual({ code: "names-taken", params: { names: ["3D"] } });

    await archiveRoom(owner, reuse.roomIds[0]!);
    await restoreRoom(owner, roomId);
    const [row] = await db().select({ archivedAt: room.archivedAt }).from(room).where(eq(room.id, roomId));
    expect(row!.archivedAt).toBeNull();

    const old = await insertRoomType(db(), { orgId: org.orgId, kosId: org.kosId, name: "Old" });
    const { roomId: oldRoom } = await insertRoom(db(), { orgId: org.orgId, kosId: org.kosId, roomTypeId: old, name: "3X" });
    await archiveRoom(owner, oldRoom);
    await db().update(roomType).set({ archivedAt: new Date() }).where(eq(roomType.id, old));
    expect((await refusal(restoreRoom(owner, oldRoom))).code).toBe("type-archived");
  });

  it("brings back a room whose type was archived with an active type of its kos", async () => {
    const org = await createTestOrg("rooms-restore-type");
    const { owner } = await actorsOf(org);
    const old = await insertRoomType(db(), { orgId: org.orgId, kosId: org.kosId, name: "Old" });
    const { roomId } = await insertRoom(db(), { orgId: org.orgId, kosId: org.kosId, roomTypeId: old, name: "3X" });
    await archiveRoom(owner, roomId);
    await db().update(roomType).set({ archivedAt: new Date() }).where(eq(roomType.id, old));

    // Another kos's type, or the archived one, won't do.
    const other = await createTestOrg("rooms-restore-other");
    await expect(restoreRoom(owner, roomId, { roomTypeId: other.roomTypeId })).rejects.toBeInstanceOf(NotFound);
    expect((await refusal(restoreRoom(owner, roomId, { roomTypeId: old }))).code).toBe("type-archived");

    await restoreRoom(owner, roomId, { roomTypeId: org.roomTypeId });
    const [row] = await db().select({ archivedAt: room.archivedAt, roomTypeId: room.roomTypeId }).from(room).where(eq(room.id, roomId));
    expect(row).toEqual({ archivedAt: null, roomTypeId: org.roomTypeId });
  });

  it("keeps the room's own active type, whatever type is passed", async () => {
    const org = await createTestOrg("rooms-restore-keep");
    const { owner } = await actorsOf(org);
    const other = await insertRoomType(db(), { orgId: org.orgId, kosId: org.kosId, name: "Other" });
    const { roomId } = await insertRoom(db(), { orgId: org.orgId, kosId: org.kosId, roomTypeId: org.roomTypeId, name: "3Y" });
    await archiveRoom(owner, roomId);
    await restoreRoom(owner, roomId, { roomTypeId: other });
    const [row] = await db().select({ roomTypeId: room.roomTypeId }).from(room).where(eq(room.id, roomId));
    expect(row!.roomTypeId).toBe(org.roomTypeId);
  });
});
