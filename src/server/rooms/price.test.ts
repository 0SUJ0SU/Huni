import { describe, expect, it } from "vitest";
import { rupiah } from "@/i18n/format";
import { type RentRow, rentOn, roomPrice } from "./price";

describe("roomPrice()", () => {
  const type = { price: rupiah(1_350_000) };

  it("is the type's price without a room rent", () => {
    expect(roomPrice({ rentOverride: null }, type)).toBe(1_350_000);
  });

  it("is the room's own rent when it has one, higher or lower", () => {
    expect(roomPrice({ rentOverride: rupiah(1_500_000) }, type)).toBe(1_500_000);
    expect(roomPrice({ rentOverride: rupiah(1_200_000) }, type)).toBe(1_200_000);
  });
});

describe("rentOn()", () => {
  const row = (fromDate: string, amount: number): RentRow => ({ fromDate, amount: rupiah(amount) });
  // A stay from 1 Jan at 1.350.000, a price change from 1 Jul and a type change from 1 Oct, out of order on purpose.
  const rows = [row("2026-10-01", 1_800_000), row("2026-01-01", 1_350_000), row("2026-07-01", 1_500_000)];

  it("is null before the stay's first row, or with no rows", () => {
    expect(rentOn(rows, "2025-12-31")).toBeNull();
    expect(rentOn([], "2026-03-01")).toBeNull();
  });

  it("takes the start rent from the first day", () => {
    expect(rentOn(rows, "2026-01-01")).toBe(1_350_000);
    expect(rentOn(rows, "2026-06-30")).toBe(1_350_000);
  });

  it("changes on the day a change takes effect, not before", () => {
    expect(rentOn(rows, "2026-07-01")).toBe(1_500_000);
    expect(rentOn(rows, "2026-09-30")).toBe(1_500_000);
    expect(rentOn(rows, "2026-10-01")).toBe(1_800_000);
  });

  it("keeps the latest row for any later date", () => {
    expect(rentOn(rows, "2030-01-01")).toBe(1_800_000);
  });

  it("follows a lower rent too", () => {
    expect(rentOn([row("2026-01-01", 1_500_000), row("2026-04-01", 1_200_000)], "2026-04-15")).toBe(1_200_000);
  });
});
