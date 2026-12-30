import { eq } from "drizzle-orm";
import { afterAll, describe, expect, it } from "vitest";
import { addDays, todayIn } from "@/lib/dates";
import { actorOf, actorsOf } from "../../../tests/helpers/actors";
import { createTestOrg, deleteTestOrgs, insertRoom } from "../../../tests/helpers/orgs";
import "../../../tests/helpers/stays";
import { rupiah } from "@/i18n/format";
import { caretakerDetail } from "../caretakers/read";
import { removeCaretaker } from "../caretakers/caretakers";
import { getAdminDb } from "../db/admin-client";
import { kos, memberProfile, notification, occupancy, room } from "../db/schema/huni";
import type { Actor } from "../permissions/can";
import { tenantRoomDetail } from "../rooms/browse";
import { noticeDetail } from "../stays/read";
import { tenantDetail } from "../tenants/read";
import { tenantStay } from "../tenants/stay";
import { inboxCount } from "../todo/inbox-count";
import { cancelMoveOutNotice, confirmMoveOutNotice, sendMoveOutNotice } from "../stays/move-out";
import { endStay, moveTenant } from "../stays/stays";
import { NOTIFICATION_KINDS, type NotificationKind, type NotificationParams } from "./notify";
import { markUpdatesRead, type Opens, UPDATES_DAYS, updatesOf } from "./read";

afterAll(deleteTestOrgs);

const db = () => getAdminDb();
const today = () => todayIn("Asia/Jakarta");

describe("updatesOf on Neon", () => {
  it("gives each member their own, newest first, with names as they are now", async () => {
    const org = await createTestOrg("updates");
    const { owner, caretaker, tenant } = await actorsOf(org);
    const { noticeId } = await sendMoveOutNotice(tenant, { lastDay: addDays(today(), 30) });
    await confirmMoveOutNotice(owner, noticeId);
    await cancelMoveOutNotice(owner, noticeId);
    const { roomId } = await insertRoom(db(), { orgId: org.orgId, kosId: org.kosId, name: "2C" });
    await moveTenant(owner, org.occupancyId, { toRoomId: roomId, moveOn: addDays(today(), 3) });
    await db().update(memberProfile).set({ displayName: "Rani Pratiwi" }).where(eq(memberProfile.memberId, org.tenantMemberId));

    const mine = await updatesOf(tenant);
    expect(mine.map((u) => [u.kind, u.names.room, u.names.fromRoom, u.unread])).toEqual([
      ["stay.moved", "2C", "7B", true],
      ["moveOut.cancelled", "7B", null, true],
      ["moveOut.confirmed", "7B", null, true],
    ]);
    expect(await updatesOf(owner)).toMatchObject([{ kind: "moveOut.sent", names: { person: "Rani Pratiwi", room: "7B" }, timeZone: "Asia/Jakarta" }]);
    expect(await updatesOf(caretaker)).toEqual([]);
  });

  it("counts unread ones, and leaves out old ones and kinds it doesn't know", async () => {
    const org = await createTestOrg("updates-unread");
    const { tenant } = await actorsOf(org);
    const row = { orgId: org.orgId, memberId: org.tenantMemberId, kosId: org.kosId, kind: "room.freed", params: { roomId: org.roomId, freeFrom: today() } };
    await db().insert(notification).values([
      row,
      { ...row, readAt: new Date() },
      { ...row, createdAt: new Date(Date.now() - (UPDATES_DAYS + 1) * 86_400_000) },
      { ...row, kind: "not.a.kind" },
    ]);
    expect((await updatesOf(tenant)).map((u) => u.unread).sort()).toEqual([false, true]);
    expect(await inboxCount(tenant)).toEqual({ todo: 0, unread: 1, fresh: 1 });
  });

  it("marks only your own read, and never someone else's or another org's", async () => {
    const [org, other] = await Promise.all([createTestOrg("updates-read"), createTestOrg("updates-other")]);
    const [mine, theirs] = await Promise.all([actorsOf(org), actorsOf(other)]);
    const row = (o: typeof org, memberId: string) => ({ orgId: o.orgId, memberId, kosId: o.kosId, kind: "room.freed", params: { roomId: o.roomId, freeFrom: today() } });
    const rows = await db()
      .insert(notification)
      .values([row(org, org.tenantMemberId), row(org, org.ownerMemberId), row(other, other.tenantMemberId)])
      .returning({ id: notification.id });
    const ids = rows.map((r) => r.id);

    expect((await updatesOf(mine.tenant)).map((u) => u.id)).toEqual([ids[0]]);
    await markUpdatesRead(mine.tenant, ids);
    expect(await updatesOf(mine.tenant)).toMatchObject([{ id: ids[0], unread: false }]);
    expect(await updatesOf(mine.owner)).toMatchObject([{ id: ids[1], unread: true }]);
    expect(await updatesOf(theirs.tenant)).toMatchObject([{ id: ids[2], unread: true }]);
    await markUpdatesRead(mine.owner, []);
    expect((await inboxCount(mine.owner)).unread).toBe(1);
  });
});

/** Opens what a row opens with that screen's own reader, which throws when it would refuse. */
async function open(actor: Actor, opens: Opens): Promise<unknown> {
  if (!opens) return null;
  switch (opens.screen) {
    case "tenant":
      return tenantDetail(actor, opens.id);
    case "caretaker":
      return caretakerDetail(actor, opens.id);
    case "notice":
      return noticeDetail(actor, opens.id);
    case "room":
      return tenantRoomDetail(actor, opens.id);
    case "home":
      return tenantStay(actor);
  }
}

describe("what an Update opens, on Neon", () => {
  type Params = { [K in NotificationKind]?: NotificationParams[K] };
  const write = (org: { orgId: string; kosId: string }, memberId: string, params: Params) =>
    db()
      .insert(notification)
      .values(Object.entries(params).map(([kind, p]) => ({ orgId: org.orgId, memberId, kosId: org.kosId, kind, params: p as Record<string, string> })));
  const opened = async (actor: Actor) => Object.fromEntries((await updatesOf(actor)).map((u) => [u.kind, u.opens]));

  it("covers every kind: a screen that lets them in, and nothing once it's gone", async () => {
    const org = await createTestOrg("updates-open");
    const { owner, tenant } = await actorsOf(org);
    const { roomId: free } = await insertRoom(db(), { orgId: org.orgId, kosId: org.kosId, name: "2C", roomTypeId: org.roomTypeId });
    const { noticeId } = await sendMoveOutNotice(tenant, { lastDay: addDays(today(), 30) });
    await confirmMoveOutNotice(owner, noticeId);
    await db().delete(notification).where(eq(notification.orgId, org.orgId));

    const forOwner: Params = {
      "tenant.joined": { memberId: org.tenantMemberId, roomId: org.roomId },
      "caretaker.joined": { memberId: org.caretakerMemberId },
      "moveOut.sent": { noticeId, memberId: org.tenantMemberId, lastDay: today() },
      "moveOut.withdrawn": { noticeId, memberId: org.tenantMemberId },
    };
    const forTenant: Params = {
      "moveRequest.decided": { requestId: "q", toRoomId: free, outcome: "declined", moveOn: null },
      "room.freed": { roomId: free, freeFrom: today() },
      "moveOut.confirmed": { noticeId, lastDay: today() },
      "moveOut.cancelled": { noticeId },
      "stay.moved": { fromRoomId: org.roomId, toRoomId: free, moveOn: today() },
      "stay.ended": { roomId: org.roomId, lastDay: today() },
      "price.changed": { tenancyId: org.tenancyId, roomId: org.roomId, amount: rupiah(1_500_000), fromDate: today() },
    };
    expect([...Object.keys(forOwner), ...Object.keys(forTenant)].sort()).toEqual([...NOTIFICATION_KINDS].sort());
    await write(org, org.ownerMemberId, forOwner);
    await write(org, org.tenantMemberId, forTenant);

    const own = await opened(owner);
    expect(own).toEqual({
      "tenant.joined": { screen: "tenant", id: org.tenantMemberId },
      "caretaker.joined": { screen: "caretaker", id: org.caretakerMemberId },
      "moveOut.sent": { screen: "notice", id: noticeId },
      "moveOut.withdrawn": { screen: "notice", id: noticeId },
    });
    const theirs = await opened(tenant);
    const wanted = { screen: "room", id: free };
    const home = { screen: "home" };
    expect(theirs).toEqual({
      "moveRequest.decided": wanted,
      "room.freed": wanted,
      "moveOut.confirmed": home,
      "moveOut.cancelled": { screen: "room", id: org.roomId },
      "stay.moved": wanted,
      "stay.ended": home,
      "price.changed": { screen: "room", id: org.roomId },
    });
    for (const opens of Object.values(own)) await open(owner, opens);
    for (const opens of Object.values(theirs)) await open(tenant, opens);

    // The wanted room is archived, the caretaker is removed and the tenant left past their 90 days.
    await db().update(room).set({ archivedAt: new Date() }).where(eq(room.id, free));
    await removeCaretaker(owner, org.caretakerMemberId);
    expect(await opened(tenant)).toMatchObject({ "moveRequest.decided": null, "room.freed": null, "stay.moved": null, "stay.ended": home });
    await db().update(occupancy).set({ endsOn: addDays(today(), -91) }).where(eq(occupancy.id, org.occupancyId));
    expect(await opened(owner)).toMatchObject({ "tenant.joined": null, "caretaker.joined": null });
    await expect(tenantDetail(owner, org.tenantMemberId)).rejects.toThrow("Not found");

    // An archived kos has no notices to decide.
    await db().update(kos).set({ archivedAt: new Date() }).where(eq(kos.id, org.kosId));
    expect(await opened(await actorOf(org.orgId, { userId: org.ownerUserId, memberId: org.ownerMemberId }, "owner"))).toMatchObject({ "moveOut.sent": null, "moveOut.withdrawn": null });
  });

  it("lets a former tenant read theirs, opening Home and no rooms, on the last of the 90 days too", async () => {
    const org = await createTestOrg("updates-former");
    const { owner, tenant: before } = await actorsOf(org);
    await write(org, org.tenantMemberId, { "room.freed": { roomId: org.roomId, freeFrom: today() } });
    await endStay(owner, org.occupancyId, { lastDay: today() });
    await db().update(occupancy).set({ endsOn: addDays(today(), -90) }).where(eq(occupancy.id, org.occupancyId));
    const former = await actorOf(org.orgId, { userId: before.userId, memberId: before.memberId }, "tenant");

    expect(former.tenantState).toBe("former");
    expect(await opened(former)).toEqual({ "room.freed": null, "stay.ended": { screen: "home" } });
    await open(former, { screen: "home" });
    expect(await inboxCount(former)).toEqual({ todo: 0, unread: 2, fresh: 2 });
    await markUpdatesRead(former, (await updatesOf(former)).map((u) => u.id));
    expect(await inboxCount(former)).toEqual({ todo: 0, unread: 0, fresh: 0 });
  });
});
