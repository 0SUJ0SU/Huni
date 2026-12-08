import { useTranslations } from "next-intl";
import type { ReactNode } from "react";
import { cx } from "@/lib/cx";
import { Card } from "./card";

/**
 * Skeletons in the shape of the content (StatesErrors, Loading): sunken bars
 * with a slow 1.4s breath, still with reduced motion (motion-breath). Content
 * replaces them with a 180ms fade (motion-fade-in on the content).
 */
export function SkeletonBar({ width, height = 14, round, className }: { width: string; height?: 12 | 14 | 20 | 28; round?: boolean; className?: string }) {
  return (
    <span
      aria-hidden="true"
      className={cx("motion-breath block flex-none bg-surface-sunken", round ? "rounded-full" : "rounded-[7px]", className)}
      style={{ width, height }}
    />
  );
}

/** Wraps skeletons: announced once as loading, the bars themselves hidden. */
export function Loading({ children, className }: { children: ReactNode; className?: string }) {
  const t = useTranslations("common.a11y");
  return (
    <div role="status" aria-busy="true" className={className}>
      <span className="sr-only">{t("loading")}</span>
      {children}
    </div>
  );
}

export function SkeletonRows({ rows = 3 }: { rows?: number }) {
  return (
    <Card>
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="flex min-h-row items-center gap-3 px-5 py-2.5 not-first:border-t not-first:border-hairline">
          <SkeletonBar width="20px" height={20} round />
          <span className="flex flex-1 flex-col gap-2">
            <SkeletonBar width="60%" />
            <SkeletonBar width="40%" height={12} />
          </span>
          <SkeletonBar width="64px" />
        </div>
      ))}
    </Card>
  );
}

export function SkeletonTiles({ tiles = 2 }: { tiles?: number }) {
  return (
    <div className="grid grid-cols-2 gap-2">
      {Array.from({ length: tiles }, (_, i) => (
        <Card key={i} className="flex h-30 flex-col gap-3 p-4">
          <SkeletonBar width="50%" />
          <SkeletonBar width="80%" height={28} />
          <SkeletonBar width="60%" height={12} />
        </Card>
      ))}
    </div>
  );
}
