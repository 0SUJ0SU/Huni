import { describe, expect, it } from "vitest";
import { MAX_LIVE_DEMOS, maxLiveDemos } from "./clone";

describe("maxLiveDemos", () => {
  it("is 300 unless lowered", () => {
    expect(maxLiveDemos({})).toBe(MAX_LIVE_DEMOS);
    expect(MAX_LIVE_DEMOS).toBe(300);
  });

  it("can be lowered, down to 0", () => {
    expect(maxLiveDemos({ DEMO_MAX_LIVE_DEMOS: "0" })).toBe(0);
    expect(maxLiveDemos({ DEMO_MAX_LIVE_DEMOS: "12" })).toBe(12);
  });

  it("is never raised, and ignores anything that isn't a whole number", () => {
    expect(maxLiveDemos({ DEMO_MAX_LIVE_DEMOS: "5000" })).toBe(300);
    for (const raw of ["", "-1", "1.5", "lots", " 3"]) expect(maxLiveDemos({ DEMO_MAX_LIVE_DEMOS: raw })).toBe(300);
  });
});
