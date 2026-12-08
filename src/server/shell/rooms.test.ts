import { afterAll, describe, expect, it } from "vitest";
import { createTestOrg, deleteTestOrgs } from "../../../tests/helpers/orgs";
import { getAdminDb } from "../db/admin-client";
import { room } from "../db/schema/huni";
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
    await db.insert(room).values([
      { orgId: org.orgId, kosId: org.kosId, name: "1A", groupLabel: "Floor 1" },
      { orgId: org.orgId, kosId: org.kosId, name: "OLD", archivedAt: new Date() },
    ]);
    const on = { archived: false, caretakerCanPost: false, caretakerCanBroadcast: false, caretakerCanRecordCash: false };
    const owner: Actor = {
      userId: org.ownerUserId,
      orgId: org.orgId,
      memberId: org.ownerMemberId,
      role: "owner",
      isDemo: false,
      caretakerKosIds: [],
      tenantKosId: null,
      tenantRoomId: null, ownerName: null,
      kos: { [org.kosId]: on },
    };
    const groups = await roomsOf(owner, org.kosId);
    expect(groups).toEqual([
      { label: "Floor 1", rooms: [expect.objectContaining({ name: "1A", status: "vacant" })] },
      { label: null, rooms: [expect.objectContaining({ name: "7B", status: "occupied" })] },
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
      tenantKosId: org.kosId,
      tenantRoomId: org.roomId, ownerName: null,
      kos: {},
    };
    expect(await tenantRoom(tenant)).toEqual({ roomName: "7B", kosName: expect.stringMatching(/^Kos /), timeZone: "Asia/Jakarta" });
    expect(await tenantRoom({ ...tenant, tenantRoomId: null, ownerName: null })).toBeNull();
    expect(await tenantRoom({ ...tenant, role: "owner" })).toBeNull();
  });
});
