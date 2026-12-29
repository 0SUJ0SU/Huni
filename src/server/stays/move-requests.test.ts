import { eq } from "drizzle-orm";
import { afterAll, describe, expect, it } from "vitest";
import { addDays, todayIn } from "@/lib/dates";
import { getAdminDb } from "@/server/db/admin-client";
import { inviteCode, moveOutNotice, occupancy, room, tenancyRent } from "@/server/db/schema/huni";
import { NotAllowed } from "@/server/errors";
import { createTenantInvite, revokeInvite } from "@/server/invites/invites";
import { updateRoom } from "@/server/rooms/rooms";
import { actorsOf } from "../../../tests/helpers/actors";
import { createTestOrg, deleteTestOrgs, insertRoom, testInviteCode } from "../../../tests/helpers/orgs";
import { occupanciesOf, refusal, requestRow, stayRow, tenantsIn, updatesFor } from "../../../tests/helpers/stays";
import { moveRequestDetail, moveTargets } from "./read";
import { endStay, moveTenant } from "./stays";
import { approveMoveRequest, cancelMove, createMoveRequest, declineMoveRequest, withdrawMoveRequest } from "./move-requests";

afterAll(deleteTestOrgs);

const db = () => getAdminDb();
const today = () => todayIn("Asia/Jakarta");

/** An org whose tenant lives in 7B, with a free room 2C and an occupied room 3A. */
async function setup(label: string) {
  const org = await createTestOrg(label);
  const actors = await actorsOf(org);
  const free = await insertRoom(db(), { orgId: org.orgId, kosId: org.kosId, name: "2C" });
  const taken = await insertRoom(db(), { orgId: org.orgId, kosId: org.kosId, name: "3A" });
  const living = await tenantsIn(org, taken.roomId, addDays(today(), -60));
  return { org, ...actors, freeRoomId: free.roomId, takenRoomId: taken.roomId, takenStay: living };
}

describe("createMoveRequest()", () => {
  it("sends a request for a free room to the owner, and puts one for a taken room on its waitlist in order", async () => {
    const { org, tenant, freeRoomId, takenRoomId } = await setup("mr-create");
    const toFree = await createMoveRequest(tenant, { toRoomId: freeRoomId });
    expect(toFree.status).toBe("pending");
    await withdrawMoveRequest(tenant, toFree.requestId);

    const first = await createMoveRequest(tenant, { toRoomId: takenRoomId });
    expect(first.status).toBe("waiting");
    const other = (await tenantsIn(org, freeRoomId, addDays(today(), -5))).people[0]!;
    const second = await createMoveRequest(await other.actor(), { toRoomId: takenRoomId });
    expect(second.status).toBe("waiting");
    expect((await requestRow(first.requestId)).position).toBe(1);
    expect((await requestRow(second.requestId)).position).toBe(2);
    expect(await requestRow(first.requestId)).toMatchObject({ memberId: org.tenantMemberId, fromRoomId: org.roomId, toRoomId: takenRoomId });
  });

  it("counts a room with an open tenant code as taken", async () => {
    const { org, owner, tenant, freeRoomId } = await setup("mr-code");
    await db()
      .insert(inviteCode)
      .values({
        orgId: org.orgId,
        kind: "tenant",
        kosId: org.kosId,
        roomId: freeRoomId,
        code: testInviteCode(),
        moveInOn: today(),
        createdBy: owner.memberId,
      });
    expect((await createMoveRequest(tenant, { toRoomId: freeRoomId })).status).toBe("waiting");
  });

  it("allows one open request per tenant", async () => {
    const { tenant, freeRoomId, takenRoomId } = await setup("mr-one");
    await createMoveRequest(tenant, { toRoomId: takenRoomId });
    expect((await refusal(createMoveRequest(tenant, { toRoomId: freeRoomId }))).code).toBe("request-open");
  });

  it("refuses the room they live in, two people for a room for one, and a partner who isn't sharing", async () => {
    const { org, freeRoomId, takenRoomId, takenStay, tenant } = await setup("mr-checks");
    expect((await refusal(createMoveRequest(tenant, { toRoomId: org.roomId }))).code).toBe("same-room");
    expect((await refusal(createMoveRequest(tenant, { toRoomId: freeRoomId, withMemberId: takenStay.people[0]!.memberId }))).code).toBe(
      "not-sharing",
    );

    const shared = await insertRoom(db(), { orgId: org.orgId, kosId: org.kosId, name: "5A", maxOccupants: 2 });
    const pair = await tenantsIn(org, shared.roomId, addDays(today(), -10), 2);
    const [a, b] = pair.people;
    expect((await refusal(createMoveRequest(await a!.actor(), { toRoomId: freeRoomId, withMemberId: b!.memberId }))).params).toEqual({
      room: "2C",
    });
    expect((await createMoveRequest(await a!.actor(), { toRoomId: takenRoomId })).status).toBe("waiting");
  });

  it("refuses while a move-out notice is waiting for the owner", async () => {
    const { org, tenant, freeRoomId } = await setup("mr-notice");
    await db()
      .insert(moveOutNotice)
      .values({ orgId: org.orgId, memberId: org.tenantMemberId, occupancyId: org.occupancyId, lastDay: addDays(today(), 40) });
    expect((await refusal(createMoveRequest(tenant, { toRoomId: freeRoomId }))).code).toBe("notice-open");
  });

  it("is a current tenant's own action", async () => {
    const { owner, caretaker, freeRoomId } = await setup("mr-who");
    await expect(createMoveRequest(owner, { toRoomId: freeRoomId })).rejects.toBeInstanceOf(NotAllowed);
    await expect(createMoveRequest(caretaker, { toRoomId: freeRoomId })).rejects.toBeInstanceOf(NotAllowed);
  });
});

describe("approveMoveRequest()", () => {
  it("books the move: the old stay ends the day before, a new one starts at the room's price, and the tenant hears", async () => {
    const { org, owner, tenant, freeRoomId } = await setup("mr-approve");
    const { requestId } = await createMoveRequest(tenant, { toRoomId: freeRoomId });
    const moveOn = addDays(today(), 10);
    const { tenancyId } = await approveMoveRequest(owner, requestId, { moveOn });

    expect(await requestRow(requestId)).toMatchObject({ status: "approved", moveOn, decidedBy: owner.memberId });
    const [old, next] = await occupanciesOf(org.tenantMemberId);
    expect(old).toMatchObject({ roomId: org.roomId, endsOn: addDays(moveOn, -1) });
    expect(next).toMatchObject({ roomId: freeRoomId, tenancyId, startsOn: moveOn, endsOn: null });
    expect((await stayRow(org.tenancyId))!.endsOn).toBe(addDays(moveOn, -1));
    const rents = await db().select().from(tenancyRent).where(eq(tenancyRent.tenancyId, tenancyId));
    expect(rents).toMatchObject([{ fromDate: moveOn, amount: 1_350_000, reason: "start", createdBy: owner.memberId }]);
    const [update] = await updatesFor(org.tenantMemberId, "moveRequest.decided");
    expect(update!.params).toEqual({ requestId, toRoomId: freeRoomId, outcome: "approved", moveOn });
  });

  it("tells the old room's waitlist it's free, and sends other pending requests for the new room back to waiting", async () => {
    const { org, owner, tenant, freeRoomId, takenStay } = await setup("mr-freed");
    const waiter = takenStay.people[0]!;
    const waiting = await createMoveRequest(await waiter.actor(), { toRoomId: org.roomId });
    const { requestId } = await createMoveRequest(tenant, { toRoomId: freeRoomId });
    const rival = (await tenantsIn(org, (await insertRoom(db(), { orgId: org.orgId, kosId: org.kosId })).roomId, addDays(today(), -3)))
      .people[0]!;
    const rivalRequest = await createMoveRequest(await rival.actor(), { toRoomId: freeRoomId });
    expect(rivalRequest.status).toBe("pending");

    const moveOn = addDays(today(), 5);
    await approveMoveRequest(owner, requestId, { moveOn });
    const [freed] = await updatesFor(waiter.memberId, "room.freed");
    expect(freed!.params).toEqual({ roomId: org.roomId, freeFrom: moveOn });
    expect((await requestRow(waiting.requestId)).status).toBe("waiting");
    expect((await requestRow(rivalRequest.requestId)).status).toBe("waiting");
  });

  it("keeps the stay when only one of two moves", async () => {
    const { org, owner, freeRoomId } = await setup("mr-one-of-two");
    const shared = await insertRoom(db(), { orgId: org.orgId, kosId: org.kosId, name: "5A", maxOccupants: 2 });
    const pair = await tenantsIn(org, shared.roomId, addDays(today(), -30), 2);
    const alone = await createMoveRequest(await pair.people[0]!.actor(), { toRoomId: freeRoomId });
    await approveMoveRequest(owner, alone.requestId, { moveOn: addDays(today(), 3) });
    expect((await stayRow(pair.tenancyId))!.endsOn).toBeNull();
  });

  it("moves two people together, ending their stay", async () => {
    const { org, owner } = await setup("mr-pair");
    const shared = await insertRoom(db(), { orgId: org.orgId, kosId: org.kosId, name: "5A", maxOccupants: 2 });
    const big = await insertRoom(db(), { orgId: org.orgId, kosId: org.kosId, name: "6A", maxOccupants: 2 });
    const pair = await tenantsIn(org, shared.roomId, addDays(today(), -30), 2);
    const [a, b] = pair.people;
    const together = await createMoveRequest(await a!.actor(), { toRoomId: big.roomId, withMemberId: b!.memberId });
    const { tenancyId } = await approveMoveRequest(owner, together.requestId, { moveOn: addDays(today(), 3) });
    expect((await stayRow(pair.tenancyId))!.endsOn).toBe(addDays(today(), 2));
    expect((await occupanciesOf(b!.memberId)).at(-1)).toMatchObject({ tenancyId, startsOn: addDays(today(), 3) });
    expect(await updatesFor(b!.memberId, "moveRequest.decided")).toHaveLength(1);
  });

  it("refuses when the room has filled since, and puts the request back on the waitlist", async () => {
    const { org, owner, tenant, freeRoomId } = await setup("mr-filled");
    const { requestId } = await createMoveRequest(tenant, { toRoomId: freeRoomId });
    await tenantsIn(org, freeRoomId, addDays(today(), 20));

    expect((await refusal(approveMoveRequest(owner, requestId, { moveOn: addDays(today(), 5) }))).code).toBe("room-taken");
    expect((await requestRow(requestId)).status).toBe("waiting");
    expect((await occupanciesOf(org.tenantMemberId))[0]!.endsOn).toBeNull();
  });

  it("refuses a room under repair, marked Reserved or held by an open code, as Move a tenant does, and keeps the request open", async () => {
    const { org, owner, tenant, freeRoomId } = await setup("mr-held");
    const { requestId } = await createMoveRequest(tenant, { toRoomId: freeRoomId });
    const moveOn = addDays(today(), 5);
    const both = async () => {
      const approved = await refusal(approveMoveRequest(owner, requestId, { moveOn }));
      const moved = await refusal(moveTenant(owner, org.occupancyId, { toRoomId: freeRoomId, moveOn }));
      expect(moved).toEqual(approved);
      return approved.code;
    };
    const now = async () => (await moveRequestDetail(owner, requestId)).toRoomNow;
    const set = (status: "vacant" | "reserved" | "maintenance") => updateRoom(owner, freeRoomId, { status });

    await set("maintenance");
    expect([await now(), await both()]).toEqual(["maintenance", "room-under-repair"]);
    await set("reserved");
    expect([await now(), await both()]).toEqual(["reserved", "room-reserved"]);
    expect((await requestRow(requestId)).status).toBe("pending");

    await set("vacant");
    const { inviteId } = await createTenantInvite(owner, freeRoomId, { moveInOn: moveOn });
    expect([await now(), await both()]).toEqual(["code", "room-code-held"]);
    expect((await requestRow(requestId)).status).toBe("waiting");

    await revokeInvite(owner, inviteId);
    expect(await now()).toBe("vacant");
    await approveMoveRequest(owner, requestId, { moveOn });
    expect(await now()).toBe("upcoming");
  });

  it("ignores a Reserved left from before someone moved in, since it doesn't show and can't be changed", async () => {
    const { org, owner, tenant, takenRoomId } = await setup("mr-stale-reserved");
    await getAdminDb().update(room).set({ status: "reserved" }).where(eq(room.id, takenRoomId));
    const { requestId } = await createMoveRequest(tenant, { toRoomId: takenRoomId });
    expect((await moveRequestDetail(owner, requestId)).toRoomNow).toBe("occupied");
    const [living] = await getAdminDb().select().from(occupancy).where(eq(occupancy.roomId, takenRoomId));
    await endStay(owner, living!.id, { lastDay: addDays(today(), 3) });
    expect((await moveTargets(owner, org.kosId, org.roomId)).map((r) => r.id)).toContain(takenRoomId);
    await approveMoveRequest(owner, requestId, { moveOn: addDays(today(), 4) });
    expect((await requestRow(requestId)).status).toBe("approved");
  });

  it("refuses a date in the past, a closed request, and anyone but the owner", async () => {
    const { owner, caretaker, tenant, freeRoomId } = await setup("mr-approve-checks");
    const { requestId } = await createMoveRequest(tenant, { toRoomId: freeRoomId });
    expect((await refusal(approveMoveRequest(owner, requestId, { moveOn: addDays(today(), -1) }))).code).toBe("date-in-past");
    await expect(approveMoveRequest(caretaker, requestId, { moveOn: today() })).rejects.toBeInstanceOf(NotAllowed);
    await expect(approveMoveRequest(tenant, requestId, { moveOn: today() })).rejects.toBeInstanceOf(NotAllowed);
    await declineMoveRequest(owner, requestId);
    expect((await refusal(approveMoveRequest(owner, requestId, { moveOn: today() }))).code).toBe("request-closed");
  });
});

describe("declineMoveRequest() and withdrawMoveRequest()", () => {
  it("declines with an Update to the tenant", async () => {
    const { org, owner, tenant, takenRoomId } = await setup("mr-decline");
    const { requestId } = await createMoveRequest(tenant, { toRoomId: takenRoomId });
    await declineMoveRequest(owner, requestId);
    expect(await requestRow(requestId)).toMatchObject({ status: "declined", decidedBy: owner.memberId });
    const [update] = await updatesFor(org.tenantMemberId, "moveRequest.decided");
    expect(update!.params).toMatchObject({ outcome: "declined", moveOn: null });
  });

  it("lets the tenant withdraw a waiting request, but not an approved one", async () => {
    const { owner, tenant, freeRoomId, takenRoomId } = await setup("mr-withdraw");
    const waiting = await createMoveRequest(tenant, { toRoomId: takenRoomId });
    await withdrawMoveRequest(tenant, waiting.requestId);
    expect((await requestRow(waiting.requestId)).status).toBe("withdrawn");

    const pending = await createMoveRequest(tenant, { toRoomId: freeRoomId });
    await approveMoveRequest(owner, pending.requestId, { moveOn: addDays(today(), 4) });
    const refused = await refusal(withdrawMoveRequest(tenant, pending.requestId));
    expect(refused.code).toBe("move-approved");
    expect(String(refused.params.owner)).toContain("owner");
  });
});

describe("cancelMove()", () => {
  it("undoes an approved move before its date: the new stay goes and the old one is open again", async () => {
    const { org, owner, tenant, freeRoomId } = await setup("mr-cancel");
    const { requestId } = await createMoveRequest(tenant, { toRoomId: freeRoomId });
    const moveOn = addDays(today(), 7);
    const { tenancyId } = await approveMoveRequest(owner, requestId, { moveOn });

    await cancelMove(owner, requestId);
    const updates = await updatesFor(org.tenantMemberId, "moveRequest.decided");
    expect(updates.map((u) => u.params)).toContainEqual({ requestId, toRoomId: freeRoomId, outcome: "cancelled", moveOn });
    expect(await stayRow(tenancyId)).toBeNull();
    expect(await occupanciesOf(org.tenantMemberId)).toMatchObject([{ roomId: org.roomId, endsOn: null }]);
    expect((await stayRow(org.tenancyId))!.endsOn).toBeNull();
    expect((await requestRow(requestId)).status).toBe("declined");
  });

  it("refuses once the old room has been booked by someone else", async () => {
    const { org, owner, tenant, freeRoomId } = await setup("mr-cancel-booked");
    const { requestId } = await createMoveRequest(tenant, { toRoomId: freeRoomId });
    await approveMoveRequest(owner, requestId, { moveOn: addDays(today(), 7) });
    await tenantsIn(org, org.roomId, addDays(today(), 10));
    expect((await refusal(cancelMove(owner, requestId))).code).toBe("room-booked");
  });

  it("refuses on or after the move date", async () => {
    const { owner, tenant, freeRoomId } = await setup("mr-cancel-late");
    const { requestId } = await createMoveRequest(tenant, { toRoomId: freeRoomId });
    await approveMoveRequest(owner, requestId, { moveOn: today() });
    expect((await refusal(cancelMove(owner, requestId))).code).toBe("move-started");
  });
});
