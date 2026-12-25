import { eq } from "drizzle-orm";
import { afterAll, describe, expect, it } from "vitest";
import { actorsOf } from "../../../tests/helpers/actors";
import { createTestOrg, deleteTestOrgs } from "../../../tests/helpers/orgs";
import { getAdminDb } from "../db/admin-client";
import { memberProfile } from "../db/schema/huni";
import { saveEmergencyContact } from "./emergency";

afterAll(deleteTestOrgs);

const contactOf = async (memberId: string) => {
  const [row] = await getAdminDb()
    .select({ name: memberProfile.emergencyName, relation: memberProfile.emergencyRelation, phone: memberProfile.emergencyPhone })
    .from(memberProfile)
    .where(eq(memberProfile.memberId, memberId));
  return row;
};

describe("saveEmergencyContact on Neon", () => {
  it("saves the person's own contact, trimmed, and leaves everyone else's alone", async () => {
    const org = await createTestOrg("emergency");
    const { tenant } = await actorsOf(org);
    await saveEmergencyContact(tenant, { name: "  Ibu Wati ", relation: " Mother ", phone: "0812-2556-3019" });
    expect(await contactOf(org.tenantMemberId)).toEqual({ name: "Ibu Wati", relation: "Mother", phone: "+6281225563019" });
    expect(await contactOf(org.caretakerMemberId)).toEqual({ name: null, relation: null, phone: null });
    await saveEmergencyContact(tenant, { name: "Pak Dedi", relation: "", phone: "0812 2556 3019" });
    expect(await contactOf(org.tenantMemberId)).toMatchObject({ name: "Pak Dedi", relation: null });
  });

  it("refuses a missing name, a long relation and a phone that can't be called", async () => {
    const org = await createTestOrg("emergency-bad");
    const { tenant } = await actorsOf(org);
    const good = { name: "Ibu Wati", relation: "Mother", phone: "081225563019" };
    await expect(saveEmergencyContact(tenant, { ...good, name: " " })).rejects.toMatchObject({ code: "invalid", params: { field: "emergencyName" } });
    await expect(saveEmergencyContact(tenant, { ...good, relation: "x".repeat(31) })).rejects.toMatchObject({ params: { field: "emergencyRelation" } });
    await expect(saveEmergencyContact(tenant, { ...good, phone: "" })).rejects.toMatchObject({ params: { field: "emergencyPhone" } });
    expect(await contactOf(org.tenantMemberId)).toEqual({ name: null, relation: null, phone: null });
  });
});
