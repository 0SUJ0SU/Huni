import { describe, expect, it } from "vitest";
import { freedOn, refusedCodes, roomsFreeOn } from "./moves";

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

describe("refusedCodes", () => {
  const budi = { occupancyId: "budi", tenancyId: "t1", startsOn: "2026-06-01", endsOn: "2027-01-10" };
  const code = { id: "a", moveInOn: "2027-01-11" };
  const refused = (room: Parameters<typeof refusedCodes>[1], lastDay: string | null, codes = [code]) => refusedCodes(codes, room, "budi", lastDay).map((c) => c.id);

  it("names a code whose move-in date the leaver would still be there on", () => {
    const room = { occupants: [budi], maxOccupants: 1 };
    expect(refused(room, "2027-01-10")).toEqual([]);
    expect(refused(room, "2027-01-11")).toEqual(["a"]);
    expect(refused(room, null)).toEqual(["a"]);
  });

  it("leaves out a code that still has a space in a room for two", () => {
    expect(refused({ occupants: [budi], maxOccupants: 2 }, "2027-01-20")).toEqual([]);
    const ayu = { occupancyId: "ayu", tenancyId: "t1", startsOn: "2026-06-01", endsOn: null };
    expect(refused({ occupants: [budi, ayu], maxOccupants: 2 }, "2027-01-10")).toEqual([]);
    expect(refused({ occupants: [budi, ayu], maxOccupants: 2 }, "2027-01-20")).toEqual(["a"]);
  });

  it("names only the second of two codes when one space is left", () => {
    const codes = [{ id: "b", moveInOn: "2027-01-15" }, code];
    expect(refused({ occupants: [budi], maxOccupants: 2 }, "2027-01-20", codes)).toEqual(["b"]);
    expect(refused({ occupants: [budi], maxOccupants: 2 }, "2027-01-12", codes)).toEqual([]);
  });

  it("says nothing about a room that's full without the leaver", () => {
    const next = { occupancyId: "next", tenancyId: "t2", startsOn: "2027-01-11", endsOn: null };
    expect(refused({ occupants: [budi, next], maxOccupants: 1 }, "2027-01-10")).toEqual([]);
  });
});
