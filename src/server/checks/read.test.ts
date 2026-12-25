import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { addDays, todayIn } from "@/lib/dates";
import { actorsOf } from "../../../tests/helpers/actors";
import { createTestOrg, deleteTestOrgs, insertMember, insertRoom, insertStay } from "../../../tests/helpers/orgs";
import { tenantsIn } from "../../../tests/helpers/stays";
import { getAdminDb } from "../db/admin-client";
import { caretakerAssignment } from "../db/schema/huni";
import { NotAllowed, NotFound } from "../errors";
import { endStay, moveTenant } from "../stays/stays";
import { addCheckArea, finishCheck, startCheck, updateCheckItem } from "./checks";
import { careToday, checksAhead, checksDue } from "./due";
import { uploadCheckPhoto } from "./photos";
import { checkDetail } from "./read";

beforeAll(() => {
  vi.stubEnv("STORAGE_DRIVER", "memory");
});
afterAll(async () => {
  vi.unstubAllEnvs();
  await deleteTestOrgs();
});

const db = () => getAdminDb();
const today = () => todayIn("Asia/Jakarta");
const jpeg = (fill: number) => new Uint8Array([0xff, 0xd8, 0xff, 0xe0, fill, fill, fill]);

describe("checkDetail on Neon", () => {
  it("follows a check-in to the end, then sits beside the check-out", async () => {
    const org = await createTestOrg("check-detail");
    const { owner, caretaker, tenant } = await actorsOf(org);
    const { checkId } = await startCheck(caretaker, org.occupancyId, "move_in");
    await addCheckArea(caretaker, checkId, "Balcony");

    const started = await checkDetail(caretaker, checkId);
    expect(started).toMatchObject({ kind: "move_in", roomName: "7B", memberId: org.tenantMemberId, date: "2026-01-01", doneAt: null, editable: true, moveIn: null });
    expect(started.areas.map((a) => [a.area, a.custom, a.photo])).toEqual([
      ["bed", false, null],
      ["wardrobe", false, null],
      ["bathroom", false, null],
      ["ac_lights", false, null],
      ["Balcony", true, null],
    ]);
    // The tenant sees it once it's finished.
    await expect(checkDetail(tenant, checkId)).rejects.toBeInstanceOf(NotFound);

    const bed = started.areas[0]!.id;
    await uploadCheckPhoto(caretaker, bed, jpeg(1));
    const one = (await checkDetail(caretaker, checkId)).areas[0]!.photo;
    await uploadCheckPhoto(caretaker, bed, jpeg(2));
    const two = (await checkDetail(caretaker, checkId)).areas[0]!.photo;
    expect(one).toMatch(/^[0-9a-f]{12}$/);
    expect(two).not.toBe(one);
    await updateCheckItem(caretaker, bed, { note: "Small stain", flagged: true });
    await finishCheck(caretaker, checkId, { keysCount: 2 });
    expect(await checkDetail(tenant, checkId)).toMatchObject({ doneAt: expect.any(String), editable: false, keysCount: 2, doneBy: expect.stringMatching(/^caretaker /) });

    await endStay(owner, org.occupancyId, { lastDay: today() });
    const out = await startCheck(caretaker, org.occupancyId, "move_out");
    expect(await checkDetail(caretaker, out.checkId)).toMatchObject({
      kind: "move_out",
      date: today(),
      keysTotal: 2,
      moveIn: { id: checkId, areas: expect.arrayContaining([expect.objectContaining({ area: "bed", note: "Small stain", flagged: true, photo: two })]) },
    });
  });

  it("is closed to other tenants, unassigned caretakers and other orgs", async () => {
    const org = await createTestOrg("check-limits");
    const { owner, caretaker } = await actorsOf(org);
    const { checkId } = await startCheck(owner, org.occupancyId, "move_in");
    await finishCheck(owner, checkId, { keysCount: 1 });
    const { roomId } = await insertRoom(db(), { orgId: org.orgId, kosId: org.kosId, name: "2C" });
    const neighbour = await (await tenantsIn(org, roomId, addDays(today(), -3))).people[0]!.actor();
    await expect(checkDetail(neighbour, checkId)).rejects.toBeInstanceOf(NotAllowed);
    await expect(checkDetail({ ...caretaker, caretakerKosIds: [] }, checkId)).rejects.toBeInstanceOf(NotAllowed);
    const { owner: stranger } = await actorsOf(await createTestOrg("check-stranger"));
    await expect(checkDetail(stranger, checkId)).rejects.toBeInstanceOf(NotFound);
  });
});

describe("the caretaker's day on Neon", () => {
  it("has today's checks, the counts, and what's coming up", async () => {
    const org = await createTestOrg("care-day");
    const { owner, caretaker, tenant } = await actorsOf(org);
    const { roomId: a } = await insertRoom(db(), { orgId: org.orgId, kosId: org.kosId, name: "1B" });
    const { roomId: b } = await insertRoom(db(), { orgId: org.orgId, kosId: org.kosId, name: "2C" });
    const arriving = await insertMember(org.orgId, "tenant", "arriving");
    await insertStay(db(), { orgId: org.orgId, roomId: a, memberIds: [arriving.memberId], startsOn: today() });
    const moveOn = addDays(today(), 6);
    await moveTenant(owner, org.occupancyId, { toRoomId: b, moveOn });

    const day = await careToday(caretaker, org.kosId);
    expect(day).toMatchObject({ rooms: 3, people: 2, addedToday: true });
    expect(day.todo.map((d) => [d.kind, d.roomName, d.overdue])).toEqual([["move_in", "1B", false]]);
    await db()
      .update(caretakerAssignment)
      .set({ createdAt: new Date(Date.now() - 3 * 86_400_000) })
      .where(eq(caretakerAssignment.id, org.assignmentId));
    expect((await careToday(caretaker, org.kosId)).addedToday).toBe(false);

    expect((await checksDue(caretaker, [org.kosId], new Date(), { roomId: a })).map((d) => d.memberId)).toEqual([arriving.memberId]);
    expect(await checksDue(caretaker, [org.kosId], new Date(), { roomId: b })).toEqual([]);

    expect((await checksAhead(caretaker, org.kosId)).map((c) => [c.kind, c.roomName, c.date, c.fromRoomName])).toEqual([
      ["move_out", "7B", addDays(moveOn, -1), null],
      ["move_in", "2C", moveOn, "7B"],
    ]);

    await expect(careToday(tenant, org.kosId)).rejects.toBeInstanceOf(NotAllowed);
    await expect(checksAhead({ ...caretaker, caretakerKosIds: [] }, org.kosId)).rejects.toBeInstanceOf(NotAllowed);
  });
});
