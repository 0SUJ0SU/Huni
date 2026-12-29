import { eq } from "drizzle-orm";
import { afterAll, describe, expect, it } from "vitest";
import { addDays, todayIn } from "@/lib/dates";
import { actorOf, actorsOf } from "../../../tests/helpers/actors";
import { createTestOrg, deleteTestOrgs, insertMember, insertRoom, insertStay } from "../../../tests/helpers/orgs";
import { tenantsIn } from "../../../tests/helpers/stays";
import { getAdminDb } from "../db/admin-client";
import { memberProfile, tenancyRent } from "../db/schema/huni";
import { rupiah } from "@/i18n/format";
import { finishCheck, startCheck } from "../checks/checks";
import { NotAllowed } from "../errors";
import { confirmMoveOutNotice, sendMoveOutNotice } from "../stays/move-out";
import { approveMoveRequest, createMoveRequest } from "../stays/move-requests";
import { endStay, moveTenant } from "../stays/stays";
import { tenantContacts } from "./contacts";
import { tenantStay } from "./stay";

afterAll(deleteTestOrgs);

const db = () => getAdminDb();
const today = () => todayIn("Asia/Jakarta");

describe("tenantStay on Neon", () => {
  it("gives a current tenant their room, rent, roommate, caretakers and profile", async () => {
    const org = await createTestOrg("stay-current");
    const { roomId } = await insertRoom(db(), { orgId: org.orgId, kosId: org.kosId, name: "8B", maxOccupants: 2 });
    const { tenancyId, people } = await tenantsIn(org, roomId, addDays(today(), -40), 2);
    const [rani, ayu] = people;
    await db().insert(tenancyRent).values([
      { orgId: org.orgId, tenancyId, amount: rupiah(1_500_000), fromDate: addDays(today(), -5), reason: "price_change" },
      { orgId: org.orgId, tenancyId, amount: rupiah(1_900_000), fromDate: addDays(today(), 5), reason: "price_change" },
    ]);
    await db().update(memberProfile).set({ emergencyName: "Ibu Wati", emergencyRelation: "mother" }).where(eq(memberProfile.memberId, rani!.memberId));

    const stay = await tenantStay(await rani!.actor());
    expect(stay).toMatchObject({
      state: "current",
      room: { id: roomId, name: "8B" },
      rent: 1_500_000,
      startsOn: addDays(today(), -40),
      endsOn: null,
      accessUntil: null,
      roommates: [{ memberId: ayu!.memberId, endsOn: null }],
      caretakers: [expect.stringMatching(/^caretaker /)],
      notice: null,
      move: null,
      earliestLastDay: addDays(today(), 30),
      phone: "+6281234567890",
      emergency: { name: "Ibu Wati", relation: "mother", phone: null },
    });
    // Ayu's own page never carries Rani's emergency contact.
    expect((await tenantStay(await ayu!.actor())).emergency).toBeNull();
  });

  it("follows a notice from sent to confirmed", async () => {
    const org = await createTestOrg("stay-notice");
    const { owner, tenant } = await actorsOf(org);
    const lastDay = addDays(today(), 35);
    const { noticeId } = await sendMoveOutNotice(tenant, { lastDay, reason: "new_job" });
    expect(await tenantStay(tenant)).toMatchObject({ endsOn: null, notice: { id: noticeId, status: "sent", lastDay } });
    await confirmMoveOutNotice(owner, noticeId);
    expect(await tenantStay(tenant)).toMatchObject({ endsOn: lastDay, notice: { status: "confirmed", confirmedAt: expect.any(String) }, checkedOut: false });
  });

  it("says when the room check on the last day is finished, not while it's open", async () => {
    const org = await createTestOrg("stay-checked");
    const { caretaker, owner, tenant } = await actorsOf(org);
    await endStay(owner, org.occupancyId, { lastDay: today() });
    const { checkId } = await startCheck(caretaker, org.occupancyId, "move_out");
    expect((await tenantStay(tenant)).checkedOut).toBe(false);
    await finishCheck(caretaker, checkId, { keysCount: 1 });
    expect((await tenantStay(tenant)).checkedOut).toBe(true);
  });

  it("tells a booked move from a last day", async () => {
    const org = await createTestOrg("stay-move");
    const { owner, tenant } = await actorsOf(org);
    const { roomId } = await insertRoom(db(), { orgId: org.orgId, kosId: org.kosId, name: "2C" });
    const moveOn = addDays(today(), 7);
    await moveTenant(owner, org.occupancyId, { toRoomId: roomId, moveOn });
    expect(await tenantStay(tenant)).toMatchObject({ endsOn: addDays(moveOn, -1), notice: null, move: { toRoomName: "2C", moveOn, byOwner: true, otherName: null } });
  });

  it("gives both roommates their open request, then the move they asked for", async () => {
    const org = await createTestOrg("stay-request");
    const { owner } = await actorsOf(org);
    const two = { orgId: org.orgId, kosId: org.kosId, maxOccupants: 2 };
    const { roomId: from } = await insertRoom(db(), { ...two, name: "9A" });
    const { roomId: to } = await insertRoom(db(), { ...two, name: "8C" });
    const { people } = await tenantsIn(org, from, addDays(today(), -40), 2);
    const [a, b] = people;
    const { requestId } = await createMoveRequest(await a!.actor(), { toRoomId: to, withMemberId: b!.memberId });
    const other = expect.stringMatching(/^tenant stay-/);
    for (const p of people) expect(await tenantStay(await p.actor())).toMatchObject({ move: null, request: { toRoomName: "8C", otherName: other } });
    await approveMoveRequest(owner, requestId, { moveOn: addDays(today(), 7) });
    for (const p of people) expect(await tenantStay(await p.actor())).toMatchObject({ request: null, move: { toRoomName: "8C", byOwner: false, otherName: other } });
  });

  it("gives someone moving in their first rent and no last day to pick", async () => {
    const org = await createTestOrg("stay-upcoming");
    const { roomId } = await insertRoom(db(), { orgId: org.orgId, kosId: org.kosId, name: "3D" });
    const { people } = await tenantsIn(org, roomId, addDays(today(), 9));
    expect(await tenantStay(await people[0]!.actor())).toMatchObject({
      state: "upcoming",
      room: { name: "3D" },
      startsOn: addDays(today(), 9),
      rent: 1_350_000,
      earliestLastDay: null,
    });
  });

  it("leaves a former tenant their dates and the kos's name, and nothing about the room", async () => {
    const org = await createTestOrg("stay-former");
    const { roomId } = await insertRoom(db(), { orgId: org.orgId, kosId: org.kosId, name: "1B" });
    const gone = await insertMember(org.orgId, "tenant", "gone");
    const left = addDays(today(), -20);
    await insertStay(db(), { orgId: org.orgId, roomId, memberIds: [gone.memberId], startsOn: "2025-01-01", endsOn: left });
    expect(await tenantStay(await actorOf(org.orgId, gone, "tenant"))).toMatchObject({
      state: "former",
      endsOn: left,
      accessUntil: addDays(left, 90),
      room: null,
      rent: null,
      caretakers: [],
      earliestLastDay: null,
    });
  });

  it("is for tenants only", async () => {
    const { owner, caretaker } = await actorsOf(await createTestOrg("stay-roles"));
    await expect(tenantStay(owner)).rejects.toBeInstanceOf(NotAllowed);
    await expect(tenantStay(caretaker)).rejects.toBeInstanceOf(NotAllowed);
  });
});

describe("tenantContacts on Neon", () => {
  it("lists everyone living there or moving in once, with phones, for owners and the kos's caretakers", async () => {
    const org = await createTestOrg("contacts");
    const { owner, caretaker, tenant } = await actorsOf(org);
    const { roomId: free } = await insertRoom(db(), { orgId: org.orgId, kosId: org.kosId, name: "2C" });
    const { roomId: old } = await insertRoom(db(), { orgId: org.orgId, kosId: org.kosId, name: "10A" });
    const coming = await insertMember(org.orgId, "tenant", "coming");
    const gone = await insertMember(org.orgId, "tenant", "gone");
    await insertStay(db(), { orgId: org.orgId, roomId: old, memberIds: [gone.memberId], startsOn: "2025-01-01", endsOn: addDays(today(), -1) });
    await insertStay(db(), { orgId: org.orgId, roomId: old, memberIds: [coming.memberId], startsOn: addDays(today(), 3) });
    await moveTenant(owner, org.occupancyId, { toRoomId: free, moveOn: addDays(today(), 5) });

    const contacts = await tenantContacts(caretaker, org.kosId);
    expect(contacts.map((c) => [c.memberId, c.roomName, c.phone, c.movesInOn])).toEqual([
      [org.tenantMemberId, "7B", "+6281234567890", null],
      [coming.memberId, "10A", "+6281234567890", addDays(today(), 3)],
    ]);
    expect(await tenantContacts(owner, org.kosId)).toEqual(contacts);
    await expect(tenantContacts(tenant, org.kosId)).rejects.toBeInstanceOf(NotAllowed);
    await expect(tenantContacts({ ...caretaker, caretakerKosIds: [] }, org.kosId)).rejects.toBeInstanceOf(NotAllowed);
  });
});
