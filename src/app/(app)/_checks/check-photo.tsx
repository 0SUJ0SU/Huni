"use client";

import { ImageIcon, ImageOff } from "lucide-react";
import { useState } from "react";
import { Icon } from "@/components/icon";
import { cx } from "@/lib/cx";

/** A room check photo, or a quiet mark when the file can't be shown. No `alt` where the text beside it says the same. */
export function CheckPhoto({ src, alt = "", className }: { src: string; alt?: string; className?: string }) {
  const [broken, setBroken] = useState<string | null>(null);
  if (broken === src) {
    return (
      <span role={alt ? "img" : undefined} aria-label={alt || undefined} className={cx("flex items-center justify-center bg-surface-sunken text-ink-muted", className)}>
        <Icon icon={ImageOff} />
      </span>
    );
  }
  // Private and already small, so there's nothing for next/image to do.
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={src} alt={alt} decoding="async" onError={() => setBroken(src)} className={cx("bg-surface-sunken", className)} />;
}

const THUMB = "size-12 flex-none rounded-sm";

/** The 48px square at the start of an area's row (CareCheckIn): its photo, or an icon until there is one. */
export function AreaThumb({ src, icon = ImageIcon, dim }: { src: string | null; icon?: typeof ImageIcon; dim?: boolean }) {
  if (src) return <CheckPhoto src={src} className={cx(THUMB, "object-cover", dim && "opacity-60")} />;
  return (
    <span aria-hidden="true" className={cx(THUMB, "flex items-center justify-center bg-surface-sunken text-ink-muted")}>
      <Icon icon={icon} />
    </span>
  );
}
