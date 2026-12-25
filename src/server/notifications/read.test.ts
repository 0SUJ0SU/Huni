import { eq } from "drizzle-orm";
import { afterAll, describe, expect, it } from "vitest";
import { addDays, todayIn } from "@/lib/dates";
import { actorsOf } from "../../../tests/helpers/actors";
import { createTestOrg, deleteTestOrgs, insertRoom } from "../../../tests/helpers/orgs";
import "../../../tests/helpers/stays";
import { getAdminDb } from "../db/admin-client";
import { memberProfile, notification } from "../db/schema/huni";
import { cancelMoveOutNotice, confirmMoveOutNotice, sendMoveOutNotice } from "../stays/move-out";
import { moveTenant } from "../stays/stays";
import { unreadUpdates, UPDATES_DAYS, updatesOf } from "./read";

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
    expect(await unreadUpdates(tenant)).toBe(1);
  });
});
