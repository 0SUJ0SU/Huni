/**
 * Huni's motion tokens, from the design system's Motion section. Everything
 * that moves reads its timing from here: Motion springs in React, and the CSS
 * fallbacks (custom properties and a few classes) that MOTION_CSS puts in
 * <head>. Reduced motion is handled here once: MotionProvider tells Motion to
 * drop movement, and MOTION_CSS swaps every fallback for a short cross-fade.
 */

export type SpringToken = "snappy" | "default" | "gentle";

/** Stiffness / damping / mass. snappy: presses, toggles, the tab pill. default: pushes, lists. gentle: sheets, shared elements. */
export const SPRINGS = {
  snappy: { stiffness: 500, damping: 34, mass: 1 },
  default: { stiffness: 320, damping: 32, mass: 1 },
  gentle: { stiffness: 220, damping: 28, mass: 1 },
} as const satisfies Record<SpringToken, { stiffness: number; damping: number; mass: number }>;

/** The iOS sheet curve: the fallback whenever a spring isn't available. */
const IOS_CURVE = [0.32, 0.72, 0, 1] as const;

type Curve = readonly [number, number, number, number];
type Timing = { duration: number; ease: Curve | "easeOut" };

/** CSS fallbacks and the two timed (non-spring) tokens, durations in ms. */
export const TIMINGS = {
  snappy: { duration: 200, ease: [0.2, 0.9, 0.3, 1.2] },
  default: { duration: 350, ease: IOS_CURVE },
  gentle: { duration: 450, ease: IOS_CURVE },
  fade: { duration: 180, ease: "easeOut" },
  count: { duration: 600, ease: [0.16, 1, 0.3, 1] },
} as const satisfies Record<SpringToken | "fade" | "count", Timing>;

/** With reduced motion, pushes, sheets and shared elements become this cross-fade. */
export const REDUCED = { duration: 150, ease: "easeOut" } as const satisfies Timing;

/** Other values the design system fixes. */
export const MOTION = {
  /** Buttons, rows and tiles while held. */
  pressScale: 0.97,
  /** Tab content rises this far as it fades in. */
  tabRise: 8,
  /** The page underneath a push moves this share of its width and dims to this opacity. */
  pushUnderShift: 0.3,
  pushUnderOpacity: 0.9,
  /** Skeleton breath, one full cycle. */
  breath: 1400,
  /** A badge bumps to this scale when its count changes. */
  badgeBump: 1.15,
} as const;

/**
 * The intro (design system, Motion: Intro and sign in, and the Intro board).
 * The lime splash settles into the sign-in card with spring-gentle while the
 * wordmark glides from the middle (at 1.8x) into the card's corner. Then the
 * tagline, "Try the demo", the note and the buttons rise 24px in turn with
 * spring-snappy. Delays count from the start of the settle, in ms.
 */
export const INTRO = {
  wordmarkScale: 1.8,
  rise: 24,
  riseDelays: [600, 900, 1080, 1260],
} as const;

/** A Motion transition for a spring token. */
export function spring(token: SpringToken) {
  return { type: "spring", ...SPRINGS[token] } as const;
}

/** A Motion transition for a timed token (seconds, as Motion wants them). */
export function timed(token: keyof typeof TIMINGS | "reduced") {
  const t = token === "reduced" ? REDUCED : TIMINGS[token];
  return { duration: t.duration / 1000, ease: t.ease } as const;
}

const cssEase = (ease: Timing["ease"]) => (ease === "easeOut" ? "ease-out" : `cubic-bezier(${ease.join(", ")})`);

/**
 * The CSS side, rendered once in the root layout's <head>:
 * - `--motion-<token>-duration` and `--motion-<token>-ease` for every token
 *   (Tailwind exposes the eases as `ease-snappy` and the like)
 * - `.motion-press`: the press feedback (scale while held, or only a tint with reduced motion)
 * - `.motion-breath`: the skeleton breath (still with reduced motion)
 * - `.motion-fade-in`: content replacing a skeleton
 * - `.motion-fade-children`: the same for each child as it's added, on the
 *   role pages' columns, so a page fades in where its loading skeleton was
 */
export const MOTION_CSS = [
  `:root{${Object.entries(TIMINGS)
    .map(([name, t]) => `--motion-${name}-duration:${t.duration}ms;--motion-${name}-ease:${cssEase(t.ease)};`)
    .join("")}}`,
  `.motion-press{transition:transform var(--motion-snappy-duration) var(--motion-snappy-ease),background-color var(--motion-fade-duration) var(--motion-fade-ease)}`,
  `.motion-press:active{transform:scale(${MOTION.pressScale})}`,
  `@keyframes motion-breath{0%,100%{opacity:1}50%{opacity:.55}}`,
  `.motion-breath{animation:motion-breath ${MOTION.breath}ms ease-in-out infinite}`,
  `@keyframes motion-fade-in{from{opacity:0}to{opacity:1}}`,
  `.motion-fade-in,.motion-fade-children>*{animation:motion-fade-in var(--motion-fade-duration) var(--motion-fade-ease) both}`,
  `@media (prefers-reduced-motion: reduce){:root{${Object.keys(TIMINGS)
    .filter((name) => name !== "fade")
    // Numbers show their final value straight away. Everything else cross-fades.
    .map((name) => `--motion-${name}-duration:${name === "count" ? 0 : REDUCED.duration}ms;--motion-${name}-ease:${cssEase(REDUCED.ease)};`)
    .join("")}}.motion-press:active{transform:none}.motion-breath{animation:none}}`,
].join("\n");
