import { eq } from "drizzle-orm";
import { addDays, todayIn } from "@/lib/dates";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { getAdminDb } from "@/server/db/admin-client";
import { member } from "@/server/db/schema/auth";
import { kos, occupancy } from "@/server/db/schema/huni";
import { deleteAuthTestUsers, useAuthTestMail, verifiedUser } from "../../../tests/helpers/auth";
import { createTestOrg, deleteTestOrgs } from "../../../tests/helpers/orgs";
import { switchOrg } from "../auth/session";
import { createFirstKos } from "./first-kos";
import { listPlaces } from "./places";

beforeAll(useAuthTestMail);
afterAll(async () => {
  await deleteTestOrgs();
  await deleteAuthTestUsers();
});

describe("listPlaces", () => {
  it("is null when signed out", async () => {
    expect(await listPlaces(new Headers())).toBeNull();
  });

  it("lists each membership with its role and kos, last used first, then newest membership first", async () => {
    const person = await verifiedUser("places");
    const db = getAdminDb();
    // The person takes over the fixture tenant of one org and the fixture caretaker of another.
    const tenantOrg = await createTestOrg("places-tenant");
    await db.update(member).set({ userId: person.userId, createdAt: new Date(Date.now() - 60_000) }).where(eq(member.id, tenantOrg.tenantMemberId));
    const careOrg = await createTestOrg("places-care");
    await db.update(member).set({ userId: person.userId, createdAt: new Date(Date.now() - 30_000) }).where(eq(member.id, careOrg.caretakerMemberId));
    // And owns two kos of their own, and the archived one doesn't count.
    const { orgId: ownOrg } = await createFirstKos(person.headers, { name: "Kos Anggrek", address: "", timeZone: "Asia/Jakarta" });
    await db.insert(kos).values({ orgId: ownOrg, name: "Kos Mawar", address: "" });
    await db.insert(kos).values({ orgId: ownOrg, name: "Kos Lama", address: "", archivedAt: new Date() });

    const [tenantKos] = await db.select({ name: kos.name }).from(kos).where(eq(kos.id, tenantOrg.kosId));
    const [careKos] = await db.select({ name: kos.name }).from(kos).where(eq(kos.id, careOrg.kosId));
    const owner = { orgId: ownOrg, role: "owner", kosNames: ["Kos Anggrek", "Kos Mawar"], roomName: null };
    const caretaker = { orgId: careOrg.orgId, role: "caretaker", kosNames: [careKos!.name], roomName: null };
    const tenant = { orgId: tenantOrg.orgId, role: "tenant", kosNames: [tenantKos!.name], roomName: "7B" };

    // The new org is the last used, and the newest membership.
    expect(await listPlaces(person.headers)).toEqual([owner, caretaker, tenant].map((p) => expect.objectContaining(p)));

    expect(await switchOrg(person.headers, tenantOrg.orgId)).toEqual(expect.objectContaining({ ok: true }));
    expect(await listPlaces(person.headers)).toEqual([tenant, owner, caretaker].map((p) => expect.objectContaining(p)));
  });

  it("shows a former tenant's kos with no room, and drops them after 90 days", async () => {
    const person = await verifiedUser("places-moved");
    const db = getAdminDb();
    const org = await createTestOrg("places-moved");
    await db.update(member).set({ userId: person.userId }).where(eq(member.id, org.tenantMemberId));
    const endStay = (daysAgo: number) =>
      db.update(occupancy).set({ endsOn: addDays(todayIn("Asia/Jakarta"), -daysAgo) }).where(eq(occupancy.id, org.occupancyId));
    const [home] = await db.select({ name: kos.name }).from(kos).where(eq(kos.id, org.kosId));

    await endStay(90);
    expect(await listPlaces(person.headers)).toEqual([
      expect.objectContaining({ orgId: org.orgId, role: "tenant", kosNames: [home!.name], roomName: null }),
    ]);
    await endStay(91);
    expect(await listPlaces(person.headers)).toEqual([]);
  });
});
