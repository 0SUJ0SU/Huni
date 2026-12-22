import type { ReactNode } from "react";
import { cx } from "@/lib/cx";

/** `name` posts this chip under another field (the owner's own facilities beside the fixed ones). */
export type ChipOption = { value: string; label: ReactNode; name?: string };

/**
 * Chips that wrap (OwnerRoomType, Facilities): real radio or checkbox inputs,
 * visually hidden, inside 44px pill labels, so the form posts them as they are.
 * A chosen chip is filled. The chip shows the focus ring for its input.
 * Controlled: the caller keeps `selected`.
 */
export function ChipChoices({
  legend,
  name,
  type,
  options,
  selected,
  onChange,
  after,
  className,
}: {
  legend: string;
  name: string;
  type: "radio" | "checkbox";
  options: readonly ChipOption[];
  selected: readonly string[];
  onChange: (value: string, on: boolean) => void;
  /** Shown after the chips, inside the fieldset ("Add your own"). */
  after?: ReactNode;
  className?: string;
}) {
  return (
    <fieldset className={cx("m-0 flex min-w-0 flex-col gap-2 border-0 p-0", className)}>
      <legend className="mb-2 px-1 text-secondary font-medium text-ink-muted">{legend}</legend>
      <div className="flex flex-wrap gap-2">
        {options.map((option) => {
          const on = selected.includes(option.value);
          return (
            <label
              key={option.value}
              className={cx(
                "motion-press inline-flex h-target max-w-full cursor-pointer items-center rounded-full px-4 text-button font-medium has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-focus has-focus-visible:outline-solid",
                on ? "bg-action text-on-action" : "bg-surface text-ink shadow-[inset_0_0_0_1px_var(--control-line)]",
              )}
            >
              <input
                type={type}
                name={option.name ?? name}
                value={option.value}
                checked={on}
                onChange={(event) => onChange(option.value, event.target.checked)}
                className="sr-only"
              />
              <span className="truncate">{option.label}</span>
            </label>
          );
        })}
      </div>
      {after}
    </fieldset>
  );
}
