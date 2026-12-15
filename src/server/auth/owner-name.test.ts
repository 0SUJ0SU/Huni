import { sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { getAdminDb, getAdminPool } from "@/server/db/admin-client";
import { newId } from "@/server/db/id";
import { member } from "@/server/db/schema/auth";
import { withOrg } from "@/server/db/with-org";
import { createOrgAs, deleteAuthTestUsers, type TestUser, useAuthTestMail, verifiedUser } from "../../../tests/helpers/auth";
import { auth } from "./better-auth";
import { lookupMember, switchOrg } from "./session";

/**
 * The owner's display name for caretakers and tenants ("Only Ibu Sari can
 * change this"), and nothing else about members: app_org_owner_name()
 * returns one name for the org withOrg() set, and Better Auth's member
 * listing endpoints are owner-only.
 */
let owner: TestUser;
let caretaker: TestUser;
let outsider: TestUser;
let orgId: string;

beforeAll(async () => {
  useAuthTestMail();
  [owner, caretaker, outsider] = await Promise.all([verifiedUser("owner-name"), verifiedUser("owner-name-care"), verifiedUser("owner-name-out")]);
  await auth.api.updateUser({ body: { name: "Ibu Sari Wijaya" }, headers: owner.headers });
  orgId = await createOrgAs(owner);
  // Joining comes in Phase 1; here the caretaker is added the way an invite will.
  await getAdminDb().insert(member).values({ id: newId(), organizationId: orgId, userId: caretaker.userId, role: "caretaker", createdAt: new Date() });
  await createOrgAs(outsider);
  expect(await switchOrg(caretaker.headers, orgId)).toEqual(expect.objectContaining({ ok: true }));
}, 60_000);
afterAll(deleteAuthTestUsers);

const call = (path: string, user: TestUser) =>
  auth.handler(new Request(`http://localhost:3000/api/auth${path}`, { headers: { cookie: user.headers.get("cookie")!, origin: "http://localhost:3000" } }));

describe("the owner's name", () => {
  it("comes with the caretaker's actor", async () => {
    const lookup = await lookupMember(caretaker.headers);
    expect(lookup).toEqual({ status: "member", actor: expect.objectContaining({ role: "caretaker", orgId, ownerName: "Ibu Sari Wijaya" }) });
  });

  it("is one column with one name, and only for a member of the org withOrg() set", async () => {
    const read = (userId: string) =>
      withOrg({ orgId, userId }, async (tx) => (await tx.execute(sql`select app_org_owner_name() as name`)).rows);
    expect(await read(caretaker.userId)).toEqual([{ name: "Ibu Sari Wijaya" }]);
    // Someone from another org pointing app.org_id at this one gets nothing.
    expect(await read(outsider.userId)).toEqual([{ name: null }]);
  });

  it("is a SECURITY DEFINER function with a fixed search_path that only app_user may run", async () => {
    const { rows } = await getAdminPool().query<{ definer: boolean; config: string[]; app: boolean; public: boolean }>(
      `select p.prosecdef as definer, p.proconfig as config,
              has_function_privilege('app_user', p.oid, 'EXECUTE') as app,
              coalesce(exists (select 1 from aclexplode(p.proacl) a where a.grantee = 0 and a.privilege_type = 'EXECUTE'), false) as public
         from pg_proc p where p.proname = 'app_org_owner_name'`,
    );
    expect(rows).toEqual([{ definer: true, config: ["search_path=public, pg_temp"], app: true, public: false }]);
  });
});

describe("member listings are owner-only", () => {
  // list-invitations is refused for everyone over HTTP now (members-server-only.test.ts).
  for (const path of ["/organization/list-members", "/organization/get-full-organization"]) {
    it(`${path}: 403 for the caretaker, over HTTP`, async () => {
      const res = await call(path, caretaker);
      expect(res.status).toBe(403);
      const body = await res.json();
      expect(body).toEqual(expect.objectContaining({ code: "OWNERS_ONLY" }));
      expect(JSON.stringify(body)).not.toContain(owner.email);
    });
  }

  it("refuses the caretaker through auth.api too, and naming the org by id or slug doesn't help", async () => {
    await expect(auth.api.listMembers({ headers: caretaker.headers })).rejects.toMatchObject({ body: { code: "OWNERS_ONLY" } });
    await expect(auth.api.listMembers({ query: { organizationId: orgId }, headers: caretaker.headers })).rejects.toMatchObject({ body: { code: "OWNERS_ONLY" } });
    const slug = (await auth.api.getFullOrganization({ headers: owner.headers }))!.slug;
    await expect(auth.api.getFullOrganization({ query: { organizationSlug: slug }, headers: caretaker.headers })).rejects.toMatchObject({ body: { code: "OWNERS_ONLY" } });
  });

  it("lets a caretaker read their own role, not someone else's", async () => {
    expect((await call("/organization/get-active-member-role", caretaker)).status).toBe(200);
    expect((await call(`/organization/get-active-member-role?userId=${owner.userId}`, caretaker)).status).toBe(403);
  });

  it("still lists members for the owner", async () => {
    const res = await call("/organization/list-members", owner);
    expect(res.status).toBe(200);
    const { members } = (await res.json()) as { members: Array<{ role: string }> };
    expect(members.map((m) => m.role).sort()).toEqual(["caretaker", "owner"]);
  });
});
