"use client";

import { useEffect, useRef } from "react";
import { animate, INTRO, spring } from "@/motion/react";

/**
 * The cold-start intro on the sign-in page (spec section 10, Intro board).
 *
 * INTRO_SCRIPT runs while the page is parsed, before it paints: on the first
 * load in this tab, without reduced motion, it sets `data-intro="play"` on
 * <html>. CSS then shows the lime splash and hides what will rise in. Intro
 * runs the settle once hydrated and the fonts are ready (the session check
 * already happened on the server, so the splash lasts only that long), then
 * clears the attribute. If JavaScript never runs, the script's own timer
 * clears it, so the page always shows.
 */
export const INTRO_SCRIPT = `(function(){try{var d=document.documentElement;if(sessionStorage.getItem("huni-intro")||matchMedia("(prefers-reduced-motion: reduce)").matches)return;sessionStorage.setItem("huni-intro","1");d.dataset.intro="play";setTimeout(function(){delete d.dataset.intro},6000)}catch(e){}})()`;

export const INTRO_CSS = [
  `[data-intro-splash]{display:none}`,
  `html[data-intro="play"] [data-intro-splash]{display:block}`,
  `html[data-intro="play"] [data-intro-rise],html[data-intro="play"] [data-intro-wordmark]{opacity:0}`,
  `html[data-intro="play"] [data-intro-card]{background:transparent}`,
].join("\n");

export function Intro({ wordmark }: { wordmark: string }) {
  const lime = useRef<HTMLDivElement>(null);
  const mark = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    const root = document.documentElement;
    if (root.dataset.intro !== "play") return;
    let cancelled = false;
    const stops: Array<{ stop: () => void }> = [];

    void document.fonts.ready.then(() => {
      if (cancelled) return;
      const card = document.querySelector<HTMLElement>("[data-intro-card]");
      const target = document.querySelector<HTMLElement>("[data-intro-wordmark]");
      const layer = lime.current;
      const word = mark.current;
      if (!card || !target || !layer || !word) return finish();

      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const c = card.getBoundingClientRect();
      const w = target.getBoundingClientRect();
      const radius = Number.parseFloat(getComputedStyle(card).borderTopLeftRadius) || 0;
      const scale = INTRO.wordmarkScale;
      const fromX = vw / 2 - (w.width * scale) / 2 - w.left;
      const fromY = vh / 2 - (w.height * scale) / 2 - w.top;
      Object.assign(word.style, { left: `${w.left}px`, top: `${w.top}px`, transformOrigin: "0 0" });

      const frame = (p: number) => {
        const q = (from: number, to: number) => from + (to - from) * p;
        layer.style.clipPath = `inset(${q(0, c.top)}px ${q(0, vw - c.right)}px ${q(0, vh - c.bottom)}px ${q(0, c.left)}px round ${q(0, radius)}px)`;
        word.style.transform = `translate(${q(fromX, 0)}px, ${q(fromY, 0)}px) scale(${q(scale, 1)})`;
      };
      frame(0);

      stops.push(animate(0, 1, { ...spring("gentle"), onUpdate: frame }));
      document.querySelectorAll<HTMLElement>("[data-intro-rise]").forEach((el) => {
        const step = Number(el.dataset.introRise ?? 0);
        const delay = (INTRO.riseDelays[step] ?? INTRO.riseDelays.at(-1)!) / 1000;
        stops.push(animate(el, { opacity: [0, 1], y: [INTRO.rise, 0] }, { ...spring("snappy"), delay }));
      });
      const last = (INTRO.riseDelays.at(-1)! + 700) / 1000;
      const timer = window.setTimeout(finish, last * 1000);
      stops.push({ stop: () => window.clearTimeout(timer) });
    });

    function finish() {
      delete root.dataset.intro;
    }

    return () => {
      cancelled = true;
      for (const s of stops) s.stop();
      finish();
    };
  }, []);

  return (
    <div data-intro-splash aria-hidden="true" className="pointer-events-none fixed inset-0 z-0">
      <div ref={lime} className="absolute inset-0 bg-lime" />
      {/* Centred at 1.8x until the settle starts, like a launch screen. */}
      <span
        ref={mark}
        className="absolute font-display text-wordmark whitespace-nowrap text-lime-ink"
        style={{ left: "50%", top: "50%", transform: `translate(-50%, -50%) scale(${INTRO.wordmarkScale})` }}
      >
        {wordmark}
      </span>
    </div>
  );
}
