import type { ReactNode } from "react";
import { cx } from "@/lib/cx";

/**
 * A choice of one, as real radio inputs in a fieldset (OnbSetUpKos board,
 * Time zone): the legend in section style, one card of rows, each a label
 * around a visually hidden radio and a 22px ring that fills to a 7px ring
 * when on, so "chosen" is a shape, not only a colour. The row shows the focus
 * ring when its radio has keyboard focus. Controlled: the caller keeps `value`.
 * In a form of fields (kos detail), `legendStyle="field"` labels it like them.
 * `amount` sits on the right like a list row's, and `after` holds a control
 * that belongs to the choice (Edit room's own rent).
 */
export type RadioOption<V extends string> = { value: V; title: ReactNode; secondary?: ReactNode; amount?: ReactNode; after?: ReactNode };

export function RadioRows<V extends string>({
  legend,
  name,
  options,
  value,
  onChange,
  hint,
  hintId,
  legendStyle = "section",
  className,
}: {
  legend: string;
  name: string;
  options: readonly RadioOption<V>[];
  value: V;
  onChange: (value: V) => void;
  hint?: ReactNode;
  hintId?: string;
  legendStyle?: "section" | "field";
  className?: string;
}) {
  return (
    <fieldset className={cx("m-0 flex min-w-0 flex-col gap-3 border-0 p-0", className)} aria-describedby={hint !== undefined ? hintId : undefined}>
      <legend className={cx("px-1", legendStyle === "field" ? "mb-2 text-secondary font-medium text-ink-muted" : "mb-3 text-section text-ink")}>{legend}</legend>
      <div className="rounded-xl bg-surface shadow-card">
        {options.map((option) => {
          const on = option.value === value;
          return (
            <label
              key={option.value}
              className="motion-press flex min-h-row w-full cursor-pointer items-center gap-3 px-5 py-2.5 text-ink not-first:border-t not-first:border-hairline first:rounded-t-xl last:rounded-b-xl active:bg-hairline has-[input[type=radio]:focus-visible]:outline-2 has-[input[type=radio]:focus-visible]:outline-focus has-[input[type=radio]:focus-visible]:outline-solid"
            >
              <input
                type="radio"
                name={name}
                value={option.value}
                checked={on}
                onChange={() => onChange(option.value)}
                className="sr-only"
              />
              <span
                aria-hidden="true"
                className={cx(
                  "size-5.5 flex-none rounded-full [transition:box-shadow_var(--motion-snappy-duration)_var(--motion-snappy-ease)]",
                  on ? "shadow-[inset_0_0_0_7px_var(--ink)]" : "shadow-[inset_0_0_0_2px_var(--ink-faint)]",
                )}
              />
              <span className="flex min-w-0 flex-1 flex-col">
                <span className="line-clamp-2 font-medium break-words">{option.title}</span>
                {option.secondary !== undefined && (
                  <span className="line-clamp-2 text-secondary break-words text-ink-muted">{option.secondary}</span>
                )}
              </span>
              {option.amount !== undefined && <span className="flex-none text-right text-body whitespace-nowrap text-ink">{option.amount}</span>}
              {option.after}
            </label>
          );
        })}
      </div>
      {hint !== undefined && (
        <p id={hintId} className="px-1 text-secondary text-ink-muted">
          {hint}
        </p>
      )}
    </fieldset>
  );
}
