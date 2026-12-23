"use client";

import { cx } from "@/lib/cx";

/**
 * An on/off switch (OwnerMoveTenant's "Move Ayu too", OwnerCaretakers'
 * toggles): a 52×32 button with role="switch", so screen readers say on or
 * off. Its label is the row's title, given again as `label` since the switch
 * sits apart from it. With `name`, a hidden input posts "on" while it's on.
 */
export function Switch({ checked, onChange, label, name }: { checked: boolean; onChange: (checked: boolean) => void; label: string; name?: string }) {
  return (
    <>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        aria-label={label}
        onClick={() => onChange(!checked)}
        className={cx(
          "relative block h-8 w-13 flex-none rounded-full outline-offset-2 [transition:background-color_var(--motion-snappy-duration)_var(--motion-snappy-ease)]",
          checked ? "bg-action" : "bg-surface-sunken",
        )}
      >
        <span
          aria-hidden="true"
          className={cx(
            "absolute top-0.75 size-6.5 rounded-full shadow-segment-thumb [transition:left_var(--motion-snappy-duration)_var(--motion-snappy-ease)]",
            checked ? "left-5.75 bg-on-action" : "left-0.75 bg-surface dark:bg-ink",
          )}
        />
      </button>
      {name && checked && <input type="hidden" name={name} value="on" />}
    </>
  );
}
