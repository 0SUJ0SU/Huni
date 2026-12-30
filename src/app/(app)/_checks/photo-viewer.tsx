"use client";

import { ChevronLeft, ChevronRight, X } from "lucide-react";
import { useTranslations } from "next-intl";
import { useEffect, useRef, useState } from "react";
import { IconButton } from "@/components/icon-button";
import { AnimatePresence, m, timed, useReducedMotion } from "@/motion/react";
import { cx } from "@/lib/cx";
import { CheckPhoto } from "./check-photo";

export type Figure = { label: string; src: string | null; note: string | null; flagged: boolean };
export type Slide = { key: string; title: string; figures: Figure[] };

/**
 * Room check photos full screen, one area at a time (no board). Swipe, or use
 * the arrows. At a check-out each area has its move-in photo above the new one.
 */
export function PhotoViewer({ slides, open, onClose }: { slides: Slide[]; open: string | null; onClose: () => void }) {
  return <AnimatePresence>{open !== null && slides.length > 0 && <Viewer slides={slides} first={open} onClose={onClose} />}</AnimatePresence>;
}

function Viewer({ slides, first, onClose }: { slides: Slide[]; first: string; onClose: () => void }) {
  const t = useTranslations("checks.viewer");
  const reduced = useReducedMotion() ?? false;
  const dialog = useRef<HTMLDialogElement>(null);
  const strip = useRef<HTMLDivElement>(null);
  const [start] = useState(() => Math.max(0, slides.findIndex((s) => s.key === first)));
  const [index, setIndex] = useState(start);

  useEffect(() => {
    const el = dialog.current;
    if (el && !el.open) el.showModal();
    const row = strip.current;
    if (row) row.scrollLeft = start * row.clientWidth;
    return () => el?.close();
  }, [start]);

  const go = (to: number) => strip.current?.scrollTo({ left: to * strip.current.clientWidth, behavior: reduced ? "instant" : "smooth" });
  const at = Math.min(index, slides.length - 1);
  const fade = timed(reduced ? "reduced" : "fade");

  return (
    <dialog
      ref={dialog}
      aria-labelledby="photo-viewer-title"
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      className="fixed inset-0 m-0 size-full max-h-none max-w-none overflow-hidden bg-transparent p-0 backdrop:bg-transparent"
    >
      <m.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={fade} className="flex size-full flex-col bg-bg text-ink">
        <header className="mx-auto flex w-full max-w-app items-center gap-2 px-4 pt-[max(16px,env(safe-area-inset-top))] pb-4">
          <IconButton label={t("close")} icon={X} onClick={onClose} />
          <h2 id="photo-viewer-title" aria-live="polite" className="min-w-0 flex-1 truncate font-display text-heading">
            {slides[at]!.title}
          </h2>
          {slides.length > 1 && <span className="flex-none px-1 text-secondary text-ink-muted tabular-nums">{t("count", { at: at + 1, total: slides.length })}</span>}
        </header>
        <div
          ref={strip}
          onScroll={(event) => setIndex(Math.round(event.currentTarget.scrollLeft / Math.max(1, event.currentTarget.clientWidth)))}
          className="mx-auto flex w-full max-w-app min-h-0 flex-1 snap-x snap-mandatory overflow-x-auto overscroll-x-contain [scrollbar-width:none]"
        >
          {slides.map((slide, i) => (
            <div key={slide.key} inert={i !== at} className="flex w-full flex-none snap-center flex-col gap-5 overflow-y-auto px-4 pb-4">
              {slide.figures.map((figure) => (
                <figure key={figure.label} className="flex flex-col gap-2">
                  {figure.src ? (
                    <CheckPhoto
                      src={figure.src}
                      alt={t("alt", { area: slide.title, when: figure.label })}
                      className={cx("min-h-40 w-full rounded-xl object-contain", slide.figures.length > 1 ? "max-h-[36dvh]" : "max-h-[68dvh]")}
                    />
                  ) : (
                    <div className="flex h-40 w-full items-center justify-center rounded-xl bg-surface-sunken text-secondary text-ink-muted">{t("noPhoto")}</div>
                  )}
                  <figcaption className="flex flex-col px-1">
                    <span className="font-medium">{figure.label}</span>
                    {(figure.note || figure.flagged) && (
                      <span className={cx("text-secondary break-words", figure.flagged ? "font-medium text-warn-text" : "text-ink-muted")}>{figure.note ?? t("wrong")}</span>
                    )}
                  </figcaption>
                </figure>
              ))}
            </div>
          ))}
        </div>
        {slides.length > 1 && (
          <div className="mx-auto flex w-full max-w-app justify-between px-4 pt-2 pb-[max(24px,env(safe-area-inset-bottom))]">
            <IconButton label={t("previous")} icon={ChevronLeft} onClick={() => go(at - 1)} className={cx(at === 0 && "invisible")} />
            <IconButton label={t("next")} icon={ChevronRight} onClick={() => go(at + 1)} className={cx(at === slides.length - 1 && "invisible")} />
          </div>
        )}
      </m.div>
    </dialog>
  );
}
