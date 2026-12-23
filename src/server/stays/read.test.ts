import { eq } from "drizzle-orm";
import { afterAll, describe, expect, it } from "vitest";
import { addDays, todayIn } from "@/lib/dates";
import { getAdminDb } from "@/server/db/admin-client";
import { inviteCode, moveOutNotice, moveRequest, occupancy, room, tenancy } from "@/server/db/schema/huni";
import { NotAllowed } from "@/server/errors";
import { actorsOf } from "../../../tests/helpers/actors";
import { createTestOrg, deleteTestOrgs, insertRoom, testInviteCode } from "../../../tests/helpers/orgs";
import { tenantsIn } from "../../../tests/helpers/stays";
import { roomDetail } from "../rooms/detail";
import { createMoveRequest } from "./move-requests";
import { moveRequestDetail, moveTargets, noticeDetail, waitingIn } from "./read";
import { moveTenant } from "./stays";

afterAll(deleteTestOrgs);

const db = () => getAdminDb();
const today = () => todayIn("Asia/Jakarta");

describe("moveRequestDetail()", () => {
  it("gives the owner who asks, since when, the room's rent for new tenants and when it's free", async () => {
    const org = await createTestOrg("read-request");
    const { owner, caretaker, tenant } = await actorsOf(org);
    const free = await insertRoom(db(), { orgId: org.orgId, kosId: org.kosId, name: "2C" });
    const leaving = await insertRoom(db(), { orgId: org.orgId, kosId: org.kosId, name: "2D" });
    const lastDay = addDays(today(), 20);
    const { tenancyId } = await tenantsIn(org, leaving.roomId, "2026-03-01");
    await db().update(occupancy).set({ endsOn: lastDay }).where(eq(occupancy.tenancyId, tenancyId));
    await db().update(tenancy).set({ endsOn: lastDay }).where(eq(tenancy.id, tenancyId));

    const pending = await createMoveRequest(tenant, { toRoomId: free.roomId });
    expect(await moveRequestDetail(owner, pending.requestId)).toMatchObject({
      status: "pending",
      name: expect.stringContaining("tenant"),
      fromRoomName: "7B",
      since: "2026-01-01",
      toRoomName: "2C",
      price: 1_350_000,
      freeFrom: today(),
      moveOn: null,
    });
    await db().update(moveRequest).set({ status: "withdrawn" }).where(eq(moveRequest.id, pending.requestId));

    const waiting = await createMoveRequest(tenant, { toRoomId: leaving.roomId });
    expect((await moveRequestDetail(owner, waiting.requestId)).freeFrom).toBe(addDays(lastDay, 1));
    await expect(moveRequestDetail(caretaker, waiting.requestId)).rejects.toBeInstanceOf(NotAllowed);
  });

  it("has no free date while a stay there has no end or a code is open", async () => {
    const org = await createTestOrg("read-request-taken");
    const { owner, tenant } = await actorsOf(org);
    const taken = await insertRoom(db(), { orgId: org.orgId, kosId: org.kosId, name: "3A" });
    await tenantsIn(org, taken.roomId, "2026-02-01");
    const request = await createMoveRequest(tenant, { toRoomId: taken.roomId });
    expect((await moveRequestDetail(owner, request.requestId)).freeFrom).toBeNull();

    const coded = await insertRoom(db(), { orgId: org.orgId, kosId: org.kosId, name: "3B" });
    await db()
      .insert(inviteCode)
      .values({ orgId: org.orgId, kind: "tenant", kosId: org.kosId, roomId: coded.roomId, code: testInviteCode(), moveInOn: today(), createdBy: owner.memberId });
    const [target] = await moveTargets(owner, org.kosId, org.roomId).then((rooms) => rooms.filter((r) => r.name === "3B"));
    expect(target).toMatchObject({ name: "3B", freeFrom: null });
  });
});

describe("noticeDetail()", () => {
  it("gives the stay's others with their last days and counts everyone waiting for the room", async () => {
    const org = await createTestOrg("read-notice");
    const { owner, caretaker } = await actorsOf(org);
    const shared = await insertRoom(db(), { orgId: org.orgId, kosId: org.kosId, name: "7C", maxOccupants: 2 });
    const { people } = await tenantsIn(org, shared.roomId, "2026-02-01", 2);
    const rani = people[0];
    const lastDay = addDays(today(), 30);
    const [notice] = await db()
      .insert(moveOutNotice)
      .values({ orgId: org.orgId, memberId: rani!.memberId, occupancyId: rani!.occupancyIds[0]!, lastDay, reason: "new_job" })
      .returning({ id: moveOutNotice.id });
    // The tenant of 7B waits for 7C.
    await db().insert(moveRequest).values({ orgId: org.orgId, kosId: org.kosId, memberId: org.tenantMemberId, fromRoomId: org.roomId, toRoomId: shared.roomId, status: "waiting", position: 1 });

    const detail = await noticeDetail(owner, notice!.id);
    expect(detail).toMatchObject({ status: "sent", lastDay, reason: "new_job", roomName: "7C", startsOn: "2026-02-01", waitingPeople: 1 });
    expect(detail.mates).toEqual([{ name: expect.any(String), endsOn: null }]);
    expect(detail.mates[0]!.name).not.toBe(detail.name);
    await expect(noticeDetail(caretaker, notice!.id)).rejects.toBeInstanceOf(NotAllowed);
  });
});

describe("waitingIn()", () => {
  it("groups open requests by room in waitlist order and leaves closed ones out", async () => {
    const org = await createTestOrg("read-waiting");
    const { owner, caretaker } = await actorsOf(org);
    const wanted = await insertRoom(db(), { orgId: org.orgId, kosId: org.kosId, name: "2D" });
    const other = await insertRoom(db(), { orgId: org.orgId, kosId: org.kosId, name: "1A" });
    const fourA = await insertRoom(db(), { orgId: org.orgId, kosId: org.kosId, name: "4A" });
    const nadia = (await tenantsIn(org, fourA.roomId, "2026-03-01")).people[0]!;
    const base = { orgId: org.orgId, kosId: org.kosId };
    await db().insert(moveRequest).values([
      { ...base, memberId: nadia.memberId, fromRoomId: fourA.roomId, toRoomId: wanted.roomId, status: "waiting", position: 2 },
      { ...base, memberId: org.tenantMemberId, fromRoomId: org.roomId, toRoomId: wanted.roomId, status: "pending", position: 1 },
      { ...base, memberId: nadia.memberId, fromRoomId: fourA.roomId, toRoomId: other.roomId, status: "declined", position: 1 },
    ]);

    const { rooms } = await waitingIn(owner, org.kosId);
    expect(rooms).toHaveLength(1);
    expect(rooms[0]).toMatchObject({ roomName: "2D" });
    expect(rooms[0]!.entries.map((e) => [e.status, e.fromRoomName])).toEqual([
      ["pending", "7B"],
      ["waiting", "4A"],
    ]);
    await expect(waitingIn(caretaker, org.kosId)).rejects.toBeInstanceOf(NotAllowed);
  });
});

describe("moveTargets()", () => {
  it("lists the kos's other active rooms set to vacant, with the first day each is free", async () => {
    const org = await createTestOrg("read-targets");
    const { owner, caretaker } = await actorsOf(org);
    await insertRoom(db(), { orgId: org.orgId, kosId: org.kosId, name: "2C" });
    const repair = await insertRoom(db(), { orgId: org.orgId, kosId: org.kosId, name: "2E" });
    await db().update(room).set({ status: "maintenance" }).where(eq(room.id, repair.roomId));
    const archived = await insertRoom(db(), { orgId: org.orgId, kosId: org.kosId, name: "2F" });
    await db().update(room).set({ archivedAt: new Date() }).where(eq(room.id, archived.roomId));

    const targets = await moveTargets(owner, org.kosId, org.roomId);
    expect(targets.map((r) => r.name)).toEqual(["2C"]);
    expect(targets[0]).toMatchObject({ freeFrom: today(), price: 1_350_000, maxOccupants: 1 });
    await expect(moveTargets(caretaker, org.kosId, org.roomId)).rejects.toBeInstanceOf(NotAllowed);
  });
});

describe("roomDetail() arrival", () => {
  it("names the move that brings someone in, so Manage cancels the move and not the stay", async () => {
    const org = await createTestOrg("read-arrival");
    const { owner } = await actorsOf(org);
    const target = await insertRoom(db(), { orgId: org.orgId, kosId: org.kosId, name: "2C" });
    const moveOn = addDays(today(), 10);
    const { requestId } = await moveTenant(owner, org.occupancyId, { toRoomId: target.roomId, moveOn });
    const detail = await roomDetail(owner, target.roomId);
    expect(detail.occupants).toEqual([expect.objectContaining({ state: "upcoming", startsOn: moveOn, arrival: { requestId } })]);
  });
});
