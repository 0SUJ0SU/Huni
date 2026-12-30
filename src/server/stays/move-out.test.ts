import { eq } from "drizzle-orm";
import { afterAll, describe, expect, it } from "vitest";
import { addDays, todayIn } from "@/lib/dates";
import { getAdminDb } from "@/server/db/admin-client";
import { kos, moveOutNotice } from "@/server/db/schema/huni";
import { NotAllowed } from "@/server/errors";
import { actorsOf } from "../../../tests/helpers/actors";
import { createTestOrg, deleteTestOrgs, insertRoom } from "../../../tests/helpers/orgs";
import { occupanciesOf, refusal, requestRow, stayRow, tenantsIn, updatesFor } from "../../../tests/helpers/stays";
import { updatesOf } from "../notifications/read";
import { approveMoveRequest, createMoveRequest } from "./move-requests";
import { moveTenant } from "./stays";
import { cancelMoveOutNotice, confirmMoveOutNotice, sendMoveOutNotice, withdrawMoveOutNotice } from "./move-out";

afterAll(deleteTestOrgs);

const db = () => getAdminDb();
const today = () => todayIn("Asia/Jakarta");

async function setup(label: string) {
  const org = await createTestOrg(label);
  return { org, ...(await actorsOf(org)) };
}

async function noticeRow(noticeId: string) {
  const [row] = await db().select().from(moveOutNotice).where(eq(moveOutNotice.id, noticeId));
  return row!;
}

describe("sendMoveOutNotice()", () => {
  it("takes a last day from the notice period on, tells the owner, and withdraws a waiting move request", async () => {
    const { org, tenant } = await setup("mo-send");
    await db().update(kos).set({ noticePeriodDays: 14 }).where(eq(kos.id, org.kosId));
    const full = await insertRoom(db(), { orgId: org.orgId, kosId: org.kosId });
    await tenantsIn(org, full.roomId, addDays(today(), -5));
    const request = await createMoveRequest(tenant, { toRoomId: full.roomId });

    const early = await refusal(sendMoveOutNotice(tenant, { lastDay: addDays(today(), 13) }));
    expect(early).toEqual({ code: "too-soon", params: { earliest: addDays(today(), 14) } });

    const { noticeId } = await sendMoveOutNotice(tenant, { lastDay: addDays(today(), 14), reason: "new_job" });
    expect(await noticeRow(noticeId)).toMatchObject({
      memberId: org.tenantMemberId,
      occupancyId: org.occupancyId,
      lastDay: addDays(today(), 14),
      reason: "new_job",
      status: "sent",
    });
    expect((await requestRow(request.requestId)).status).toBe("withdrawn");
    const [update] = await updatesFor(org.ownerMemberId, "moveOut.sent");
    expect(update!.params).toEqual({ noticeId, memberId: org.tenantMemberId, lastDay: addDays(today(), 14) });
  });

  it("allows one open notice, refuses an unknown reason, and is the tenant's own action", async () => {
    const { owner, tenant } = await setup("mo-one");
    await sendMoveOutNotice(tenant, { lastDay: addDays(today(), 40) });
    expect((await refusal(sendMoveOutNotice(tenant, { lastDay: addDays(today(), 50) }))).code).toBe("notice-open");
    expect((await refusal(sendMoveOutNotice(tenant, { lastDay: addDays(today(), 50), reason: "bored" as never }))).code).toBe("invalid");
    await expect(sendMoveOutNotice(owner, { lastDay: addDays(today(), 40) })).rejects.toBeInstanceOf(NotAllowed);
  });

  it("undoes the tenant's own approved move, once they've been told it does", async () => {
    const { org, owner, tenant } = await setup("mo-moving");
    const free = await insertRoom(db(), { orgId: org.orgId, kosId: org.kosId });
    const { requestId } = await createMoveRequest(tenant, { toRoomId: free.roomId });
    const { tenancyId } = await approveMoveRequest(owner, requestId, { moveOn: addDays(today(), 10) });
    const lastDay = addDays(today(), 40);

    const untold = await refusal(sendMoveOutNotice(tenant, { lastDay }));
    expect(untold.code).toBe("move-just-approved");
    expect((await requestRow(requestId)).status).toBe("approved");

    const { noticeId } = await sendMoveOutNotice(tenant, { lastDay, cancelsMove: true });
    expect((await requestRow(requestId)).status).toBe("withdrawn");
    const [update] = await updatesFor(org.ownerMemberId, "moveOut.sent");
    expect(update!.params).toEqual({ noticeId, memberId: org.tenantMemberId, lastDay, moveRoomId: free.roomId, moveOn: addDays(today(), 10), withMemberId: null });
    expect(await stayRow(tenancyId)).toBeNull();
    expect(await occupanciesOf(org.tenantMemberId)).toMatchObject([{ roomId: org.roomId, endsOn: null }]);
    expect((await stayRow(org.tenancyId))!.endsOn).toBeNull();
    await confirmMoveOutNotice(owner, noticeId);
    expect((await stayRow(org.tenancyId))!.endsOn).toBe(lastDay);
  });

  it("cancels a shared approved move for both, and the roommate stays on and hears", async () => {
    const { org, owner } = await setup("mo-moving-two");
    const db2 = { orgId: org.orgId, kosId: org.kosId, maxOccupants: 2 };
    const from = await insertRoom(db(), db2);
    const to = await insertRoom(db(), db2);
    const { tenancyId, people } = await tenantsIn(org, from.roomId, addDays(today(), -30), 2);
    const [a, b] = people;
    const { requestId } = await createMoveRequest(await a!.actor(), { toRoomId: to.roomId, withMemberId: b!.memberId });
    const moveOn = addDays(today(), 10);
    await approveMoveRequest(owner, requestId, { moveOn });

    // The one who didn't ask can give notice too.
    const lastDay = addDays(today(), 40);
    const { noticeId } = await sendMoveOutNotice(await b!.actor(), { lastDay, cancelsMove: true });
    expect(await occupanciesOf(a!.memberId)).toMatchObject([{ roomId: from.roomId, endsOn: null }]);
    expect((await updatesFor(a!.memberId, "moveRequest.decided")).map((u) => u.params)).toContainEqual({ requestId, toRoomId: to.roomId, outcome: "cancelled", moveOn });
    const [sent] = await updatesOf(owner);
    expect(sent).toMatchObject({ kind: "moveOut.sent", params: { moveRoomId: to.roomId, moveOn, withMemberId: a!.memberId } });
    expect(sent!.names.moveRoom).toBeTruthy();
    expect(sent!.names.roommate).toBeTruthy();

    await confirmMoveOutNotice(owner, noticeId);
    expect(await occupanciesOf(b!.memberId)).toMatchObject([{ endsOn: lastDay }]);
    expect(await occupanciesOf(a!.memberId)).toMatchObject([{ endsOn: null }]);
    expect((await stayRow(tenancyId))!.endsOn).toBeNull();
  });

  it("leaves the approved move alone when the old room has been booked since", async () => {
    const { org, owner, tenant } = await setup("mo-moving-booked");
    const free = await insertRoom(db(), { orgId: org.orgId, kosId: org.kosId });
    const { requestId } = await createMoveRequest(tenant, { toRoomId: free.roomId });
    await approveMoveRequest(owner, requestId, { moveOn: addDays(today(), 10) });
    await tenantsIn(org, org.roomId, addDays(today(), 12));
    const refused = await refusal(sendMoveOutNotice(tenant, { lastDay: addDays(today(), 40), cancelsMove: true }));
    expect(refused.code).toBe("move-approved");
    expect((await requestRow(requestId)).status).toBe("approved");
  });

  it("is refused while a move the owner made is booked", async () => {
    const { org, owner, tenant } = await setup("mo-owner-move");
    const free = await insertRoom(db(), { orgId: org.orgId, kosId: org.kosId });
    const { requestId } = await moveTenant(owner, org.occupancyId, { toRoomId: free.roomId, moveOn: addDays(today(), 10) });
    const refused = await refusal(sendMoveOutNotice(tenant, { lastDay: addDays(today(), 40), cancelsMove: true }));
    expect(refused.code).toBe("move-approved");
    expect(String(refused.params.owner)).toContain("owner");
    expect(await requestRow(requestId)).toMatchObject({ status: "approved", byOwner: true });
  });
});

describe("withdrawMoveOutNotice()", () => {
  it("withdraws a sent notice and tells the owner", async () => {
    const { org, tenant } = await setup("mo-withdraw");
    const { noticeId } = await sendMoveOutNotice(tenant, { lastDay: addDays(today(), 40) });
    await withdrawMoveOutNotice(tenant, noticeId);
    expect((await noticeRow(noticeId)).status).toBe("withdrawn");
    expect((await updatesFor(org.ownerMemberId, "moveOut.withdrawn"))[0]!.params).toEqual({ noticeId, memberId: org.tenantMemberId });
  });

  it("refuses once the owner has confirmed it, naming the owner", async () => {
    const { owner, tenant } = await setup("mo-withdraw-late");
    const { noticeId } = await sendMoveOutNotice(tenant, { lastDay: addDays(today(), 40) });
    await confirmMoveOutNotice(owner, noticeId);
    const refused = await refusal(withdrawMoveOutNotice(tenant, noticeId));
    expect(refused.code).toBe("notice-confirmed");
    expect(String(refused.params.owner)).toContain("owner");
    expect((await noticeRow(noticeId)).status).toBe("confirmed");
  });
  it("lets one of a withdraw and a confirm at the same moment win, never both", async () => {
    const { owner, tenant } = await setup("mo-race");
    const { noticeId } = await sendMoveOutNotice(tenant, { lastDay: addDays(today(), 40) });
    const [withdrawn, confirmed] = await Promise.allSettled([withdrawMoveOutNotice(tenant, noticeId), confirmMoveOutNotice(owner, noticeId)]);
    const status = (await noticeRow(noticeId)).status;
    if (status === "confirmed") {
      expect(withdrawn.status).toBe("rejected");
      expect(confirmed.status).toBe("fulfilled");
    } else {
      expect(status).toBe("withdrawn");
      expect(confirmed.status).toBe("rejected");
    }
  });
});

describe("confirmMoveOutNotice()", () => {
  it("ends the occupancy and the stay on the last day, tells the tenant, and tells the room's waitlist", async () => {
    const { org, owner, tenant } = await setup("mo-confirm");
    const elsewhere = await insertRoom(db(), { orgId: org.orgId, kosId: org.kosId });
    const waiter = (await tenantsIn(org, elsewhere.roomId, addDays(today(), -10))).people[0]!;
    await createMoveRequest(await waiter.actor(), { toRoomId: org.roomId });
    const lastDay = addDays(today(), 40);
    const { noticeId } = await sendMoveOutNotice(tenant, { lastDay });

    await confirmMoveOutNotice(owner, noticeId);
    expect(await noticeRow(noticeId)).toMatchObject({ status: "confirmed", confirmedBy: owner.memberId, lastDay });
    expect((await occupanciesOf(org.tenantMemberId))[0]!.endsOn).toBe(lastDay);
    expect((await stayRow(org.tenancyId))!.endsOn).toBe(lastDay);
    expect((await updatesFor(org.tenantMemberId, "moveOut.confirmed"))[0]!.params).toEqual({ noticeId, lastDay });
    expect((await updatesFor(waiter.memberId, "room.freed"))[0]!.params).toEqual({ roomId: org.roomId, freeFrom: addDays(lastDay, 1) });
  });

  it("confirms another date, and changes it when confirmed again", async () => {
    const { org, owner, tenant } = await setup("mo-confirm-date");
    const { noticeId } = await sendMoveOutNotice(tenant, { lastDay: addDays(today(), 40) });
    await confirmMoveOutNotice(owner, noticeId, { lastDay: addDays(today(), 45) });
    await confirmMoveOutNotice(owner, noticeId, { lastDay: addDays(today(), 50) });
    expect((await noticeRow(noticeId)).lastDay).toBe(addDays(today(), 50));
    expect((await stayRow(org.tenancyId))!.endsOn).toBe(addDays(today(), 50));
  });

  it("is the owner's", async () => {
    const { caretaker, tenant } = await setup("mo-confirm-who");
    const { noticeId } = await sendMoveOutNotice(tenant, { lastDay: addDays(today(), 40) });
    await expect(confirmMoveOutNotice(tenant, noticeId)).rejects.toBeInstanceOf(NotAllowed);
    await expect(confirmMoveOutNotice(caretaker, noticeId)).rejects.toBeInstanceOf(NotAllowed);
  });
});

describe("cancelMoveOutNotice()", () => {
  it("cancels a confirmed notice: the tenant stays on and hears", async () => {
    const { org, owner, tenant } = await setup("mo-cancel");
    const { noticeId } = await sendMoveOutNotice(tenant, { lastDay: addDays(today(), 40) });
    expect((await refusal(cancelMoveOutNotice(owner, noticeId))).code).toBe("notice-not-confirmed");
    await confirmMoveOutNotice(owner, noticeId);

    await cancelMoveOutNotice(owner, noticeId);
    expect((await noticeRow(noticeId)).status).toBe("cancelled");
    expect((await occupanciesOf(org.tenantMemberId))[0]!.endsOn).toBeNull();
    expect((await stayRow(org.tenancyId))!.endsOn).toBeNull();
    expect((await updatesFor(org.tenantMemberId, "moveOut.cancelled"))[0]!.params).toEqual({ noticeId });
  });

  it("refuses while an approved move into the room depends on it", async () => {
    const { org, owner, tenant } = await setup("mo-cancel-move");
    const lastDay = addDays(today(), 40);
    const { noticeId } = await sendMoveOutNotice(tenant, { lastDay });
    await confirmMoveOutNotice(owner, noticeId);
    const elsewhere = await insertRoom(db(), { orgId: org.orgId, kosId: org.kosId });
    const mover = (await tenantsIn(org, elsewhere.roomId, addDays(today(), -10))).people[0]!;
    const { requestId } = await createMoveRequest(await mover.actor(), { toRoomId: org.roomId });
    await approveMoveRequest(owner, requestId, { moveOn: addDays(lastDay, 1) });

    expect(await refusal(cancelMoveOutNotice(owner, noticeId))).toEqual({ code: "move-depends", params: { requestId } });
  });

  it("refuses when a stay has been booked in the room after the last day", async () => {
    const { org, owner, tenant } = await setup("mo-cancel-booked");
    const lastDay = addDays(today(), 40);
    const { noticeId } = await sendMoveOutNotice(tenant, { lastDay });
    await confirmMoveOutNotice(owner, noticeId);
    await tenantsIn(org, org.roomId, addDays(lastDay, 1));
    expect((await refusal(cancelMoveOutNotice(owner, noticeId))).code).toBe("room-booked");
    expect((await occupanciesOf(org.tenantMemberId))[0]!.endsOn).toBe(lastDay);
  });
});
