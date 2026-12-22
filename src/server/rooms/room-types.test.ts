import { and, eq, inArray } from "drizzle-orm";
import { afterAll, describe, expect, it } from "vitest";
import { addDays, firstOfNextMonth, todayIn } from "@/lib/dates";
import { getAdminDb } from "@/server/db/admin-client";
import { kos, notification, occupancy, room, roomType, tenancyRent } from "@/server/db/schema/huni";
import { NotAllowed, Refused } from "@/server/errors";
import { rupiah } from "@/i18n/format";
import { actorsOf } from "../../../tests/helpers/actors";
import { createTestOrg, deleteTestOrgs, insertMember, insertRoom, insertRoomType, insertStay, type TestOrg } from "../../../tests/helpers/orgs";
import {
  archiveRoomType,
  changeRoomTypePrice,
  copyName,
  createRoomType,
  duplicateRoomType,
  listRoomTypes,
  priceChangeImpact,
  roomTypeDetail,
  saveRoomType,
  updateRoomType,
} from "./room-types";

afterAll(deleteTestOrgs);

const db = () => getAdminDb();
const today = () => todayIn("Asia/Jakarta");
const details = { name: "Deluxe", sizeLabel: "3×4 m", maxOccupants: 2, facilities: ["ac", "desk"], customFacilities: ["Balcony"], price: 1_750_000 };

async function refusal(promise: Promise<unknown>): Promise<{ code: string; params: Record<string, unknown> }> {
  const error = await promise.then(
    () => null,
    (e: unknown) => e,
  );
  if (!(error instanceof Refused)) throw new Error(`Expected a refusal, got ${String(error)}`);
  return { code: error.code, params: error.params };
}

/** A tenant living in `roomId` over the given dates. */
async function tenantIn(org: TestOrg, roomId: string, startsOn: string, endsOn: string | null = null) {
  const tenant = await insertMember(org.orgId, "tenant", "rt");
  const stay = await insertStay(db(), { orgId: org.orgId, roomId, memberIds: [tenant.memberId], startsOn, endsOn });
  return { ...tenant, tenancyId: stay.tenancyId };
}

async function rentRows(tenancyId: string) {
  return db()
    .select({ fromDate: tenancyRent.fromDate, amount: tenancyRent.amount, reason: tenancyRent.reason })
    .from(tenancyRent)
    .where(eq(tenancyRent.tenancyId, tenancyId))
    .orderBy(tenancyRent.fromDate);
}

async function updates(memberIds: string[]) {
  return db()
    .select({ memberId: notification.memberId, kind: notification.kind, params: notification.params })
    .from(notification)
    .where(inArray(notification.memberId, memberIds))
    .orderBy(notification.createdAt);
}

describe("createRoomType()", () => {
  it("adds a type with its facilities, and refuses a name already used in the kos", async () => {
    const org = await createTestOrg("rt-create");
    const { owner } = await actorsOf(org);
    const { roomTypeId } = await createRoomType(owner, org.kosId, { ...details, customFacilities: [" Balcony ", "Balcony", ""] });
    const [row] = await db().select().from(roomType).where(eq(roomType.id, roomTypeId));
    expect(row).toMatchObject({ name: "Deluxe", sizeLabel: "3×4 m", maxOccupants: 2, facilities: ["ac", "desk"], customFacilities: ["Balcony"], price: 1_750_000 });

    expect(await refusal(createRoomType(owner, org.kosId, details))).toEqual({ code: "type-name-taken", params: { name: "Deluxe" } });
  });

  it.each([
    ["an unknown facility", { facilities: ["pool"] }, "facilities"],
    ["eleven custom facilities", { customFacilities: Array.from({ length: 11 }, (_, i) => `F${i}`) }, "customFacilities"],
    ["a 31-character facility", { customFacilities: ["x".repeat(31)] }, "customFacilities"],
    ["three occupants", { maxOccupants: 3 }, "maxOccupants"],
    ["no price", { price: 0 }, "price"],
    ["a price over Rp100.000.000", { price: 100_000_001 }, "price"],
    ["a blank name", { name: "  " }, "name"],
    ["a 41-character name", { name: "x".repeat(41) }, "name"],
  ])("refuses %s", async (_, change, field) => {
    const org = await createTestOrg("rt-invalid");
    const { owner } = await actorsOf(org);
    expect(await refusal(createRoomType(owner, org.kosId, { ...details, ...change }))).toEqual({ code: "invalid", params: { field } });
  });

  it("is the owner's alone", async () => {
    const org = await createTestOrg("rt-perm");
    const { caretaker, tenant } = await actorsOf(org);
    await expect(createRoomType(caretaker, org.kosId, details)).rejects.toBeInstanceOf(NotAllowed);
    await expect(createRoomType(tenant, org.kosId, details)).rejects.toBeInstanceOf(NotAllowed);
  });
});

describe("updateRoomType()", () => {
  it("refuses max 1 while a room of the type has two people at once, naming it", async () => {
    const org = await createTestOrg("rt-max");
    const { owner } = await actorsOf(org);
    const typeId = await insertRoomType(db(), { orgId: org.orgId, kosId: org.kosId, maxOccupants: 2, name: "Shared" });
    const { roomId } = await insertRoom(db(), { orgId: org.orgId, kosId: org.kosId, roomTypeId: typeId, name: "2D" });
    const a = await insertMember(org.orgId, "tenant", "a");
    const b = await insertMember(org.orgId, "tenant", "b");
    await insertStay(db(), { orgId: org.orgId, roomId, memberIds: [a.memberId, b.memberId], startsOn: "2026-01-01" });

    const one = { ...details, name: "Shared", maxOccupants: 1 };
    expect(await refusal(updateRoomType(owner, typeId, one))).toEqual({ code: "type-has-shared-room", params: { roomId, room: "2D" } });
  });

  it("allows max 1 when the two only overlapped in the past", async () => {
    const org = await createTestOrg("rt-max-past");
    const { owner } = await actorsOf(org);
    const typeId = await insertRoomType(db(), { orgId: org.orgId, kosId: org.kosId, maxOccupants: 2, name: "Was shared" });
    const { roomId } = await insertRoom(db(), { orgId: org.orgId, kosId: org.kosId, roomTypeId: typeId, name: "2E" });
    const a = await insertMember(org.orgId, "tenant", "a");
    const b = await insertMember(org.orgId, "tenant", "b");
    const { tenancyId } = await insertStay(db(), { orgId: org.orgId, roomId, memberIds: [a.memberId], startsOn: "2026-01-01" });
    // b shared the stay for a month and left.
    await db()
      .insert(occupancy)
      .values({ orgId: org.orgId, roomId, tenancyId, memberId: b.memberId, startsOn: "2026-02-01", endsOn: "2026-02-28" });

    await updateRoomType(owner, typeId, { ...details, name: "Single now", maxOccupants: 1 });
    const [row] = await db().select().from(roomType).where(eq(roomType.id, typeId));
    expect(row).toMatchObject({ name: "Single now", maxOccupants: 1 });
  });
});

describe("changeRoomTypePrice()", () => {
  /**
   * A type at Rp1.350.000 with: A (current stay), B (own rent, current), C
   * (stay ended last month), D (stay starting in 70 days), E (empty).
   */
  async function priced() {
    const org = await createTestOrg("rt-price");
    const { owner } = await actorsOf(org);
    const typeId = await insertRoomType(db(), { orgId: org.orgId, kosId: org.kosId, price: 1_350_000, name: "Standard" });
    const rooms = {} as Record<"A" | "B" | "C" | "D" | "E", string>;
    for (const name of ["A", "B", "C", "D", "E"] as const) {
      rooms[name] = (await insertRoom(db(), { orgId: org.orgId, kosId: org.kosId, roomTypeId: typeId, name })).roomId;
    }
    await db().update(room).set({ rentOverride: 1_500_000 as never }).where(eq(room.id, rooms.B));
    const a = await tenantIn(org, rooms.A, "2026-01-01");
    const b = await tenantIn(org, rooms.B, "2026-01-01");
    const c = await tenantIn(org, rooms.C, "2025-01-01", addDays(today(), -30));
    const d = await tenantIn(org, rooms.D, addDays(today(), 70));
    return { org, owner, typeId, rooms, a, b, c, d };
  }

  it("asks for a date when current tenants are reached, and refuses one in the past", async () => {
    const { owner, typeId } = await priced();
    expect(await refusal(changeRoomTypePrice(owner, typeId, { price: 1_500_000 }))).toEqual({
      code: "date-needed",
      params: { defaultFrom: firstOfNextMonth(today()) },
    });
    expect((await refusal(changeRoomTypePrice(owner, typeId, { price: 1_500_000, from: addDays(today(), -1) }))).code).toBe("date-in-past");
  });

  it("previews who it reaches and which rooms keep their own rent", async () => {
    const { owner, typeId, rooms } = await priced();
    expect(await priceChangeImpact(owner, typeId)).toEqual({
      stays: 2,
      tenants: 2,
      roomsWithOwnRent: [{ id: rooms.B, name: "B" }],
      today: today(),
      defaultFrom: firstOfNextMonth(today()),
    });
  });

  it("writes rows for current and upcoming stays only, skips own rent, and notifies exactly those tenants", async () => {
    const { owner, typeId, a, b, c, d, rooms } = await priced();
    const from = firstOfNextMonth(today());
    const result = await changeRoomTypePrice(owner, typeId, { price: 1_500_000, from });

    expect(result.tenancyIds.sort()).toEqual([a.tenancyId, d.tenancyId].sort());
    expect(result.notified.sort()).toEqual([a.memberId, d.memberId].sort());
    expect(await rentRows(a.tenancyId)).toEqual([
      { fromDate: "2026-01-01", amount: 1_350_000, reason: "start" },
      { fromDate: from, amount: 1_500_000, reason: "price_change" },
    ]);
    // The upcoming stay's start row takes the new price.
    expect(await rentRows(d.tenancyId)).toEqual([{ fromDate: addDays(today(), 70), amount: 1_500_000, reason: "start" }]);
    expect(await rentRows(b.tenancyId)).toHaveLength(1);
    expect(await rentRows(c.tenancyId)).toHaveLength(1);

    expect(await updates([a.memberId, b.memberId, c.memberId, d.memberId])).toEqual(
      expect.arrayContaining([
        { memberId: a.memberId, kind: "price.changed", params: { tenancyId: a.tenancyId, roomId: rooms.A, amount: 1_500_000, fromDate: from } },
        { memberId: d.memberId, kind: "price.changed", params: { tenancyId: d.tenancyId, roomId: rooms.D, amount: 1_500_000, fromDate: addDays(today(), 70) } },
      ]),
    );
    expect(await updates([b.memberId, c.memberId])).toEqual([]);
    const [type] = await db().select({ price: roomType.price }).from(roomType).where(eq(roomType.id, typeId));
    expect(type!.price).toBe(1_500_000);
  });

  it("replaces a change not yet in effect, and tells the tenant again", async () => {
    const { owner, typeId, a } = await priced();
    const first = firstOfNextMonth(today());
    const second = firstOfNextMonth(first);
    await changeRoomTypePrice(owner, typeId, { price: 1_500_000, from: first });
    await changeRoomTypePrice(owner, typeId, { price: 1_600_000, from: second });
    expect(await rentRows(a.tenancyId)).toEqual([
      { fromDate: "2026-01-01", amount: 1_350_000, reason: "start" },
      { fromDate: second, amount: 1_600_000, reason: "price_change" },
    ]);

    // Back to the old price before it took effect: no row, but a new Update.
    const result = await changeRoomTypePrice(owner, typeId, { price: 1_350_000, from: first });
    expect(await rentRows(a.tenancyId)).toEqual([{ fromDate: "2026-01-01", amount: 1_350_000, reason: "start" }]);
    expect(result.notified).toContain(a.memberId);
    const sent = (await updates([a.memberId])).map((u) => u.params.amount);
    expect(sent).toEqual([1_500_000, 1_600_000, 1_350_000]);
  });

  it("adds a row for an upcoming stay when the change starts after the stay does", async () => {
    const { owner, typeId, org } = await priced();
    const { roomId } = await insertRoom(db(), { orgId: org.orgId, kosId: org.kosId, roomTypeId: typeId, name: "F" });
    const startsOn = addDays(today(), 3);
    const soon = await tenantIn(org, roomId, startsOn);
    const from = addDays(today(), 20);

    await changeRoomTypePrice(owner, typeId, { price: 1_500_000, from });
    expect(await rentRows(soon.tenancyId)).toEqual([
      { fromDate: startsOn, amount: 1_350_000, reason: "start" },
      { fromDate: from, amount: 1_500_000, reason: "price_change" },
    ]);
    const [sent] = await updates([soon.memberId]);
    expect(sent!.params).toEqual({ tenancyId: soon.tenancyId, roomId, amount: 1_500_000, fromDate: from });
  });

  it("updates an upcoming stay's start rent when the change starts on its first day", async () => {
    const { owner, typeId, org } = await priced();
    const { roomId } = await insertRoom(db(), { orgId: org.orgId, kosId: org.kosId, roomTypeId: typeId, name: "G" });
    const startsOn = addDays(today(), 20);
    const later = await tenantIn(org, roomId, startsOn);

    await changeRoomTypePrice(owner, typeId, { price: 1_500_000, from: startsOn });
    expect(await rentRows(later.tenancyId)).toEqual([{ fromDate: startsOn, amount: 1_500_000, reason: "start" }]);
  });

  it("keeps a change already in effect", async () => {
    const { org, owner, typeId, a } = await priced();
    // A change that took effect last month, written straight in.
    await db().insert(tenancyRent).values({ orgId: org.orgId, tenancyId: a.tenancyId, amount: 1_400_000 as never, fromDate: addDays(today(), -10), reason: "price_change" });
    await changeRoomTypePrice(owner, typeId, { price: 1_500_000, from: firstOfNextMonth(today()) });
    expect((await rentRows(a.tenancyId)).map((r) => r.amount)).toEqual([1_350_000, 1_400_000, 1_500_000]);
  });

  it("changes only the price, with no date, when no one is reached", async () => {
    const org = await createTestOrg("rt-price-empty");
    const { owner } = await actorsOf(org);
    const empty = await insertRoomType(db(), { orgId: org.orgId, kosId: org.kosId, name: "Empty" });
    await insertRoom(db(), { orgId: org.orgId, kosId: org.kosId, roomTypeId: empty, name: "9A" });
    expect(await changeRoomTypePrice(owner, empty, { price: 2_000_000 })).toEqual({ tenancyIds: [], notified: [] });

    // Only rooms with their own rent are lived in: still no date.
    const own = await insertRoomType(db(), { orgId: org.orgId, kosId: org.kosId, name: "Own" });
    const { roomId } = await insertRoom(db(), { orgId: org.orgId, kosId: org.kosId, roomTypeId: own, name: "9B" });
    await db().update(room).set({ rentOverride: 1_000_000 as never }).where(eq(room.id, roomId));
    await tenantIn(org, roomId, "2026-01-01");
    expect(await changeRoomTypePrice(owner, own, { price: 2_000_000 })).toEqual({ tenancyIds: [], notified: [] });
  });
});

describe("saveRoomType()", () => {
  /** A Standard type at Rp1.350.000 with one room and a tenant living in it. */
  async function standard(label: string) {
    const org = await createTestOrg(label);
    const { owner } = await actorsOf(org);
    const typeId = await insertRoomType(db(), { orgId: org.orgId, kosId: org.kosId, price: 1_350_000, name: "Standard" });
    const { roomId } = await insertRoom(db(), { orgId: org.orgId, kosId: org.kosId, roomTypeId: typeId, name: "A" });
    const tenant = await tenantIn(org, roomId, "2026-01-01");
    const form = { name: "Standard", sizeLabel: "3×3 m", maxOccupants: 1, facilities: ["fan"], customFacilities: [], price: 1_350_000 };
    return { owner, typeId, tenant, form };
  }

  it("saves the details and a new price for current tenants in one step", async () => {
    const { owner, typeId, tenant, form } = await standard("rt-save");
    const from = firstOfNextMonth(today());
    const saved = await saveRoomType(owner, typeId, { ...form, name: "Standard plus", price: 1_400_000, from });
    expect(saved.notified).toEqual([tenant.memberId]);
    const [row] = await db().select().from(roomType).where(eq(roomType.id, typeId));
    expect(row).toMatchObject({ name: "Standard plus", sizeLabel: "3×3 m", facilities: ["fan"], price: 1_400_000 });
    expect(await rentRows(tenant.tenancyId)).toContainEqual({ fromDate: from, amount: 1_400_000, reason: "price_change" });
  });

  it("keeps the details unsaved when the price is refused", async () => {
    const { owner, typeId, form } = await standard("rt-save-refused");
    expect((await refusal(saveRoomType(owner, typeId, { ...form, name: "Renamed", price: 1_400_000 }))).code).toBe("date-needed");
    expect((await refusal(saveRoomType(owner, typeId, { ...form, name: "Renamed", price: 1_400_000, from: addDays(today(), -1) }))).code).toBe(
      "date-in-past",
    );
    const [row] = await db().select().from(roomType).where(eq(roomType.id, typeId));
    expect(row).toMatchObject({ name: "Standard", price: 1_350_000 });
  });

  it("needs no date when the price stays the same", async () => {
    const { owner, typeId, tenant, form } = await standard("rt-save-details");
    expect(await saveRoomType(owner, typeId, { ...form, sizeLabel: "4×4 m" })).toEqual({ tenancyIds: [], notified: [] });
    const [row] = await db().select().from(roomType).where(eq(roomType.id, typeId));
    expect(row!.sizeLabel).toBe("4×4 m");
    expect(await updates([tenant.memberId])).toEqual([]);
  });

  it("is refused for caretakers", async () => {
    const org = await createTestOrg("rt-save-care");
    const { caretaker } = await actorsOf(org);
    await expect(saveRoomType(caretaker, org.roomTypeId, { name: "X", maxOccupants: 1, facilities: [], customFacilities: [], price: 1_000_000 })).rejects.toBeInstanceOf(
      NotAllowed,
    );
  });
});

describe("archiveRoomType()", () => {
  it("is refused while an active room uses the type", async () => {
    const org = await createTestOrg("rt-archive");
    const { owner } = await actorsOf(org);
    expect(await refusal(archiveRoomType(owner, org.roomTypeId))).toEqual({ code: "type-in-use", params: { rooms: 1 } });

    const unused = await insertRoomType(db(), { orgId: org.orgId, kosId: org.kosId, name: "Unused" });
    await archiveRoomType(owner, unused);
    const [row] = await db().select({ archivedAt: roomType.archivedAt }).from(roomType).where(eq(roomType.id, unused));
    expect(row!.archivedAt).not.toBeNull();
    expect((await refusal(changeRoomTypePrice(owner, unused, { price: 1_000_000 }))).code).toBe("type-archived");
  });
});

describe("duplicateRoomType()", () => {
  it("names copies 'copy', then 'copy 2', and shortens long names to fit", () => {
    expect(copyName("Deluxe", new Set())).toBe("Deluxe copy");
    expect(copyName("Deluxe", new Set(["Deluxe copy"]))).toBe("Deluxe copy 2");
    expect(copyName("Deluxe", new Set(["Deluxe copy", "Deluxe copy 2"]))).toBe("Deluxe copy 3");
    expect(copyName("x".repeat(40), new Set())).toBe(`${"x".repeat(35)} copy`);
  });

  it("copies into the same kos or another of the owner's", async () => {
    const org = await createTestOrg("rt-dup");
    const second = (await db().insert(kos).values({ orgId: org.orgId, name: "Kos Kedua", address: "" }).returning({ id: kos.id }))[0]!.id;
    const { owner, caretaker } = await actorsOf(org);
    const { roomTypeId } = await createRoomType(owner, org.kosId, details);

    expect((await duplicateRoomType(owner, roomTypeId)).name).toBe("Deluxe copy");
    expect((await duplicateRoomType(owner, roomTypeId)).name).toBe("Deluxe copy 2");
    const other = await duplicateRoomType(owner, roomTypeId, second);
    expect(other.name).toBe("Deluxe copy");
    const [row] = await db().select().from(roomType).where(and(eq(roomType.id, other.roomTypeId), eq(roomType.kosId, second)));
    expect(row).toMatchObject({ maxOccupants: 2, facilities: ["ac", "desk"], customFacilities: ["Balcony"], price: 1_750_000 });

    await expect(duplicateRoomType(caretaker, roomTypeId)).rejects.toBeInstanceOf(NotAllowed);
  });
});

describe("listRoomTypes()", () => {
  it("counts active rooms, and gives caretakers no prices", async () => {
    const org = await createTestOrg("rt-list");
    const { owner, caretaker } = await actorsOf(org);
    const ownerView = await listRoomTypes(owner, org.kosId);
    expect(ownerView).toEqual([expect.objectContaining({ id: org.roomTypeId, rooms: 1, price: 1_350_000 })]);
    expect(await listRoomTypes(caretaker, org.kosId)).toEqual([expect.objectContaining({ id: org.roomTypeId, rooms: 1, price: null })]);
  });

  it("shows a price change that hasn't reached current tenants yet, to owners only", async () => {
    const org = await createTestOrg("rt-pending");
    const { owner, caretaker } = await actorsOf(org);
    expect((await listRoomTypes(owner, org.kosId))[0]!.pendingChange).toBeNull();
    const from = firstOfNextMonth(today());
    await changeRoomTypePrice(owner, org.roomTypeId, { price: 1_500_000, from });
    expect((await listRoomTypes(owner, org.kosId))[0]).toMatchObject({ price: 1_500_000, pendingChange: { amount: 1_500_000, fromDate: from } });
    expect((await listRoomTypes(caretaker, org.kosId))[0]!.pendingChange).toBeNull();
  });
});

describe("roomTypeDetail()", () => {
  it("names the type's rooms with their own rent, and reads archived types", async () => {
    const org = await createTestOrg("rt-detail");
    const { owner, caretaker, tenant } = await actorsOf(org);
    const { roomId } = await insertRoom(db(), { orgId: org.orgId, kosId: org.kosId, name: "3A", roomTypeId: org.roomTypeId });
    await db().update(room).set({ rentOverride: rupiah(1_950_000) }).where(eq(room.id, roomId));
    await insertRoom(db(), { orgId: org.orgId, kosId: org.kosId, name: "OLD", roomTypeId: org.roomTypeId }).then(({ roomId: old }) =>
      db().update(room).set({ archivedAt: new Date() }).where(eq(room.id, old)),
    );

    const detail = await roomTypeDetail(owner, org.roomTypeId);
    expect(detail).toMatchObject({ kosId: org.kosId, price: 1_350_000, archived: false, pendingChange: null });
    expect(detail.rooms).toEqual([
      { id: roomId, name: "3A", ownRent: 1_950_000 },
      { id: org.roomId, name: "7B", ownRent: null },
    ]);
    expect((await roomTypeDetail(caretaker, org.roomTypeId)).rooms.map((r) => r.ownRent)).toEqual([null, null]);
    expect((await roomTypeDetail(caretaker, org.roomTypeId)).price).toBeNull();

    const spare = await insertRoomType(db(), { orgId: org.orgId, kosId: org.kosId, name: "Spare" });
    await archiveRoomType(owner, spare);
    expect(await roomTypeDetail(owner, spare)).toMatchObject({ archived: true, rooms: [] });

    const stranger = await createTestOrg("rt-detail-other");
    await expect(roomTypeDetail((await actorsOf(stranger)).owner, org.roomTypeId)).rejects.toThrow("Not found");
    // Tenants read their own kos's types through the Kos tab, not this page, but can() allows it.
    expect((await roomTypeDetail(tenant, org.roomTypeId)).id).toBe(org.roomTypeId);
  });
});
