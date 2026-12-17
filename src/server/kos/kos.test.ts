import { eq } from "drizzle-orm";
import { afterAll, describe, expect, it } from "vitest";
import { addDays, todayIn } from "@/lib/dates";
import { getAdminDb } from "@/server/db/admin-client";
import { caretakerAssignment, inviteCode, kos, occupancy, tenancy } from "@/server/db/schema/huni";
import { NotAllowed, Refused } from "@/server/errors";
import { actorOf, actorsOf } from "../../../tests/helpers/actors";
import { createTestOrg, deleteTestOrgs, insertMember, insertStay, type TestOrg, testInviteCode } from "../../../tests/helpers/orgs";
import { archiveKos, createKos, restoreKos, updateKos } from "./kos";

afterAll(deleteTestOrgs);

const db = () => getAdminDb();
const today = () => todayIn("Asia/Jakarta");
const details = { name: "Kos Anggrek", address: "Jl. Anggrek 3, Bandung", timeZone: "Asia/Jakarta" as const, noticePeriodDays: 14 };

async function refusal(promise: Promise<unknown>): Promise<{ code: string; params: Record<string, unknown> }> {
  const error = await promise.then(
    () => null,
    (e: unknown) => e,
  );
  if (!(error instanceof Refused)) throw new Error(`Expected a refusal, got ${String(error)}`);
  return { code: error.code, params: error.params };
}

/** Ends the fixture tenant's stay on `endsOn`. */
async function endStay(org: TestOrg, endsOn: string) {
  await db().update(occupancy).set({ endsOn }).where(eq(occupancy.id, org.occupancyId));
  await db().update(tenancy).set({ endsOn }).where(eq(tenancy.id, org.tenancyId));
}

describe("createKos() and updateKos()", () => {
  it("adds a kos with its notice period, and edits it", async () => {
    const org = await createTestOrg("kos-add");
    const { owner } = await actorsOf(org);
    const { kosId } = await createKos(owner, details);
    const [row] = await db().select().from(kos).where(eq(kos.id, kosId));
    expect(row).toMatchObject({ orgId: org.orgId, name: "Kos Anggrek", noticePeriodDays: 14, timezone: "Asia/Jakarta" });

    const fresh = await actorOf(org.orgId, { userId: org.ownerUserId, memberId: org.ownerMemberId }, "owner");
    await updateKos(fresh, kosId, { ...details, name: " Kos Anggrek 2 ", timeZone: "Asia/Makassar", noticePeriodDays: 0 });
    const [edited] = await db().select().from(kos).where(eq(kos.id, kosId));
    expect(edited).toMatchObject({ name: "Kos Anggrek 2", timezone: "Asia/Makassar", noticePeriodDays: 0 });
  });

  it.each([
    [{ noticePeriodDays: 91 }, "noticePeriodDays"],
    [{ noticePeriodDays: 1.5 }, "noticePeriodDays"],
    [{ name: "" }, "name"],
    [{ address: "x".repeat(201) }, "address"],
    [{ timeZone: "Asia/Singapore" }, "timeZone"],
  ])("refuses %j", async (change, field) => {
    const org = await createTestOrg("kos-invalid");
    const { owner } = await actorsOf(org);
    expect(await refusal(createKos(owner, { ...details, ...change } as typeof details))).toEqual({ code: "invalid", params: { field } });
  });

  it("is the owner's alone", async () => {
    const org = await createTestOrg("kos-perm");
    const { caretaker, tenant } = await actorsOf(org);
    await expect(createKos(caretaker, details)).rejects.toBeInstanceOf(NotAllowed);
    await expect(updateKos(tenant, org.kosId, details)).rejects.toBeInstanceOf(NotAllowed);
  });
});

describe("archiveKos() and restoreKos()", () => {
  it("is refused while anyone lives there or is moving in, with the count", async () => {
    const org = await createTestOrg("kos-archive-full");
    const { owner } = await actorsOf(org);
    const upcoming = await insertMember(org.orgId, "tenant", "upcoming");
    // The fixture tenant lives in 7B until 5 days from now, and the next one moves in the day after.
    await endStay(org, addDays(today(), 5));
    await insertStay(db(), { orgId: org.orgId, roomId: org.roomId, memberIds: [upcoming.memberId], startsOn: addDays(today(), 6) });
    expect(await refusal(archiveKos(owner, org.kosId))).toEqual({ code: "kos-has-tenants", params: { count: 2 } });
  });

  it("revokes open codes and ends caretaker assignments, which stay ended after a restore", async () => {
    const org = await createTestOrg("kos-archive");
    const { owner } = await actorsOf(org);
    await endStay(org, addDays(today(), -1));
    const [code] = await db()
      .insert(inviteCode)
      .values({ orgId: org.orgId, kind: "caretaker", code: testInviteCode(), kosId: org.kosId, createdBy: org.ownerMemberId })
      .returning({ id: inviteCode.id });

    expect(await archiveKos(owner, org.kosId)).toEqual({ revokedCodes: 1, endedAssignments: 1 });
    const [row] = await db().select({ archivedAt: kos.archivedAt }).from(kos).where(eq(kos.id, org.kosId));
    expect(row!.archivedAt).not.toBeNull();
    const [revoked] = await db().select({ revokedAt: inviteCode.revokedAt }).from(inviteCode).where(eq(inviteCode.id, code!.id));
    expect(revoked!.revokedAt).not.toBeNull();

    // The archived kos is read-only now: editing it is refused, restoring isn't.
    const archived = await actorOf(org.orgId, { userId: org.ownerUserId, memberId: org.ownerMemberId }, "owner");
    await expect(updateKos(archived, org.kosId, details)).rejects.toBeInstanceOf(NotAllowed);
    await restoreKos(archived, org.kosId);
    const [restored] = await db().select({ archivedAt: kos.archivedAt }).from(kos).where(eq(kos.id, org.kosId));
    expect(restored!.archivedAt).toBeNull();
    expect(await db().select().from(caretakerAssignment).where(eq(caretakerAssignment.kosId, org.kosId))).toEqual([]);
  });
});
