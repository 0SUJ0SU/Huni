import { describe, expect, it } from "vitest";
import { demoFixture, fixtureDate, hasCurrentStay, monthsAgoInZone } from "./fixture";

const NOW = new Date("2026-12-19T05:00:00Z");
const ZONE = "Asia/Jakarta";

describe("demo fixture", () => {
  const [anggrek, melati] = demoFixture.kos;
  const roomOf = (tenant: string) =>
    demoFixture.kos.flatMap((k) => k.rooms).filter((r) => r.stays?.some((s) => s.some((o) => o.tenant === tenant)));

  it("has the mockup cast: Ibu Sari, Pak Joko on the first kos, Bu Ani on the second, Rani and Ayu in 7B", () => {
    expect(demoFixture.owner.name).toBe("Ibu Sari");
    expect(demoFixture.caretakers.map((c) => [c.name, c.kos])).toEqual([
      ["Pak Joko", 0],
      ["Bu Ani", 1],
    ]);
    expect(demoFixture.featuredTenant).toMatch(/^Rani/);
    const sevenB = anggrek!.rooms.find((r) => r.name === "7B")!;
    expect(sevenB.stays![0]!.map((o) => o.tenant)).toEqual(["Rani Pratiwi", "Ayu Kartika"]);
    expect(sevenB.type).toBe("Deluxe");
  });

  it("has two kos in WIB, rooms over two floors in every status, each room typed", () => {
    expect(demoFixture.kos).toHaveLength(2);
    for (const k of [anggrek!, melati!]) {
      expect(k.timezone).toBe(ZONE);
      expect(k.rooms.length).toBeGreaterThanOrEqual(11);
      expect(k.rooms.length).toBeLessThanOrEqual(14);
      expect(new Set(k.rooms.map((r) => r.floor))).toEqual(new Set(["Floor 1", "Floor 2"]));
      const shown = k.rooms.map((r) => (hasCurrentStay(r, NOW, ZONE) ? "occupied" : r.status));
      expect(new Set(shown)).toEqual(new Set(["vacant", "occupied", "reserved", "maintenance"]));
      expect(new Set(k.rooms.map((r) => r.name)).size).toBe(k.rooms.length);
      expect(new Set(k.rooms.map((r) => r.type))).toEqual(new Set(["Standard", "Deluxe", "Deluxe plus"]));
    }
    expect(demoFixture.roomTypes.map((t) => [t.name, t.price, t.maxOccupants])).toEqual([
      ["Standard", 1_350_000, 1],
      ["Deluxe", 1_750_000, 2],
      ["Deluxe plus", 2_100_000, 2],
    ]);
  });

  it("gives every tenant exactly one stay, and a room with a current stay the vacant setting", () => {
    for (const t of demoFixture.tenants) expect(roomOf(t.name), t.name).toHaveLength(1);
    for (const r of demoFixture.kos.flatMap((k) => k.rooms)) {
      if (hasCurrentStay(r, NOW, ZONE)) expect(r.status, r.name).toBe("vacant");
    }
    expect(new Set(demoFixture.tenants.map((t) => t.name)).size).toBe(demoFixture.tenants.length);
  });

  it("puts Dewi's past stay and Wulan's move-in today in 1B, and nobody in a stay over its type's max", () => {
    const oneB = anggrek!.rooms.find((r) => r.name === "1B")!;
    expect(oneB.stays!.map((s) => s.map((o) => o.tenant))).toEqual([["Dewi Lestari"], ["Wulan Sari"]]);
    expect(fixtureDate(oneB.stays![0]![0]!.until!, NOW, ZONE)).toBe("2026-11-29");
    expect(fixtureDate(oneB.stays![1]![0]!.from, NOW, ZONE)).toBe("2026-12-19");
    for (const k of demoFixture.kos) {
      for (const r of k.rooms) {
        const max = demoFixture.roomTypes.find((t) => t.name === r.type)!.maxOccupants;
        for (const s of r.stays ?? []) expect(s.length, r.name).toBeLessThanOrEqual(max);
      }
    }
  });

  it("names only tenants, rooms and kos it has in its stories", () => {
    const tenants = new Set(demoFixture.tenants.map((t) => t.name));
    const anggrekRooms = new Set(anggrek!.rooms.map((r) => r.name));
    expect(tenants.has(demoFixture.featuredTenant)).toBe(true);
    expect(tenants.has(demoFixture.moveOutNotice.tenant)).toBe(true);
    for (const j of demoFixture.joinedWithCode) expect(tenants.has(j.tenant)).toBe(true);
    for (const c of demoFixture.checks) expect(tenants.has(c.tenant)).toBe(true);
    for (const m of demoFixture.moveRequests) {
      expect(tenants.has(m.tenant)).toBe(true);
      expect(roomOf(m.tenant)[0]!.name).not.toBe(m.to);
      expect(anggrekRooms.has(m.to)).toBe(true);
    }
    expect(demoFixture.kos[demoFixture.openCode.kos]!.rooms.some((r) => r.name === demoFixture.openCode.room)).toBe(true);
  });

  it("keeps the code's room and the pending request's room free, and the waitlist's room taken", () => {
    const room = (name: string) => anggrek!.rooms.find((r) => r.name === name)!;
    const code = room(demoFixture.openCode.room);
    expect(code.status).toBe("vacant");
    expect(code.stays ?? []).toEqual([]);
    for (const m of demoFixture.moveRequests) {
      if (m.status === "pending") expect(hasCurrentStay(room(m.to), NOW, ZONE)).toBe(false);
      if (m.status === "waiting") expect(hasCurrentStay(room(m.to), NOW, ZONE)).toBe(true);
    }
    expect(demoFixture.moveRequests.filter((m) => m.status === "waiting").map((m) => m.to)).toEqual(["2D", "2D"]);
    expect(roomOf(demoFixture.moveOutNotice.tenant)[0]!.name).toBe("2D");
  });

  it("sends Budi's notice the default 30 days ahead, so the writers would have taken it", () => {
    const n = demoFixture.moveOutNotice;
    const sent = fixtureDate(n.sent, NOW, ZONE);
    const lastDay = fixtureDate(n.lastDay, NOW, ZONE);
    expect((Date.parse(lastDay) - Date.parse(sent)) / 86_400_000).toBe(30);
  });

  it("fits the database checks", () => {
    const phone = /^\+62[0-9]{9,12}$/;
    const phones = [demoFixture.owner.phone, ...demoFixture.caretakers.map((c) => c.phone), ...demoFixture.tenants.map((t) => t.phone)];
    for (const p of phones) expect(p).toMatch(phone);
    expect(new Set(phones).size).toBe(phones.length);
    const rani = demoFixture.tenants.find((t) => t.name === demoFixture.featuredTenant)!;
    expect(rani.emergency).toEqual({ name: "Ibu Wati", relation: "Mother", phone: expect.stringMatching(phone) });
    for (const t of demoFixture.roomTypes) expect(t.sizeLabel.length).toBeLessThanOrEqual(20);
    for (const k of demoFixture.kos) {
      expect(k.name.trim().length).toBeGreaterThan(0);
      expect(k.name.length).toBeLessThanOrEqual(60);
      expect(k.address.length).toBeLessThanOrEqual(200);
      for (const r of k.rooms) expect(r.name.length).toBeLessThanOrEqual(20);
    }
    for (const c of demoFixture.checks) {
      for (const item of Object.values(c.items ?? {})) expect(item.note?.length ?? 0).toBeLessThanOrEqual(200);
    }
  });
});

describe("fixtureDate", () => {
  it.each([
    [{ monthsAgo: 8 }, "2026-04-19"],
    [{ daysAgo: 20 }, "2026-11-29"],
    [{ daysAhead: 21 }, "2027-01-09"],
    ["first-of-next-month", "2027-01-01"],
    ["first-of-month", "2026-12-01"],
  ] as const)("%j on 19 Dec 2026 → %s", (day, expected) => {
    expect(fixtureDate(day, NOW, ZONE)).toBe(expected);
  });

  it("takes last month's 1st while this month's is under a week old", () => {
    expect(fixtureDate("first-of-month", new Date("2026-12-07T05:00:00Z"), ZONE)).toBe("2026-11-01");
    expect(fixtureDate("first-of-month", new Date("2026-12-08T05:00:00Z"), ZONE)).toBe("2026-12-01");
    expect(fixtureDate("first-of-month", new Date("2027-01-03T05:00:00Z"), ZONE)).toBe("2026-12-01");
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
    expect(monthsAgoInZone(new Date(now), months, ZONE)).toBe(expected);
  });
});
