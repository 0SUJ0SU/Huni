import { describe, expect, it } from "vitest";
import { type TenantStay, tenantStanding } from "./standing";

const JAKARTA = "Asia/Jakarta";
const JAYAPURA = "Asia/Jayapura";

/** 10 March 2027, 12:00 in Jakarta. */
const NOW = new Date("2027-03-10T05:00:00Z");

function stay(id: string, startsOn: string, endsOn: string | null, timezone = JAKARTA): TenantStay {
  return { tenancyId: `stay_${id}`, roomId: `room_${id}`, kosId: `kos_${id}`, startsOn, endsOn, timezone };
}

describe("tenantStanding()", () => {
  it("is null with no stay at all", () => {
    expect(tenantStanding([], NOW)).toBeNull();
  });

  it("is current while a stay is open, or ends today", () => {
    expect(tenantStanding([stay("a", "2026-01-01", null)], NOW)).toEqual({
      state: "current",
      kosId: "kos_a",
      roomId: "room_a",
      tenancyId: "stay_a",
      accessUntil: null,
    });
    expect(tenantStanding([stay("a", "2026-01-01", "2027-03-10")], NOW)?.state).toBe("current");
    expect(tenantStanding([stay("a", "2027-03-10", null)], NOW)?.state).toBe("current");
  });

  it("is upcoming before the first day, in the earliest upcoming room", () => {
    expect(tenantStanding([stay("late", "2027-05-01", null), stay("soon", "2027-03-11", null)], NOW)).toEqual({
      state: "upcoming",
      kosId: "kos_soon",
      roomId: "room_soon",
      tenancyId: "stay_soon",
      accessUntil: null,
    });
  });

  it("stays current with a move booked, and upcoming wins over an ended stay", () => {
    const moving = [stay("old", "2026-01-01", "2027-03-20"), stay("new", "2027-03-21", null)];
    expect(tenantStanding(moving, NOW)).toEqual(expect.objectContaining({ state: "current", roomId: "room_old" }));
    const rejoining = [stay("old", "2025-01-01", "2025-06-30"), stay("new", "2027-04-01", null)];
    expect(tenantStanding(rejoining, NOW)).toEqual(expect.objectContaining({ state: "upcoming", roomId: "room_new" }));
  });

  it("is former for 90 days after the last stay ends, with no room", () => {
    const stays = [stay("first", "2025-01-01", "2025-12-31"), stay("last", "2026-01-01", "2027-01-01")];
    expect(tenantStanding(stays, NOW)).toEqual({
      state: "former",
      kosId: "kos_last",
      roomId: null,
      tenancyId: "stay_last",
      accessUntil: "2027-04-01",
    });
  });

  it("ends the day after the window, in the kos's timezone", () => {
    // Ended 1 Jan 2027: access until 1 Apr 2027, that day included.
    const lastDay = new Date("2027-04-01T16:59:00Z"); // 23:59 in Jakarta
    const dayAfter = new Date("2027-04-01T17:00:00Z"); // 00:00 on 2 April in Jakarta
    expect(tenantStanding([stay("a", "2026-01-01", "2027-01-01")], lastDay)?.state).toBe("former");
    expect(tenantStanding([stay("a", "2026-01-01", "2027-01-01")], dayAfter)).toBeNull();
    // Jayapura is UTC+9: 15:00 UTC on 1 April is already 2 April there.
    expect(tenantStanding([stay("a", "2026-01-01", "2027-01-01", JAYAPURA)], new Date("2027-04-01T15:00:00Z"))).toBeNull();
  });

  it("dates each stay in its own kos's timezone", () => {
    // 23:30 on 10 March in Jakarta is 01:30 on 11 March in Jayapura.
    const late = new Date("2027-03-10T16:30:00Z");
    expect(tenantStanding([stay("a", "2027-03-11", null, JAKARTA)], late)?.state).toBe("upcoming");
    expect(tenantStanding([stay("a", "2027-03-11", null, JAYAPURA)], late)?.state).toBe("current");
  });
});
