import { describe, expect, it } from "vitest";
import { zoneFromAddress } from "./zone-from-address";

describe("zoneFromAddress", () => {
  it.each([
    ["Jl. Melati No. 12, Tebet, Jakarta Selatan", "Asia/Jakarta"],
    ["Jl. Kaliurang Km 7, Sleman, Yogyakarta", "Asia/Jakarta"],
    ["Jl. Gatot Subroto, Medan, Sumatera Utara", "Asia/Jakarta"],
    ["Jl. Ahmad Yani, Pontianak", "Asia/Jakarta"],
    ["Jl. Teuku Umar, Denpasar, Bali", "Asia/Makassar"],
    ["Jl. Sudirman, Balikpapan, Kalimantan Timur", "Asia/Makassar"],
    ["Jl. Perintis Kemerdekaan, Makassar", "Asia/Makassar"],
    ["Jl. Raya Abepura, Jayapura, Papua", "Asia/Jayapura"],
    ["Jl. Pattimura, Ambon", "Asia/Jayapura"],
  ])("%s is %s", (address, zone) => {
    expect(zoneFromAddress(address)).toBe(zone);
  });

  it("goes by the place written last", () => {
    expect(zoneFromAddress("Jl. Jawa No. 3, Makassar")).toBe("Asia/Makassar");
    expect(zoneFromAddress("Jl. Bali No. 9, Bandung")).toBe("Asia/Jakarta");
  });

  it("matches whole words, any case", () => {
    expect(zoneFromAddress("jl. kenanga, DENPASAR")).toBe("Asia/Makassar");
    expect(zoneFromAddress("Jl. Balikan 4")).toBeNull();
    expect(zoneFromAddress("Kalimantan")).toBeNull();
  });

  it("is null for nothing it knows", () => {
    expect(zoneFromAddress("")).toBeNull();
    expect(zoneFromAddress("Gang Mawar 5")).toBeNull();
  });
});
