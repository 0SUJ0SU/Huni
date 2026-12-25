import { describe, expect, it } from "vitest";
import { tenantHomeShows } from "./tenant-home";

const stay = { state: "current", today: "2027-01-16", startsOn: "2026-05-01", endsOn: null, notice: null, move: null, emergency: { name: "Ibu Wati" } } as const;

describe("tenantHomeShows", () => {
  it("follows the stay's state", () => {
    expect(tenantHomeShows({ ...stay, state: "upcoming" })).toEqual({ kind: "beforeMoveIn" });
    expect(tenantHomeShows({ ...stay, state: "former", endsOn: "2026-12-31" })).toEqual({ kind: "movedOut" });
    expect(tenantHomeShows(stay)).toEqual({ kind: "living", setUp: false });
  });

  it("shows Get set up on the first day, and after it until there's an emergency contact", () => {
    expect(tenantHomeShows({ ...stay, startsOn: stay.today })).toEqual({ kind: "living", setUp: true });
    expect(tenantHomeShows({ ...stay, emergency: null })).toEqual({ kind: "living", setUp: true });
  });

  it("is moving out from the day the notice is sent", () => {
    const notice = { status: "sent", lastDay: "2027-01-31" };
    expect(tenantHomeShows({ ...stay, notice })).toEqual({ kind: "movingOut", lastDay: "2027-01-31", confirmed: false });
    expect(tenantHomeShows({ ...stay, endsOn: "2027-01-31", notice: { ...notice, status: "confirmed" } })).toMatchObject({ confirmed: true });
  });

  it("counts a last day the owner set, but not one from a booked move", () => {
    expect(tenantHomeShows({ ...stay, endsOn: "2027-01-31" })).toEqual({ kind: "movingOut", lastDay: "2027-01-31", confirmed: true });
    expect(tenantHomeShows({ ...stay, endsOn: "2027-01-31", move: { toRoomName: "2C" } })).toEqual({ kind: "living", setUp: false });
  });
});
