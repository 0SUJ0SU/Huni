import { eq } from "drizzle-orm";
import { afterAll, describe, expect, it } from "vitest";
import { addDays, todayIn } from "@/lib/dates";
import { isInviteCode } from "@/lib/invite-code";
import { getAdminDb } from "@/server/db/admin-client";
import { inviteCode, kos, room } from "@/server/db/schema/huni";
import { withOrg } from "@/server/db/with-org";
import { NotAllowed, Refused } from "@/server/errors";
import { actorsOf } from "../../../tests/helpers/actors";
import { createTestOrg, deleteTestOrgs, insertMember, insertRoom, insertStay, testInviteCode } from "../../../tests/helpers/orgs";
import { createCaretakerInvite, createTenantInvite, insertWithFreshCode, regenerateInvite, revokeInvite } from "./invites";

afterAll(deleteTestOrgs);

const db = () => getAdminDb();
const today = () => todayIn("Asia/Jakarta");

async function refusal(promise: Promise<unknown>): Promise<{ code: string; params: Record<string, unknown> }> {
  const error = await promise.then(
    () => null,
    (e: unknown) => e,
  );
  if (!(error instanceof Refused)) throw new Error(`Expected a refusal, got ${String(error)}`);
  return { code: error.code, params: error.params };
}

async function codeRow(inviteId: string) {
  const [row] = await db().select().from(inviteCode).where(eq(inviteCode.id, inviteId));
  return row!;
}

describe("createTenantInvite()", () => {
  it("makes a code for a room and move-in date, prefixed from the kos name, open for seven days", async () => {
    const org = await createTestOrg("inv-tenant");
    await db().update(kos).set({ name: "Kos Melati 12" }).where(eq(kos.id, org.kosId));
    const { owner } = await actorsOf(org);
    const { roomId } = await insertRoom(db(), { orgId: org.orgId, kosId: org.kosId });

    const created = await createTenantInvite(owner, roomId, { moveInOn: addDays(today(), 3) });
    expect(isInviteCode(created.code)).toBe(true);
    expect(created.code.slice(0, 3)).toBe("MLT");
    const row = await codeRow(created.inviteId);
    expect(row).toMatchObject({ kind: "tenant", kosId: org.kosId, roomId, moveInOn: addDays(today(), 3), createdBy: org.ownerMemberId });
    expect(row.expiresAt.getTime() - row.createdAt.getTime()).toBeCloseTo(7 * 24 * 60 * 60 * 1000, -4);
  });

  it("accepts a move-in date in the past", async () => {
    const org = await createTestOrg("inv-past");
    const { owner } = await actorsOf(org);
    const { roomId } = await insertRoom(db(), { orgId: org.orgId, kosId: org.kosId });
    const created = await createTenantInvite(owner, roomId, { moveInOn: addDays(today(), -10) });
    expect((await codeRow(created.inviteId)).moveInOn).toBe(addDays(today(), -10));
  });

  it("saves the first day of a stay already booked in the room when the date asked for is earlier", async () => {
    const org = await createTestOrg("inv-booked");
    const { owner } = await actorsOf(org);
    const { roomId } = await insertRoom(db(), { orgId: org.orgId, kosId: org.kosId, maxOccupants: 2 });
    const first = await insertMember(org.orgId, "tenant", "inv");
    await insertStay(db(), { orgId: org.orgId, roomId, memberIds: [first.memberId], startsOn: addDays(today(), 20) });

    const early = await createTenantInvite(owner, roomId, { moveInOn: addDays(today(), 5) });
    expect((await codeRow(early.inviteId)).moveInOn).toBe(addDays(today(), 20));
  });

  it("allows one open code per free space, then refuses code-open, or room-full when people fill it", async () => {
    const org = await createTestOrg("inv-space");
    const { owner } = await actorsOf(org);
    const { roomId } = await insertRoom(db(), { orgId: org.orgId, kosId: org.kosId, name: "3A", maxOccupants: 2 });

    await createTenantInvite(owner, roomId, { moveInOn: today() });
    await createTenantInvite(owner, roomId, { moveInOn: today() });
    expect(await refusal(createTenantInvite(owner, roomId, { moveInOn: today() }))).toEqual({ code: "code-open", params: { roomId } });

    const full = await insertRoom(db(), { orgId: org.orgId, kosId: org.kosId, name: "3B", maxOccupants: 1 });
    const tenant = await insertMember(org.orgId, "tenant", "inv");
    await insertStay(db(), { orgId: org.orgId, roomId: full.roomId, memberIds: [tenant.memberId], startsOn: addDays(today(), -30) });
    expect(await refusal(createTenantInvite(owner, full.roomId, { moveInOn: today() }))).toEqual({
      code: "room-full",
      params: { roomId: full.roomId, room: "3B" },
    });
  });

  it("counts only people still there on the move-in date", async () => {
    const org = await createTestOrg("inv-leaving");
    const { owner } = await actorsOf(org);
    const { roomId } = await insertRoom(db(), { orgId: org.orgId, kosId: org.kosId, maxOccupants: 1 });
    const tenant = await insertMember(org.orgId, "tenant", "inv");
    await insertStay(db(), { orgId: org.orgId, roomId, memberIds: [tenant.memberId], startsOn: addDays(today(), -30), endsOn: addDays(today(), 9) });
    expect(await refusal(createTenantInvite(owner, roomId, { moveInOn: addDays(today(), 5) }))).toMatchObject({ code: "room-full" });
    await expect(createTenantInvite(owner, roomId, { moveInOn: addDays(today(), 10) })).resolves.toMatchObject({ code: expect.any(String) });
  });

  it("refuses an archived room, and anyone but the owner", async () => {
    const org = await createTestOrg("inv-refuse");
    const { owner, caretaker, tenant } = await actorsOf(org);
    const { roomId } = await insertRoom(db(), { orgId: org.orgId, kosId: org.kosId });
    await expect(createTenantInvite(caretaker, roomId, { moveInOn: today() })).rejects.toBeInstanceOf(NotAllowed);
    await expect(createTenantInvite(tenant, roomId, { moveInOn: today() })).rejects.toBeInstanceOf(NotAllowed);
    await db().update(room).set({ archivedAt: new Date() }).where(eq(room.id, roomId));
    expect(await refusal(createTenantInvite(owner, roomId, { moveInOn: today() }))).toMatchObject({ code: "room-archived" });
  });
});

describe("createCaretakerInvite()", () => {
  it("makes as many open codes for a kos as the owner asks for", async () => {
    const org = await createTestOrg("inv-care");
    const { owner, caretaker } = await actorsOf(org);
    const a = await createCaretakerInvite(owner, org.kosId);
    const b = await createCaretakerInvite(owner, org.kosId);
    expect(a.code).not.toBe(b.code);
    expect(await codeRow(a.inviteId)).toMatchObject({ kind: "caretaker", kosId: org.kosId, roomId: null, moveInOn: null });
    await expect(createCaretakerInvite(caretaker, org.kosId)).rejects.toBeInstanceOf(NotAllowed);
  });
});

describe("insertWithFreshCode()", () => {
  it("draws again when a code is already taken, in any org", async () => {
    const org = await createTestOrg("inv-clash");
    const other = await createTestOrg("inv-clash-b");
    const { owner } = await actorsOf(other);
    const taken = await createCaretakerInvite(owner, other.kosId);

    const fresh = testInviteCode();
    const draws = [taken.code, fresh];
    const created = await withOrg({ orgId: org.orgId, userId: org.ownerUserId }, (tx) =>
      insertWithFreshCode(tx, { orgId: org.orgId, kind: "caretaker", kosId: org.kosId, createdBy: org.ownerMemberId }, "x", () => draws.shift()!),
    );
    expect(created.code).toBe(fresh);
    expect(draws).toEqual([]);
  });
});

describe("regenerateInvite() and revokeInvite()", () => {
  it("regenerates: cancels the old code and makes a new one for the same room and date", async () => {
    const org = await createTestOrg("inv-regen");
    const { owner } = await actorsOf(org);
    const { roomId } = await insertRoom(db(), { orgId: org.orgId, kosId: org.kosId, maxOccupants: 1 });
    const old = await createTenantInvite(owner, roomId, { moveInOn: addDays(today(), 2) });

    const fresh = await regenerateInvite(owner, old.inviteId);
    expect(fresh.code).not.toBe(old.code);
    expect((await codeRow(old.inviteId)).revokedAt).not.toBeNull();
    expect(await codeRow(fresh.inviteId)).toMatchObject({ roomId, moveInOn: addDays(today(), 2), revokedAt: null });
  });

  it("takes a new move-in date for a tenant code", async () => {
    const org = await createTestOrg("inv-regen-date");
    const { owner } = await actorsOf(org);
    const { roomId } = await insertRoom(db(), { orgId: org.orgId, kosId: org.kosId, maxOccupants: 1 });
    const old = await createTenantInvite(owner, roomId, { moveInOn: addDays(today(), 2) });
    const fresh = await regenerateInvite(owner, old.inviteId, { moveInOn: addDays(today(), 9) });
    expect(await codeRow(fresh.inviteId)).toMatchObject({ roomId, moveInOn: addDays(today(), 9) });
    expect((await refusal(regenerateInvite(owner, fresh.inviteId, { moveInOn: "next week" }))).code).toBe("invalid");
  });

  it("moves the date to a stay booked in the room since the code was made", async () => {
    const org = await createTestOrg("inv-regen-booked");
    const { owner } = await actorsOf(org);
    const { roomId } = await insertRoom(db(), { orgId: org.orgId, kosId: org.kosId, maxOccupants: 2 });
    const old = await createTenantInvite(owner, roomId, { moveInOn: addDays(today(), 2) });
    const first = await insertMember(org.orgId, "tenant", "inv");
    await insertStay(db(), { orgId: org.orgId, roomId, memberIds: [first.memberId], startsOn: addDays(today(), 12) });

    const fresh = await regenerateInvite(owner, old.inviteId);
    expect((await codeRow(fresh.inviteId)).moveInOn).toBe(addDays(today(), 12));
  });

  it("regenerates an expired code too", async () => {
    const org = await createTestOrg("inv-regen-exp");
    const { owner } = await actorsOf(org);
    const old = await createCaretakerInvite(owner, org.kosId);
    await db().update(inviteCode).set({ expiresAt: new Date(Date.now() - 60_000) }).where(eq(inviteCode.id, old.inviteId));
    await expect(regenerateInvite(owner, old.inviteId)).resolves.toMatchObject({ code: expect.any(String) });
  });

  it("revokes once, and leaves a revoked code alone", async () => {
    const org = await createTestOrg("inv-revoke");
    const { owner, caretaker } = await actorsOf(org);
    const created = await createCaretakerInvite(owner, org.kosId);
    await expect(revokeInvite(caretaker, created.inviteId)).rejects.toBeInstanceOf(NotAllowed);
    await revokeInvite(owner, created.inviteId);
    const first = (await codeRow(created.inviteId)).revokedAt;
    await revokeInvite(owner, created.inviteId);
    expect((await codeRow(created.inviteId)).revokedAt).toEqual(first);
  });

  it("refuses both for a used code", async () => {
    const org = await createTestOrg("inv-used");
    const { owner } = await actorsOf(org);
    const created = await createCaretakerInvite(owner, org.kosId);
    await db().update(inviteCode).set({ usedAt: new Date() }).where(eq(inviteCode.id, created.inviteId));
    expect(await refusal(revokeInvite(owner, created.inviteId))).toMatchObject({ code: "code-used" });
    expect(await refusal(regenerateInvite(owner, created.inviteId))).toMatchObject({ code: "code-used" });
  });

  it("doesn't find another org's code", async () => {
    const org = await createTestOrg("inv-other");
    const other = await createTestOrg("inv-other-b");
    const created = await createCaretakerInvite((await actorsOf(other)).owner, other.kosId);
    await expect(revokeInvite((await actorsOf(org)).owner, created.inviteId)).rejects.toMatchObject({ name: "NotFound" });
  });
});
