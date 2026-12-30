import { eq } from "drizzle-orm";
import { afterAll, describe, expect, it } from "vitest";
import { addDays, todayIn } from "@/lib/dates";
import { actorForMember } from "@/server/auth/session";
import { getAdminDb } from "@/server/db/admin-client";
import { moveOutNotice, occupancy, tenancyRent } from "@/server/db/schema/huni";
import { NotAllowed } from "@/server/errors";
import { actorsOf } from "../../../tests/helpers/actors";
import { createTestOrg, deleteTestOrgs, insertMember, insertRoom } from "../../../tests/helpers/orgs";
import { occupanciesOf, refusal, requestRow, stayRow, tenantsIn, updatesFor } from "../../../tests/helpers/stays";
import { approveMoveRequest, cancelMove, createMoveRequest } from "./move-requests";
import { confirmMoveOutNotice, sendMoveOutNotice } from "./move-out";
import { cancelStay, endStay, moveTenant } from "./stays";

afterAll(deleteTestOrgs);

const db = () => getAdminDb();
const today = () => todayIn("Asia/Jakarta");

async function setup(label: string) {
  const org = await createTestOrg(label);
  const actors = await actorsOf(org);
  const free = await insertRoom(db(), { orgId: org.orgId, kosId: org.kosId, name: "2C" });
  return { org, ...actors, freeRoomId: free.roomId };
}

describe("moveTenant()", () => {
  it("moves a tenant to a free room as an approved move, withdraws their waiting request, and tells them", async () => {
    const { org, owner, tenant, freeRoomId } = await setup("st-move");
    const full = await insertRoom(db(), { orgId: org.orgId, kosId: org.kosId, name: "3A" });
    await tenantsIn(org, full.roomId, addDays(today(), -20));
    const waiting = await createMoveRequest(tenant, { toRoomId: full.roomId });

    const moveOn = addDays(today(), 2);
    const { requestId, tenancyId } = await moveTenant(owner, org.occupancyId, { toRoomId: freeRoomId, moveOn });
    expect((await requestRow(waiting.requestId)).status).toBe("withdrawn");
    expect(await requestRow(requestId)).toMatchObject({ status: "approved", moveOn, fromRoomId: org.roomId, decidedBy: owner.memberId });
    expect(await occupanciesOf(org.tenantMemberId)).toMatchObject([
      { roomId: org.roomId, endsOn: addDays(moveOn, -1) },
      { roomId: freeRoomId, tenancyId, startsOn: moveOn },
    ]);
    const [update] = await updatesFor(org.tenantMemberId, "stay.moved");
    expect(update!.params).toEqual({ fromRoomId: org.roomId, toRoomId: freeRoomId, moveOn });

    await cancelMove(owner, requestId);
    expect(await occupanciesOf(org.tenantMemberId)).toMatchObject([{ roomId: org.roomId, endsOn: null }]);
  });

  it("moves the other occupant too when asked", async () => {
    const { org, owner } = await setup("st-move-pair");
    const shared = await insertRoom(db(), { orgId: org.orgId, kosId: org.kosId, maxOccupants: 2 });
    const big = await insertRoom(db(), { orgId: org.orgId, kosId: org.kosId, maxOccupants: 2 });
    const pair = await tenantsIn(org, shared.roomId, addDays(today(), -20), 2);
    const { tenancyId } = await moveTenant(owner, pair.people[0]!.occupancyIds[0]!, {
      toRoomId: big.roomId,
      moveOn: addDays(today(), 1),
      withOther: true,
    });
    expect((await stayRow(pair.tenancyId))!.endsOn).toBe(today());
    expect((await occupanciesOf(pair.people[1]!.memberId)).at(-1)!.tenancyId).toBe(tenancyId);
  });

  it("refuses a room that isn't free, a date in the past, and anyone but the owner", async () => {
    const { org, owner, caretaker, freeRoomId } = await setup("st-move-checks");
    await tenantsIn(org, freeRoomId, addDays(today(), 30));
    expect((await refusal(moveTenant(owner, org.occupancyId, { toRoomId: freeRoomId, moveOn: addDays(today(), 1) }))).code).toBe(
      "room-taken",
    );
    expect((await refusal(moveTenant(owner, org.occupancyId, { toRoomId: freeRoomId, moveOn: addDays(today(), -1) }))).code).toBe(
      "date-in-past",
    );
    await expect(moveTenant(caretaker, org.occupancyId, { toRoomId: freeRoomId, moveOn: today() })).rejects.toBeInstanceOf(NotAllowed);
  });

  it("refuses a stay that already has an end, like one with a move booked", async () => {
    const { org, owner, freeRoomId } = await setup("st-move-booked");
    await moveTenant(owner, org.occupancyId, { toRoomId: freeRoomId, moveOn: addDays(today(), 5) });
    const other = await insertRoom(db(), { orgId: org.orgId, kosId: org.kosId });
    expect((await refusal(moveTenant(owner, org.occupancyId, { toRoomId: other.roomId, moveOn: addDays(today(), 3) }))).code).toBe(
      "stay-ending",
    );
  });
});

describe("a last day changed with endStay()", () => {
  it("moves later or earlier, tells the tenant once a change, and can end the stay today or before", async () => {
    const org = await createTestOrg("last-day");
    const { owner } = await actorsOf(org);
    const set = (lastDay: string) => endStay(owner, org.occupancyId, { lastDay });
    for (const lastDay of [addDays(today(), 10), addDays(today(), 20), addDays(today(), 5), today()]) {
      await set(lastDay);
      expect(await stayRow(org.tenancyId)).toMatchObject({ endsOn: lastDay });
    }
    await set(today());
    expect(await updatesFor(org.tenantMemberId, "stay.ended")).toHaveLength(4);
    await set(addDays(today(), -2));
    expect(await stayRow(org.tenancyId)).toMatchObject({ endsOn: addDays(today(), -2) });
  });

  it("is refused later when someone is booked by then, with the day they come, and up to that day is fine", async () => {
    const org = await createTestOrg("last-day-booked");
    const { owner, tenant } = await actorsOf(org);
    const { noticeId } = await sendMoveOutNotice(tenant, { lastDay: addDays(today(), 30) });
    await endStay(owner, org.occupancyId, { lastDay: addDays(today(), 5) });
    await tenantsIn(org, org.roomId, addDays(today(), 12));

    const late = { code: "last-day-booked", params: { room: "7B", startsOn: addDays(today(), 12) } };
    expect(await refusal(endStay(owner, org.occupancyId, { lastDay: addDays(today(), 12) }))).toEqual(late);
    expect(await refusal(confirmMoveOutNotice(owner, noticeId, { lastDay: addDays(today(), 40) }))).toEqual(late);
    expect(await stayRow(org.tenancyId)).toMatchObject({ endsOn: addDays(today(), 5) });
    await endStay(owner, org.occupancyId, { lastDay: addDays(today(), 11) });
    expect(await stayRow(org.tenancyId)).toMatchObject({ endsOn: addDays(today(), 11) });
  });
});

describe("endStay()", () => {
  it("checks out the last occupant on a past day: the stay ends, a sent notice is confirmed with that date, and the waitlist hears", async () => {
    const { org, owner } = await setup("st-end");
    const [notice] = await db()
      .insert(moveOutNotice)
      .values({ orgId: org.orgId, memberId: org.tenantMemberId, occupancyId: org.occupancyId, lastDay: addDays(today(), 40) })
      .returning();
    const elsewhere = await insertRoom(db(), { orgId: org.orgId, kosId: org.kosId });
    const waiter = (await tenantsIn(org, elsewhere.roomId, addDays(today(), -10))).people[0]!;
    await createMoveRequest(await waiter.actor(), { toRoomId: org.roomId });

    const lastDay = addDays(today(), -3);
    await endStay(owner, org.occupancyId, { lastDay });
    expect((await occupanciesOf(org.tenantMemberId))[0]!.endsOn).toBe(lastDay);
    expect((await stayRow(org.tenancyId))!.endsOn).toBe(lastDay);
    const [closed] = await db().select().from(moveOutNotice).where(eq(moveOutNotice.id, notice!.id));
    expect(closed).toMatchObject({ status: "confirmed", lastDay, confirmedBy: owner.memberId });
    expect((await updatesFor(org.tenantMemberId, "stay.ended"))[0]!.params).toEqual({ roomId: org.roomId, lastDay });
    expect((await updatesFor(waiter.memberId, "room.freed"))[0]!.params).toEqual({ roomId: org.roomId, freeFrom: addDays(lastDay, 1) });
  });

  it("keeps the stay open while the other occupant stays", async () => {
    const { org, owner } = await setup("st-end-one");
    const shared = await insertRoom(db(), { orgId: org.orgId, kosId: org.kosId, maxOccupants: 2 });
    const pair = await tenantsIn(org, shared.roomId, addDays(today(), -20), 2);
    await endStay(owner, pair.people[0]!.occupancyIds[0]!, { lastDay: today() });
    expect((await stayRow(pair.tenancyId))!.endsOn).toBeNull();
  });

  it("refuses a day before the stay began, a stay that hasn't started, and one that already ended", async () => {
    const { org, owner, freeRoomId } = await setup("st-end-checks");
    expect((await refusal(endStay(owner, org.occupancyId, { lastDay: "2025-12-31" }))).code).toBe("before-start");
    const upcoming = (await tenantsIn(org, freeRoomId, addDays(today(), 5))).people[0]!;
    expect((await refusal(endStay(owner, upcoming.occupancyIds[0]!, { lastDay: addDays(today(), 6) }))).code).toBe("stay-upcoming");
    await endStay(owner, org.occupancyId, { lastDay: addDays(today(), -2) });
    expect((await refusal(endStay(owner, org.occupancyId, { lastDay: addDays(today(), -1) }))).code).toBe("stay-ended");
  });
});

describe("cancelStay()", () => {
  it("deletes an upcoming stay with no one else in it, and the tenant loses access", async () => {
    const { org, owner, freeRoomId } = await setup("st-cancel");
    const upcoming = (await tenantsIn(org, freeRoomId, addDays(today(), 5))).people[0]!;
    await cancelStay(owner, upcoming.occupancyIds[0]!);
    expect(await stayRow(upcoming.tenancyId)).toBeNull();
    expect(await occupanciesOf(upcoming.memberId)).toEqual([]);
    expect(await actorForMember({ orgId: org.orgId, userId: upcoming.userId, memberId: upcoming.memberId, role: "tenant" })).toBeNull();
  });

  it("keeps the stay for the other occupant, moving its start and first rent to their first day", async () => {
    const { org, owner } = await setup("st-cancel-one");
    const shared = await insertRoom(db(), { orgId: org.orgId, kosId: org.kosId, maxOccupants: 2 });
    const first = (await tenantsIn(org, shared.roomId, addDays(today(), 5))).people[0]!;
    const second = await insertMember(org.orgId, "tenant", "later");
    await db()
      .insert(occupancy)
      .values({ orgId: org.orgId, roomId: shared.roomId, tenancyId: first.tenancyId, memberId: second.memberId, startsOn: addDays(today(), 9) });

    await cancelStay(owner, first.occupancyIds[0]!);
    expect((await stayRow(first.tenancyId))!.startsOn).toBe(addDays(today(), 9));
    const rents = await db().select().from(tenancyRent).where(eq(tenancyRent.tenancyId, first.tenancyId));
    expect(rents).toMatchObject([{ fromDate: addDays(today(), 9), reason: "start", amount: 1_350_000 }]);
  });

  it("refuses a stay that has started, and one a booked move starts", async () => {
    const { org, owner, tenant, freeRoomId } = await setup("st-cancel-checks");
    expect((await refusal(cancelStay(owner, org.occupancyId))).code).toBe("stay-started");
    const { requestId } = await createMoveRequest(tenant, { toRoomId: freeRoomId });
    await approveMoveRequest(owner, requestId, { moveOn: addDays(today(), 4) });
    const moved = (await occupanciesOf(org.tenantMemberId)).at(-1)!;
    expect((await refusal(cancelStay(owner, moved.id))).code).toBe("move-booked");
  });
});
