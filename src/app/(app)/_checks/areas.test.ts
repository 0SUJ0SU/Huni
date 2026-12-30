import { describe, expect, it } from "vitest";
import type { CheckArea } from "@/server/checks/read";
import { areaLine, areaPhotos } from "./areas";

const area = (name: string, over: Partial<CheckArea> = {}): CheckArea => ({ id: `id-${name}`, area: name, custom: false, note: null, flagged: false, photo: null, ...over });

describe("areaPhotos()", () => {
  it("pairs each area with the same one at move-in, whatever the typed name's case, and adds what only the check-in had", () => {
    const pairs = areaPhotos({
      areas: [area("bed", { photo: "b2" }), area("wardrobe"), area("bathroom"), area("Balcony", { custom: true, photo: "c2" })],
      moveIn: {
        id: "in",
        doneAt: "2026-01-01T00:00:00Z",
        areas: [area("bed", { photo: "b1" }), area("wardrobe", { photo: "w1" }), area("bathroom"), area("balcony ", { custom: true, photo: "c1" }), area("Desk", { custom: true, photo: "d1" })],
      },
    });
    expect(pairs.map((p) => [p.area.area, p.moveIn?.photo ?? null, p.now?.photo ?? null])).toEqual([
      ["bed", "b1", "b2"],
      ["wardrobe", "w1", null],
      ["Balcony", "c1", "c2"],
      ["Desk", "d1", null],
    ]);
  });

  it("works without a check-in", () => {
    expect(areaPhotos({ areas: [area("bed", { photo: "b" }), area("wardrobe")], moveIn: null }).map((p) => [p.key, p.moveIn])).toEqual([["bed", null]]);
  });
});

describe("areaLine()", () => {
  it("says the note, then the flag, then how it compares", () => {
    const before = [area("bed", { photo: "b" }), area("wardrobe")];
    expect(areaLine(area("bed", { note: "Stain", flagged: true }), before)).toBe("note");
    expect(areaLine(area("bed", { flagged: true }), before)).toBe("wrong");
    expect(areaLine(area("bed", { photo: "x" }), before)).toBe("same");
    // Nobody checked it at move-in, so there's nothing to be the same as.
    expect(areaLine(area("wardrobe", { photo: "x" }), before)).toBe("good");
    expect(areaLine(area("bed", { photo: "x" }), null)).toBe("good");
    expect(areaLine(area("bed"), before)).toBe("unchecked");
  });
});
