import { describe, expect, it } from "vitest";
import { typeLine } from "./type-line";

const free = (name: string) => ({ name, yours: false, availability: { kind: "free" as const } });
const from = (name: string, date: string) => ({ name, yours: false, availability: { kind: "from" as const, date } });
const taken = (name: string) => ({ name, yours: false, availability: { kind: "status" as const } });

describe("typeLine", () => {
  it("names your room before anything else", () => {
    expect(typeLine([{ ...taken("7B"), yours: true }, free("2C")])).toEqual({ kind: "yours", room: "7B" });
  });
  it("names the rooms free now, then the first to come free", () => {
    expect(typeLine([taken("2A"), free("2C"), from("2D", "2027-02-01"), free("2E")])).toEqual({ kind: "free", rooms: ["2C", "2E"] });
    expect(typeLine([from("1A", "2027-03-01"), from("1B", "2027-02-01"), taken("1C")])).toEqual({ kind: "from", room: "1B", date: "2027-02-01" });
  });
  it("says so when nothing has a date", () => {
    expect(typeLine([taken("1A")])).toEqual({ kind: "none" });
    expect(typeLine([])).toEqual({ kind: "none" });
  });
});
