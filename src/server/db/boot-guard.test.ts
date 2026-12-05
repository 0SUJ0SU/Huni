import { Pool } from "@neondatabase/serverless";
import { afterAll, describe, expect, it } from "vitest";
import { checkAppRole, UnsafeDatabaseRoleError } from "./boot-guard";
import { adminDatabaseUrl, appDatabaseUrl } from "./env";

// Runs against the real branch (dev locally, ci/<run-id> in CI).
const pools: Pool[] = [];
function pool(url: string) {
  const p = new Pool({ connectionString: url, max: 1 });
  pools.push(p);
  return p;
}
afterAll(() => Promise.all(pools.map((p) => p.end())));

describe("boot guard", () => {
  it("throws when the app client is given the owner URL", async () => {
    const error = await checkAppRole(pool(adminDatabaseUrl())).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(UnsafeDatabaseRoleError);
    expect((error as UnsafeDatabaseRoleError).check.user).toBe("neondb_owner");
  });

  it("accepts app_user", async () => {
    const check = await checkAppRole(pool(appDatabaseUrl()));
    expect(check).toMatchObject({
      user: "app_user",
      rolsuper: false,
      rolbypassrls: false,
      ownsDatabase: false,
      ownsTables: false,
      neonSuperuser: false,
    });
  });
});
