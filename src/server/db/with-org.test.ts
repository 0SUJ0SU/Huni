/**
 * withOrg() and RLS isolation against a real branch (spec section 6):
 * - no context: 0 rows, inserts fail
 * - org A context never sees org B rows
 * - an update can't move a row to org B
 * - concurrent withOrg() calls for different orgs on one pool stay isolated
 *
 * Every org-owned table is listed below; the RLS meta-test fails when a table
 * with org_id is missing its policy, and this list gives each one its rows.
 */
import { eq, sql } from "drizzle-orm";
import { getTableConfig } from "drizzle-orm/pg-core";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTestOrg, deleteTestOrgs, insertRoom, type TestOrg, testInviteCode } from "../../../tests/helpers/orgs";
import { rupiah } from "@/i18n/format";
import { closeAdminPool, getAdminDb } from "./admin-client";
import { getAppPool } from "./app-client";
import { newId } from "./id";
import {
  caretakerAssignment,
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
import { setOrgContext, withOrg, withoutOrg } from "./with-org";

let a: TestOrg;
let b: TestOrg;

/** One row in each Phase 1 table for an org, beyond what createTestOrg() makes. */
type Phase1Rows = {
  freeRoomId: string;
  rentId: string;
  profileId: string;
  inviteId: string;
  checkId: string;
  itemId: string;
  moveRequestId: string;
  noticeId: string;
  notificationId: string;
};
const rows = new Map<string, Phase1Rows>();
const row = (o: TestOrg) => rows.get(o.orgId)!;

async function addPhase1Rows(o: TestOrg): Promise<Phase1Rows> {
  const db = getAdminDb();
  const { roomId: freeRoomId } = await insertRoom(db, { orgId: o.orgId, kosId: o.kosId, roomTypeId: o.roomTypeId, name: "2C" });
  const [rent] = await db.select({ id: tenancyRent.id }).from(tenancyRent).where(eq(tenancyRent.tenancyId, o.tenancyId));
  const [profile] = await db.select({ id: memberProfile.id }).from(memberProfile).where(eq(memberProfile.memberId, o.tenantMemberId));
  const [invite] = await db
    .insert(inviteCode)
    .values({ orgId: o.orgId, kind: "tenant", code: testInviteCode(), kosId: o.kosId, roomId: freeRoomId, moveInOn: "2026-12-20", createdBy: o.ownerMemberId })
    .returning({ id: inviteCode.id });
  const [check] = await db
    .insert(conditionCheck)
    .values({ orgId: o.orgId, roomId: o.roomId, tenancyId: o.tenancyId, occupancyId: o.occupancyId, kind: "move_in", doneBy: o.caretakerMemberId })
    .returning({ id: conditionCheck.id });
  const [item] = await db.insert(conditionItem).values({ orgId: o.orgId, checkId: check!.id, area: "bed" }).returning({ id: conditionItem.id });
  const [request] = await db
    .insert(moveRequest)
    .values({ orgId: o.orgId, kosId: o.kosId, memberId: o.tenantMemberId, fromRoomId: o.roomId, toRoomId: freeRoomId, status: "pending", position: 1 })
    .returning({ id: moveRequest.id });
  const [notice] = await db
    .insert(moveOutNotice)
    .values({ orgId: o.orgId, memberId: o.tenantMemberId, occupancyId: o.occupancyId, lastDay: "2027-01-31" })
    .returning({ id: moveOutNotice.id });
  const [note] = await db
    .insert(notification)
    .values({ orgId: o.orgId, memberId: o.ownerMemberId, kosId: o.kosId, kind: "moveOut.sent", params: { noticeId: notice!.id } })
    .returning({ id: notification.id });
  return {
    freeRoomId,
    rentId: rent!.id,
    profileId: profile!.id,
    inviteId: invite!.id,
    checkId: check!.id,
    itemId: item!.id,
    moveRequestId: request!.id,
    noticeId: notice!.id,
    notificationId: note!.id,
  };
}

beforeAll(async () => {
  [a, b] = await Promise.all([createTestOrg("rls-a"), createTestOrg("rls-b")]);
  for (const o of [a, b]) rows.set(o.orgId, await addPhase1Rows(o));
});

afterAll(async () => {
  await deleteTestOrgs();
  await closeAdminPool();
});

const asA = <T>(fn: Parameters<typeof withOrg<T>>[1]) => withOrg({ orgId: a.orgId, userId: a.ownerUserId }, fn);

async function rlsError(promise: Promise<unknown>): Promise<string> {
  const error = await promise.then(
    () => undefined,
    (e: unknown) => e,
  );
  expect(error, "expected the query to be rejected").toBeDefined();
  const e = error as { message?: string; cause?: { message?: string } };
  return `${e.message ?? ""} ${e.cause?.message ?? ""}`;
}

/** The org tables share id and org_id; typed as kos so queries stay checked. */
type OrgTable = typeof kos;

/** Each org-owned table, with how to find each org's fixture row and a raw insert for org A. */
const tables: {
  name: string;
  table: OrgTable;
  rowId: (o: TestOrg) => string;
  rawInsert: () => { text: string; values: unknown[] };
}[] = [
  {
    name: "kos",
    table: kos,
    rowId: (o) => o.kosId,
    rawInsert: () => ({ text: `insert into kos (id, org_id, name) values ($1, $2, 'Raw')`, values: [newId(), a.orgId] }),
  },
  {
    name: "room",
    table: room as unknown as OrgTable,
    rowId: (o) => o.roomId,
    rawInsert: () => ({
      text: `insert into room (id, org_id, kos_id, room_type_id, name) values ($1, $2, $3, $4, $5)`,
      values: [newId(), a.orgId, a.kosId, a.roomTypeId, `R${newId(4)}`],
    }),
  },
  {
    name: "caretaker_assignment",
    table: caretakerAssignment as unknown as OrgTable,
    rowId: (o) => o.assignmentId,
    rawInsert: () => ({
      text: `insert into caretaker_assignment (id, org_id, member_id, kos_id) values ($1, $2, $3, $4)`,
      values: [newId(), a.orgId, a.ownerMemberId, a.kosId],
    }),
  },
  {
    name: "occupancy",
    table: occupancy as unknown as OrgTable,
    rowId: (o) => o.occupancyId,
    rawInsert: () => ({
      text: `insert into occupancy (id, org_id, room_id, tenancy_id, member_id, starts_on, ends_on) values ($1, $2, $3, $4, $5, '2026-01-01', '2026-06-30')`,
      values: [newId(), a.orgId, a.roomId, a.tenancyId, a.ownerMemberId],
    }),
  },
  {
    name: "room_type",
    table: roomType as unknown as OrgTable,
    rowId: (o) => o.roomTypeId,
    rawInsert: () => ({
      text: `insert into room_type (id, org_id, kos_id, name, price) values ($1, $2, $3, $4, 1000000)`,
      values: [newId(), a.orgId, a.kosId, `T${newId(4)}`],
    }),
  },
  {
    name: "tenancy",
    table: tenancy as unknown as OrgTable,
    rowId: (o) => o.tenancyId,
    rawInsert: () => ({
      text: `insert into tenancy (id, org_id, room_id, starts_on) values ($1, $2, $3, '2030-01-01')`,
      values: [newId(), a.orgId, row(a).freeRoomId],
    }),
  },
  {
    name: "tenancy_rent",
    table: tenancyRent as unknown as OrgTable,
    rowId: (o) => row(o).rentId,
    rawInsert: () => ({
      text: `insert into tenancy_rent (id, org_id, tenancy_id, amount, from_date, reason) values ($1, $2, $3, 1500000, '2030-01-01', 'price_change')`,
      values: [newId(), a.orgId, a.tenancyId],
    }),
  },
  {
    name: "member_profile",
    table: memberProfile as unknown as OrgTable,
    rowId: (o) => row(o).profileId,
    rawInsert: () => ({
      text: `insert into member_profile (id, org_id, member_id, display_name) values ($1, $2, $3, 'Raw')`,
      values: [newId(), a.orgId, a.ownerMemberId],
    }),
  },
  {
    name: "invite_code",
    table: inviteCode as unknown as OrgTable,
    rowId: (o) => row(o).inviteId,
    rawInsert: () => ({
      text: `insert into invite_code (id, org_id, kind, code, kos_id, created_by) values ($1, $2, 'caretaker', $3, $4, $5)`,
      values: [newId(), a.orgId, testInviteCode(), a.kosId, a.ownerMemberId],
    }),
  },
  {
    name: "condition_check",
    table: conditionCheck as unknown as OrgTable,
    rowId: (o) => row(o).checkId,
    rawInsert: () => ({
      text: `insert into condition_check (id, org_id, room_id, tenancy_id, occupancy_id, kind, done_by) values ($1, $2, $3, $4, $5, 'move_out', $6)`,
      values: [newId(), a.orgId, a.roomId, a.tenancyId, a.occupancyId, a.caretakerMemberId],
    }),
  },
  {
    name: "condition_item",
    table: conditionItem as unknown as OrgTable,
    rowId: (o) => row(o).itemId,
    rawInsert: () => ({
      text: `insert into condition_item (id, org_id, check_id, area) values ($1, $2, $3, 'wardrobe')`,
      values: [newId(), a.orgId, row(a).checkId],
    }),
  },
  {
    name: "move_request",
    table: moveRequest as unknown as OrgTable,
    rowId: (o) => row(o).moveRequestId,
    rawInsert: () => ({
      text: `insert into move_request (id, org_id, kos_id, member_id, from_room_id, to_room_id, status, position) values ($1, $2, $3, $4, $5, $6, 'declined', 1)`,
      values: [newId(), a.orgId, a.kosId, a.tenantMemberId, a.roomId, row(a).freeRoomId],
    }),
  },
  {
    name: "move_out_notice",
    table: moveOutNotice as unknown as OrgTable,
    rowId: (o) => row(o).noticeId,
    rawInsert: () => ({
      text: `insert into move_out_notice (id, org_id, member_id, occupancy_id, last_day, status) values ($1, $2, $3, $4, '2027-01-31', 'withdrawn')`,
      values: [newId(), a.orgId, a.tenantMemberId, a.occupancyId],
    }),
  },
  {
    name: "notification",
    table: notification as unknown as OrgTable,
    rowId: (o) => row(o).notificationId,
    rawInsert: () => ({
      text: `insert into notification (id, org_id, member_id, kos_id, kind) values ($1, $2, $3, $4, 'tenant.joined')`,
      values: [newId(), a.orgId, a.ownerMemberId, a.kosId],
    }),
  },
];

describe("every org table is covered", () => {
  it("lists each table with org_id exactly once", async () => {
    const { rows: catalog } = await getAppPool().query<{ table_name: string }>(
      `select table_name from information_schema.columns where table_schema = 'public' and column_name = 'org_id'`,
    );
    expect(tables.map((t) => t.name).sort()).toEqual(catalog.map((r) => r.table_name).sort());
  });
});

describe("withOrg()", () => {
  it("throws when orgId or userId is empty", async () => {
    await expect(withOrg({ orgId: "", userId: "u" }, async () => 1)).rejects.toThrow(/orgId is required/);
    await expect(withOrg({ orgId: "  ", userId: "u" }, async () => 1)).rejects.toThrow(/orgId is required/);
    await expect(withOrg({ orgId: "o", userId: "" }, async () => 1)).rejects.toThrow(/userId is required/);
  });

  it("sets app.org_id and app.user_id for the transaction only", async () => {
    const inside = await asA(async (tx) => {
      const r = await tx.execute<{ org: string; user: string }>(
        sql`select current_setting('app.org_id', true) as org, current_setting('app.user_id', true) as user`,
      );
      return r.rows[0];
    });
    expect(inside).toEqual({ org: a.orgId, user: a.ownerUserId });
  });

  it("withoutOrg() sees no org rows until setOrgContext() names an org", async () => {
    const seen = await withoutOrg({ userId: a.tenantUserId }, async (tx) => {
      const before = await tx.select({ id: kos.id }).from(kos);
      await setOrgContext(tx, a.orgId);
      const after = await tx.select({ orgId: kos.orgId }).from(kos);
      return { before: before.length, after: [...new Set(after.map((r) => r.orgId))] };
    });
    expect(seen).toEqual({ before: 0, after: [a.orgId] });
    await expect(withoutOrg({ userId: " " }, async () => 1)).rejects.toThrow(/userId/);
  });

  it("rolls back when the callback throws", async () => {
    const name = `Rollback ${newId(6)}`;
    await expect(
      asA(async (tx) => {
        await tx.insert(kos).values({ orgId: a.orgId, name });
        throw new Error("boom");
      }),
    ).rejects.toThrow("boom");
    const found = await asA((tx) => tx.select().from(kos).where(eq(kos.name, name)));
    expect(found).toEqual([]);
  });
});

describe.each(tables)("RLS on $name", ({ table, rowId, rawInsert }) => {
  it("returns no rows without org context", async () => {
    const { rows } = await getAppPool().query<{ n: number }>(
      `select count(*)::int as n from ${getTableConfig(table).name}`,
    );
    expect(rows[0]?.n).toBe(0);
  });

  it("rejects inserts without org context", async () => {
    const { text, values } = rawInsert();
    expect(await rlsError(getAppPool().query(text, values))).toMatch(/row-level security/);
  });

  it("shows org A only its own rows", async () => {
    const rows = await asA((tx) => tx.select({ id: table.id, orgId: table.orgId }).from(table));
    expect(rows.length).toBeGreaterThan(0);
    expect(rows.every((r) => r.orgId === a.orgId)).toBe(true);
    expect(rows.map((r) => r.id)).toContain(rowId(a));
    expect(rows.map((r) => r.id)).not.toContain(rowId(b));
  });

  it("can't update or delete org B's rows from org A", async () => {
    const updated = await asA((tx) =>
      tx.update(table).set({ updatedAt: new Date() }).where(eq(table.id, rowId(b))).returning({ id: table.id }),
    );
    const deleted = await asA((tx) => tx.delete(table).where(eq(table.id, rowId(b))).returning({ id: table.id }));
    expect(updated).toEqual([]);
    expect(deleted).toEqual([]);
  });

  it("can't move a row to org B", async () => {
    const message = await rlsError(asA((tx) => tx.update(table).set({ orgId: b.orgId }).where(eq(table.id, rowId(a)))));
    expect(message).toMatch(/row-level security/);
    const still = await asA((tx) => tx.select({ orgId: table.orgId }).from(table).where(eq(table.id, rowId(a))));
    expect(still).toEqual([{ orgId: a.orgId }]);
  });

  it("can't insert a row for org B from org A", async () => {
    const { text, values } = rawInsert();
    const forB = values.map((v) => (v === a.orgId ? b.orgId : v));
    expect(await rlsError(asA((tx) => tx.execute(sql.raw(interpolate(text, forB)))))).toMatch(/row-level security/);
  });
});

/** Inlines positional parameters for tx.execute (test values are ids and dates only). */
function interpolate(text: string, values: unknown[]): string {
  return text.replace(/\$(\d+)/g, (_, i: string) => `'${String(values[Number(i) - 1]).replaceAll("'", "''")}'`);
}

describe("composite foreign keys", () => {
  it("block a room that points at another org's kos, even with the right context", async () => {
    const message = await rlsError(
      asA((tx) => tx.insert(room).values({ orgId: a.orgId, kosId: b.kosId, roomTypeId: a.roomTypeId, name: "X1" })),
    );
    expect(message).toMatch(/room_kos_fk|foreign key/);
  });

  it("block an occupancy that points at another org's member", async () => {
    const message = await rlsError(
      asA((tx) =>
        tx.insert(occupancy).values({
          orgId: a.orgId,
          roomId: a.roomId,
          tenancyId: a.tenancyId,
          memberId: b.tenantMemberId,
          startsOn: "2026-01-01",
          endsOn: "2026-02-01",
        }),
      ),
    );
    expect(message).toMatch(/occupancy_member_fk|foreign key/);
  });

  it("block Phase 1 rows that point at another org's kos, room, stay or member", async () => {
    // Each case runs only when its turn comes, so no rejection waits unhandled.
    const cases: Array<[string, () => Promise<unknown>, RegExp]> = [
      [
        "room type in org B's kos",
        () =>
          asA((tx) => tx.insert(roomType).values({ orgId: a.orgId, kosId: b.kosId, name: "X", price: rupiah(1_000_000) })),
        /room_type_kos_fk|foreign key/,
      ],
      [
        "rent for org B's stay",
        () =>
          asA((tx) =>
          tx.insert(tenancyRent).values({ orgId: a.orgId, tenancyId: b.tenancyId, amount: rupiah(1_000_000), fromDate: "2030-01-01", reason: "price_change" }),
        ),
        /tenancy_rent_tenancy_fk|foreign key/,
      ],
      [
        "invite for org B's room",
        () =>
          asA((tx) =>
          tx.insert(inviteCode).values({
            orgId: a.orgId,
            kind: "tenant",
            code: testInviteCode(),
            kosId: a.kosId,
            roomId: b.roomId,
            moveInOn: "2030-01-01",
            createdBy: a.ownerMemberId,
          }),
        ),
        /invite_code_room_fk|foreign key/,
      ],
      [
        "profile for org B's member",
        () =>
          asA((tx) => tx.insert(memberProfile).values({ orgId: a.orgId, memberId: b.ownerMemberId, displayName: "X" })),
        // The member already has a profile in org B, so the unique index can answer first.
        /member_profile_member_fk|member_profile_member_id_unique|foreign key/,
      ],
      [
        "notification to org B's member",
        () =>
          asA((tx) => tx.insert(notification).values({ orgId: a.orgId, memberId: b.ownerMemberId, kosId: a.kosId, kind: "x" })),
        /notification_member_fk|foreign key/,
      ],
    ];
    for (const [label, run, pattern] of cases) expect(await rlsError(run()), label).toMatch(pattern);
  });
});

describe("concurrency", () => {
  it("concurrent withOrg() calls for different orgs on one pool never see each other's rows", async () => {
    const runs = Array.from({ length: 24 }, (_, i) => (i % 2 === 0 ? a : b));
    const results = await Promise.all(
      runs.map((org) =>
        withOrg({ orgId: org.orgId, userId: org.ownerUserId }, async (tx) => {
          const first = await tx.select({ orgId: kos.orgId }).from(kos);
          // Hold the connection so the other org's transactions interleave.
          await tx.execute(sql`select pg_sleep(0.05)`);
          const second = await tx.select({ orgId: room.orgId }).from(room);
          const setting = await tx.execute<{ org: string }>(sql`select current_setting('app.org_id', true) as org`);
          return { expected: org.orgId, seen: [...first, ...second].map((r) => r.orgId), setting: setting.rows[0]?.org };
        }),
      ),
    );
    for (const r of results) {
      expect(r.setting).toBe(r.expected);
      expect(r.seen.length).toBeGreaterThan(0);
      expect(new Set(r.seen)).toEqual(new Set([r.expected]));
    }
  });

  it("a pooled connection reused after another org's transaction carries no org context", async () => {
    await asA(async (tx) => tx.select().from(kos));
    // More queries than the pool has connections, so each connection is reused.
    const settings = await Promise.all(
      Array.from({ length: 10 }, () =>
        getAppPool().query<{ org: string | null; n: number }>(
          `select current_setting('app.org_id', true) as org, (select count(*)::int from kos) as n`,
        ),
      ),
    );
    for (const s of settings) {
      expect(s.rows[0]?.org ?? "").toBe("");
      expect(s.rows[0]?.n).toBe(0);
    }
  });
});
