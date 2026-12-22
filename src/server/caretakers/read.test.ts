import { afterAll, describe, expect, it } from "vitest";
import { actorsOf } from "../../../tests/helpers/actors";
import { createTestOrg, deleteTestOrgs, insertMember } from "../../../tests/helpers/orgs";
import { NotAllowed } from "../errors";
import { removeCaretaker } from "./caretakers";
import { caretakerDetail, caretakersOf } from "./read";

afterAll(deleteTestOrgs);

describe("caretaker readers on Neon", () => {
  it("lists caretakers with their kos, unassigned ones too, and leaves removed ones out", async () => {
    const org = await createTestOrg("care-list");
    const { owner, caretaker, tenant } = await actorsOf(org);
    const spare = await insertMember(org.orgId, "caretaker", "spare");
    const gone = await insertMember(org.orgId, "caretaker", "gone");
    await removeCaretaker(owner, gone.memberId);

    const { caretakers, kos } = await caretakersOf(owner);
    expect(caretakers.map((c) => c.memberId).sort()).toEqual([org.caretakerMemberId, spare.memberId].sort());
    expect(caretakers.find((c) => c.memberId === org.caretakerMemberId)).toMatchObject({
      phone: "+6281234567890",
      kos: [{ id: org.kosId, name: expect.stringMatching(/^Kos /) }],
    });
    expect(caretakers.find((c) => c.memberId === spare.memberId)!.kos).toEqual([]);
    expect(kos).toEqual([{ id: org.kosId, name: expect.any(String), canPost: true, canBroadcast: true, canRecordCash: true }]);

    await expect(caretakersOf(caretaker)).rejects.toBeInstanceOf(NotAllowed);
    await expect(caretakersOf(tenant)).rejects.toBeInstanceOf(NotAllowed);
  });

  it("gives one caretaker's detail with every kos for the switches", async () => {
    const org = await createTestOrg("care-detail");
    const { owner } = await actorsOf(org);
    const detail = await caretakerDetail(owner, org.caretakerMemberId);
    expect(detail).toMatchObject({ memberId: org.caretakerMemberId, kos: [{ id: org.kosId }], allKos: [{ id: org.kosId }] });
    await expect(caretakerDetail(owner, org.tenantMemberId)).rejects.toThrow("Not found");
    await removeCaretaker(owner, org.caretakerMemberId);
    await expect(caretakerDetail(owner, org.caretakerMemberId)).rejects.toThrow("Not found");
  });
});
