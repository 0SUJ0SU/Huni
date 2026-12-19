import { eq } from "drizzle-orm";
import { afterAll, describe, expect, it } from "vitest";
import { actorForMember } from "@/server/auth/session";
import { getAdminDb } from "@/server/db/admin-client";
import { caretakerAssignment, kos, memberProfile } from "@/server/db/schema/huni";
import { newId } from "@/server/db/id";
import { NotAllowed, NotFound } from "@/server/errors";
import { can } from "@/server/permissions/can";
import { actorOf, actorsOf } from "../../../tests/helpers/actors";
import { createTestOrg, deleteTestOrgs, type TestOrg } from "../../../tests/helpers/orgs";
import { refusal } from "../../../tests/helpers/stays";
import { assignCaretaker, removeCaretaker, setCaretakerToggles, unassignCaretaker } from "./caretakers";

afterAll(deleteTestOrgs);

const db = () => getAdminDb();

async function secondKos(org: TestOrg): Promise<string> {
  const id = newId();
  await db().insert(kos).values({ id, orgId: org.orgId, name: "Kos Mawar", address: "Jl. Test 2" });
  return id;
}

const caretakerOf = (org: TestOrg) => actorOf(org.orgId, { userId: org.caretakerUserId, memberId: org.caretakerMemberId }, "caretaker");

describe("caretaker management", () => {
  it("assigns a second kos and unassigns it again", async () => {
    const org = await createTestOrg("ct-assign");
    const other = await secondKos(org);
    const { owner } = await actorsOf(org);
    await assignCaretaker(owner, org.caretakerMemberId, other);
    await assignCaretaker(owner, org.caretakerMemberId, other);
    expect([...(await caretakerOf(org)).caretakerKosIds].sort()).toEqual([org.kosId, other].sort());

    await unassignCaretaker(owner, org.caretakerMemberId, other);
    await unassignCaretaker(owner, org.caretakerMemberId, org.kosId);
    expect((await caretakerOf(org)).caretakerKosIds).toEqual([]);
  });

  it("removes a caretaker: assignments go, access ends, and assigning again is refused", async () => {
    const org = await createTestOrg("ct-remove");
    const { owner } = await actorsOf(org);
    await removeCaretaker(owner, org.caretakerMemberId);
    await removeCaretaker(owner, org.caretakerMemberId);
    expect(await db().select().from(caretakerAssignment).where(eq(caretakerAssignment.memberId, org.caretakerMemberId))).toEqual([]);
    const [profile] = await db().select().from(memberProfile).where(eq(memberProfile.memberId, org.caretakerMemberId));
    expect(profile!.removedAt).not.toBeNull();
    expect(
      await actorForMember({ orgId: org.orgId, userId: org.caretakerUserId, memberId: org.caretakerMemberId, role: "caretaker" }),
    ).toBeNull();
    expect((await refusal(assignCaretaker(owner, org.caretakerMemberId, org.kosId))).code).toBe("caretaker-removed");
  });

  it("sets the kos toggles that caretakers' actions follow", async () => {
    const org = await createTestOrg("ct-toggles");
    const { owner } = await actorsOf(org);
    await setCaretakerToggles(owner, org.kosId, { canPost: false, canRecordCash: false });
    const [row] = await db().select().from(kos).where(eq(kos.id, org.kosId));
    expect(row).toMatchObject({ caretakerCanPost: false, caretakerCanBroadcast: true, caretakerCanRecordCash: false });
    const caretaker = await caretakerOf(org);
    expect(can(caretaker, "board.post", org.kosId)).toBe(false);
    expect(can(caretaker, "broadcast.send", org.kosId)).toBe(true);
    expect((await refusal(setCaretakerToggles(owner, org.kosId, { canPost: "yes" as never }))).code).toBe("invalid");
  });

  it("is the owner's, and only for caretakers", async () => {
    const org = await createTestOrg("ct-who");
    const { caretaker, tenant, owner } = await actorsOf(org);
    await expect(assignCaretaker(caretaker, org.caretakerMemberId, org.kosId)).rejects.toBeInstanceOf(NotAllowed);
    await expect(removeCaretaker(tenant, org.caretakerMemberId)).rejects.toBeInstanceOf(NotAllowed);
    await expect(setCaretakerToggles(caretaker, org.kosId, { canPost: false })).rejects.toBeInstanceOf(NotAllowed);
    await expect(assignCaretaker(owner, org.tenantMemberId, org.kosId)).rejects.toBeInstanceOf(NotFound);
    await expect(removeCaretaker(owner, org.ownerMemberId)).rejects.toBeInstanceOf(NotFound);
  });
});
