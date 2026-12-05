import type { Pool } from "@neondatabase/serverless";

export type RoleCheck = {
  user: string;
  rolsuper: boolean;
  rolbypassrls: boolean;
  ownsDatabase: boolean;
  ownsTables: boolean;
  neonSuperuser: boolean;
};

export class UnsafeDatabaseRoleError extends Error {
  constructor(readonly check: RoleCheck) {
    super(
      `The app database client is connected as "${check.user}", which bypasses row-level security ` +
        `(${describe(check)}). DATABASE_URL_APP must use app_user. Refusing to run queries.`,
    );
    this.name = "UnsafeDatabaseRoleError";
  }
}

function describe(c: RoleCheck): string {
  const reasons = [
    c.rolsuper && "superuser",
    c.rolbypassrls && "BYPASSRLS",
    c.ownsDatabase && "owns the database",
    c.ownsTables && "owns tables in public",
    c.neonSuperuser && "member of neon_superuser",
  ].filter(Boolean);
  return reasons.join(", ") || "branch owner";
}

/**
 * The boot guard (spec section 4). Runs once, the first time the app client
 * connects. Throws if the connection is the branch owner or can bypass RLS,
 * because then every policy would silently do nothing.
 */
export async function checkAppRole(pool: Pool): Promise<RoleCheck> {
  const { rows } = await pool.query<{
    user: string;
    rolsuper: boolean;
    rolbypassrls: boolean;
    owns_database: boolean;
    owns_tables: boolean;
    neon_superuser: boolean;
  }>(`
    select current_user as "user",
           r.rolsuper,
           r.rolbypassrls,
           exists (select 1 from pg_database d
                    where d.datname = current_database() and d.datdba = r.oid) as owns_database,
           exists (select 1 from pg_class c
                    where c.relowner = r.oid and c.relnamespace = 'public'::regnamespace) as owns_tables,
           coalesce(pg_has_role(r.oid, (select oid from pg_roles where rolname = 'neon_superuser'), 'member'), false)
             as neon_superuser
      from pg_roles r
     where r.rolname = current_user
  `);
  const row = rows[0];
  if (!row) throw new Error("Boot guard: current_user not found in pg_roles");
  const check: RoleCheck = {
    user: row.user,
    rolsuper: row.rolsuper,
    rolbypassrls: row.rolbypassrls,
    ownsDatabase: row.owns_database,
    ownsTables: row.owns_tables,
    neonSuperuser: row.neon_superuser,
  };
  if (
    check.user === "neondb_owner" ||
    check.rolsuper ||
    check.rolbypassrls ||
    check.ownsDatabase ||
    check.ownsTables ||
    check.neonSuperuser
  ) {
    throw new UnsafeDatabaseRoleError(check);
  }
  return check;
}
