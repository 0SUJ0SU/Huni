import { eq } from "drizzle-orm";
import { afterAll, describe, expect, it } from "vitest";
import { rupiah } from "@/i18n/format";
import { addDays, todayIn } from "@/lib/dates";
import { actorsOf } from "../../../tests/helpers/actors";
import { createTestOrg, deleteTestOrgs, insertRoom } from "../../../tests/helpers/orgs";
import { tenantsIn } from "../../../tests/helpers/stays";
import { getAdminDb } from "../db/admin-client";
import { memberProfile, room, roomType, tenancyRent } from "../db/schema/huni";
import { roomDetail } from "../rooms/detail";
import { roomsTab } from "../shell/rooms";
import { tenantContacts } from "../tenants/contacts";
import { tenantDetail } from "../tenants/read";
import { finishCheck, startCheck } from "./checks";
import { checkDetail, checkFor } from "./read";
import { careToday, checksAhead, checksDue } from "./due";

afterAll(deleteTestOrgs);

const db = () => getAdminDb();
const today = () => todayIn("Asia/Jakarta");

describe("what the caretaker's readers return", () => {
  it("has no price, rent or emergency contact anywhere in it", async () => {
    const org = await createTestOrg("care-privacy");
    const { owner, caretaker } = await actorsOf(org);
    await db().update(roomType).set({ price: rupiah(1_111_000) }).where(eq(roomType.id, org.roomTypeId));
    await db().update(room).set({ rentOverride: rupiah(2_222_000) }).where(eq(room.id, org.roomId));
    await db().update(tenancyRent).set({ amount: rupiah(3_333_000) }).where(eq(tenancyRent.tenancyId, org.tenancyId));
    await db()
      .update(memberProfile)
      .set({ emergencyName: "Wati Darurat", emergencyRelation: "Bibi", emergencyPhone: "+6281999888777" })
      .where(eq(memberProfile.memberId, org.tenantMemberId));
    const { roomId: arriving } = await insertRoom(db(), { orgId: org.orgId, kosId: org.kosId, name: "1B", roomTypeId: org.roomTypeId });
    const { roomId: later } = await insertRoom(db(), { orgId: org.orgId, kosId: org.kosId, name: "2C", roomTypeId: org.roomTypeId });
    await tenantsIn(org, arriving, today());
    await tenantsIn(org, later, addDays(today(), 5));

    const { checkId } = await startCheck(caretaker, org.occupancyId, "move_in");
    await finishCheck(caretaker, checkId, { keysCount: 2 });

    const given = {
      toDo: await checkFor(caretaker, org.occupancyId, "move_in"),
      finished: await checkDetail(caretaker, checkId),
      today: await careToday(caretaker, org.kosId),
      due: await checksDue(caretaker, [org.kosId]),
      ahead: await checksAhead(caretaker, org.kosId),
      rooms: await roomsTab(caretaker, org.kosId),
      room: await roomDetail(caretaker, org.roomId),
      contacts: await tenantContacts(caretaker, org.kosId),
    };
    // Each has something in it, so an empty answer can't pass.
    expect([given.today.todo, given.due, given.ahead, given.room.occupants].map((list) => list.length)).toEqual([1, 1, 1, 1]);
    expect(given.rooms.groups.flatMap((g) => g.rooms)).toHaveLength(3);
    expect(given.contacts).toHaveLength(3);

    const secrets = /1111000|2222000|3333000|Darurat|Bibi|81999888777/;
    expect(JSON.stringify(given)).not.toMatch(secrets);
    // The same values do reach the owner, so the pattern looks for the right thing.
    expect(JSON.stringify(await roomDetail(owner, org.roomId))).toMatch(/2222000/);
    expect(JSON.stringify(await tenantDetail(owner, org.tenantMemberId))).toMatch(/Darurat/);
  });
});
