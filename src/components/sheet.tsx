"use client";

import { type ReactNode, useEffect, useRef } from "react";
import { cx } from "@/lib/cx";
import { AnimatePresence, m, type PanInfo, spring, timed, useReducedMotion } from "@/motion/react";

/**
 * A bottom sheet (design system, Motion: Sheets). It rises from the bottom with
 * spring-gentle while the scrim fades in. Dragging it down dismisses it once
 * it's past a third of its height or on a fast flick. A modal <dialog>, so
 * focus stays inside, Escape closes it and the page behind is inert. With
 * reduced motion it cross-fades.
 */
export function Sheet({
  open,
  onClose,
  labelledBy,
  children,
  className,
}: {
  open: boolean;
  onClose: () => void;
  /** The id of the sheet's heading. */
  labelledBy: string;
  children: ReactNode;
  className?: string;
}) {
  return <AnimatePresence>{open && <SheetDialog onClose={onClose} labelledBy={labelledBy} className={className}>{children}</SheetDialog>}</AnimatePresence>;
}

const FLICK = 500;

function SheetDialog({ onClose, labelledBy, children, className }: { onClose: () => void; labelledBy: string; children: ReactNode; className?: string }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const reduced = useReducedMotion() ?? false;

  useEffect(() => {
    const el = dialog.current;
    if (el && !el.open) el.showModal();
    return () => el?.close();
  }, []);

  function dragEnd(_: unknown, info: PanInfo) {
    const height = panel.current?.offsetHeight ?? 0;
    if (info.offset.y > height / 3 || info.velocity.y > FLICK) onClose();
  }

  const fade = timed(reduced ? "reduced" : "fade");
  return (
    <dialog
      ref={dialog}
      aria-labelledby={labelledBy}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      className="fixed inset-0 m-0 size-full max-h-none max-w-none overflow-hidden bg-transparent p-0 backdrop:bg-transparent"
    >
      <m.div
        aria-hidden="true"
        className="absolute inset-0 bg-scrim"
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        transition={fade}
        onClick={onClose}
      />
      <m.div
        ref={panel}
        className={cx(
          "absolute inset-x-0 bottom-0 mx-auto flex max-w-app flex-col gap-5 rounded-t-2xl bg-surface px-4 pt-3 pb-[max(24px,env(safe-area-inset-bottom))] text-ink",
          className,
        )}
        initial={reduced ? { opacity: 0 } : { y: "100%" }}
        animate={reduced ? { opacity: 1 } : { y: 0 }}
        exit={reduced ? { opacity: 0 } : { y: "100%" }}
        transition={reduced ? fade : spring("gentle")}
        drag={reduced ? false : "y"}
        dragConstraints={{ top: 0, bottom: 0 }}
        dragElastic={{ top: 0, bottom: 1 }}
        onDragEnd={dragEnd}
      >
        <span aria-hidden="true" className="h-[5px] w-9 flex-none self-center rounded-full bg-control-line" />
        {children}
      </m.div>
    </dialog>
  );
}
