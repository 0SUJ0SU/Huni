import { describe, expect, it } from "vitest";
import { areaFromAddress } from "./kos-area";

describe("areaFromAddress()", () => {
  it("takes the part after the street", () => {
    expect(areaFromAddress("Jl. Melati No. 12, Tebet, Jakarta Selatan")).toBe("Tebet");
    expect(areaFromAddress("Jl. Gejayan No. 27\nDepok, Sleman, Yogyakarta")).toBe("Depok");
    expect(areaFromAddress("Jl. Kaliurang Km 5 No. 12\r\nSleman, Yogyakarta")).toBe("Sleman");
  });

  it("uses a one-part address whole, and skips empty parts", () => {
    expect(areaFromAddress("Tebet")).toBe("Tebet");
    expect(areaFromAddress("Jl. Melati 12,, Tebet")).toBe("Tebet");
  });

  it("gives nothing for an empty address", () => {
    expect(areaFromAddress("")).toBeNull();
    expect(areaFromAddress(" ,\n ")).toBeNull();
  });
});
