import { afterAll, describe, expect, it } from "vitest";
import { createTestOrg, deleteTestOrgs, insertStay, testInviteCode } from "../../../tests/helpers/orgs";
import { getAdminDb } from "../db/admin-client";
import { inviteCode, room } from "../db/schema/huni";
import type { Actor } from "../permissions/can";
import { groupRooms, roomsOf, tenantRoom } from "./rooms";

afterAll(deleteTestOrgs);

const r = (name: string, groupLabel: string | null) => ({ id: name, name, status: "vacant" as const, groupLabel });

describe("groupRooms", () => {
  it("orders floors and rooms naturally, with rooms without a floor last", () => {
    const groups = groupRooms([r("10A", "Floor 10"), r("2B", "Floor 2"), r("Annex", null), r("2A", "Floor 2"), r("1A", " Floor 1 ")]);
    expect(groups.map((g) => [g.label, g.rooms.map((x) => x.name)])).toEqual([
      ["Floor 1", ["1A"]],
      ["Floor 2", ["2A", "2B"]],
      ["Floor 10", ["10A"]],
      [null, ["Annex"]],
    ]);
  });
});

describe("rooms on Neon", () => {
  it("lists a kos's active rooms for those who may read them, and refuses others", async () => {
    const org = await createTestOrg("shell-rooms");
    const db = getAdminDb();
    const typed = { orgId: org.orgId, kosId: org.kosId, roomTypeId: org.roomTypeId };
    const [, , reservedByCode, reservedByStay] = await db
      .insert(room)
      .values([
        { ...typed, name: "1A", groupLabel: "Floor 1" },
        { ...typed, name: "1B", groupLabel: "Floor 1", status: "maintenance" },
        { ...typed, name: "1C", groupLabel: "Floor 1" },
        { ...typed, name: "1D", groupLabel: "Floor 1" },
        { ...typed, name: "1E", groupLabel: "Floor 1", status: "reserved" },
        { ...typed, name: "OLD", archivedAt: new Date() },
      ])
      .returning({ id: room.id });
    await db.insert(inviteCode).values({
      orgId: org.orgId,
      kind: "tenant",
      code: testInviteCode(),
      kosId: org.kosId,
      roomId: reservedByCode!.id,
      moveInOn: "2026-12-20",
      createdBy: org.ownerMemberId,
    });
    await insertStay(db, { orgId: org.orgId, roomId: reservedByStay!.id, memberIds: [org.caretakerMemberId], startsOn: "2099-01-01" });
    const on = { archived: false, caretakerCanPost: false, caretakerCanBroadcast: false, caretakerCanRecordCash: false };
    const owner: Actor = {
      userId: org.ownerUserId,
      orgId: org.orgId,
      memberId: org.ownerMemberId,
      role: "owner",
      isDemo: false,
      caretakerKosIds: [],
      tenantState: null,
      tenantKosId: null,
      tenantRoomId: null,
      tenancyId: null,
      accessUntil: null,
      ownerName: null,
      kos: { [org.kosId]: on },
    };
    const groups = await roomsOf(owner, org.kosId);
    expect(groups.map((g) => [g.label, g.rooms.map((x) => [x.name, x.status])])).toEqual([
      [
        "Floor 1",
        [
          ["1A", "vacant"],
          ["1B", "maintenance"],
          ["1C", "reserved"],
          ["1D", "reserved"],
          ["1E", "reserved"],
        ],
      ],
      [null, [["7B", "occupied"]]],
    ]);
    await expect(roomsOf({ ...owner, kos: {} }, org.kosId)).rejects.toThrow("Not allowed");
  });

  it("finds the tenant's room and kos, and nothing for others", async () => {
    const org = await createTestOrg("shell-tenant-room");
    const tenant: Actor = {
      userId: org.tenantUserId,
      orgId: org.orgId,
      memberId: org.tenantMemberId,
      role: "tenant",
      isDemo: false,
      caretakerKosIds: [],
      tenantState: "current",
      tenantKosId: org.kosId,
      tenantRoomId: org.roomId,
      tenancyId: org.tenancyId,
      accessUntil: null,
      ownerName: null,
      kos: {},
    };
    expect(await tenantRoom(tenant)).toEqual({ roomName: "7B", kosName: expect.stringMatching(/^Kos /), timeZone: "Asia/Jakarta" });
    expect(await tenantRoom({ ...tenant, tenantRoomId: null, ownerName: null })).toBeNull();
    expect(await tenantRoom({ ...tenant, role: "owner" })).toBeNull();
  });
});
