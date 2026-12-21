/**
 * RLS meta-test: reads the catalog, so a table added in a
 * later phase without its policy, FORCE or grants fails CI.
 */
import { getTableConfig } from "drizzle-orm/pg-core";
import { afterAll, describe, expect, it } from "vitest";
import { closeAdminPool, getAdminPool } from "./admin-client";
import * as adminSchema from "./schema/admin";
import * as authSchema from "./schema/auth";
import { APP_ROLE } from "./env";

afterAll(() => closeAdminPool());

const ORG_POLICY_EXPR = "(org_id = NULLIF(current_setting('app.org_id'::text, true), ''::text))";

function tableNames(schema: Record<string, unknown>): string[] {
  return Object.values(schema)
    .filter((v): v is Parameters<typeof getTableConfig>[0] => typeof v === "object" && v !== null && Symbol.for("drizzle:IsDrizzleTable") in v)
    .map((t) => getTableConfig(t).name);
}

type TableRow = {
  table: string;
  rls: boolean;
  forced: boolean;
  has_org_id: boolean;
  app_select: boolean;
  app_insert: boolean;
  app_update: boolean;
  app_delete: boolean;
};

async function publicTables(): Promise<TableRow[]> {
  const { rows } = await getAdminPool().query<TableRow>(
    `select c.relname as "table",
            c.relrowsecurity as rls,
            c.relforcerowsecurity as forced,
            exists (select 1 from information_schema.columns col
                     where col.table_schema = 'public' and col.table_name = c.relname and col.column_name = 'org_id') as has_org_id,
            has_table_privilege($1, c.oid, 'SELECT') as app_select,
            has_table_privilege($1, c.oid, 'INSERT') as app_insert,
            has_table_privilege($1, c.oid, 'UPDATE') as app_update,
            has_table_privilege($1, c.oid, 'DELETE') as app_delete
       from pg_class c
      where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p')
      order by c.relname`,
    [APP_ROLE],
  );
  return rows;
}

describe("RLS meta-test", () => {
  it("every table with org_id has RLS enabled and forced, an org_isolation policy for app_user, and app_user grants", async () => {
    const tables = (await publicTables()).filter((t) => t.has_org_id);
    expect(tables.map((t) => t.table)).toEqual(expect.arrayContaining([
        "kos",
        "room",
        "caretaker_assignment",
        "occupancy",
        "room_type",
        "tenancy",
        "tenancy_rent",
        "member_profile",
        "invite_code",
        "condition_check",
        "condition_item",
        "move_request",
        "move_out_notice",
        "notification",
      ]),
    );

    const { rows: policies } = await getAdminPool().query<{
      tablename: string;
      policyname: string;
      permissive: string;
      roles: string[] | string;
      cmd: string;
      qual: string | null;
      with_check: string | null;
    }>(`select tablename, policyname, permissive, roles, cmd, qual, with_check from pg_policies where schemaname = 'public'`);

    const problems: string[] = [];
    for (const t of tables) {
      if (!t.rls) problems.push(`${t.table}: RLS not enabled`);
      if (!t.forced) problems.push(`${t.table}: RLS not forced`);
      if (!(t.app_select && t.app_insert && t.app_update && t.app_delete)) problems.push(`${t.table}: app_user lacks grants`);
      const tablePolicies = policies.filter((p) => p.tablename === t.table);
      const p = tablePolicies.find((x) => x.policyname === "org_isolation");
      if (!p) {
        problems.push(`${t.table}: no org_isolation policy`);
        continue;
      }
      const roles = Array.isArray(p.roles) ? p.roles : String(p.roles).replace(/[{}]/g, "").split(",");
      if (p.permissive !== "PERMISSIVE" || p.cmd !== "ALL") problems.push(`${t.table}: org_isolation must be PERMISSIVE FOR ALL`);
      if (roles.join(",") !== APP_ROLE) problems.push(`${t.table}: org_isolation must apply to ${APP_ROLE} only (has ${roles})`);
      if (p.qual !== ORG_POLICY_EXPR || p.with_check !== ORG_POLICY_EXPR) {
        problems.push(`${t.table}: org_isolation expression is ${p.qual} / ${p.with_check}`);
      }
      const others = tablePolicies.filter((x) => x.policyname !== "org_isolation");
      if (others.length) problems.push(`${t.table}: unexpected policies ${others.map((x) => x.policyname)}`);
    }
    expect(problems).toEqual([]);
  });

  it("admin-only tables have RLS enabled and forced, no policies, and no app_user grants", async () => {
    const adminTables = tableNames(adminSchema);
    expect(adminTables).toEqual(expect.arrayContaining(["demo_launch", "cron_run", "join_attempt", "storage_cleanup"]));
    const rows = (await publicTables()).filter((t) => adminTables.includes(t.table));
    expect(rows).toHaveLength(adminTables.length);
    for (const t of rows) {
      expect({ table: t.table, rls: t.rls, forced: t.forced }).toEqual({ table: t.table, rls: true, forced: true });
      expect({ table: t.table, grants: [t.app_select, t.app_insert, t.app_update, t.app_delete] }).toEqual({
        table: t.table,
        grants: [false, false, false, false],
      });
    }
    const { rows: policies } = await getAdminPool().query(
      `select tablename from pg_policies where schemaname = 'public' and tablename = any($1)`,
      [adminTables],
    );
    expect(policies).toEqual([]);
  });

  it("Better Auth tables have RLS off and app_user grants (Better Auth runs as app_user)", async () => {
    const authTables = tableNames(authSchema);
    const rows = (await publicTables()).filter((t) => authTables.includes(t.table));
    expect(rows.map((r) => r.table).sort()).toEqual([...authTables].sort());
    for (const t of rows) {
      expect({ table: t.table, rls: t.rls, grants: [t.app_select, t.app_insert, t.app_update, t.app_delete] }).toEqual({
        table: t.table,
        rls: false,
        grants: [true, true, true, true],
      });
    }
  });

  it("every public table is accounted for: org-owned, admin-only or Better Auth", async () => {
    const known = new Set([...tableNames(adminSchema), ...tableNames(authSchema)]);
    const unknown = (await publicTables()).filter((t) => !t.has_org_id && !known.has(t.table)).map((t) => t.table);
    expect(unknown).toEqual([]);
  });
});
