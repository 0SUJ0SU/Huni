import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { getAdminDb } from "@/server/db/admin-client";
import { conditionItem } from "@/server/db/schema/huni";
import type { Actor } from "@/server/permissions/can";
import { actorsOf } from "../../../../../../../tests/helpers/actors";
import { createTestOrg, deleteTestOrgs } from "../../../../../../../tests/helpers/orgs";

const signedIn = vi.hoisted(() => ({ actor: null as Actor | null }));
vi.mock("@/server/auth/session", async (original) => ({
  ...(await original<object>()),
  lookupMember: async () => (signedIn.actor ? { status: "member", actor: signedIn.actor } : { status: "signed-out" }),
}));

import { startCheck } from "@/server/checks/checks";
import { GET, POST } from "./route";

beforeAll(() => {
  vi.stubEnv("STORAGE_DRIVER", "memory");
});
afterAll(async () => {
  vi.unstubAllEnvs();
  await deleteTestOrgs();
});

const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 7, 7]);
const params = (itemId: string) => ({ params: Promise.resolve({ itemId }) });

function upload(itemId: string, bytes: Uint8Array<ArrayBuffer>, name = "bed.jpg") {
  const form = new FormData();
  form.set("photo", new File([bytes], name, { type: "image/jpeg" }));
  return POST(new Request(`http://test/api/checks/items/${itemId}/photo`, { method: "POST", body: form }), params(itemId));
}

const read = (itemId: string, headers: HeadersInit = {}) => GET(new Request(`http://test/api/checks/items/${itemId}/photo`, { headers }), params(itemId));

describe("/api/checks/items/[itemId]/photo", () => {
  it("uploads, then serves the photo privately with an ETag the browser revalidates", async () => {
    const org = await createTestOrg("route-photo");
    const { caretaker, tenant } = await actorsOf(org);
    signedIn.actor = caretaker;
    const { checkId } = await startCheck(caretaker, org.occupancyId, "move_in");
    const [item] = await getAdminDb().select().from(conditionItem).where(eq(conditionItem.checkId, checkId)).limit(1);

    expect((await upload(item!.id, JPEG)).status).toBe(200);
    signedIn.actor = tenant;
    const response = await read(item!.id);
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("image/jpeg");
    expect(response.headers.get("cache-control")).toBe("private, no-cache");
    expect(new Uint8Array(await response.arrayBuffer())).toEqual(JPEG);
    const again = await read(item!.id, { "if-none-match": response.headers.get("etag")! });
    expect(again.status).toBe(304);
  });

  it("answers 401 signed out, 400 for a file that isn't an image, 403 for a tenant uploading, 404 for nothing there", async () => {
    const org = await createTestOrg("route-photo-err");
    const { caretaker, tenant } = await actorsOf(org);
    const { checkId } = await startCheck(caretaker, org.occupancyId, "move_in");
    const [item] = await getAdminDb().select().from(conditionItem).where(eq(conditionItem.checkId, checkId)).limit(1);

    signedIn.actor = null;
    expect((await upload(item!.id, JPEG)).status).toBe(401);
    expect((await read(item!.id)).status).toBe(401);
    signedIn.actor = caretaker;
    const notImage = await upload(item!.id, new TextEncoder().encode("<svg/>"), "x.jpg");
    expect(notImage.status).toBe(400);
    expect(await notImage.json()).toMatchObject({ code: "not-an-image" });
    expect((await read(item!.id)).status).toBe(404);
    signedIn.actor = tenant;
    expect((await upload(item!.id, JPEG)).status).toBe(403);
    expect((await read("no-such-item")).status).toBe(404);
  });
});
