import { eq } from "drizzle-orm";
import { afterAll, describe, expect, it } from "vitest";
import { addDays, todayIn } from "@/lib/dates";
import { actorsOf } from "../../../tests/helpers/actors";
import { createTestOrg, deleteTestOrgs, insertMember, insertRoom, insertStay } from "../../../tests/helpers/orgs";
import { getAdminDb } from "../db/admin-client";
import { memberProfile, moveRequest } from "../db/schema/huni";
import { NotAllowed } from "../errors";
import { segmentTenants, tenantDetail, tenantsOf } from "./read";

afterAll(deleteTestOrgs);

const db = () => getAdminDb();
const today = () => todayIn("Asia/Jakarta");

describe("segmentTenants", () => {
  const now = new Date("2026-12-22T05:00:00Z");
  const stay = (over: Partial<Parameters<typeof segmentTenants>[0][number]["stays"][number]>) => ({
    occupancyId: "o",
    tenancyId: "t",
    roomId: "r7b",
    roomName: "7B",
    kosId: "melati",
    kosName: "Kos Melati 12",
    timezone: "Asia/Jakarta" as const,
    startsOn: "2026-06-15",
    endsOn: null,
    mates: [],
    ...over,
  });

  it("puts each tenant in one segment, with whoever shares the stay", () => {
    const segments = segmentTenants(
      [
        { memberId: "rani", name: "Rani", stays: [stay({ mates: [{ memberId: "ayu", name: "Ayu" }] })] },
        { memberId: "wulan", name: "Wulan", stays: [stay({ occupancyId: "w", tenancyId: "w", roomName: "1B", startsOn: "2027-01-01" })] },
        { memberId: "dewi", name: "Dewi", stays: [stay({ occupancyId: "d", tenancyId: "d", roomName: "1B", startsOn: "2025-10-01", endsOn: "2026-12-02" })] },
      ],
      "melati",
      now,
    );
    expect(segments.current).toEqual([expect.objectContaining({ memberId: "rani", state: "current", sharedWith: "Ayu" })]);
    expect(segments.upcoming).toEqual([expect.objectContaining({ memberId: "wulan", startsOn: "2027-01-01" })]);
    expect(segments.former).toEqual([expect.objectContaining({ memberId: "dewi", endsOn: "2026-12-02" })]);
  });

  it("drops former tenants past the 90 days, and tenants whose standing is in another kos", () => {
    const segments = segmentTenants(
      [
        { memberId: "old", name: "Old", stays: [stay({ startsOn: "2025-01-01", endsOn: "2026-08-01" })] },
        {
          memberId: "moved",
          name: "Moved",
          stays: [stay({ endsOn: "2026-11-30" }), stay({ occupancyId: "k", tenancyId: "k", kosId: "kenanga", startsOn: "2026-12-01" })],
        },
      ],
      "melati",
      now,
    );
    expect(segments).toEqual({ current: [], upcoming: [], former: [] });
  });

  it("uses a tenant's current room after a move within the kos", () => {
    const segments = segmentTenants(
      [{ memberId: "agus", name: "Agus", stays: [stay({ endsOn: "2026-11-30" }), stay({ occupancyId: "n", tenancyId: "n", roomName: "2C", startsOn: "2026-12-01" })] }],
      "melati",
      now,
    );
    expect(segments.current).toEqual([expect.objectContaining({ roomName: "2C", occupancyId: "n" })]);
  });
});

describe("tenant readers on Neon", () => {
  it("lists the kos's tenants by segment for owners and caretakers", async () => {
    const org = await createTestOrg("tenants-list");
    const { owner, caretaker, tenant } = await actorsOf(org);
    const { roomId } = await insertRoom(db(), { orgId: org.orgId, kosId: org.kosId, name: "1B", roomTypeId: org.roomTypeId });
    const coming = await insertMember(org.orgId, "tenant", "coming");
    await insertStay(db(), { orgId: org.orgId, roomId, memberIds: [coming.memberId], startsOn: addDays(today(), 3) });
    const gone = await insertMember(org.orgId, "tenant", "gone");
    await insertStay(db(), { orgId: org.orgId, roomId, memberIds: [gone.memberId], startsOn: "2025-01-01", endsOn: addDays(today(), -20) });

    const segments = await tenantsOf(owner, org.kosId);
    expect(segments.current.map((t) => [t.memberId, t.roomName])).toEqual([[org.tenantMemberId, "7B"]]);
    expect(segments.upcoming.map((t) => t.memberId)).toEqual([coming.memberId]);
    expect(segments.former.map((t) => [t.memberId, t.endsOn])).toEqual([[gone.memberId, addDays(today(), -20)]]);
    expect(await tenantsOf(caretaker, org.kosId)).toEqual(segments);
    await expect(tenantsOf(tenant, org.kosId)).rejects.toBeInstanceOf(NotAllowed);
  });

  it("gives tenant detail, with the emergency contact for owners only", async () => {
    const org = await createTestOrg("tenant-detail");
    const { owner, caretaker, tenant } = await actorsOf(org);
    await db()
      .update(memberProfile)
      .set({ emergencyName: "Ibu Wati", emergencyRelation: "mother", emergencyPhone: "+6281399887766" })
      .where(eq(memberProfile.memberId, org.tenantMemberId));
    const { roomId: free } = await insertRoom(db(), { orgId: org.orgId, kosId: org.kosId, name: "2C", roomTypeId: org.roomTypeId });
    await db()
      .insert(moveRequest)
      .values({ orgId: org.orgId, kosId: org.kosId, memberId: org.tenantMemberId, fromRoomId: org.roomId, toRoomId: free, status: "pending", position: 1 });

    const detail = await tenantDetail(owner, org.tenantMemberId);
    expect(detail).toMatchObject({
      state: "current",
      timeZone: "Asia/Jakarta",
      roomName: "7B",
      startsOn: "2026-01-01",
      phone: "+6281234567890",
      emergency: { name: "Ibu Wati", relation: "mother", phone: "+6281399887766" },
      notice: null,
      move: null,
      request: { status: "pending", toRoomName: "2C" },
    });
    expect((await tenantDetail(caretaker, org.tenantMemberId)).emergency).toBeNull();
    await expect(tenantDetail(tenant, org.tenantMemberId)).rejects.toBeInstanceOf(NotAllowed);
    await expect(tenantDetail(owner, org.caretakerMemberId)).rejects.toThrow("Not found");
  });
});
