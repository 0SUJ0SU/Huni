import { describe, expect, it } from "vitest";
import { areaFromAddress } from "./kos-area";

describe("areaFromAddress()", () => {
  it("takes the part after the first comma, up to the next", () => {
    expect(areaFromAddress("Jl. Melati No. 12, Tebet, Jakarta Selatan")).toBe("Tebet");
    expect(areaFromAddress("Jl. Anggrek 3, Bandung")).toBe("Bandung");
    expect(areaFromAddress("Jl. Gejayan No. 27\nDepok, Sleman, Yogyakarta")).toBe("Sleman");
  });

  it("gives nothing without a comma, or with nothing after it", () => {
    expect(areaFromAddress("Jl. Test 1")).toBeNull();
    expect(areaFromAddress("Tebet")).toBeNull();
    expect(areaFromAddress("")).toBeNull();
    expect(areaFromAddress("Jl. Melati 12, , Tebet")).toBeNull();
  });
});
