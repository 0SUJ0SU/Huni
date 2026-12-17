import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { getAdminDb } from "@/server/db/admin-client";
import { member, organization } from "@/server/db/schema/auth";
import { kos } from "@/server/db/schema/huni";
import { deleteAuthTestUsers, useAuthTestMail, verifiedUser } from "../../../tests/helpers/auth";
import { auth } from "../auth/better-auth";
import { createOwnedOrg } from "../auth/create-org";
import { landingPath } from "../auth/landing";
import { SET_UP_KOS_PATH } from "../auth/paths";
import { lookupMember, type MemberLookup, switchOrg } from "../auth/session";
import { createFirstKos, finishFirstKos, orgSlug, setUpStage } from "./first-kos";

beforeAll(useAuthTestMail);
afterAll(deleteAuthTestUsers);

describe("orgSlug", () => {
  it("makes a lowercase slug from the kos name with a random tail", () => {
    expect(orgSlug("Kos Melati 12")).toMatch(/^kos-melati-12-[a-z0-9_-]{6}$/);
    expect(orgSlug("Wisma Kenanga")).not.toBe(orgSlug("Wisma Kenanga"));
  });

  it("drops accents and symbols, keeps 40 characters, and falls back to kos", () => {
    expect(orgSlug("  Rumah Café & Kos!! ")).toMatch(/^rumah-cafe-kos-.{6}$/);
    expect(orgSlug("a".repeat(80)).split("-")[0]).toHaveLength(40);
    expect(orgSlug("🏠")).toMatch(/^kos-.{6}$/);
  });
});

describe("createFirstKos", () => {
  it("creates the org named after the kos, the owner, and the kos, and makes the org active", async () => {
    const owner = await verifiedUser("first-kos");
    const { orgId, kosId } = await createFirstKos(owner.headers, {
      name: "Kos Melati 12",
      address: "Jl. Melati No. 12, Denpasar",
      timeZone: "Asia/Makassar",
    });

    const db = getAdminDb();
    const [org] = await db.select().from(organization).where(eq(organization.id, orgId));
    expect(org).toEqual(expect.objectContaining({ name: "Kos Melati 12", isDemo: false }));
    expect(await db.select({ userId: member.userId, role: member.role }).from(member).where(eq(member.organizationId, orgId))).toEqual([
      { userId: owner.userId, role: "owner" },
    ]);
    const [row] = await db.select().from(kos).where(eq(kos.id, kosId));
    expect(row).toEqual(
      expect.objectContaining({ orgId, name: "Kos Melati 12", address: "Jl. Melati No. 12, Denpasar", timezone: "Asia/Makassar", archivedAt: null }),
    );

    const session = await auth.api.getSession({ headers: owner.headers });
    expect(session?.session.activeOrganizationId).toBe(orgId);
    const lookup = await lookupMember(owner.headers);
    expect(lookup).toEqual({ status: "member", actor: expect.objectContaining({ orgId, role: "owner" }) });
  });

  it("deletes the org again when the kos can't be written", async () => {
    const owner = await verifiedUser("first-kos-fail");
    // 61 characters: the org takes it, the kos name check refuses it.
    const name = "K".repeat(61);
    await expect(createFirstKos(owner.headers, { name, address: "", timeZone: "Asia/Jakarta" })).rejects.toThrow();

    const db = getAdminDb();
    expect(await db.select().from(member).where(eq(member.userId, owner.userId))).toEqual([]);
    expect(await db.select().from(organization).where(eq(organization.name, name))).toEqual([]);
    expect(await lookupMember(owner.headers)).toEqual({ status: "no-membership", userId: owner.userId });
  });

  it("an owner left with an org and no kos (a crash between the two writes) finishes setup in that org", async () => {
    const owner = await verifiedUser("first-kos-crash");
    // The first write happened, the second never did.
    const { orgId } = await createOwnedOrg(owner.headers, { name: "Kos Setengah", slug: orgSlug("Kos Setengah") });

    const lookup = await lookupMember(owner.headers);
    expect(lookup).toEqual({ status: "member", actor: expect.objectContaining({ orgId, role: "owner", kos: {} }) });
    expect(landingPath(lookup)).toBe(SET_UP_KOS_PATH);
    expect(await switchOrg(owner.headers, orgId)).toEqual(expect.objectContaining({ ok: true, home: SET_UP_KOS_PATH }));
    const stage = setUpStage(lookup);
    expect(stage?.stage).toBe("finish");

    const actor = (lookup as Extract<MemberLookup, { status: "member" }>).actor;
    const { kosId } = await finishFirstKos(actor, { name: "Kos Setengah", address: "Jl. Ambon 3, Ambon", timeZone: "Asia/Jayapura" });
    const db = getAdminDb();
    expect(await db.select({ orgId: kos.orgId, timezone: kos.timezone }).from(kos).where(eq(kos.id, kosId))).toEqual([
      { orgId, timezone: "Asia/Jayapura" },
    ]);
    // Still the one org. Now it opens owner Home, and setup is closed to it.
    expect(await db.select({ orgId: member.organizationId }).from(member).where(eq(member.userId, owner.userId))).toEqual([{ orgId }]);
    const after = await lookupMember(owner.headers);
    expect(landingPath(after)).toBe("/owner");
    expect(setUpStage(after)).toBeNull();
    await expect(finishFirstKos(actor, { name: "Kos Dua", address: "", timeZone: "Asia/Jakarta" })).rejects.toThrow();
  });

  it("two submits at once while finishing setup add one kos", async () => {
    const owner = await verifiedUser("first-kos-twice");
    const { orgId } = await createOwnedOrg(owner.headers, { name: "Kos Kembar", slug: orgSlug("Kos Kembar") });
    const lookup = await lookupMember(owner.headers);
    const actor = (lookup as Extract<MemberLookup, { status: "member" }>).actor;
    const input = { name: "Kos Kembar", address: "", timeZone: "Asia/Jakarta" } as const;

    const results = await Promise.allSettled([finishFirstKos(actor, input), finishFirstKos(actor, input)]);
    expect(results.map((r) => r.status).sort()).toEqual(["fulfilled", "rejected"]);
    expect(await getAdminDb().select({ id: kos.id }).from(kos).where(eq(kos.orgId, orgId))).toHaveLength(1);
  });

  it("only owners with no kos and people with no membership may use set up", async () => {
    const base = { userId: "u", orgId: "o", memberId: "m", isDemo: false, caretakerKosIds: [], tenantKosId: null, tenantState: null, tenantRoomId: null, tenancyId: null, accessUntil: null, ownerName: null };
    expect(setUpStage({ status: "signed-out" })).toBeNull();
    expect(setUpStage({ status: "choose-place", userId: "u" })).toBeNull();
    expect(setUpStage({ status: "member", actor: { ...base, role: "tenant", kos: {} } })).toBeNull();
    expect(setUpStage({ status: "member", actor: { ...base, role: "caretaker", kos: {} } })).toBeNull();
    const archivedOnly = { k: { archived: true, caretakerCanPost: false, caretakerCanBroadcast: false, caretakerCanRecordCash: false } };
    expect(setUpStage({ status: "member", actor: { ...base, role: "owner", kos: archivedOnly } })).toBeNull();
  });

  it("refuses when signed out", async () => {
    await expect(createFirstKos(new Headers(), { name: "Kos", address: "", timeZone: "Asia/Jakarta" })).rejects.toThrow("Signed out");
  });
});
