import { and, eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { addDays, todayIn } from "@/lib/dates";
import { lookupMember } from "@/server/auth/session";
import { getAdminDb } from "@/server/db/admin-client";
import { member, organization, user } from "@/server/db/schema/auth";
import { caretakerAssignment, inviteCode, kos, memberProfile, notification, occupancy, tenancy, tenancyRent } from "@/server/db/schema/huni";
import { newId } from "@/server/db/id";
import { Refused } from "@/server/errors";
import { actorsOf } from "../../../tests/helpers/actors";
import { deleteAuthTestUsers, type TestUser, useAuthTestMail, verifiedUser } from "../../../tests/helpers/auth";
import { createTestOrg, deleteTestOrgs, insertMember, insertRoom, insertStay, type TestOrg } from "../../../tests/helpers/orgs";
import { lookupInvite } from "./functions";
import { createCaretakerInvite, createTenantInvite } from "./invites";
import { refusedCodes } from "@/lib/moves";
import { roomDetail } from "../rooms/detail";
import { endStay } from "../stays/stays";
import { joinRefusal, redeemInvite } from "./redeem";

beforeAll(useAuthTestMail);
afterAll(async () => {
  await deleteTestOrgs();
  await deleteAuthTestUsers();
});

const db = () => getAdminDb();
const today = () => todayIn("Asia/Jakarta");
const PHONE = "0812 3456 7890";
const E164 = "+6281234567890";

/** A fresh IP per call, so the Join rate limit never carries between tests. */
const ip = () => `10.${[0, 0, 0].map(() => Math.floor(Math.random() * 256)).join(".")}`;

async function refusal(promise: Promise<unknown>): Promise<{ code: string; params: Record<string, unknown> }> {
  const error = await promise.then(
    () => null,
    (e: unknown) => e,
  );
  if (!(error instanceof Refused)) throw new Error(`Expected a refusal, got ${String(error)}`);
  return { code: error.code, params: error.params };
}

/** The messages down an error's cause chain, so a test can see which step failed. */
function messages(error: unknown): string[] {
  const out: string[] = [];
  for (let e = error; e instanceof Error; e = e.cause) out.push(e.message);
  return out;
}

const redeem = (who: TestUser, code: string, phone = PHONE) => redeemInvite(who.headers, { code, phone, ip: ip() });

async function tenantCode(org: TestOrg, opts: { maxOccupants?: number; moveInOn?: string; name?: string } = {}) {
  const { owner } = await actorsOf(org);
  const { roomId } = await insertRoom(db(), { orgId: org.orgId, kosId: org.kosId, maxOccupants: opts.maxOccupants ?? 1, name: opts.name });
  const created = await createTenantInvite(owner, roomId, { moveInOn: opts.moveInOn ?? today() });
  return { ...created, roomId };
}

async function caretakerCode(org: TestOrg, kosId = org.kosId) {
  return createCaretakerInvite((await actorsOf(org)).owner, kosId);
}

/** Makes an existing user a member of the org, the way an earlier join would have. */
async function addMembership(org: TestOrg, who: TestUser, role: "tenant" | "caretaker"): Promise<string> {
  const memberId = newId();
  await db().insert(member).values({ id: memberId, organizationId: org.orgId, userId: who.userId, role, createdAt: new Date() });
  return memberId;
}

async function membersOf(orgId: string, userId: string) {
  return db().select().from(member).where(and(eq(member.organizationId, orgId), eq(member.userId, userId)));
}

async function codeState(inviteId: string) {
  const [row] = await db().select({ usedAt: inviteCode.usedAt, usedBy: inviteCode.usedByMemberId }).from(inviteCode).where(eq(inviteCode.id, inviteId));
  return row!;
}

describe("redeemInvite() with a tenant code", () => {
  it("adds the member with their phone, a new stay at the room's price, the owner's Update, and opens the new place", async () => {
    const org = await createTestOrg("join-new");
    const code = await tenantCode(org, { moveInOn: addDays(today(), -3) });
    const who = await verifiedUser("join-new");

    const joined = await redeem(who, code.code);
    expect(joined).toMatchObject({ orgId: org.orgId, role: "tenant", home: "/tenant" });

    const [row] = await membersOf(org.orgId, who.userId);
    expect(row).toMatchObject({ id: joined.memberId, role: "tenant" });
    const [profile] = await db().select().from(memberProfile).where(eq(memberProfile.memberId, joined.memberId));
    expect(profile).toMatchObject({ phone: E164, displayName: "Test join-new" });

    const [stay] = await db().select().from(tenancy).where(eq(tenancy.roomId, code.roomId));
    expect(stay).toMatchObject({ startsOn: addDays(today(), -3), endsOn: null });
    expect(await db().select({ amount: tenancyRent.amount, reason: tenancyRent.reason, createdBy: tenancyRent.createdBy }).from(tenancyRent).where(eq(tenancyRent.tenancyId, stay!.id))).toEqual([
      { amount: 1_350_000, reason: "start", createdBy: org.ownerMemberId },
    ]);
    expect(await db().select({ memberId: occupancy.memberId, startsOn: occupancy.startsOn }).from(occupancy).where(eq(occupancy.tenancyId, stay!.id))).toEqual([
      { memberId: joined.memberId, startsOn: addDays(today(), -3) },
    ]);

    expect(await codeState(code.inviteId)).toMatchObject({ usedBy: joined.memberId, usedAt: expect.any(Date) });
    const updates = await db().select().from(notification).where(eq(notification.memberId, org.ownerMemberId));
    expect(updates).toMatchObject([{ kind: "tenant.joined", kosId: org.kosId, params: { memberId: joined.memberId, roomId: code.roomId } }]);

    // A past move-in date makes them current at once, in the place they just joined.
    const lookup = await lookupMember(who.headers);
    expect(lookup).toMatchObject({ status: "member", actor: { orgId: org.orgId, role: "tenant", tenantState: "current", tenantRoomId: code.roomId } });
  });

  it("joins the stay already in the room, from its first day if that's later", async () => {
    const org = await createTestOrg("join-share");
    const code = await tenantCode(org, { maxOccupants: 2, moveInOn: today() });
    const first = await insertMember(org.orgId, "tenant", "share");
    const stay = await insertStay(db(), { orgId: org.orgId, roomId: code.roomId, memberIds: [first.memberId], startsOn: addDays(today(), 5) });
    const who = await verifiedUser("join-share");

    const joined = await redeem(who, code.code);
    const rows = await db().select({ tenancyId: occupancy.tenancyId, startsOn: occupancy.startsOn }).from(occupancy).where(eq(occupancy.memberId, joined.memberId));
    expect(rows).toEqual([{ tenancyId: stay.tenancyId, startsOn: addDays(today(), 5) }]);
    expect(await db().select().from(tenancy).where(eq(tenancy.roomId, code.roomId))).toHaveLength(1);
  });

  it("refuses room-full when the room filled up after the code was made, and keeps nothing", async () => {
    const org = await createTestOrg("join-full");
    const code = await tenantCode(org, { name: "9C" });
    const other = await insertMember(org.orgId, "tenant", "full");
    await insertStay(db(), { orgId: org.orgId, roomId: code.roomId, memberIds: [other.memberId], startsOn: addDays(today(), -10) });
    const who = await verifiedUser("join-full");

    expect(await refusal(redeem(who, code.code))).toMatchObject({ code: "room-full", params: { roomId: code.roomId, room: "9C", owner: expect.stringMatching(/^owner /) } });
    expect(await membersOf(org.orgId, who.userId)).toEqual([]);
    expect(await codeState(code.inviteId)).toEqual({ usedAt: null, usedBy: null });
  });

  it("lets a former tenant back in on the same member row", async () => {
    const org = await createTestOrg("join-former");
    const who = await verifiedUser("join-former");
    const memberId = await addMembership(org, who, "tenant");
    const old = await insertRoom(db(), { orgId: org.orgId, kosId: org.kosId });
    await insertStay(db(), { orgId: org.orgId, roomId: old.roomId, memberIds: [memberId], startsOn: "2025-01-01", endsOn: "2025-06-30" });
    const code = await tenantCode(org);

    const joined = await redeem(who, code.code);
    expect(joined.memberId).toBe(memberId);
    expect(await membersOf(org.orgId, who.userId)).toHaveLength(1);
  });

  it("refuses a current or upcoming tenant, naming their room and the owner", async () => {
    const org = await createTestOrg("join-living");
    await db().update(memberProfile).set({ displayName: "Ibu Sari" }).where(eq(memberProfile.memberId, org.ownerMemberId));
    const who = await verifiedUser("join-living");
    const memberId = await addMembership(org, who, "tenant");
    const home = await insertRoom(db(), { orgId: org.orgId, kosId: org.kosId, name: "7C" });
    await insertStay(db(), { orgId: org.orgId, roomId: home.roomId, memberIds: [memberId], startsOn: addDays(today(), 20) });
    const code = await tenantCode(org);

    expect(await refusal(redeem(who, code.code))).toEqual({ code: "already-living-here", params: { room: "7C", owner: "Ibu Sari" } });
    expect(await codeState(code.inviteId)).toEqual({ usedAt: null, usedBy: null });
  });

  it("refuses anyone with another role in the org, naming the kos and the role", async () => {
    const org = await createTestOrg("join-role");
    const who = await verifiedUser("join-role");
    await addMembership(org, who, "caretaker");
    const code = await tenantCode(org);
    const [kosRow] = await db().select({ name: kos.name }).from(kos).where(eq(kos.id, org.kosId));
    expect(await refusal(redeem(who, code.code))).toMatchObject({ code: "already-member", params: { kos: kosRow!.name, role: "caretaker" } });
  });
});

describe("the warning before a last day is changed", () => {
  it.each([1, 2])("agrees with what a code does in a room for %i", async (maxOccupants) => {
    const org = await createTestOrg("code-warning");
    const { owner } = await actorsOf(org);
    const { roomId } = await insertRoom(db(), { orgId: org.orgId, kosId: org.kosId, maxOccupants });
    const leaver = await insertMember(org.orgId, "tenant", "leaver");
    const stay = await insertStay(db(), { orgId: org.orgId, roomId, memberIds: [leaver.memberId], startsOn: "2026-01-01", endsOn: addDays(today(), 5) });
    const { code } = await createTenantInvite(owner, roomId, { moveInOn: addDays(today(), 8) });
    const newcomer = await verifiedUser("code-warning");
    const card = { kind: "tenant" as const, kosName: "", roomName: "", ownerName: "" };

    for (const [days, works] of [[7, true], [8, maxOccupants === 2], [30, maxOccupants === 2]] as const) {
      const lastDay = addDays(today(), days);
      const room = await roomDetail(owner, roomId);
      const warned = refusedCodes(room.openCodes, { occupants: room.occupants, maxOccupants: room.type.maxOccupants }, stay.occupancyIds[0]!, lastDay);
      await endStay(owner, stay.occupancyIds[0]!, { lastDay });
      expect((await joinRefusal(code, newcomer.userId, card))?.code ?? null, `${days} days`).toBe(works ? null : "room-full");
      expect(warned.map((c) => c.code)).toEqual(works ? [] : [code]);
    }
  });
});

describe("redeemInvite() with a caretaker code", () => {
  it("adds a caretaker for the kos, then a second kos through another code, but not the same kos twice", async () => {
    const org = await createTestOrg("join-care");
    const who = await verifiedUser("join-care");
    const first = await redeem(who, (await caretakerCode(org)).code);
    expect(first).toMatchObject({ role: "caretaker", home: "/caretaker" });
    expect(await db().select().from(notification).where(eq(notification.memberId, org.ownerMemberId))).toMatchObject([
      { kind: "caretaker.joined", params: { memberId: first.memberId } },
    ]);

    const secondKos = newId();
    await db().insert(kos).values({ id: secondKos, orgId: org.orgId, name: "Kos Dua", address: "Jl. Dua 2" });
    const second = await redeem(who, (await caretakerCode(org, secondKos)).code);
    expect(second.memberId).toBe(first.memberId);
    const kosIds = (await db().select({ kosId: caretakerAssignment.kosId }).from(caretakerAssignment).where(eq(caretakerAssignment.memberId, first.memberId))).map((r) => r.kosId);
    expect(kosIds.sort()).toEqual([org.kosId, secondKos].sort());

    expect(await refusal(redeem(who, (await caretakerCode(org)).code))).toMatchObject({ code: "already-member", params: { role: "caretaker" } });
  });

  it("brings a removed caretaker back on the same row", async () => {
    const org = await createTestOrg("join-removed");
    const who = await verifiedUser("join-removed");
    const memberId = await addMembership(org, who, "caretaker");
    await db().update(memberProfile).set({ removedAt: new Date() }).where(eq(memberProfile.memberId, memberId));

    const joined = await redeem(who, (await caretakerCode(org)).code);
    expect(joined.memberId).toBe(memberId);
    const [profile] = await db().select({ removedAt: memberProfile.removedAt }).from(memberProfile).where(eq(memberProfile.memberId, memberId));
    expect(profile!.removedAt).toBeNull();
    expect(await db().select().from(caretakerAssignment).where(eq(caretakerAssignment.memberId, memberId))).toHaveLength(1);
  });

  it("refuses a tenant, even a former one", async () => {
    const org = await createTestOrg("join-not-care");
    const who = await verifiedUser("join-not-care");
    await addMembership(org, who, "tenant");
    expect(await refusal(redeem(who, (await caretakerCode(org)).code))).toMatchObject({ code: "already-member", params: { role: "tenant" } });
  });
});

describe("redeemInvite() refusals before anything is written", () => {
  it("needs a valid phone, and leaves the code open", async () => {
    const org = await createTestOrg("join-phone");
    const code = await tenantCode(org);
    const who = await verifiedUser("join-phone");
    expect(await refusal(redeem(who, code.code, "12345"))).toEqual({ code: "invalid", params: { field: "phone" } });
    expect(await codeState(code.inviteId)).toEqual({ usedAt: null, usedBy: null });
  });

  it("says why a code can't be used", async () => {
    const org = await createTestOrg("join-codes");
    const who = await verifiedUser("join-codes");
    expect(await refusal(redeem(who, "ZZZ-222222"))).toMatchObject({ code: "code-not-found" });

    const used = await caretakerCode(org);
    await db().update(inviteCode).set({ usedAt: new Date() }).where(eq(inviteCode.id, used.inviteId));
    expect(await refusal(redeem(who, used.code))).toMatchObject({ code: "code-used" });

    const demo = await createTestOrg("join-demo");
    await db().update(organization).set({ isDemo: true }).where(eq(organization.id, demo.orgId));
    expect(await refusal(redeem(who, (await caretakerCode(demo)).code))).toEqual({ code: "code-demo", params: {} });
  });

  it("refuses a demo user", async () => {
    const org = await createTestOrg("join-demo-user");
    const who = await verifiedUser("join-demo-user");
    await db().update(user).set({ isDemo: true }).where(eq(user.id, who.userId));
    expect(await refusal(redeem(who, (await caretakerCode(org)).code))).toMatchObject({ code: "demo-user" });
  });

  it("counts toward the Join page's rate limit", async () => {
    const org = await createTestOrg("join-limit");
    const who = await verifiedUser("join-limit");
    const key = { ip: ip(), userId: who.userId };
    for (let i = 0; i < 10; i++) await lookupInvite(`ZZZ-${String(i).padStart(6, "3")}`, key);
    const code = await caretakerCode(org);
    expect(await refusal(redeemInvite(who.headers, { code: code.code, phone: PHONE, ip: key.ip }))).toMatchObject({ code: "code-rate-limited" });
  });
});

describe("redeemInvite() as one transaction", () => {
  it("gives the code to one of two people redeeming it at once", async () => {
    const org = await createTestOrg("join-race");
    const code = await tenantCode(org, { maxOccupants: 2 });
    const [a, b] = await Promise.all([verifiedUser("join-race-a"), verifiedUser("join-race-b")]);
    const results = await Promise.allSettled([redeem(a, code.code), redeem(b, code.code)]);
    const codes = results.map((r) => (r.status === "fulfilled" ? "joined" : r.reason instanceof Refused ? r.reason.code : String(r.reason)));
    expect(codes.sort()).toEqual(["code-used", "joined"]);
    expect(await db().select().from(member).where(eq(member.organizationId, org.orgId))).toHaveLength(4);
  });

  /**
   * A trigger that fails one step for this org only, so other test files on
   * the branch are untouched. Whatever fails, the code stays open and nothing
   * is left: no member or profile, no stay, no Update.
   */
  it.each([
    ["the member row", "member", "organization_id"],
    ["the occupancy", "occupancy", "org_id"],
    ["the owner's Update", "notification", "org_id"],
  ])("keeps nothing when %s fails", async (_step, table, orgColumn) => {
    const org = await createTestOrg(`join-fail-${table}`);
    const code = await tenantCode(org);
    const who = await verifiedUser(`join-fail-${table}`);
    const name = `test_fail_${newId(8).toLowerCase()}`;
    await db().execute(
      sql.raw(`create function ${name}() returns trigger language plpgsql as $$ begin
        if new.${orgColumn} = '${org.orgId}' then raise exception 'test failure'; end if; return new; end $$`),
    );
    await db().execute(sql.raw(`create trigger ${name} before insert on "${table}" for each row execute function ${name}()`));
    try {
      const error = await redeem(who, code.code).then(
        () => null,
        (e: unknown) => e,
      );
      expect(messages(error).some((m) => m.includes("test failure"))).toBe(true);
    } finally {
      await db().execute(sql.raw(`drop trigger if exists ${name} on "${table}"`));
      await db().execute(sql.raw(`drop function if exists ${name}()`));
    }

    expect(await membersOf(org.orgId, who.userId)).toEqual([]);
    expect(await codeState(code.inviteId)).toEqual({ usedAt: null, usedBy: null });
    expect(await db().select().from(tenancy).where(eq(tenancy.roomId, code.roomId))).toEqual([]);
    expect(await db().select().from(notification).where(eq(notification.orgId, org.orgId))).toEqual([]);
    expect((await lookupMember(who.headers)).status).toBe("no-membership");
  });
});
