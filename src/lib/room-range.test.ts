import { describe, expect, it } from "vitest";
import { MAX_ROOMS_PER_ADD, parseRoomRange, takenRoomNames } from "./room-range";

const names = (from: string, to?: string) => {
  const result = parseRoomRange(from, to);
  if (!result.ok) throw new Error(result.error);
  return result.names;
};
const error = (from: string, to?: string) => {
  const result = parseRoomRange(from, to);
  return result.ok ? null : result.error;
};

describe("parseRoomRange()", () => {
  it("is one room with no end, an empty end, or the same name twice", () => {
    expect(names("7B")).toEqual(["7B"]);
    expect(names(" 7B ", "  ")).toEqual(["7B"]);
    expect(names("7B", "7B")).toEqual(["7B"]);
    expect(names("Garden room")).toEqual(["Garden room"]);
  });

  it("runs letters: 3D to 3F", () => {
    expect(names("3D", "3F")).toEqual(["3D", "3E", "3F"]);
    expect(names("3d", "3f")).toEqual(["3d", "3e", "3f"]);
    expect(names("A", "C")).toEqual(["A", "B", "C"]);
  });

  it("runs numbers: 101 to 105, A1 to A3, Room 9 to Room 11", () => {
    expect(names("101", "105")).toEqual(["101", "102", "103", "104", "105"]);
    expect(names("A1", "A3")).toEqual(["A1", "A2", "A3"]);
    expect(names("Room 9", "Room 11")).toEqual(["Room 9", "Room 10", "Room 11"]);
  });

  it("keeps the start's zero padding", () => {
    expect(names("01", "03")).toEqual(["01", "02", "03"]);
    expect(names("B-08", "B-11")).toEqual(["B-08", "B-09", "B-10", "B-11"]);
  });

  it("compares the prefix ignoring case and uses the start's spelling", () => {
    expect(names("kamar 1", "Kamar 2")).toEqual(["kamar 1", "kamar 2"]);
  });

  it("allows exactly 50 rooms and no more", () => {
    expect(names("1", String(MAX_ROOMS_PER_ADD))).toHaveLength(50);
    expect(error("1", "51")).toBe("too-many");
  });

  it.each([
    ["", undefined, "empty"],
    ["   ", "3F", "empty"],
    ["3D", "4F", "different-prefix"],
    ["A1", "B3", "different-prefix"],
    ["3D", "3", "not-a-range"],
    ["3D", "3/", "not-a-range"],
    ["#", "##", "not-a-range"],
    ["3F", "3D", "backwards"],
    ["10", "9", "backwards"],
    ["A very long room name", undefined, "too-long"],
    ["1", "A very long room name 9", "too-long"],
  ] as const)("refuses %j to %j: %s", (from, to, expected) => {
    expect(error(from, to)).toBe(expected);
  });

  it("allows names of exactly 20 characters", () => {
    expect(names("Kamar lantai atas 98", "Kamar lantai atas 99")).toEqual(["Kamar lantai atas 98", "Kamar lantai atas 99"]);
  });
});

describe("takenRoomNames()", () => {
  it("lists the names already used, in the order given, matching exactly", () => {
    expect(takenRoomNames(["3D", "3E", "3F"], ["3F", "1A", "3D", "3e"])).toEqual(["3D", "3F"]);
    expect(takenRoomNames(["3D"], [])).toEqual([]);
  });
});
