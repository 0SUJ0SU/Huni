import { describe, expect, it } from "vitest";
import { filterRoomGroups, parseRoomFilter, roomFilterCounts, roomRowLines } from "./room-row";

const today = "2026-12-22";
const base = { status: "vacant" as const, occupants: [], availableFrom: null, waiting: 0 };

describe("roomRowLines", () => {
  it("names who lives there today, and the type as the value", () => {
    const row = {
      ...base,
      status: "occupied" as const,
      occupants: [
        { name: "Nadia", startsOn: "2026-01-01", endsOn: null },
        { name: "Putri", startsOn: "2026-02-01", endsOn: null },
      ],
    };
    expect(roomRowLines(row, today)).toEqual({ line: { kind: "living", names: ["Nadia", "Putri"], leavingOn: null }, value: { kind: "type" } });
  });

  it("gives the last day once everyone living there has one", () => {
    const row = { ...base, status: "occupied" as const, occupants: [{ name: "Budi", startsOn: "2025-08-01", endsOn: "2027-01-31" }], availableFrom: "2027-02-01" };
    expect(roomRowLines(row, today).line).toEqual({ kind: "living", names: ["Budi"], leavingOn: "2027-01-31" });
  });

  it("shows the waiting count in place of the type or status", () => {
    expect(roomRowLines({ ...base, status: "occupied", occupants: [{ name: "Budi", startsOn: "2025-08-01", endsOn: null }], waiting: 2 }, today).value).toEqual({
      kind: "waiting",
      count: 2,
    });
    expect(roomRowLines({ ...base, waiting: 1 }, today).value).toEqual({ kind: "waiting", count: 1 });
  });

  it("names who moves in first and when, for a room reserved by an upcoming stay", () => {
    const row = {
      ...base,
      status: "reserved" as const,
      occupants: [
        { name: "Sari", startsOn: "2027-02-01", endsOn: null },
        { name: "Rani", startsOn: "2027-01-01", endsOn: null },
      ],
    };
    expect(roomRowLines(row, today)).toEqual({ line: { kind: "movingIn", names: ["Rani"], on: "2027-01-01" }, value: { kind: "status", status: "reserved" } });
  });

  it("says free now for a vacant room, and the type otherwise", () => {
    expect(roomRowLines(base, today)).toEqual({ line: { kind: "freeNow" }, value: { kind: "status", status: "vacant" } });
    expect(roomRowLines({ ...base, status: "maintenance" }, today)).toEqual({ line: { kind: "type" }, value: { kind: "status", status: "maintenance" } });
    expect(roomRowLines({ ...base, status: "reserved" }, today).line).toEqual({ kind: "type" });
  });
});

describe("room filters", () => {
  const groups = [
    { label: "Floor 1", rooms: [{ status: "occupied" as const }, { status: "vacant" as const }] },
    { label: "Floor 2", rooms: [{ status: "maintenance" as const }, { status: "reserved" as const }] },
  ];

  it("counts the rooms each filter shows", () => {
    expect(roomFilterCounts(groups)).toEqual({ all: 4, vacant: 1, repair: 1 });
  });

  it("keeps the matching rooms and drops floors left empty", () => {
    expect(filterRoomGroups(groups, "vacant")).toEqual([{ label: "Floor 1", rooms: [{ status: "vacant" }] }]);
    expect(filterRoomGroups(groups, "all")).toEqual(groups);
  });

  it("reads anything unknown as All", () => {
    expect(parseRoomFilter("repair")).toBe("repair");
    expect(parseRoomFilter("everything")).toBe("all");
    expect(parseRoomFilter(undefined)).toBe("all");
  });
});
