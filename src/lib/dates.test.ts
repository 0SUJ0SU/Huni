import { describe, expect, it } from "vitest";
import { addDays, daysBetween, firstOfNextMonth, isIsoDate, maxDate, startOfDayIn, todayIn } from "./dates";

describe("todayIn", () => {
  // 16:30 UTC on 31 December is already 1 January in WITA and WIT, still 31 December in WIB.
  const now = new Date("2026-12-31T16:30:00Z");
  it("uses the kos's time zone, not the server's", () => {
    expect(todayIn("Asia/Jakarta", now)).toBe("2026-12-31");
    expect(todayIn("Asia/Makassar", now)).toBe("2027-01-01");
    expect(todayIn("Asia/Jayapura", now)).toBe("2027-01-01");
  });
});

describe("date arithmetic", () => {
  it("adds days across months, years and leap days", () => {
    expect(addDays("2026-01-31", 1)).toBe("2026-02-01");
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
    expect(addDays("2028-02-28", 1)).toBe("2028-02-29");
    expect(addDays("2026-03-01", -1)).toBe("2026-02-28");
    expect(addDays("2026-12-15", 30)).toBe("2027-01-14");
  });

  it("finds the 1st of next month", () => {
    expect(firstOfNextMonth("2026-12-15")).toBe("2027-01-01");
    expect(firstOfNextMonth("2026-01-31")).toBe("2026-02-01");
    expect(firstOfNextMonth("2026-02-01")).toBe("2026-03-01");
  });

  it("counts days between dates", () => {
    expect(daysBetween("2026-12-15", "2027-01-14")).toBe(30);
    expect(daysBetween("2026-12-15", "2026-12-15")).toBe(0);
    expect(daysBetween("2026-12-15", "2026-12-14")).toBe(-1);
  });

  it("picks the later date", () => {
    expect(maxDate("2026-12-15", "2027-01-01")).toBe("2027-01-01");
    expect(maxDate("2027-01-01", "2026-12-15")).toBe("2027-01-01");
  });

  it("knows a real date", () => {
    expect(isIsoDate("2028-02-29")).toBe(true);
    expect(isIsoDate("2026-02-29")).toBe(false);
    expect(isIsoDate("2026-2-1")).toBe(false);
    expect(isIsoDate(20261201)).toBe(false);
    expect(() => addDays("2026-13-01", 1)).toThrow(RangeError);
  });

  it("finds midnight in a kos's time zone", () => {
    expect(startOfDayIn("2026-12-15", "Asia/Jakarta").toISOString()).toBe("2026-12-14T17:00:00.000Z");
    expect(startOfDayIn("2026-12-15", "Asia/Makassar").toISOString()).toBe("2026-12-14T16:00:00.000Z");
    expect(startOfDayIn("2026-12-15", "Asia/Jayapura").toISOString()).toBe("2026-12-14T15:00:00.000Z");
  });
});
