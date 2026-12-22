import { eq } from "drizzle-orm";
import { afterAll, describe, expect, it } from "vitest";
import { addDays, todayIn } from "@/lib/dates";
import { getAdminDb } from "@/server/db/admin-client";
import { room } from "@/server/db/schema/huni";
import { NotAllowed } from "@/server/errors";
import { actorOf, actorsOf } from "../../../tests/helpers/actors";
import { createTestOrg, deleteTestOrgs, insertMember, insertRoom, insertStay, type TestOrg } from "../../../tests/helpers/orgs";
import { archiveKos, createKos } from "./kos";
import { kosDetail, kosList, shapeKosList } from "./read";

afterAll(deleteTestOrgs);

const db = () => getAdminDb();
const today = () => todayIn("Asia/Jakarta");

/** The owner as a fresh request sees them, with kos made during the test. */
const ownerOf = (org: TestOrg) => actorOf(org.orgId, { userId: org.ownerUserId, memberId: org.ownerMemberId }, "owner");

describe("shapeKosList()", () => {
  it("splits active from archived, newest archived first, and reads the area", () => {
    const list = shapeKosList([
      { id: "a", name: "Melati", address: "Jl. Melati 12, Tebet, Jakarta Selatan", rooms: 14, archivedOn: null },
      { id: "b", name: "Mawar", address: "", rooms: 0, archivedOn: "2026-11-02" },
      { id: "c", name: "Kenanga", address: "", rooms: 3, archivedOn: null },
      { id: "d", name: "Anggrek", address: "", rooms: 0, archivedOn: "2026-12-01" },
    ]);
    expect(list.active).toEqual([
      { id: "a", name: "Melati", rooms: 14, area: "Tebet" },
      { id: "c", name: "Kenanga", rooms: 3, area: null },
    ]);
    expect(list.archived.map((k) => k.id)).toEqual(["d", "b"]);
  });
});

describe("kosList()", () => {
  it("counts active rooms per kos and lists archived kos with their date", async () => {
    const org = await createTestOrg("kos-list");
    const { owner } = await actorsOf(org);
    const { roomId } = await insertRoom(db(), { orgId: org.orgId, kosId: org.kosId, roomTypeId: org.roomTypeId, name: "8A" });
    await db().update(room).set({ archivedAt: new Date() }).where(eq(room.id, roomId));
    const second = await createKos(owner, { name: "Kos Anggrek", address: "Jl. Anggrek 3\nSetiabudi, Jakarta", timeZone: "Asia/Jakarta" });
    const gone = await createKos(owner, { name: "Kos Mawar", address: "", timeZone: "Asia/Makassar" });
    const fresh = await ownerOf(org);
    await archiveKos(fresh, gone.kosId);

    const list = await kosList(await ownerOf(org));
    expect(list.active).toEqual([
      { id: org.kosId, name: expect.any(String), rooms: 1, area: "Jl. Test 1" },
      { id: second.kosId, name: "Kos Anggrek", rooms: 0, area: "Setiabudi" },
    ]);
    expect(list.archived).toEqual([{ id: gone.kosId, name: "Kos Mawar", archivedOn: todayIn("Asia/Makassar") }]);
  });

  it("is for owners only", async () => {
    const org = await createTestOrg("kos-list-roles");
    const { caretaker, tenant } = await actorsOf(org);
    await expect(kosList(caretaker)).rejects.toBeInstanceOf(NotAllowed);
    await expect(kosList(tenant)).rejects.toBeInstanceOf(NotAllowed);
  });
});

describe("kosDetail()", () => {
  it("counts people living there or moving in, as archiving does", async () => {
    const org = await createTestOrg("kos-detail");
    const { owner, caretaker } = await actorsOf(org);
    const { roomId } = await insertRoom(db(), { orgId: org.orgId, kosId: org.kosId, roomTypeId: org.roomTypeId, name: "8A" });
    const upcoming = await insertMember(org.orgId, "tenant", "upcoming");
    await insertStay(db(), { orgId: org.orgId, roomId, memberIds: [upcoming.memberId], startsOn: addDays(today(), 5) });

    const detail = await kosDetail(owner, org.kosId);
    expect(detail).toMatchObject({ id: org.kosId, address: "Jl. Test 1", timeZone: "Asia/Jakarta", noticePeriodDays: 30, archivedOn: null, people: 2 });
    await expect(kosDetail(caretaker, org.kosId)).rejects.toBeInstanceOf(NotAllowed);
  });

  it("shows an archived kos with the day it was archived", async () => {
    const org = await createTestOrg("kos-detail-archived");
    const { kosId } = await createKos(await ownerOf(org), { name: "Kos Kenanga", address: "", timeZone: "Asia/Jayapura", noticePeriodDays: 14 });
    const owner = await ownerOf(org);
    await archiveKos(owner, kosId);
    expect(await kosDetail(await ownerOf(org), kosId)).toMatchObject({ name: "Kos Kenanga", noticePeriodDays: 14, archivedOn: todayIn("Asia/Jayapura"), people: 0 });
  });

  it("refuses a kos from another org", async () => {
    const org = await createTestOrg("kos-detail-a");
    const other = await createTestOrg("kos-detail-b");
    const { owner } = await actorsOf(org);
    await expect(kosDetail(owner, other.kosId)).rejects.toBeInstanceOf(NotAllowed);
  });
});
