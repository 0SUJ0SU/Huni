import { describe, expect, it } from "vitest";
import { homeShows, kosReady } from "./first-day";

const none = { rooms: false, tenants: false, caretaker: false };
const rooms = { rooms: true, tenants: false, caretaker: true };
const ready = { rooms: true, tenants: true, caretaker: false };

describe("owner Home", () => {
  it("counts a kos as set up with rooms and a tenant, caretaker or not", () => {
    expect(kosReady(ready)).toBe(true);
    expect(kosReady(rooms)).toBe(false);
    expect(kosReady(none)).toBe(false);
  });

  it("shows one kos's first-day list until it's set up, then its To do", () => {
    expect(homeShows([{ kos: "a", ticks: rooms }])).toEqual({ kind: "firstDay", kos: "a", ticks: rooms });
    expect(homeShows([{ kos: "a", ticks: ready }])).toEqual({ kind: "todo", kos: ["a"] });
  });

  it("shows All kos's To do for every kos once any is set up, else the first kos's list", () => {
    expect(homeShows([{ kos: "a", ticks: rooms }, { kos: "b", ticks: ready }])).toEqual({ kind: "todo", kos: ["a", "b"] });
    expect(homeShows([{ kos: "a", ticks: none }, { kos: "b", ticks: rooms }])).toEqual({ kind: "firstDay", kos: "a", ticks: none });
  });

  it("shows nothing without a kos", () => {
    expect(homeShows([])).toBeNull();
  });
});
