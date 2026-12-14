/**
 * withOrg() and RLS isolation against a real branch (spec section 6):
 * - no context: 0 rows, inserts fail
 * - org A context never sees org B rows
 * - an update can't move a row to org B
 * - concurrent withOrg() calls for different orgs on one pool stay isolated
 */
import { eq, sql } from "drizzle-orm";
import { getTableConfig } from "drizzle-orm/pg-core";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTestOrg, deleteTestOrgs, type TestOrg } from "../../../tests/helpers/orgs";
import { closeAdminPool } from "./admin-client";
import { getAppPool } from "./app-client";
import { newId } from "./id";
import { caretakerAssignment, kos, occupancy, room } from "./schema/huni";
import { withOrg } from "./with-org";

let a: TestOrg;
let b: TestOrg;

beforeAll(async () => {
  [a, b] = await Promise.all([createTestOrg("rls-a"), createTestOrg("rls-b")]);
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
];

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
