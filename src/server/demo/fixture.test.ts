import { describe, expect, it } from "vitest";
import { demoFixture, monthsAgoInZone } from "./fixture";

describe("demo fixture", () => {
  const [anggrek, melati] = demoFixture.kos;

  it("has the mockup cast: Ibu Sari, Pak Joko on the first kos, Rani in 7B there", () => {
    expect(demoFixture.owner.name).toBe("Ibu Sari");
    expect(demoFixture.caretaker).toEqual({ name: "Pak Joko", kos: 0 });
    const rani = demoFixture.tenants[demoFixture.featuredTenant]!;
    expect(rani.name).toMatch(/^Rani/);
    expect(anggrek!.rooms.find((r) => r.tenant === demoFixture.featuredTenant)?.name).toBe("7B");
  });

  it("has two kos in WIB with about twelve rooms each over two floors, in mixed statuses", () => {
    expect(demoFixture.kos).toHaveLength(2);
    for (const k of [anggrek!, melati!]) {
      expect(k.timezone).toBe("Asia/Jakarta");
      expect(k.rooms.length).toBeGreaterThanOrEqual(11);
      expect(k.rooms.length).toBeLessThanOrEqual(13);
      expect(new Set(k.rooms.map((r) => r.floor))).toEqual(new Set(["Floor 1", "Floor 2"]));
      expect(new Set(k.rooms.map((r) => r.status))).toEqual(new Set(["vacant", "occupied", "reserved", "maintenance"]));
      expect(new Set(k.rooms.map((r) => r.name)).size).toBe(k.rooms.length);
    }
  });

  it("puts exactly one tenant in every occupied room and none elsewhere", () => {
    const rooms = demoFixture.kos.flatMap((k) => k.rooms);
    for (const r of rooms) expect(r.tenant !== undefined).toBe(r.status === "occupied");
    const tenants = rooms.flatMap((r) => (r.tenant === undefined ? [] : [r.tenant]));
    expect([...tenants].sort((a, b) => a - b)).toEqual(demoFixture.tenants.map((_, i) => i));
  });

  it("fits the database checks", () => {
    for (const k of demoFixture.kos) {
      expect(k.name.trim().length).toBeGreaterThan(0);
      expect(k.name.length).toBeLessThanOrEqual(60);
      expect(k.address.length).toBeLessThanOrEqual(200);
      for (const r of k.rooms) expect(r.name.length).toBeLessThanOrEqual(20);
    }
  });
});

describe("monthsAgoInZone", () => {
  it.each([
    ["2026-12-06T05:00:00Z", 0, "2026-12-06"],
    ["2026-12-06T05:00:00Z", 8, "2026-04-06"],
    ["2026-12-06T05:00:00Z", 14, "2025-10-06"],
    // 31 March minus one month clamps to the end of February.
    ["2026-03-31T05:00:00Z", 1, "2026-02-28"],
    ["2028-03-31T05:00:00Z", 1, "2028-02-29"],
    // 18:00 UTC on 31 Dec is already 1 Jan in Jakarta (UTC+7).
    ["2026-12-31T18:00:00Z", 0, "2027-01-01"],
  ])("%s minus %i months → %s", (now, months, expected) => {
    expect(monthsAgoInZone(new Date(now), months, "Asia/Jakarta")).toBe(expected);
  });
});
