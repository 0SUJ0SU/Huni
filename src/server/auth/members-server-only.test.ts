/**
 * Members are managed by Huni on the server (spec section 7): Better Auth's
 * remove, leave, role, add and invitation endpoints answer 403 over HTTP for
 * everyone, the owner included, while server code still adds members through
 * auth.api. Every member gets a profile with them, and a rename reaches the
 * profiles in every org.
 */
import { eq, inArray } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { getAdminDb } from "@/server/db/admin-client";
import { memberProfile } from "@/server/db/schema/huni";
import { createOrgAs, deleteAuthTestUsers, type TestUser, useAuthTestMail, verifiedUser } from "../../../tests/helpers/auth";
import { auth } from "./better-auth";
import { SERVER_ONLY_PATHS } from "./member-privacy";

let owner: TestUser;
let tenant: TestUser;
let orgId: string;

beforeAll(async () => {
  useAuthTestMail();
  [owner, tenant] = await Promise.all([verifiedUser("members-owner"), verifiedUser("members-tenant")]);
  orgId = await createOrgAs(owner);
}, 60_000);
afterAll(deleteAuthTestUsers);

const origin = "http://localhost:3000";
const call = (path: string, init: { method: "GET" | "POST"; user?: TestUser; body?: unknown }) =>
  auth.handler(
    new Request(`${origin}/api/auth${path}`, {
      method: init.method,
      headers: {
        origin,
        "content-type": "application/json",
        ...(init.user ? { cookie: init.user.headers.get("cookie")! } : {}),
      },
      ...(init.body ? { body: JSON.stringify(init.body) } : {}),
    }),
  );

describe("member endpoints over HTTP", () => {
  it.each([...SERVER_ONLY_PATHS])("%s answers 403 to the owner, signed out, by GET or POST", async (path) => {
    for (const res of [
      await call(path, { method: "POST", user: owner, body: { organizationId: orgId, userId: tenant.userId, role: "tenant", memberIdOrEmail: tenant.email } }),
      await call(`${path}/`, { method: "POST", user: owner, body: {} }),
      await call(path, { method: "GET", user: owner }),
      await call(path, { method: "POST" }),
    ]) {
      expect(res.status).toBe(403);
      expect(await res.json()).toEqual(expect.objectContaining({ code: "MEMBERS_ARE_MANAGED_BY_HUNI" }));
    }
  });

  it("leaves other organization endpoints alone", async () => {
    expect((await call("/organization/list", { method: "GET", user: owner })).status).toBe(200);
    expect((await call("/organization/get-active-member", { method: "GET", user: owner })).status).toBe(200);
  });
});

describe("members on the server", () => {
  it("adds a member through auth.api, with a profile named after the user", async () => {
    const added = await auth.api.addMember({ body: { organizationId: orgId, userId: tenant.userId, role: "tenant" } });
    const [profile] = await getAdminDb().select().from(memberProfile).where(eq(memberProfile.memberId, added!.id));
    expect(profile).toEqual(expect.objectContaining({ orgId, displayName: "Test members-tenant", phone: null, removedAt: null }));
  });

  it("copies a new name onto the user's profiles in every org, and no one else's", async () => {
    const second = await createOrgAs(tenant);
    const res = await call("/update-user", { method: "POST", user: tenant, body: { name: "Rani Pratiwi" } });
    expect(res.status).toBe(200);
    const profiles = await getAdminDb()
      .select({ orgId: memberProfile.orgId, name: memberProfile.displayName })
      .from(memberProfile)
      .where(inArray(memberProfile.orgId, [orgId, second]));
    expect(profiles.filter((p) => p.name === "Rani Pratiwi").map((p) => p.orgId).sort()).toEqual([orgId, second].sort());
    expect(profiles.find((p) => p.orgId === orgId && p.name !== "Rani Pratiwi")?.name).toBe("Test members-owner");
  });
});
