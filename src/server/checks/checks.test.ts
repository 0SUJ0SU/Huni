import { eq } from "drizzle-orm";
import { afterAll, describe, expect, it } from "vitest";
import { addDays, todayIn } from "@/lib/dates";
import { getAdminDb } from "@/server/db/admin-client";
import { conditionCheck, conditionItem } from "@/server/db/schema/huni";
import { NotAllowed } from "@/server/errors";
import { actorOf, actorsOf } from "../../../tests/helpers/actors";
import { createTestOrg, deleteTestOrgs, insertMember } from "../../../tests/helpers/orgs";
import { refusal } from "../../../tests/helpers/stays";
import { endStay } from "../stays/stays";
import { addCheckArea, finishCheck, removeCheckArea, startCheck, updateCheckItem } from "./checks";

afterAll(deleteTestOrgs);

const db = () => getAdminDb();
const today = () => todayIn("Asia/Jakarta");

async function itemsOf(checkId: string) {
  return db().select().from(conditionItem).where(eq(conditionItem.checkId, checkId)).orderBy(conditionItem.createdAt, conditionItem.area);
}

async function checkRow(checkId: string) {
  const [row] = await db().select().from(conditionCheck).where(eq(conditionCheck.id, checkId));
  return row!;
}

describe("condition checks", () => {
  it("starts a check-in with the default areas, and returns the same check when started again", async () => {
    const org = await createTestOrg("ck-start");
    const { caretaker } = await actorsOf(org);
    const { checkId } = await startCheck(caretaker, org.occupancyId, "move_in");
    expect((await itemsOf(checkId)).map((i) => i.area).sort()).toEqual(["ac_lights", "bathroom", "bed", "wardrobe"]);
    expect(await checkRow(checkId)).toMatchObject({ roomId: org.roomId, tenancyId: org.tenancyId, kind: "move_in", doneAt: null });
    expect((await startCheck(caretaker, org.occupancyId, "move_in")).checkId).toBe(checkId);
  });

  it("adds, notes, flags and removes areas, then finishes with the keys and turns read-only", async () => {
    const org = await createTestOrg("ck-items");
    const { caretaker } = await actorsOf(org);
    const { checkId } = await startCheck(caretaker, org.occupancyId, "move_in");
    const { itemId } = await addCheckArea(caretaker, checkId, "  Balcony door ");
    await updateCheckItem(caretaker, itemId, { note: "Lock sticks", flagged: true });
    expect((await itemsOf(checkId)).find((i) => i.id === itemId)).toMatchObject({ area: "Balcony door", custom: true, note: "Lock sticks", flagged: true });
    const bed = (await itemsOf(checkId)).find((i) => i.area === "bed")!;
    expect((await refusal(removeCheckArea(caretaker, bed.id))).code).toBe("default-area");
    expect((await refusal(addCheckArea(caretaker, checkId, "x".repeat(41)))).code).toBe("invalid");

    await finishCheck(caretaker, checkId, { keysCount: 2 });
    expect(await checkRow(checkId)).toMatchObject({ keysCount: 2, doneBy: org.caretakerMemberId });
    expect((await checkRow(checkId)).doneAt).not.toBeNull();
    expect((await refusal(updateCheckItem(caretaker, itemId, { flagged: false }))).code).toBe("check-done");
    expect((await refusal(finishCheck(caretaker, checkId, { keysCount: 3 }))).code).toBe("check-done");
    expect((await refusal(removeCheckArea(caretaker, itemId))).code).toBe("check-done");
  });

  it("starts a check-out only once the stay has a last day, with the keys given at check-in", async () => {
    const org = await createTestOrg("ck-out");
    const { owner, caretaker } = await actorsOf(org);
    const checkIn = await startCheck(caretaker, org.occupancyId, "move_in");
    await finishCheck(caretaker, checkIn.checkId, { keysCount: 2 });
    expect((await refusal(startCheck(caretaker, org.occupancyId, "move_out"))).code).toBe("no-last-day");

    await endStay(owner, org.occupancyId, { lastDay: addDays(today(), 3) });
    const checkOut = await startCheck(owner, org.occupancyId, "move_out");
    expect(await checkRow(checkOut.checkId)).toMatchObject({ kind: "move_out", keysTotal: 2, doneBy: org.ownerMemberId });
  });

  it("refuses keys outside 0 to 20", async () => {
    const org = await createTestOrg("ck-keys");
    const { caretaker } = await actorsOf(org);
    const { checkId } = await startCheck(caretaker, org.occupancyId, "move_in");
    expect((await refusal(finishCheck(caretaker, checkId, { keysCount: 21 }))).code).toBe("invalid");
    expect((await refusal(finishCheck(caretaker, checkId, { keysCount: 1.5 }))).code).toBe("invalid");
  });

  it("is for the owner and caretakers of the kos, not tenants or an unassigned caretaker", async () => {
    const org = await createTestOrg("ck-who");
    const { tenant } = await actorsOf(org);
    const loose = await insertMember(org.orgId, "caretaker", "loose");
    const unassigned = await actorOf(org.orgId, loose, "caretaker");
    await expect(startCheck(tenant, org.occupancyId, "move_in")).rejects.toBeInstanceOf(NotAllowed);
    await expect(startCheck(unassigned, org.occupancyId, "move_in")).rejects.toBeInstanceOf(NotAllowed);
  });
});
