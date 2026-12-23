import { describe, expect, it } from "vitest";
import { freedOn, roomsFreeOn } from "./moves";

describe("freedOn", () => {
  it("frees the room the day after a lone occupant's last day", () => {
    expect(freedOn("2027-01-31", [])).toBe("2027-02-01");
  });

  it("waits for the last of the stay to leave", () => {
    expect(freedOn("2027-01-31", [{ endsOn: "2027-02-14" }])).toBe("2027-02-15");
    expect(freedOn("2027-01-31", [{ endsOn: "2026-12-31" }])).toBe("2027-02-01");
  });

  it("never frees it while someone else stays on", () => {
    expect(freedOn("2027-01-31", [{ endsOn: "2027-02-14" }, { endsOn: null }])).toBeNull();
  });
});

describe("roomsFreeOn", () => {
  const rooms = [
    { name: "2C", freeFrom: "2026-12-23", maxOccupants: 1 },
    { name: "3D", freeFrom: "2027-01-03", maxOccupants: 2 },
    { name: "4B", freeFrom: null, maxOccupants: 2 },
  ];

  it("keeps rooms free on or before the date, never those without a free date", () => {
    expect(roomsFreeOn(rooms, "2026-12-23", 1).map((r) => r.name)).toEqual(["2C"]);
    expect(roomsFreeOn(rooms, "2027-01-03", 1).map((r) => r.name)).toEqual(["2C", "3D"]);
  });

  it("leaves out rooms for one when two move", () => {
    expect(roomsFreeOn(rooms, "2027-01-03", 2).map((r) => r.name)).toEqual(["3D"]);
  });
});
