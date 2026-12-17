import { eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { getAdminDb } from "@/server/db/admin-client";
import { newId } from "@/server/db/id";
import { member, organization } from "@/server/db/schema/auth";
import { memberProfile } from "@/server/db/schema/huni";
import { deleteAuthTestUsers, useAuthTestMail, verifiedUser } from "../../../tests/helpers/auth";
import { auth } from "./better-auth";
import { createOwnedOrg } from "./create-org";

/** Triggers this file creates. Each is dropped in its test's finally, and again here as a backstop. */
const testTriggers: string[] = [];

async function dropTestTrigger(fn: string): Promise<void> {
  const db = getAdminDb();
  await db.execute(sql.raw(`drop trigger if exists ${fn} on member`));
  await db.execute(sql.raw(`drop function if exists ${fn}()`));
}

beforeAll(useAuthTestMail);
afterAll(async () => {
  for (const fn of testTriggers.splice(0)) await dropTestTrigger(fn);
  await deleteAuthTestUsers();
});

const slug = () => `kos-tx-${newId(8).toLowerCase()}`;

describe("createOwnedOrg", () => {
  it("creates the org with the user as owner and makes it active", async () => {
    const owner = await verifiedUser("tx-ok");
    const { orgId } = await createOwnedOrg(owner.headers, { name: "Kos Anggrek", slug: slug() });

    const rows = await getAdminDb().select().from(member).where(eq(member.organizationId, orgId));
    expect(rows).toEqual([expect.objectContaining({ userId: owner.userId, role: "owner" })]);
    const session = await auth.api.getSession({ headers: owner.headers });
    expect(session?.session.activeOrganizationId).toBe(orgId);

    // The owner's profile comes with the member row, in the same transaction.
    const profiles = await getAdminDb().select().from(memberProfile).where(eq(memberProfile.orgId, orgId));
    expect(profiles).toEqual([expect.objectContaining({ memberId: rows[0]!.id, displayName: "Test tx-ok", phone: null })]);
  });

  it("leaves no org behind when adding the owner fails", async () => {
    const owner = await verifiedUser("tx-fail");
    const orgSlug = slug();
    const db = getAdminDb();
    // A trigger that refuses this one user's member row, so the org insert has
    // already happened when the failure comes. Scoped to the user, so other
    // test files sharing the branch are untouched.
    const fn = `test_refuse_member_${newId(8).toLowerCase()}`;
    testTriggers.push(fn);
    try {
      await db.execute(
        sql.raw(`create function ${fn}() returns trigger language plpgsql as $$
          begin
            if new.user_id = '${owner.userId}' then raise exception 'refused for test'; end if;
            return new;
          end $$`),
      );
      await db.execute(sql.raw(`create trigger ${fn} before insert on member for each row execute function ${fn}()`));
      await expect(createOwnedOrg(owner.headers, { name: "Kos Gagal", slug: orgSlug })).rejects.toThrow();
    } finally {
      await dropTestTrigger(fn);
    }

    const orphans = await db.select().from(organization).where(eq(organization.slug, orgSlug));
    // An org without its owner isn't reachable through the test user, so remove it here if the check fails.
    if (orphans.length) await db.delete(organization).where(eq(organization.slug, orgSlug));
    expect(orphans).toEqual([]);
    expect(await db.select().from(member).where(eq(member.userId, owner.userId))).toEqual([]);
    expect(await db.select().from(memberProfile).where(eq(memberProfile.displayName, "Test tx-fail"))).toEqual([]);
  });
});
