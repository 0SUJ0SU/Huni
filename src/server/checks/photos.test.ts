import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { addDays, todayIn } from "@/lib/dates";
import { getAdminDb } from "@/server/db/admin-client";
import { conditionItem } from "@/server/db/schema/huni";
import { NotAllowed, NotFound } from "@/server/errors";
import { MAX_PHOTO_BYTES, storage } from "@/server/storage";
import { actorOf, actorsOf } from "../../../tests/helpers/actors";
import { createTestOrg, deleteTestOrgs, insertRoom, type TestOrg } from "../../../tests/helpers/orgs";
import { refusal, tenantsIn } from "../../../tests/helpers/stays";
import { unassignCaretaker } from "../caretakers/caretakers";
import { finishCheck, startCheck } from "./checks";
import { checkPhotoPathFor, readCheckPhoto, uploadCheckPhoto } from "./photos";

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

async function bedOf(checkId: string) {
  const items = await db().select().from(conditionItem).where(eq(conditionItem.checkId, checkId));
  return items.find((i) => i.area === "bed")!;
}

async function photoBytes(path: string): Promise<number[]> {
  const file = await readCheckPhoto(path);
  return [...new Uint8Array(await new Response(file.body).arrayBuffer())];
}

/** A check-in for the test org's tenant with a photo on the bed. */
async function photographed(org: TestOrg) {
  const { caretaker } = await actorsOf(org);
  const { checkId } = await startCheck(caretaker, org.occupancyId, "move_in");
  const bed = await bedOf(checkId);
  await uploadCheckPhoto(caretaker, bed.id, jpeg(1));
  return { checkId, itemId: bed.id };
}

describe("uploadCheckPhoto()", () => {
  it("stores the photo under the environment and org, and links it to the area", async () => {
    const org = await createTestOrg("ph-upload");
    const { itemId } = await photographed(org);
    const path = (await db().select().from(conditionItem).where(eq(conditionItem.id, itemId)))[0]!.photoPath!;
    expect(path.startsWith(`development/org/${org.orgId}/checks/`)).toBe(true);
    expect(path.endsWith(".jpg")).toBe(true);
    expect(await photoBytes(path)).toEqual([...jpeg(1)]);
  });

  it("replaces an earlier photo and deletes its file", async () => {
    const org = await createTestOrg("ph-replace");
    const { caretaker } = await actorsOf(org);
    const { itemId } = await photographed(org);
    const first = (await db().select().from(conditionItem).where(eq(conditionItem.id, itemId)))[0]!.photoPath!;
    await uploadCheckPhoto(caretaker, itemId, jpeg(2));
    const second = (await db().select().from(conditionItem).where(eq(conditionItem.id, itemId)))[0]!.photoPath!;
    expect(second).not.toBe(first);
    expect(await storage().exists(first)).toBe(false);
    expect(await photoBytes(second)).toEqual([...jpeg(2)]);
  });

  it("refuses files that aren't images, files over the limit, and finished checks, storing nothing", async () => {
    const org = await createTestOrg("ph-refuse");
    const { caretaker } = await actorsOf(org);
    const { checkId, itemId } = await photographed(org);
    expect((await refusal(uploadCheckPhoto(caretaker, itemId, new TextEncoder().encode("<svg/>")))).code).toBe("not-an-image");
    const big = new Uint8Array(MAX_PHOTO_BYTES + 1);
    big.set([0xff, 0xd8, 0xff]);
    expect((await refusal(uploadCheckPhoto(caretaker, itemId, big))).code).toBe("photo-too-large");
    await finishCheck(caretaker, checkId, { keysCount: 1 });
    expect((await refusal(uploadCheckPhoto(caretaker, itemId, jpeg(3)))).code).toBe("check-done");
  });

  it("refuses tenants", async () => {
    const org = await createTestOrg("ph-tenant-up");
    const { tenant } = await actorsOf(org);
    const { itemId } = await photographed(org);
    await expect(uploadCheckPhoto(tenant, itemId, jpeg(4))).rejects.toBeInstanceOf(NotAllowed);
  });
});

describe("checkPhotoPathFor()", () => {
  it("gives the photo to the owner, the kos's caretaker and the tenant of that stay", async () => {
    const org = await createTestOrg("ph-read");
    const { owner, caretaker, tenant } = await actorsOf(org);
    const { itemId } = await photographed(org);
    for (const actor of [owner, caretaker, tenant]) expect(await photoBytes(await checkPhotoPathFor(actor, itemId))).toEqual([...jpeg(1)]);
  });

  it("refuses another tenant of the kos and a caretaker who isn't assigned to it", async () => {
    const org = await createTestOrg("ph-others");
    const { itemId } = await photographed(org);
    const other = await insertRoom(db(), { orgId: org.orgId, kosId: org.kosId });
    const neighbour = (await tenantsIn(org, other.roomId, addDays(today(), -5))).people[0]!;
    await expect(checkPhotoPathFor(await neighbour.actor(), itemId)).rejects.toBeInstanceOf(NotAllowed);

    const { owner } = await actorsOf(org);
    await unassignCaretaker(owner, org.caretakerMemberId, org.kosId);
    const unassigned = await actorOf(org.orgId, { userId: org.caretakerUserId, memberId: org.caretakerMemberId }, "caretaker");
    await expect(checkPhotoPathFor(unassigned, itemId)).rejects.toBeInstanceOf(NotAllowed);
  });

  it("can't reach a photo from another org's session", async () => {
    const mine = await createTestOrg("ph-mine");
    const theirs = await createTestOrg("ph-theirs");
    const { itemId } = await photographed(mine);
    const { owner, caretaker, tenant } = await actorsOf(theirs);
    for (const actor of [owner, caretaker, tenant]) await expect(checkPhotoPathFor(actor, itemId)).rejects.toBeInstanceOf(NotFound);
  });

  it("is NotFound for an area without a photo", async () => {
    const org = await createTestOrg("ph-none");
    const { owner } = await actorsOf(org);
    const { checkId } = await startCheck(owner, org.occupancyId, "move_in");
    await expect(checkPhotoPathFor(owner, (await bedOf(checkId)).id)).rejects.toBeInstanceOf(NotFound);
  });
});
