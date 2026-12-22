import { describe, expect, it } from "vitest";
import { availableFrom, isActiveOn, isUpcoming, roomStatus } from "./status";

const today = "2026-12-15";
const room = (status: "vacant" | "reserved" | "maintenance" = "vacant") => ({ status });
const current = { startsOn: "2026-06-01", endsOn: null };
const endsToday = { startsOn: "2026-06-01", endsOn: "2026-12-15" };
const ended = { startsOn: "2026-01-01", endsOn: "2026-12-14" };
const upcoming = { startsOn: "2027-01-01", endsOn: null };
const startsToday = { startsOn: "2026-12-15", endsOn: null };

describe("roomStatus", () => {
  it("is occupied while a stay is active today, whatever else is true", () => {
    expect(roomStatus(room(), [current], [], today)).toBe("occupied");
    expect(roomStatus(room(), [endsToday], [], today)).toBe("occupied");
    expect(roomStatus(room(), [startsToday], [], today)).toBe("occupied");
    expect(roomStatus(room("reserved"), [current, upcoming], [{}], today)).toBe("occupied");
  });

  it("is reserved with an upcoming stay, an open invite, or the owner's setting", () => {
    expect(roomStatus(room(), [upcoming], [], today)).toBe("reserved");
    expect(roomStatus(room(), [], [{}], today)).toBe("reserved");
    expect(roomStatus(room("reserved"), [], [], today)).toBe("reserved");
    expect(roomStatus(room("maintenance"), [upcoming], [], today)).toBe("reserved");
  });

  it("is under repair when the owner set maintenance and nothing comes before it", () => {
    expect(roomStatus(room("maintenance"), [ended], [], today)).toBe("maintenance");
  });

  it("is vacant otherwise, ended stays included", () => {
    expect(roomStatus(room(), [], [], today)).toBe("vacant");
    expect(roomStatus(room(), [ended], [], today)).toBe("vacant");
  });
});

describe("date runs", () => {
  it("are active from their first day to their last, inclusive", () => {
    expect(isActiveOn(endsToday, today)).toBe(true);
    expect(isActiveOn(ended, today)).toBe(false);
    expect(isActiveOn(upcoming, today)).toBe(false);
    expect(isUpcoming(upcoming, today)).toBe(true);
    expect(isUpcoming(startsToday, today)).toBe(false);
  });
});

describe("availableFrom", () => {
  it("is the day after the last occupant leaves, once everyone has a last day", () => {
    expect(availableFrom([{ startsOn: "2026-01-01", endsOn: "2027-01-31" }])).toBe("2027-02-01");
    expect(
      availableFrom([
        { startsOn: "2026-01-01", endsOn: "2027-01-31" },
        { startsOn: "2026-06-01", endsOn: "2027-02-14" },
      ]),
    ).toBe("2027-02-15");
  });

  it("is null while someone stays on, and for an empty room", () => {
    expect(
      availableFrom([
        { startsOn: "2026-01-01", endsOn: "2027-01-31" },
        { startsOn: "2026-06-01", endsOn: null },
      ]),
    ).toBeNull();
    expect(availableFrom([])).toBeNull();
  });
});
