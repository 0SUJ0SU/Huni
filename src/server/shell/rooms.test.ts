import { eq } from "drizzle-orm";
import { afterAll, describe, expect, it } from "vitest";
import { actorsOf } from "../../../tests/helpers/actors";
import { createTestOrg, deleteTestOrgs, insertMember, insertRoomType, insertStay, testInviteCode } from "../../../tests/helpers/orgs";
import { getAdminDb } from "../db/admin-client";
import { newId } from "../db/id";
import { kos, inviteCode, moveRequest, room } from "../db/schema/huni";
import type { Actor } from "../permissions/can";
import { groupRooms, roomsOf, roomsTab, shapeRoomsTab, tenantRoom } from "./rooms";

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

describe("shapeRoomsTab", () => {
  const base = { groupLabel: "Floor 1", status: "vacant" as const, typeName: "Standard", stays: [], occupants: [], openInvites: 0, waiting: 0, waitingMembers: [] };
  const person = (memberId: string, startsOn: string, endsOn: string | null = null) => ({ memberId, name: memberId, startsOn, endsOn });

  it("counts people living here today once, the rooms they're in, and people waiting once", () => {
    const tab = shapeRoomsTab({
      today: "2026-12-22",
      typeNames: ["Deluxe", "Standard"],
      archived: [],
      rooms: [
        { ...base, id: "a", name: "1A", stays: [{ startsOn: "2026-01-01", endsOn: null }], occupants: [person("rani", "2026-01-01"), person("ayu", "2026-12-01")] },
        { ...base, id: "b", name: "1B", stays: [{ startsOn: "2027-01-01", endsOn: null }], occupants: [person("wulan", "2027-01-01")], waiting: 2, waitingMembers: ["nadia", "sinta"] },
        { ...base, id: "c", name: "1C", waiting: 1, waitingMembers: ["nadia"] },
      ],
    });
    expect(tab.living).toEqual({ people: 2, rooms: 1 });
    expect(tab.waitingPeople).toBe(2);
    expect(tab.groups[0]!.rooms.map((r) => [r.name, r.status, r.waiting])).toEqual([
      ["1A", "occupied", 0],
      ["1B", "reserved", 2],
      ["1C", "vacant", 1],
    ]);
  });

  it("gives the date a room frees up once every occupant has a last day", () => {
    const tab = shapeRoomsTab({
      today: "2026-12-22",
      typeNames: [],
      archived: [],
      rooms: [
        { ...base, id: "a", name: "2D", stays: [{ startsOn: "2025-08-01", endsOn: "2027-01-31" }], occupants: [person("budi", "2025-08-01", "2027-01-31")] },
        { ...base, id: "b", name: "2E", stays: [{ startsOn: "2025-08-01", endsOn: null }], occupants: [person("andi", "2025-08-01")] },
      ],
    });
    expect(tab.groups[0]!.rooms.map((r) => r.availableFrom)).toEqual(["2027-02-01", null]);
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

  it("gives the tab's rows: occupants, waitlist counts, type names and archived rooms", async () => {
    const org = await createTestOrg("shell-rooms-tab");
    const db = getAdminDb();
    const { owner, caretaker, tenant } = await actorsOf(org);
    const [free, old] = await db
      .insert(room)
      .values([
        { orgId: org.orgId, kosId: org.kosId, roomTypeId: org.roomTypeId, name: "2C", groupLabel: "Floor 2" },
        { orgId: org.orgId, kosId: org.kosId, roomTypeId: org.roomTypeId, name: "OLD", archivedAt: new Date("2026-11-01T18:30:00Z") },
      ])
      .returning({ id: room.id });
    const waiting = await insertMember(org.orgId, "tenant", "waiting");
    await db.insert(moveRequest).values({
      orgId: org.orgId,
      kosId: org.kosId,
      memberId: org.tenantMemberId,
      withMemberId: waiting.memberId,
      fromRoomId: org.roomId,
      toRoomId: free!.id,
      status: "pending",
      position: 1,
    });

    const tab = await roomsTab(owner, org.kosId);
    expect(tab.living).toEqual({ people: 1, rooms: 1 });
    expect(tab.waitingPeople).toBe(2);
    // 18:30 UTC is already the next day in Jakarta.
    expect(tab.archived).toEqual([{ id: old!.id, name: "OLD", archivedOn: "2026-11-02" }]);
    expect(tab.typeNames).toHaveLength(1);
    const rows = tab.groups.flatMap((g) => g.rooms);
    expect(rows.find((r) => r.name === "2C")).toMatchObject({ status: "vacant", waiting: 1, occupants: [] });
    expect(rows.find((r) => r.name === "7B")).toMatchObject({
      status: "occupied",
      occupants: [{ memberId: org.tenantMemberId, startsOn: "2026-01-01", endsOn: null }],
    });
    expect((await roomsTab(caretaker, org.kosId)).groups).toEqual(tab.groups);
    await expect(roomsTab(tenant, org.kosId)).rejects.toThrow("Not allowed");
  });

  it("gives a kos with types and no rooms its type names", async () => {
    const org = await createTestOrg("shell-rooms-empty");
    const db = getAdminDb();
    const kosId = newId();
    await db.insert(kos).values({ id: kosId, orgId: org.orgId, name: "Kos Kenanga 5" });
    await insertRoomType(db, { orgId: org.orgId, kosId, name: "Standard" });
    const owner = (await actorsOf(org)).owner;
    const tab = await roomsTab({ ...owner, kos: { ...owner.kos, [kosId]: owner.kos[org.kosId]! } }, kosId);
    expect(tab).toMatchObject({ groups: [], typeNames: ["Standard"], living: { people: 0, rooms: 0 }, waitingPeople: 0, archived: [] });
    await db.delete(kos).where(eq(kos.id, kosId));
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
