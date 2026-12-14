/**
 * Phase 1 database rules (spec section 5): checks, composite foreign keys,
 * exclusion constraints and the deferred occupant-count triggers. Written
 * with the admin client, so each statement or transaction commits on its own
 * and deferred checks run at that commit.
 */
import { eq, sql } from "drizzle-orm";
import { afterAll, describe, expect, it } from "vitest";
import {
  createTestOrg,
  deleteTestOrgs,
  insertRoom,
  insertRoomType,
  insertStay,
  type TestOrg,
  testInviteCode,
} from "../../../tests/helpers/orgs";
import { closeAdminPool, getAdminDb, getAdminPool } from "./admin-client";
import { newId } from "./id";
import { organization } from "./schema/auth";
import {
  conditionCheck,
  conditionItem,
  inviteCode,
  kos,
  memberProfile,
  moveOutNotice,
  moveRequest,
  notification,
  occupancy,
  room,
  roomType,
  tenancy,
  tenancyRent,
} from "./schema/huni";
import { rupiah } from "@/i18n/format";

afterAll(async () => {
  await deleteTestOrgs();
  await closeAdminPool();
});

async function failure(promise: Promise<unknown>): Promise<string> {
  const e = (await promise.then(
    () => undefined,
    (err: unknown) => err,
  )) as { message?: string; cause?: { message?: string; constraint?: string } } | undefined;
  expect(e, "expected the statement to fail").toBeDefined();
  return `${e?.message ?? ""} ${e?.cause?.message ?? ""} ${e?.cause?.constraint ?? ""}`;
}

const db = () => getAdminDb();

/** A second tenant member in the org (members are Better Auth rows; tests write them directly). */
async function addTenant(o: TestOrg): Promise<string> {
  const userId = newId();
  const memberId = newId();
  await getAdminPool().query(
    `insert into "user" (id, name, email, email_verified) values ($1, 'Second', $2, true)`,
    [userId, `second-${userId.toLowerCase()}@test.invalid`],
  );
  await getAdminPool().query(
    `insert into member (id, organization_id, user_id, role, created_at) values ($1, $2, $3, 'tenant', now())`,
    [memberId, o.orgId, userId],
  );
  return memberId;
}

describe("stays", () => {
  it("lets a member move out on the 31st and into another room on the 1st, but never overlap", async () => {
    const o = await createTestOrg("rules-move");
    const other = await insertRoom(db(), { orgId: o.orgId, kosId: o.kosId });
    await db().update(occupancy).set({ endsOn: "2026-01-31" }).where(eq(occupancy.id, o.occupancyId));
    await db().update(tenancy).set({ endsOn: "2026-01-31" }).where(eq(tenancy.id, o.tenancyId));
    await expect(
      insertStay(db(), { orgId: o.orgId, roomId: other.roomId, memberIds: [o.tenantMemberId], startsOn: "2026-02-01" }),
    ).resolves.toBeDefined();
    const third = await insertRoom(db(), { orgId: o.orgId, kosId: o.kosId });
    expect(
      await failure(insertStay(db(), { orgId: o.orgId, roomId: third.roomId, memberIds: [o.tenantMemberId], startsOn: "2026-01-31" })),
    ).toMatch(/occupancy_member_no_overlap/);
  });

  it("never lets a room's stays overlap", async () => {
    const o = await createTestOrg("rules-room-overlap");
    const tenant2 = await addTenant(o);
    expect(
      await failure(insertStay(db(), { orgId: o.orgId, roomId: o.roomId, memberIds: [tenant2], startsOn: "2026-06-01" })),
    ).toMatch(/tenancy_room_no_overlap/);
  });

  it("keeps an occupancy in its stay's room", async () => {
    const o = await createTestOrg("rules-same-room");
    const other = await insertRoom(db(), { orgId: o.orgId, kosId: o.kosId });
    const tenant2 = await addTenant(o);
    expect(
      await failure(
        db().insert(occupancy).values({
          orgId: o.orgId,
          roomId: other.roomId,
          tenancyId: o.tenancyId,
          memberId: tenant2,
          startsOn: "2026-01-01",
        }),
      ),
    ).toMatch(/occupancy_tenancy_fk/);
  });

  it("keeps occupancies inside their stay's dates, checked at commit", async () => {
    const o = await createTestOrg("rules-within");
    expect(
      await failure(db().update(occupancy).set({ startsOn: "2025-12-01" }).where(eq(occupancy.id, o.occupancyId))),
    ).toMatch(/occupancy_within_tenancy/);
    // Ending the stay before its occupant leaves.
    expect(await failure(db().update(tenancy).set({ endsOn: "2026-03-31" }).where(eq(tenancy.id, o.tenancyId)))).toMatch(
      /occupancy_within_tenancy/,
    );
    // Both in one transaction is fine: the check waits for commit.
    await db().transaction(async (tx) => {
      await tx.update(tenancy).set({ endsOn: "2026-03-31" }).where(eq(tenancy.id, o.tenancyId));
      await tx.update(occupancy).set({ endsOn: "2026-03-31" }).where(eq(occupancy.id, o.occupancyId));
    });
  });

  it("allows as many occupants at once as the room's type, no more", async () => {
    const o = await createTestOrg("rules-max");
    const tenant2 = await addTenant(o);
    const tenant3 = await addTenant(o);
    const second = { orgId: o.orgId, roomId: o.roomId, tenancyId: o.tenancyId, startsOn: "2026-03-01" };

    // Max 1: a second occupant is refused at commit.
    expect(await failure(db().insert(occupancy).values({ ...second, memberId: tenant2 }))).toMatch(/tenancy_max_occupants/);

    // Max 2: a second is fine, a third isn't.
    await db().update(roomType).set({ maxOccupants: 2 }).where(eq(roomType.id, o.roomTypeId));
    await db().insert(occupancy).values({ ...second, memberId: tenant2 });
    expect(await failure(db().insert(occupancy).values({ ...second, memberId: tenant3, startsOn: "2026-04-01" }))).toMatch(
      /tenancy_max_occupants/,
    );

    // A third after the second has left is fine: never more than two at once.
    await db().update(occupancy).set({ endsOn: "2026-03-31" }).where(eq(occupancy.memberId, tenant2));
    await db().insert(occupancy).values({ ...second, memberId: tenant3, startsOn: "2026-04-01" });
  });

  it("refuses a lower max or a smaller type while two live in a room, but not because of the past", async () => {
    const o = await createTestOrg("rules-shrink");
    await db().update(roomType).set({ maxOccupants: 2 }).where(eq(roomType.id, o.roomTypeId));
    const tenant2 = await addTenant(o);
    await db().insert(occupancy).values({ orgId: o.orgId, roomId: o.roomId, tenancyId: o.tenancyId, memberId: tenant2, startsOn: "2026-02-01" });

    expect(await failure(db().update(roomType).set({ maxOccupants: 1 }).where(eq(roomType.id, o.roomTypeId)))).toMatch(
      /tenancy_max_occupants/,
    );
    const single = await insertRoomType(db(), { orgId: o.orgId, kosId: o.kosId, maxOccupants: 1 });
    expect(await failure(db().update(room).set({ roomTypeId: single }).where(eq(room.id, o.roomId)))).toMatch(
      /tenancy_max_occupants/,
    );

    // Once the second occupant has long gone, the shared past doesn't block either change.
    await db().update(occupancy).set({ endsOn: "2026-02-28" }).where(eq(occupancy.memberId, tenant2));
    await db().update(roomType).set({ maxOccupants: 1 }).where(eq(roomType.id, o.roomTypeId));
    await db().update(room).set({ roomTypeId: single }).where(eq(room.id, o.roomId));
  });

  it("deleting an upcoming stay removes its occupancy and rent rows", async () => {
    const o = await createTestOrg("rules-cancel");
    const other = await insertRoom(db(), { orgId: o.orgId, kosId: o.kosId });
    const tenant2 = await addTenant(o);
    const stay = await insertStay(db(), { orgId: o.orgId, roomId: other.roomId, memberIds: [tenant2], startsOn: "2099-01-01" });
    await db().delete(tenancy).where(eq(tenancy.id, stay.tenancyId));
    expect(await db().select().from(occupancy).where(eq(occupancy.tenancyId, stay.tenancyId))).toEqual([]);
    expect(await db().select().from(tenancyRent).where(eq(tenancyRent.tenancyId, stay.tenancyId))).toEqual([]);
  });

  it("keeps one rent row per stay and date, above zero", async () => {
    const o = await createTestOrg("rules-rent");
    const row = { orgId: o.orgId, tenancyId: o.tenancyId, reason: "price_change" as const };
    expect(await failure(db().insert(tenancyRent).values({ ...row, amount: rupiah(1), fromDate: "2026-01-01" }))).toMatch(
      /tenancy_rent_tenancy_id_from_date_unique/,
    );
    expect(await failure(db().insert(tenancyRent).values({ ...row, amount: rupiah(0), fromDate: "2026-02-01" }))).toMatch(
      /tenancy_rent_amount/,
    );
  });
});

describe("rooms and types", () => {
  it("keeps a room's type in the room's kos", async () => {
    const o = await createTestOrg("rules-type-kos");
    const [other] = await db().insert(kos).values({ orgId: o.orgId, name: "Kos Lain" }).returning({ id: kos.id });
    const foreignType = await insertRoomType(db(), { orgId: o.orgId, kosId: other!.id });
    expect(await failure(db().update(room).set({ roomTypeId: foreignType }).where(eq(room.id, o.roomId)))).toMatch(
      /room_room_type_fk/,
    );
  });

  it("refuses occupied as a stored status and rents out of range", async () => {
    const o = await createTestOrg("rules-room-status");
    expect(
      await failure(db().execute(sql`update room set status = 'occupied' where id = ${o.roomId}`)),
    ).toMatch(/room_status_manual/);
    expect(await failure(db().update(room).set({ rentOverride: rupiah(0) }).where(eq(room.id, o.roomId)))).toMatch(
      /room_rent_override/,
    );
    expect(
      await failure(db().update(room).set({ rentOverride: rupiah(100_000_001) }).where(eq(room.id, o.roomId))),
    ).toMatch(/room_rent_override/);
    await db().update(room).set({ rentOverride: rupiah(100_000_000) }).where(eq(room.id, o.roomId));
  });

  it("checks a type's name, size, occupants, price and facilities", async () => {
    const o = await createTestOrg("rules-type");
    const base = { orgId: o.orgId, kosId: o.kosId, price: rupiah(1_000_000) };
    const cases: Array<[Partial<typeof roomType.$inferInsert>, RegExp]> = [
      [{ name: "  " }, /room_type_name_length/],
      [{ name: "x".repeat(41) }, /room_type_name_length/],
      [{ sizeLabel: "x".repeat(21) }, /room_type_size_label_length/],
      [{ maxOccupants: 3 }, /room_type_max_occupants/],
      [{ maxOccupants: 0 }, /room_type_max_occupants/],
      [{ price: rupiah(0) }, /room_type_price/],
      [{ price: rupiah(100_000_001) }, /room_type_price/],
      [{ facilities: ["ac", "pool" as "ac"] }, /room_type_facilities_known/],
      [{ customFacilities: Array.from({ length: 11 }, (_, i) => `F${i}`) }, /room_type_custom_facilities_count/],
      [{ customFacilities: ["x".repeat(31)] }, /room_type_custom_facilities_length/],
      [{ customFacilities: [" "] }, /room_type_custom_facilities_length/],
    ];
    for (const [values, pattern] of cases) {
      expect(await failure(db().insert(roomType).values({ name: `T${newId(5)}`, ...base, ...values })), JSON.stringify(values)).toMatch(
        pattern,
      );
    }
    await db()
      .insert(roomType)
      .values({ ...base, name: "Deluxe", sizeLabel: "3×4 m", maxOccupants: 2, facilities: ["ac", "own_bathroom"], customFacilities: ["Balcony"] });
  });

  it("keeps active type names unique per kos", async () => {
    const o = await createTestOrg("rules-type-names");
    const base = { orgId: o.orgId, kosId: o.kosId, price: rupiah(1_000_000) };
    const [first] = await db().insert(roomType).values({ ...base, name: "Deluxe" }).returning({ id: roomType.id });
    expect(await failure(db().insert(roomType).values({ ...base, name: "Deluxe" }))).toMatch(/room_type_kos_id_name_active_unique/);
    await db().update(roomType).set({ archivedAt: new Date() }).where(eq(roomType.id, first!.id));
    await db().insert(roomType).values({ ...base, name: "Deluxe" });
  });

  it("keeps the notice period between 0 and 90 days", async () => {
    const o = await createTestOrg("rules-notice-period");
    expect(await failure(db().update(kos).set({ noticePeriodDays: 91 }).where(eq(kos.id, o.kosId)))).toMatch(/kos_notice_period_days/);
    expect(await failure(db().update(kos).set({ noticePeriodDays: -1 }).where(eq(kos.id, o.kosId)))).toMatch(/kos_notice_period_days/);
    await db().update(kos).set({ noticePeriodDays: 0 }).where(eq(kos.id, o.kosId));
  });
});

describe("invite codes", () => {
  const base = (o: TestOrg) => ({ orgId: o.orgId, kosId: o.kosId, createdBy: o.ownerMemberId });

  it("needs a room and move-in date for tenant codes, and neither for caretaker codes", async () => {
    const o = await createTestOrg("rules-invite-kind");
    const check = /invite_code_kind_fields/;
    expect(await failure(db().insert(inviteCode).values({ ...base(o), kind: "tenant", code: testInviteCode() }))).toMatch(check);
    expect(
      await failure(db().insert(inviteCode).values({ ...base(o), kind: "tenant", code: testInviteCode(), roomId: o.roomId })),
    ).toMatch(check);
    expect(
      await failure(db().insert(inviteCode).values({ ...base(o), kind: "caretaker", code: testInviteCode(), roomId: o.roomId, moveInOn: "2026-12-01" })),
    ).toMatch(check);
    await db().insert(inviteCode).values({ ...base(o), kind: "caretaker", code: testInviteCode() });
    await db().insert(inviteCode).values({ ...base(o), kind: "tenant", code: testInviteCode(), roomId: o.roomId, moveInOn: "2026-12-01" });
  });

  it("keeps codes in the format, unique across orgs, and a tenant code's room in its kos", async () => {
    const o = await createTestOrg("rules-invite-format");
    const p = await createTestOrg("rules-invite-other");
    for (const code of ["MLT-7B4K2", "mlt-7B4K2Q", "MLT-7B4K2O", "MLT-7B4K21", "MELA-7B4K2Q"]) {
      expect(await failure(db().insert(inviteCode).values({ ...base(o), kind: "caretaker", code })), code).toMatch(/invite_code_format/);
    }
    const code = testInviteCode();
    await db().insert(inviteCode).values({ ...base(o), kind: "caretaker", code });
    expect(await failure(db().insert(inviteCode).values({ ...base(p), kind: "caretaker", code }))).toMatch(/invite_code_code_unique/);

    const [other] = await db().insert(kos).values({ orgId: o.orgId, name: "Kos Lain" }).returning({ id: kos.id });
    expect(
      await failure(
        db().insert(inviteCode).values({ ...base(o), kosId: other!.id, kind: "tenant", code: testInviteCode(), roomId: o.roomId, moveInOn: "2026-12-01" }),
      ),
    ).toMatch(/invite_code_room_fk/);
  });

  it("expires seven days after it's made", async () => {
    const o = await createTestOrg("rules-invite-expiry");
    const [row] = await db()
      .insert(inviteCode)
      .values({ ...base(o), kind: "caretaker", code: testInviteCode() })
      .returning({ createdAt: inviteCode.createdAt, expiresAt: inviteCode.expiresAt });
    expect(row!.expiresAt.getTime() - row!.createdAt.getTime()).toBe(7 * 24 * 60 * 60 * 1000);
  });
});

describe("profiles", () => {
  it("stores phones as E.164 and limits the emergency contact's fields", async () => {
    const o = await createTestOrg("rules-profile");
    const set = (values: Partial<typeof memberProfile.$inferInsert>) =>
      db().update(memberProfile).set(values).where(eq(memberProfile.memberId, o.tenantMemberId));
    for (const phone of ["081234567890", "6281234567890", "+6281234567", "+628123456789012", "+6181234567890"]) {
      expect(await failure(set({ phone })), phone).toMatch(/member_profile_phone/);
    }
    expect(await failure(set({ emergencyPhone: "0812" }))).toMatch(/member_profile_emergency_phone/);
    expect(await failure(set({ emergencyName: "x".repeat(61) }))).toMatch(/member_profile_emergency_name_length/);
    expect(await failure(set({ emergencyRelation: "x".repeat(31) }))).toMatch(/member_profile_emergency_relation_length/);
    await set({ phone: "+628123456789", emergencyName: "Ibu Wati", emergencyRelation: "Mother", emergencyPhone: "+6281298765432" });
  });

  it("allows one profile per member", async () => {
    const o = await createTestOrg("rules-profile-one");
    expect(await failure(db().insert(memberProfile).values({ orgId: o.orgId, memberId: o.tenantMemberId, displayName: "Again" }))).toMatch(
      /member_profile_member_id_unique/,
    );
  });
});

describe("move requests and notices", () => {
  it("allows one open move request per tenant, to another room in the same kos", async () => {
    const o = await createTestOrg("rules-move-request");
    const free = await insertRoom(db(), { orgId: o.orgId, kosId: o.kosId });
    const request = {
      orgId: o.orgId,
      kosId: o.kosId,
      memberId: o.tenantMemberId,
      fromRoomId: o.roomId,
      toRoomId: free.roomId,
      position: 1,
    };
    expect(await failure(db().insert(moveRequest).values({ ...request, status: "approved" }))).toMatch(/move_request_approved_date/);
    await db().insert(moveRequest).values({ ...request, status: "pending" });
    expect(await failure(db().insert(moveRequest).values({ ...request, status: "waiting" }))).toMatch(/move_request_member_id_open_unique/);
    await db().insert(moveRequest).values({ ...request, status: "declined" });
    expect(await failure(db().insert(moveRequest).values({ ...request, status: "declined", toRoomId: o.roomId }))).toMatch(
      /move_request_rooms_differ/,
    );

    const [other] = await db().insert(kos).values({ orgId: o.orgId, name: "Kos Lain" }).returning({ id: kos.id });
    const elsewhere = await insertRoom(db(), { orgId: o.orgId, kosId: other!.id });
    expect(await failure(db().insert(moveRequest).values({ ...request, status: "declined", toRoomId: elsewhere.roomId }))).toMatch(
      /move_request_to_room_fk/,
    );
  });

  it("allows one open notice per occupancy, from that occupancy's tenant", async () => {
    const o = await createTestOrg("rules-notice");
    const notice = { orgId: o.orgId, occupancyId: o.occupancyId, memberId: o.tenantMemberId, lastDay: "2026-12-31" };
    await db().insert(moveOutNotice).values(notice);
    expect(await failure(db().insert(moveOutNotice).values({ ...notice, status: "confirmed" }))).toMatch(
      /move_out_notice_occupancy_id_open_unique/,
    );
    await db().insert(moveOutNotice).values({ ...notice, status: "withdrawn" });
    expect(await failure(db().insert(moveOutNotice).values({ ...notice, memberId: o.caretakerMemberId, status: "withdrawn" }))).toMatch(
      /move_out_notice_occupancy_fk/,
    );
  });
});

describe("condition checks", () => {
  it("allows one check of each kind per occupancy, for that stay and room", async () => {
    const o = await createTestOrg("rules-check");
    const check = { orgId: o.orgId, roomId: o.roomId, tenancyId: o.tenancyId, occupancyId: o.occupancyId, doneBy: o.caretakerMemberId };
    const other = await insertRoom(db(), { orgId: o.orgId, kosId: o.kosId });
    expect(await failure(db().insert(conditionCheck).values({ ...check, roomId: other.roomId, kind: "move_in" }))).toMatch(
      /condition_check_tenancy_fk/,
    );
    const [made] = await db().insert(conditionCheck).values({ ...check, kind: "move_in", keysCount: 2 }).returning({ id: conditionCheck.id });
    expect(await failure(db().insert(conditionCheck).values({ ...check, kind: "move_in" }))).toMatch(/condition_check_occupancy_id_kind_unique/);
    await db().insert(conditionCheck).values({ ...check, kind: "move_out", keysCount: 2, keysTotal: 2 });


    const item = { orgId: o.orgId, checkId: made!.id };
    await db().insert(conditionItem).values({ ...item, area: "bed" });
    await db().insert(conditionItem).values({ ...item, area: "Balcony door", custom: true, note: "Sticks a little", flagged: true });
    expect(await failure(db().insert(conditionItem).values({ ...item, area: "kitchen" }))).toMatch(/condition_item_area/);
    expect(await failure(db().insert(conditionItem).values({ ...item, area: "x".repeat(41), custom: true }))).toMatch(/condition_item_area/);
    expect(await failure(db().insert(conditionItem).values({ ...item, area: "bed", note: "x".repeat(201) }))).toMatch(
      /condition_item_note_length/,
    );
  });
});

describe("org deletion", () => {
  it("removes the org's rows from every org table, history included", async () => {
    const o = await createTestOrg("rules-cascade");
    const free = await insertRoom(db(), { orgId: o.orgId, kosId: o.kosId });
    await db().insert(inviteCode).values({ orgId: o.orgId, kind: "tenant", code: testInviteCode(), kosId: o.kosId, roomId: free.roomId, moveInOn: "2026-12-01", createdBy: o.ownerMemberId, usedByMemberId: o.tenantMemberId });
    await db().insert(tenancyRent).values({ orgId: o.orgId, tenancyId: o.tenancyId, amount: rupiah(1_500_000), fromDate: "2026-06-01", reason: "price_change", createdBy: o.ownerMemberId });
    const [check] = await db()
      .insert(conditionCheck)
      .values({ orgId: o.orgId, roomId: o.roomId, tenancyId: o.tenancyId, occupancyId: o.occupancyId, kind: "move_in", doneBy: o.caretakerMemberId })
      .returning({ id: conditionCheck.id });
    await db().insert(conditionItem).values({ orgId: o.orgId, checkId: check!.id, area: "bed" });
    await db().insert(moveRequest).values({ orgId: o.orgId, kosId: o.kosId, memberId: o.tenantMemberId, fromRoomId: o.roomId, toRoomId: free.roomId, status: "declined", position: 1, decidedBy: o.ownerMemberId });
    await db().insert(moveOutNotice).values({ orgId: o.orgId, occupancyId: o.occupancyId, memberId: o.tenantMemberId, lastDay: "2026-12-31", status: "confirmed", confirmedBy: o.ownerMemberId });
    await db().insert(notification).values({ orgId: o.orgId, memberId: o.ownerMemberId, kosId: o.kosId, kind: "tenant.joined", params: { memberId: o.tenantMemberId } });

    await db().delete(organization).where(eq(organization.id, o.orgId));

    const { rows: tables } = await getAdminPool().query<{ table_name: string }>(
      `select table_name from information_schema.columns where table_schema = 'public' and column_name = 'org_id'`,
    );
    expect(tables.length).toBeGreaterThanOrEqual(14);
    const left: Record<string, number> = {};
    for (const { table_name } of tables) {
      const { rows } = await getAdminPool().query<{ n: number }>(`select count(*)::int as n from "${table_name}" where org_id = $1`, [o.orgId]);
      if (rows[0]!.n) left[table_name] = rows[0]!.n;
    }
    expect(left).toEqual({});
  });
});
