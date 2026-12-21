import { readdir } from "node:fs/promises";
import { join } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { DEFAULT_CHECK_AREAS } from "../db/schema/huni";
import { memoryDriver } from "../storage/memory";
import { sniffImage } from "../storage";
import { SEED_PHOTO_DIR, SEED_PHOTOS, uploadSeedPhotos } from "./seed-photos";

describe("seed photos", () => {
  beforeEach(async () => {
    await memoryDriver.deletePrefix("seed/");
  });

  it("has one committed JPEG for each default check area", async () => {
    const files = (await readdir(join(process.cwd(), SEED_PHOTO_DIR))).sort();
    expect(files).toEqual(DEFAULT_CHECK_AREAS.map((a) => `${a}.jpg`).sort());
    expect(SEED_PHOTOS.map((p) => p.path)).toEqual(DEFAULT_CHECK_AREAS.map((a) => `seed/checks/${a}.jpg`));
  });

  it("uploads what's missing and leaves what's there, so running it twice uploads nothing the second time", async () => {
    await memoryDriver.put("seed/checks/bed.jpg", new Uint8Array([0xff, 0xd8, 0xff, 0x00]), "image/jpeg");
    const first = await uploadSeedPhotos(memoryDriver);
    expect(first.present).toEqual(["seed/checks/bed.jpg"]);
    expect(first.uploaded).toHaveLength(3);

    const second = await uploadSeedPhotos(memoryDriver);
    expect(second).toEqual({ uploaded: [], present: SEED_PHOTOS.map((p) => p.path) });
  });

  it("stores real JPEGs under the 4 MB limit", async () => {
    await uploadSeedPhotos(memoryDriver);
    const file = await memoryDriver.get("seed/checks/bathroom.jpg");
    const bytes = new Uint8Array(await new Response(file!.body).arrayBuffer());
    expect(file!.contentType).toBe("image/jpeg");
    expect(sniffImage(bytes)).toBe("image/jpeg");
    expect(bytes.length).toBeLessThan(4 * 1024 * 1024);
  });
});
