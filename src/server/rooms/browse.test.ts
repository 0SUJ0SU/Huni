import { eq } from "drizzle-orm";
import { afterAll, describe, expect, it } from "vitest";
import { rupiah } from "@/i18n/format";
import { addDays, todayIn } from "@/lib/dates";
import { actorOf, actorsOf } from "../../../tests/helpers/actors";
import { createTestOrg, deleteTestOrgs, insertMember, insertRoom, insertRoomType, insertStay } from "../../../tests/helpers/orgs";
import { tenantsIn } from "../../../tests/helpers/stays";
import { getAdminDb } from "../db/admin-client";
import { room, roomType } from "../db/schema/huni";
import { NotAllowed, NotFound } from "../errors";
import { createTenantInvite } from "../invites/invites";
import { sendMoveOutNotice } from "../stays/move-out";
import { approveMoveRequest, createMoveRequest } from "../stays/move-requests";
import { endStay, moveTenant } from "../stays/stays";
import { availabilityOf, kosRooms, shapeKosRooms, tenantRoomDetail } from "./browse";

afterAll(deleteTestOrgs);

const db = () => getAdminDb();
const today = () => todayIn("Asia/Jakarta");

describe("availabilityOf", () => {
  const day = "2026-12-25";
  const base = { status: "vacant" as const, stays: [], openInvites: 0, freeFrom: day };
  it("says free, free from a day, or the status", () => {
    expect(availabilityOf(base, day)).toEqual({ kind: "free" });
    expect(availabilityOf({ ...base, stays: [{ startsOn: "2026-01-01", endsOn: "2027-01-31" }], freeFrom: "2027-02-01" }, day)).toEqual({ kind: "from", date: "2027-02-01" });
    expect(availabilityOf({ ...base, stays: [{ startsOn: "2026-01-01", endsOn: null }], freeFrom: null }, day)).toEqual({ kind: "status", status: "occupied" });
    expect(availabilityOf({ ...base, openInvites: 1, freeFrom: null }, day)).toEqual({ kind: "status", status: "reserved" });
    expect(availabilityOf({ ...base, status: "maintenance" }, day)).toEqual({ kind: "status", status: "maintenance" });
  });
});

describe("shapeKosRooms", () => {
  const type = (id: string, price: number) => ({ id, name: id, sizeLabel: null, facilities: [], customFacilities: [], price });
  const r = (name: string, typeId: string, rentOverride: number | null = null) => ({
    id: name, name, typeId, rentOverride, status: "vacant" as const, stays: [], openInvites: 0, freeFrom: "2026-12-25",
  });
  const raw = {
    kosName: "Kos Melati 12", address: "Jl. Melati No. 12, Tebet", today: "2026-12-25",
    types: [type("Deluxe", 1_750_000), type("Standard", 1_350_000)],
    rooms: [r("10A", "Deluxe"), r("2A", "Deluxe", 1_950_000), r("7B", "Deluxe", 1_750_000), r("2C", "Standard")],
  };

  it("puts the cheapest type first and your room first in its type", () => {
    const shaped = shapeKosRooms(raw, "7B", true);
    expect(shaped.types.map((t) => [t.name, t.rooms.map((x) => x.name)])).toEqual([
      ["Standard", ["2C"]],
      ["Deluxe", ["7B", "2A", "10A"]],
    ]);
    expect(shaped.types[1]!.rooms.map((x) => x.ownRent)).toEqual([null, 1_950_000, null]);
    expect(shaped.yourRoom).toEqual({ id: "7B", name: "7B", typeName: "Deluxe" });
  });

  it("shows only your room before you move in", () => {
    expect(shapeKosRooms(raw, "7B", false).types.map((t) => t.rooms.map((x) => x.name))).toEqual([[], ["7B"]]);
  });
});

describe("tenant room readers on Neon", () => {
  it("shows a current tenant every active room and when it's free, never who lives there", async () => {
    const org = await createTestOrg("browse");
    const { owner, caretaker, tenant } = await actorsOf(org);
    const typeId = await insertRoomType(db(), { orgId: org.orgId, kosId: org.kosId, name: "Deluxe", maxOccupants: 2, price: 1_750_000 });
    const add = async (name: string) => (await insertRoom(db(), { orgId: org.orgId, kosId: org.kosId, name, roomTypeId: typeId })).roomId;
    const [free, taken, leaving, invited, archived] = [await add("2C"), await add("2D"), await add("2E"), await add("2F"), await add("2G")];
    await db().update(room).set({ archivedAt: new Date() }).where(eq(room.id, archived!));
    await db().update(room).set({ rentOverride: rupiah(1_950_000) }).where(eq(room.id, free!));
    const { people } = await tenantsIn(org, taken!, addDays(today(), -30));
    const other = await tenantsIn(org, leaving!, addDays(today(), -30));
    await endStay(owner, other.people[0]!.occupancyIds[0]!, { lastDay: addDays(today(), 10) });
    await createTenantInvite(owner, invited!, { moveInOn: today() });

    const rooms = await kosRooms(tenant);
    expect(rooms.yourRoom).toMatchObject({ id: org.roomId, name: "7B" });
    const deluxe = rooms.types.find((t) => t.id === typeId)!;
    expect(deluxe.rooms.map((r) => [r.name, r.availability, r.ownRent])).toEqual([
      ["2C", { kind: "free" }, 1_950_000],
      ["2D", { kind: "status", status: "occupied" }, null],
      ["2E", { kind: "from", date: addDays(today(), 11) }, null],
      ["2F", { kind: "status", status: "reserved" }, null],
    ]);
    expect(JSON.stringify(rooms)).not.toContain(people[0]!.memberId);

    await expect(kosRooms(owner)).rejects.toBeInstanceOf(NotAllowed);
    await expect(kosRooms(caretaker)).rejects.toBeInstanceOf(NotAllowed);
    await expect(tenantRoomDetail(tenant, archived!)).rejects.toBeInstanceOf(NotFound);
  });

  it("offers Ask to move on a free room and the waitlist on a taken one, and agrees with the writer", async () => {
    const org = await createTestOrg("room-ask");
    const { owner } = await actorsOf(org);
    await db().update(roomType).set({ maxOccupants: 2 }).where(eq(roomType.id, org.roomTypeId));
    const { roomId: shared } = await insertRoom(db(), { orgId: org.orgId, kosId: org.kosId, name: "8B", maxOccupants: 2 });
    const { roomId: free } = await insertRoom(db(), { orgId: org.orgId, kosId: org.kosId, name: "9B", maxOccupants: 2 });
    const { people } = await tenantsIn(org, shared, addDays(today(), -30), 2);
    const [rani, ayu] = [await people[0]!.actor(), await people[1]!.actor()];

    expect(await tenantRoomDetail(rani, free)).toMatchObject({
      yours: false, waitlist: false, price: 1_350_000, availability: { kind: "free" }, leaving: false, request: null,
      from: { name: "8B", rent: 1_350_000 }, roommate: { memberId: ayu.memberId },
    });
    expect((await tenantRoomDetail(rani, org.roomId)).waitlist).toBe(true);
    expect(await tenantRoomDetail(rani, shared)).toMatchObject({ yours: true, from: null });

    const first = await createMoveRequest(rani, { toRoomId: org.roomId, withMemberId: ayu.memberId });
    expect(first.status).toBe("waiting");
    const asked = await tenantRoomDetail(rani, org.roomId);
    expect(asked.request).toMatchObject({ id: first.requestId, status: "waiting", mine: true, place: 1, toRoomName: "7B", otherName: expect.stringMatching(/^tenant /) });
    // Ayu sees the same request, not as the one who asked, and from any room.
    expect((await tenantRoomDetail(ayu, free)).request).toMatchObject({ id: first.requestId, mine: false });

    // Another tenant is second in line.
    const { roomId: third } = await insertRoom(db(), { orgId: org.orgId, kosId: org.kosId, name: "1A" });
    const sinta = await (await tenantsIn(org, third, addDays(today(), -30))).people[0]!.actor();
    await createMoveRequest(sinta, { toRoomId: org.roomId });
    expect((await tenantRoomDetail(sinta, org.roomId)).request).toMatchObject({ place: 2 });

    await endStay(owner, org.occupancyId, { lastDay: today() });
    const moveOn = addDays(today(), 1);
    await approveMoveRequest(owner, first.requestId, { moveOn });
    expect(await tenantRoomDetail(rani, org.roomId)).toMatchObject({ request: { status: "approved", moveOn }, leaving: true, roommate: null });
  });

  it("shows a move the owner booked on their own room, but not to a roommate who stays", async () => {
    const org = await createTestOrg("room-owner-move");
    const { owner } = await actorsOf(org);
    const { roomId: shared } = await insertRoom(db(), { orgId: org.orgId, kosId: org.kosId, name: "8B", maxOccupants: 2 });
    const { roomId: free } = await insertRoom(db(), { orgId: org.orgId, kosId: org.kosId, name: "2C" });
    const { people } = await tenantsIn(org, shared, addDays(today(), -30), 2);
    const moveOn = addDays(today(), 7);
    await moveTenant(owner, people[0]!.occupancyIds[0]!, { toRoomId: free, moveOn });
    expect((await tenantRoomDetail(await people[0]!.actor(), shared)).request).toMatchObject({ status: "approved", toRoomId: free, toRoomName: "2C", moveOn });
    expect((await tenantRoomDetail(await people[1]!.actor(), shared)).request).toBeNull();
  });

  it("knows when a notice stops them asking", async () => {
    const org = await createTestOrg("room-leaving");
    const { tenant } = await actorsOf(org);
    const { roomId } = await insertRoom(db(), { orgId: org.orgId, kosId: org.kosId, name: "2C" });
    await sendMoveOutNotice(tenant, { lastDay: addDays(today(), 30) });
    expect((await tenantRoomDetail(tenant, roomId)).leaving).toBe(true);
  });

  it("keeps someone moving in to their own room, and everyone to their own kos and org", async () => {
    const org = await createTestOrg("room-limits");
    const { owner, tenant } = await actorsOf(org);
    const { roomId } = await insertRoom(db(), { orgId: org.orgId, kosId: org.kosId, name: "3D" });
    const upcoming = await (await tenantsIn(org, roomId, addDays(today(), 4))).people[0]!.actor();
    expect(await tenantRoomDetail(upcoming, roomId)).toMatchObject({ yours: true, price: 1_350_000 });
    await expect(tenantRoomDetail(upcoming, org.roomId)).rejects.toBeInstanceOf(NotAllowed);
    expect((await kosRooms(upcoming)).types.flatMap((t) => t.rooms.map((r) => r.name))).toEqual(["3D"]);

    const gone = await insertMember(org.orgId, "tenant", "gone");
    const { roomId: old } = await insertRoom(db(), { orgId: org.orgId, kosId: org.kosId, name: "1B" });
    await insertStay(db(), { orgId: org.orgId, roomId: old, memberIds: [gone.memberId], startsOn: "2025-01-01", endsOn: addDays(today(), -5) });
    const former = await actorOf(org.orgId, gone, "tenant");
    await expect(kosRooms(former)).rejects.toBeInstanceOf(NotAllowed);
    await expect(tenantRoomDetail(former, old)).rejects.toBeInstanceOf(NotAllowed);

    const elsewhere = await createTestOrg("room-other-org");
    await expect(tenantRoomDetail(tenant, elsewhere.roomId)).rejects.toBeInstanceOf(NotFound);
    await expect(tenantRoomDetail(owner, org.roomId)).rejects.toBeInstanceOf(NotAllowed);
  });
});
