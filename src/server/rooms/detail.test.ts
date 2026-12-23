import { afterAll, describe, expect, it } from "vitest";
import { addDays, todayIn } from "@/lib/dates";
import { actorsOf } from "../../../tests/helpers/actors";
import { createTestOrg, deleteTestOrgs, insertMember, insertRoom, insertStay, testInviteCode } from "../../../tests/helpers/orgs";
import { getAdminDb } from "../db/admin-client";
import { conditionCheck, inviteCode, moveOutNotice, moveRequest } from "../db/schema/huni";
import { NotAllowed } from "../errors";
import { roomDetail, shapeRoomDetail } from "./detail";

afterAll(deleteTestOrgs);

const db = () => getAdminDb();
const today = () => todayIn("Asia/Jakarta");

describe("shapeRoomDetail", () => {
  const raw = {
    id: "r",
    name: "7B",
    groupLabel: "Floor 3",
    kosId: "k",
    kosName: "Kos Melati 12",
    timeZone: "Asia/Jakarta" as const,
    today: "2026-12-22",
    status: "vacant" as const,
    archived: false,
    archivedOn: null,
    rentOverride: null,
    type: { id: "t", name: "Deluxe", sizeLabel: "3×4 m", maxOccupants: 2, facilities: [], customFacilities: [], archived: false, price: 1_750_000 },
    stays: [{ startsOn: "2026-06-15", endsOn: null }],
    occupants: [
      { occupancyId: "o1", tenancyId: "s", memberId: "rani", name: "Rani", phone: null, startsOn: "2026-06-15", endsOn: null, notice: null, move: null, arrival: null },
    ],
    openCodes: [],
    waitlist: [],
    checks: [],
  };

  it("leaves a place for a code beside one open-ended occupant of a room for two", () => {
    expect(shapeRoomDetail(raw, { money: true, manage: true })).toMatchObject({ status: "occupied", codesLeft: 1, empty: false, price: 1_750_000 });
  });

  it("frees a leaving occupant's place, and none for an archived room", () => {
    const leaving = { ...raw, occupants: [{ ...raw.occupants[0]!, endsOn: "2027-01-31" }] };
    expect(shapeRoomDetail(leaving, { money: true, manage: true }).codesLeft).toBe(2);
    expect(shapeRoomDetail({ ...raw, archived: true }, { money: true, manage: true }).codesLeft).toBe(0);
  });

  it("prefers the room's own rent, and hides money and management from caretakers", () => {
    expect(shapeRoomDetail({ ...raw, rentOverride: 1_950_000 }, { money: true, manage: true })).toMatchObject({ price: 1_950_000, ownRent: 1_950_000, typePrice: 1_750_000 });
    expect(shapeRoomDetail({ ...raw, rentOverride: 1_950_000 }, { money: false, manage: false })).toMatchObject({ price: null, ownRent: null, typePrice: null, codesLeft: 0 });
  });
});

describe("roomDetail on Neon", () => {
  it("shows the owner who lives here, their notice, the codes, the waitlist and the checks", async () => {
    const org = await createTestOrg("room-detail");
    const { owner, caretaker, tenant } = await actorsOf(org);
    const lastDay = addDays(today(), 40);
    await db().insert(moveOutNotice).values({ orgId: org.orgId, memberId: org.tenantMemberId, occupancyId: org.occupancyId, lastDay, reason: "new_job" });
    await db()
      .insert(conditionCheck)
      .values({ orgId: org.orgId, roomId: org.roomId, tenancyId: org.tenancyId, occupancyId: org.occupancyId, kind: "move_in", keysCount: 2, doneBy: org.caretakerMemberId, doneAt: new Date() });
    const { roomId: free } = await insertRoom(db(), { orgId: org.orgId, kosId: org.kosId, name: "2C", roomTypeId: org.roomTypeId });
    const waiting = await insertMember(org.orgId, "tenant", "waiting");
    const { roomId: waitingRoom } = await insertRoom(db(), { orgId: org.orgId, kosId: org.kosId, name: "4A", roomTypeId: org.roomTypeId });
    await insertStay(db(), { orgId: org.orgId, roomId: waitingRoom, memberIds: [waiting.memberId], startsOn: "2026-03-01" });
    await db().insert(moveRequest).values([
      { orgId: org.orgId, kosId: org.kosId, memberId: waiting.memberId, fromRoomId: waitingRoom, toRoomId: free, status: "waiting", position: 1 },
    ]);
    await db().insert(inviteCode).values({
      orgId: org.orgId,
      kind: "tenant",
      code: testInviteCode(),
      kosId: org.kosId,
      roomId: free,
      moveInOn: today(),
      createdBy: org.ownerMemberId,
    });

    const seven = await roomDetail(owner, org.roomId);
    expect(seven).toMatchObject({ name: "7B", status: "occupied", price: 1_350_000, ownRent: null, empty: false, codesLeft: 0 });
    expect(seven.occupants).toEqual([
      expect.objectContaining({
        memberId: org.tenantMemberId,
        state: "current",
        phone: "+6281234567890",
        notice: expect.objectContaining({ status: "sent", lastDay, reason: "new_job", confirmedAt: null }),
        move: null,
      }),
    ]);
    expect(seven.checks).toEqual([expect.objectContaining({ kind: "move_in" })]);

    const twoC = await roomDetail(owner, free);
    expect(twoC).toMatchObject({ status: "reserved", empty: true, codesLeft: 0 });
    expect(twoC.openCodes).toHaveLength(1);
    expect(twoC.waitlist).toEqual([expect.objectContaining({ place: 1, status: "waiting", memberId: waiting.memberId, fromRoomName: "4A", withName: null })]);

    const careView = await roomDetail(caretaker, free);
    expect(careView).toMatchObject({ price: null, openCodes: [], waitlist: [], codesLeft: 0 });
    await expect(roomDetail(tenant, org.roomId)).rejects.toBeInstanceOf(NotAllowed);
    await expect(roomDetail({ ...caretaker, caretakerKosIds: [] }, org.roomId)).rejects.toBeInstanceOf(NotAllowed);

    const stranger = await createTestOrg("room-detail-other");
    await expect(roomDetail((await actorsOf(stranger)).owner, org.roomId)).rejects.toThrow("Not found");
  });

  it("shows someone moving in later as upcoming", async () => {
    const org = await createTestOrg("room-detail-upcoming");
    const { owner } = await actorsOf(org);
    const { roomId } = await insertRoom(db(), { orgId: org.orgId, kosId: org.kosId, name: "9B", roomTypeId: org.roomTypeId });
    const coming = await insertMember(org.orgId, "tenant", "coming");
    const startsOn = addDays(today(), 5);
    await insertStay(db(), { orgId: org.orgId, roomId, memberIds: [coming.memberId], startsOn });
    const detail = await roomDetail(owner, roomId);
    expect(detail).toMatchObject({ status: "reserved", empty: false });
    expect(detail.occupants).toEqual([expect.objectContaining({ state: "upcoming", startsOn })]);
  });
});
