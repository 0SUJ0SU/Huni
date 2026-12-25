import { describe, expect, it } from "vitest";
import {
  formatGreetingDate,
  formatRupiah,
  formatRupiahShort,
  formatDay,
  formatDayMonth,
  formatDayFull,
  formatDayLongMonth,
  formatDayWithYear,
  formatList,
  formatShortDate,
  formatTime,
  rupiah,
} from "./format";

// The exact strings the spec gives.
describe("formatRupiah", () => {
  it("formats Rp1.818.000 with dots and no space", () => {
    expect(formatRupiah(1_818_000)).toBe("Rp1.818.000");
  });

  it("handles zero, small, eight-digit and negative amounts", () => {
    expect(formatRupiah(0)).toBe("Rp0");
    expect(formatRupiah(500)).toBe("Rp500");
    expect(formatRupiah(31_450_000)).toBe("Rp31.450.000");
    expect(formatRupiah(-50_000)).toBe("\u2212Rp50.000");
  });

  it("writes a loss with the minus sign U+2212, not a hyphen", () => {
    const text = formatRupiah(-50_000);
    expect(text.codePointAt(0)).toBe(0x2212);
    expect(text).not.toContain("-");
  });

  it.each([1.5, 0.1, Number.NaN, Number.POSITIVE_INFINITY, 2 ** 53])("throws on %s", (value) => {
    expect(() => formatRupiah(value)).toThrow(RangeError);
  });
});

describe("formatRupiahShort", () => {
  it("formats Rp27,1 jt", () => {
    expect(formatRupiahShort(27_100_000)).toBe("Rp27,1 jt");
    expect(formatRupiahShort(27_149_000)).toBe("Rp27,1 jt");
  });

  it("drops a trailing ,0 and uses rb and M around jt", () => {
    expect(formatRupiahShort(27_000_000)).toBe("Rp27 jt");
    expect(formatRupiahShort(850_000)).toBe("Rp850 rb");
    expect(formatRupiahShort(1_250_000_000)).toBe("Rp1,3 M");
    expect(formatRupiahShort(999)).toBe("Rp999");
  });

  it("moves up a unit when rounding reaches 1.000", () => {
    expect(formatRupiahShort(999_960_000)).toBe("Rp1 M");
    expect(formatRupiahShort(999_960)).toBe("Rp1 jt");
  });

  it("keeps the minus for a loss", () => {
    expect(formatRupiahShort(-3_200_000)).toBe("\u2212Rp3,2 jt");
  });

  it("throws on fractions", () => {
    expect(() => formatRupiahShort(1.5)).toThrow(RangeError);
  });
});

describe("rupiah", () => {
  it("brands whole amounts and refuses fractions", () => {
    expect(rupiah(1_818_000)).toBe(1_818_000);
    expect(() => rupiah(0.5)).toThrow(RangeError);
  });
});

describe("dates and times in the kos's time zone", () => {
  // 25 Dec 2025, 09:00 in Jakarta (WIB, UTC+7).
  const thursday = new Date("2025-12-25T02:00:00Z");
  // 23 Dec 2025, 09:00 in Jakarta.
  const tuesday = new Date("2025-12-23T02:00:00Z");
  const wib = { timeZone: "Asia/Jakarta" } as const;

  it("short date: Thu, 25 Dec and Kam, 25 Des", () => {
    expect(formatShortDate(thursday, { locale: "en", ...wib })).toBe("Thu, 25 Dec");
    expect(formatShortDate(thursday, { locale: "id", ...wib })).toBe("Kam, 25 Des");
  });

  it("a calendar day stays the same day: Sun, 31 Jan and Min, 31 Jan", () => {
    expect(formatDay("2027-01-31", "en")).toBe("Sun, 31 Jan");
    expect(formatDay("2027-01-31", "id")).toBe("Min, 31 Jan");
  });

  it("a day and month: 1 Jan, and 17 Agu in Indonesian", () => {
    expect(formatDayMonth("2027-01-01", "en")).toBe("1 Jan");
    expect(formatDayMonth("2026-08-17", "id")).toBe("17 Agu");
  });

  it("a day with its year: 2 Nov 2026 in both languages", () => {
    expect(formatDayWithYear("2026-11-02", "en")).toBe("2 Nov 2026");
    expect(formatDayWithYear("2026-11-02", "id")).toBe("2 Nov 2026");
    expect(formatDayWithYear("2026-08-17", "id")).toBe("17 Agu 2026");
    expect(formatDayLongMonth("2027-01-01", "en")).toBe("1 January");
    expect(formatDayLongMonth("2027-01-01", "id")).toBe("1 Januari");
    expect(formatDayFull("2026-12-25", "en")).toBe("25 December 2026");
    expect(formatDayFull("2026-12-25", "id")).toBe("25 Desember 2026");
  });

  it("list: and, dan", () => {
    expect(formatList(["Kos Melati 12"], "en")).toBe("Kos Melati 12");
    expect(formatList(["Kos Melati 12", "Kos Kenanga 5"], "en")).toBe("Kos Melati 12 and Kos Kenanga 5");
    expect(formatList(["3D", "3E", "3F"], "en")).toBe("3D, 3E and 3F");
    expect(formatList(["3D", "3E"], "id")).toBe("3D dan 3E");
  });

  it("time: 09:00 and 09.00", () => {
    expect(formatTime(thursday, { locale: "en", ...wib })).toBe("09:00");
    expect(formatTime(thursday, { locale: "id", ...wib })).toBe("09.00");
  });

  it("greeting date: Tuesday, 23 December and Selasa, 23 Desember", () => {
    expect(formatGreetingDate(tuesday, { locale: "en", ...wib })).toBe("Tuesday, 23 December");
    expect(formatGreetingDate(tuesday, { locale: "id", ...wib })).toBe("Selasa, 23 Desember");
  });

  it("uses the kos's zone, not the server's", () => {
    // 23:30 UTC on 24 Dec is already 25 Dec in Jakarta, 06:30 there, 07:30 in Makassar and 08:30 in Jayapura.
    const lateUtc = new Date("2025-12-24T23:30:00Z");
    expect(formatShortDate(lateUtc, { locale: "en", timeZone: "Asia/Jakarta" })).toBe("Thu, 25 Dec");
    expect(formatTime(lateUtc, { locale: "en", timeZone: "Asia/Jakarta" })).toBe("06:30");
    expect(formatTime(lateUtc, { locale: "en", timeZone: "Asia/Makassar" })).toBe("07:30");
    expect(formatTime(lateUtc, { locale: "en", timeZone: "Asia/Jayapura" })).toBe("08:30");
  });

  it("pads midnight and keeps 24-hour time", () => {
    const midnight = new Date("2025-12-24T17:00:00Z");
    expect(formatTime(midnight, { locale: "en", ...wib })).toBe("00:00");
    expect(formatTime(new Date("2025-12-25T11:05:00Z"), { locale: "id", ...wib })).toBe("18.05");
  });
});
