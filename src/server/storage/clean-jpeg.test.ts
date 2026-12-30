import { readFile } from "node:fs/promises";
import { describe, expect, it } from "vitest";
import { GPS_TEXT, jpeg, jpegWithLocation } from "../../../tests/helpers/photo";
import { cleanJpeg } from "./clean-jpeg";

const has = (bytes: Uint8Array, text: string) => Buffer.from(bytes).includes(text);

describe("cleanJpeg()", () => {
  it("takes out the location, comments and whatever follows the picture, and keeps the picture", () => {
    const taken = jpegWithLocation(9);
    expect(has(taken, GPS_TEXT)).toBe(true);
    const clean = cleanJpeg(taken)!;
    expect(has(clean, "GPS")).toBe(false);
    expect([...clean]).toEqual([...jpeg(9)]);
  });

  it("leaves a real photo without metadata as it was", async () => {
    const photo = new Uint8Array(await readFile("src/server/demo/seed-photos/bed.jpg"));
    const clean = cleanJpeg(photo)!;
    expect(clean).not.toBeNull();
    expect([...cleanJpeg(clean)!]).toEqual([...clean]);
    expect(clean.byteLength).toBeGreaterThan(photo.byteLength * 0.9);
  });

  it("keeps a colour profile and drops other data in the same kind of segment", () => {
    const [head, rest] = [[...jpeg(1)].slice(0, 2), [...jpeg(1)].slice(2)];
    const app2 = (text: string) => [0xff, 0xe2, 0, text.length + 2, ...Buffer.from(text)];
    const clean = cleanJpeg(new Uint8Array([...head, ...app2("ICC_PROFILE\0x"), ...app2("MPF\0phone"), ...rest]))!;
    expect(has(clean, "ICC_PROFILE")).toBe(true);
    expect(has(clean, "MPF")).toBe(false);
  });

  it("is null for other files, a JPEG that stops short and an empty one", () => {
    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0]);
    const cut = jpeg(1).slice(0, -2);
    for (const bytes of [png, new TextEncoder().encode("<svg/>"), new TextEncoder().encode("%PDF-1.7"), cut, new Uint8Array([0xff, 0xd8, 0xff, 0xd9]), new Uint8Array()]) {
      expect(cleanJpeg(bytes)).toBeNull();
    }
  });
});
