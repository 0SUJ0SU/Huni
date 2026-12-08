import { describe, expect, it } from "vitest";
import { MOTION, MOTION_CSS, REDUCED, spring, SPRINGS, timed, TIMINGS } from "./tokens";

// The design system's Motion table.
describe("motion tokens", () => {
  it("has the three springs", () => {
    expect(SPRINGS).toEqual({
      snappy: { stiffness: 500, damping: 34, mass: 1 },
      default: { stiffness: 320, damping: 32, mass: 1 },
      gentle: { stiffness: 220, damping: 28, mass: 1 },
    });
    expect(spring("gentle")).toEqual({ type: "spring", stiffness: 220, damping: 28, mass: 1 });
  });

  it("has the CSS fallbacks and the timed tokens", () => {
    expect(TIMINGS.snappy).toEqual({ duration: 200, ease: [0.2, 0.9, 0.3, 1.2] });
    expect(TIMINGS.default).toEqual({ duration: 350, ease: [0.32, 0.72, 0, 1] });
    expect(TIMINGS.gentle).toEqual({ duration: 450, ease: [0.32, 0.72, 0, 1] });
    expect(TIMINGS.fade).toEqual({ duration: 180, ease: "easeOut" });
    expect(TIMINGS.count).toEqual({ duration: 600, ease: [0.16, 1, 0.3, 1] });
    expect(timed("fade")).toEqual({ duration: 0.18, ease: "easeOut" });
    expect(REDUCED.duration).toBe(150);
  });

  it("fixes press, push, tab and skeleton values", () => {
    expect(MOTION).toMatchObject({ pressScale: 0.97, tabRise: 8, pushUnderShift: 0.3, pushUnderOpacity: 0.9, breath: 1400 });
  });
});

describe("MOTION_CSS", () => {
  it("defines a duration and ease for every token", () => {
    expect(MOTION_CSS).toContain("--motion-snappy-duration:200ms;--motion-snappy-ease:cubic-bezier(0.2, 0.9, 0.3, 1.2);");
    expect(MOTION_CSS).toContain("--motion-gentle-duration:450ms;--motion-gentle-ease:cubic-bezier(0.32, 0.72, 0, 1);");
    expect(MOTION_CSS).toContain("--motion-fade-duration:180ms;--motion-fade-ease:ease-out;");
    expect(MOTION_CSS).toContain(".motion-breath{animation:motion-breath 1400ms");
  });

  it("fades content in over 180ms, on its own or as each child is added", () => {
    expect(MOTION_CSS).toContain(".motion-fade-in,.motion-fade-children>*{animation:motion-fade-in var(--motion-fade-duration)");
  });

  it("turns movement into cross-fades, numbers into final values, and stills press and breath with reduced motion", () => {
    const reduced = MOTION_CSS.slice(MOTION_CSS.indexOf("@media (prefers-reduced-motion: reduce)"));
    expect(reduced).toContain("--motion-default-duration:150ms;--motion-default-ease:ease-out;");
    expect(reduced).toContain("--motion-snappy-duration:150ms;");
    expect(reduced).toContain("--motion-count-duration:0ms;");
    expect(reduced).toContain(".motion-press:active{transform:none}");
    expect(reduced).toContain(".motion-breath{animation:none}");
  });
});
