import { eq } from "drizzle-orm";
import { afterAll, describe, expect, it } from "vitest";
import { actorsOf } from "../../../tests/helpers/actors";
import { createTestOrg, deleteTestOrgs } from "../../../tests/helpers/orgs";
import { getAdminDb } from "../db/admin-client";
import { memberProfile } from "../db/schema/huni";
import { savePhone } from "./phone";

afterAll(deleteTestOrgs);

const phoneOf = async (memberId: string) => {
  const [row] = await getAdminDb().select({ phone: memberProfile.phone }).from(memberProfile).where(eq(memberProfile.memberId, memberId));
  return row!.phone;
};

describe("savePhone on Neon", () => {
  it("saves the person's own phone, refuses an empty or bad one, and leaves everyone else's alone", async () => {
    const org = await createTestOrg("phone");
    const { tenant } = await actorsOf(org);
    const before = await phoneOf(org.caretakerMemberId);
    await savePhone(tenant, "0812-2556-3019");
    for (const bad of ["", "123"]) await expect(savePhone(tenant, bad)).rejects.toMatchObject({ code: "invalid", params: { field: "phone" } });
    expect(await phoneOf(org.tenantMemberId)).toBe("+6281225563019");
    expect(await phoneOf(org.caretakerMemberId)).toBe(before);
  });
});
