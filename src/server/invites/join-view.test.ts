import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { addDays, todayIn } from "@/lib/dates";
import { getAdminDb } from "@/server/db/admin-client";
import { organization, user } from "@/server/db/schema/auth";
import { inviteCode, kos, memberProfile, notification, occupancy } from "@/server/db/schema/huni";
import { actorsOf } from "../../../tests/helpers/actors";
import { deleteAuthTestUsers, type TestUser, useAuthTestMail, verifiedUser } from "../../../tests/helpers/auth";
import { createTestOrg, deleteTestOrgs, insertMember, insertRoom, insertStay, type TestOrg } from "../../../tests/helpers/orgs";
import { createCaretakerInvite, createTenantInvite } from "./invites";
import { joinView, knownPhone } from "./join-view";
import { redeemInvite } from "./redeem";

beforeAll(useAuthTestMail);
afterAll(async () => {
  await deleteTestOrgs();
  await deleteAuthTestUsers();
});

const db = () => getAdminDb();
const today = () => todayIn("Asia/Jakarta");
/** A fresh IP per call, so the Join rate limit never carries between tests. */
const ip = () => `10.${[0, 0, 0].map(() => Math.floor(Math.random() * 256)).join(".")}`;
const person = (who: { userId: string }) => ({ userId: who.userId, isDemo: false });
const see = (code: string, who: { userId: string } | null) => joinView(code, who && person(who), ip());

async function namedOrg(label: string): Promise<TestOrg> {
  const org = await createTestOrg(label);
  await db().update(kos).set({ name: "Kos Melati 12" }).where(eq(kos.id, org.kosId));
  await db().update(user).set({ name: "Ibu Sari" }).where(eq(user.id, org.ownerUserId));
  return org;
}

async function tenantCode(org: TestOrg, moveInOn = today()) {
  const { roomId } = await insertRoom(db(), { orgId: org.orgId, kosId: org.kosId, name: "9C" });
  return { ...(await createTenantInvite((await actorsOf(org)).owner, roomId, { moveInOn })), roomId };
}

const redeem = (who: TestUser, code: string) => redeemInvite(who.headers, { code, phone: "0812 3456 7890", ip: ip() });

describe("joinView()", () => {
  it("shows the card to anyone, and trying the join for a signed-in person leaves nothing behind", async () => {
    const org = await namedOrg("view-card");
    const { code, inviteId, roomId } = await tenantCode(org, addDays(today(), 3));
    const who = await verifiedUser("view-card");
    const card = { kind: "tenant", kosName: "Kos Melati 12", roomName: "9C", price: 1_350_000, moveInOn: addDays(today(), 3), ownerName: "Ibu Sari" };

    expect(await see(code.toLowerCase().replace("-", " "), null)).toMatchObject({ status: "card", code, card });
    expect(await see(code, who)).toMatchObject({ status: "card", card });
    expect(await joinView(code, { userId: who.userId, isDemo: true }, ip())).toMatchObject({ status: "card", card });

    const [row] = await db().select({ usedAt: inviteCode.usedAt }).from(inviteCode).where(eq(inviteCode.id, inviteId));
    expect(row!.usedAt).toBeNull();
    expect(await db().select().from(occupancy).where(eq(occupancy.roomId, roomId))).toEqual([]);
    expect(await db().select().from(notification).where(eq(notification.memberId, org.ownerMemberId))).toEqual([]);
    expect(await db().select().from(memberProfile).where(eq(memberProfile.orgId, org.orgId))).toHaveLength(3);
    // And the join itself still works after it.
    expect(await redeem(who, code)).toMatchObject({ role: "tenant" });
  });

  it("says the room is full before anything is filled in", async () => {
    const org = await namedOrg("view-full");
    const { code, roomId } = await tenantCode(org);
    const other = await insertMember(org.orgId, "tenant", "view-full");
    await insertStay(db(), { orgId: org.orgId, roomId, memberIds: [other.memberId], startsOn: addDays(today(), -10) });
    const who = await verifiedUser("view-full");
    expect(await see(code, who)).toMatchObject({
      status: "refused",
      refusal: { code: "room-full", params: { room: "9C", owner: "Ibu Sari" } },
      homeOrgId: null,
    });
  });

  it("tells someone already in the kos that they are, on an open code and on the one they used", async () => {
    const org = await namedOrg("view-member");
    const { code } = await tenantCode(org);
    const owner = { userId: org.ownerUserId };
    expect(await see(code, owner)).toMatchObject({
      refusal: { code: "already-member", params: { kos: "Kos Melati 12", role: "owner" } },
      homeOrgId: org.orgId,
    });

    const who = await verifiedUser("view-member");
    await redeem(who, code);
    expect(await see(code, who)).toMatchObject({ refusal: { code: "already-member", params: { kos: "Kos Melati 12", role: "tenant" } }, homeOrgId: org.orgId });
    // Everyone else hears it's used.
    const stranger = await verifiedUser("view-stranger");
    for (const other of [null, stranger]) {
      expect(await see(code, other)).toMatchObject({ refusal: { code: "code-used", params: { owner: "Ibu Sari" } }, homeOrgId: null });
    }
  });

  it("gives a removed caretaker no Home to go to", async () => {
    const org = await namedOrg("view-removed");
    const { code } = await tenantCode(org);
    await db().update(memberProfile).set({ removedAt: new Date() }).where(eq(memberProfile.memberId, org.caretakerMemberId));
    expect(await see(code, { userId: org.caretakerUserId })).toMatchObject({ refusal: { code: "already-member" }, homeOrgId: null });
  });

  it("says why any other code doesn't work", async () => {
    const org = await namedOrg("view-codes");
    const { owner } = await actorsOf(org);
    const [expired, revoked] = [await createCaretakerInvite(owner, org.kosId), await createCaretakerInvite(owner, org.kosId)];
    await db().update(inviteCode).set({ expiresAt: new Date(Date.now() - 1000) }).where(eq(inviteCode.id, expired.inviteId));
    await db().update(inviteCode).set({ revokedAt: new Date() }).where(eq(inviteCode.id, revoked.inviteId));
    expect(await see(expired.code, null)).toMatchObject({ refusal: { code: "code-expired", params: { owner: "Ibu Sari" } } });
    expect(await see(revoked.code, null)).toMatchObject({ refusal: { code: "code-revoked", params: { owner: "Ibu Sari" } } });
    expect(await see("ZZZ-222222", null)).toMatchObject({ refusal: { code: "code-not-found", params: {} } });

    const open = await createCaretakerInvite(owner, org.kosId);
    await db().update(organization).set({ isDemo: true }).where(eq(organization.id, org.orgId));
    expect(await see(open.code, null)).toMatchObject({ refusal: { code: "code-demo", params: {} } });
  });

  it("stops after 10 wrong codes", async () => {
    const from = ip();
    for (let i = 0; i < 10; i++) await joinView("ZZZ-333333", null, from);
    expect(await joinView("ZZZ-333333", null, from)).toMatchObject({ refusal: { code: "code-rate-limited" } });
  });
});

describe("knownPhone()", () => {
  it("is the phone from another place, or null", async () => {
    const org = await createTestOrg("view-phone");
    expect(await knownPhone(org.tenantUserId)).toBe("+6281234567890");
    expect(await knownPhone(org.ownerUserId)).toBeNull();
  });
});
