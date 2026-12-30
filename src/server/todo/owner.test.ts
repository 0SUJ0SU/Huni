import { eq } from "drizzle-orm";
import { afterAll, describe, expect, it } from "vitest";
import { addDays, todayIn } from "@/lib/dates";
import { actorsOf } from "../../../tests/helpers/actors";
import { createTestOrg, deleteTestOrgs, insertMember, insertRoom, insertStay } from "../../../tests/helpers/orgs";
import { checksDue } from "../checks/due";
import { getAdminDb } from "../db/admin-client";
import { caretakerAssignment, conditionCheck, moveOutNotice, moveRequest, notification, occupancy, room } from "../db/schema/huni";
import { NotAllowed } from "../errors";
import { inboxCount } from "./inbox-count";
import { firstDaySteps, ownerTodo } from "./owner";

afterAll(deleteTestOrgs);

const db = () => getAdminDb();
const today = () => todayIn("Asia/Jakarta");

describe("checksDue on Neon", () => {
  it("finds check-ins from the move-in day and check-outs from the last day, until they're finished", async () => {
    const org = await createTestOrg("checks-due");
    const { owner, caretaker, tenant } = await actorsOf(org);
    const { roomId } = await insertRoom(db(), { orgId: org.orgId, kosId: org.kosId, name: "1B", roomTypeId: org.roomTypeId });
    const arriving = await insertMember(org.orgId, "tenant", "arriving");
    const arrived = await insertStay(db(), { orgId: org.orgId, roomId, memberIds: [arriving.memberId], startsOn: today() });
    // The test org's tenant moved in long ago, outside the window, and leaves yesterday.
    await db().update(occupancy).set({ endsOn: addDays(today(), -1) }).where(eq(occupancy.id, org.occupancyId));

    const due = await checksDue(caretaker, [org.kosId]);
    expect(due.map((d) => [d.kind, d.memberId, d.overdue])).toEqual([
      ["move_out", org.tenantMemberId, true],
      ["move_in", arriving.memberId, false],
    ]);

    await db().insert(conditionCheck).values({
      orgId: org.orgId,
      roomId,
      tenancyId: arrived.tenancyId,
      occupancyId: arrived.occupancyIds[0]!,
      kind: "move_in",
      doneBy: org.caretakerMemberId,
    });
    expect((await checksDue(owner, [org.kosId])).find((d) => d.kind === "move_in")).toMatchObject({ checkId: expect.any(String) });
    await db().update(conditionCheck).set({ doneAt: new Date() }).where(eq(conditionCheck.occupancyId, arrived.occupancyIds[0]!));
    expect((await checksDue(owner, [org.kosId])).map((d) => d.kind)).toEqual(["move_out"]);
    expect(await checksDue(tenant, [org.kosId])).toEqual([]);
  });
});

describe("ownerTodo on Neon", () => {
  it("lists pending move requests, notices to confirm and overdue checks", async () => {
    const org = await createTestOrg("owner-todo");
    const { owner, caretaker } = await actorsOf(org);
    const { roomId: free } = await insertRoom(db(), { orgId: org.orgId, kosId: org.kosId, name: "2C", roomTypeId: org.roomTypeId });
    const { roomId: other } = await insertRoom(db(), { orgId: org.orgId, kosId: org.kosId, name: "5B", roomTypeId: org.roomTypeId });
    const sinta = await insertMember(org.orgId, "tenant", "sinta");
    await insertStay(db(), { orgId: org.orgId, roomId: other, memberIds: [sinta.memberId], startsOn: addDays(today(), -3) });
    await db().insert(moveRequest).values([
      { orgId: org.orgId, kosId: org.kosId, memberId: sinta.memberId, fromRoomId: other, toRoomId: free, status: "pending", position: 1 },
      { orgId: org.orgId, kosId: org.kosId, memberId: org.tenantMemberId, fromRoomId: org.roomId, toRoomId: free, status: "waiting", position: 2 },
    ]);
    const lastDay = addDays(today(), 30);
    await db().insert(moveOutNotice).values({ orgId: org.orgId, memberId: org.tenantMemberId, occupancyId: org.occupancyId, lastDay });

    const todo = await ownerTodo(owner, [org.kosId]);
    expect(todo.moveRequests).toEqual([
      expect.objectContaining({ memberId: sinta.memberId, fromRoomName: "5B", toRoomName: "2C", othersWaiting: 1 }),
    ]);
    expect(todo.notices).toEqual([expect.objectContaining({ memberId: org.tenantMemberId, roomName: "7B", lastDay, reason: null })]);
    // Sinta moved in three days ago with no check-in. Today's are the caretaker's, not overdue.
    expect(todo.checks).toEqual([expect.objectContaining({ kind: "move_in", memberId: sinta.memberId, overdue: true })]);

    await expect(ownerTodo(caretaker, [org.kosId])).rejects.toBeInstanceOf(NotAllowed);
    expect(await ownerTodo({ ...owner, kos: {} }, [org.kosId])).toEqual({ moveRequests: [], notices: [], checks: [] });
  });
});

describe("ownerTodo without a caretaker", () => {
  it("adds today's checks in a kos with no caretaker, and the Inbox counts them", async () => {
    const org = await createTestOrg("todo-no-caretaker");
    const { owner, caretaker, tenant } = await actorsOf(org);
    await db().update(occupancy).set({ endsOn: today() }).where(eq(occupancy.id, org.occupancyId));
    const { roomId } = await insertRoom(db(), { orgId: org.orgId, kosId: org.kosId, name: "1B", roomTypeId: org.roomTypeId });
    const late = await insertMember(org.orgId, "tenant", "late");
    await insertStay(db(), { orgId: org.orgId, roomId, memberIds: [late.memberId], startsOn: addDays(today(), -2) });
    const checks = async () => (await ownerTodo(owner, [org.kosId])).checks.map((c) => [c.kind, c.overdue]);

    expect(await checks()).toEqual([["move_in", true]]);
    expect(await inboxCount(owner)).toEqual({ todo: 1, unread: 0, fresh: 0 });
    // The caretaker has both, and a tenant has no To do yet.
    expect(await inboxCount(caretaker)).toEqual({ todo: 2, unread: 0, fresh: 0 });
    expect(await inboxCount(tenant)).toEqual({ todo: 0, unread: 0, fresh: 0 });

    await db().delete(caretakerAssignment).where(eq(caretakerAssignment.kosId, org.kosId));
    expect(await checks()).toEqual([["move_in", true], ["move_out", false]]);
    expect(await inboxCount(owner)).toEqual({ todo: 2, unread: 0, fresh: 0 });
    expect(await inboxCount({ ...caretaker, caretakerKosIds: [] })).toEqual({ todo: 0, unread: 0, fresh: 0 });
  });
});

describe("inboxCount() with a notice waiting", () => {
  it("counts it once while To do lists it, then its update counts again", async () => {
    const org = await createTestOrg("todo-once");
    const { owner } = await actorsOf(org);
    const lastDay = addDays(today(), 30);
    const [notice] = await db().insert(moveOutNotice).values({ orgId: org.orgId, memberId: org.tenantMemberId, occupancyId: org.occupancyId, lastDay }).returning();
    const row = { orgId: org.orgId, memberId: org.ownerMemberId, kosId: org.kosId };
    await db().insert(notification).values([
      { ...row, kind: "moveOut.sent", params: { noticeId: notice!.id, memberId: org.tenantMemberId, lastDay } },
      { ...row, kind: "tenant.joined", params: { memberId: org.tenantMemberId, roomId: org.roomId } },
    ]);
    expect(await inboxCount(owner)).toEqual({ todo: 1, unread: 2, fresh: 1 });
    await db().update(moveOutNotice).set({ status: "withdrawn" }).where(eq(moveOutNotice.id, notice!.id));
    expect(await inboxCount(owner)).toEqual({ todo: 0, unread: 2, fresh: 2 });
  });
});

describe("firstDaySteps on Neon", () => {
  it("ticks rooms, tenants and a caretaker as they come", async () => {
    const org = await createTestOrg("first-day");
    const { owner, caretaker } = await actorsOf(org);
    expect(await firstDaySteps(owner, org.kosId)).toEqual({ rooms: true, tenants: true, caretaker: true });

    await db().delete(caretakerAssignment).where(eq(caretakerAssignment.kosId, org.kosId));
    await db().delete(occupancy).where(eq(occupancy.roomId, org.roomId));
    await db().update(room).set({ archivedAt: new Date() }).where(eq(room.id, org.roomId));
    expect(await firstDaySteps(owner, org.kosId)).toEqual({ rooms: false, tenants: false, caretaker: false });
    await expect(firstDaySteps(caretaker, org.kosId)).rejects.toBeInstanceOf(NotAllowed);
  });
});
