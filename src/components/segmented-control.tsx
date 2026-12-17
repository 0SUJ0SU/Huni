"use client";

import Link from "next/link";
import { type ReactNode, useId } from "react";
import { cx } from "@/lib/cx";
import { m, spring } from "@/motion/react";

/**
 * Two or three views of the same thing (design system, Segmented control).
 * The selected item's thumb slides between items with the snappy spring.
 * Counts sit in a count pill, and the item's label says the number.
 */
const track = "flex gap-1 rounded-full bg-segment-track p-1";
const item =
  "relative flex h-target min-w-0 flex-1 items-center justify-center gap-1.5 rounded-full px-1.5 text-secondary font-medium whitespace-nowrap text-ink-2";
const selectedText = "text-ink";

function Thumb({ group }: { group: string }) {
  return (
    <m.span
      layoutId={`segment-${group}`}
      transition={spring("snappy")}
      aria-hidden="true"
      className="absolute inset-0 rounded-full bg-segment-thumb shadow-segment-thumb"
    />
  );
}

function Count({ count }: { count: number }) {
  return (
    <span aria-hidden="true" className="relative h-5 min-w-5 rounded-full bg-hairline px-1.5 text-center text-caption leading-5 font-semibold text-ink">
      {count > 9 ? "9+" : count}
    </span>
  );
}

export type SegmentLink = { href: string; label: string; current: boolean; count?: number; ariaLabel?: string };

/** Views as links (Inbox: To do, Updates). The current one has aria-current. */
export function SegmentedNav({ label, items, className }: { label: string; items: SegmentLink[]; className?: string }) {
  const group = useId();
  return (
    <nav aria-label={label} className={cx(track, className)}>
      {items.map((it) => (
        <Link
          key={it.href}
          href={it.href}
          aria-current={it.current ? "page" : undefined}
          aria-label={it.ariaLabel}
          className={cx(item, it.current && selectedText)}
        >
          {it.current && <Thumb group={group} />}
          <span className="relative truncate">{it.label}</span>
          {it.count !== undefined && it.count > 0 && <Count count={it.count} />}
        </Link>
      ))}
    </nav>
  );
}

export type SegmentOption<V extends string> = { value: V; label: ReactNode };

/** A choice as real radio inputs in a fieldset (Account: System, Light, Dark). */
export function SegmentedChoice<V extends string>({
  legend,
  name,
  value,
  options,
  onChange,
  className,
}: {
  legend: string;
  name: string;
  value: V;
  options: SegmentOption<V>[];
  onChange: (value: V) => void;
  className?: string;
}) {
  const group = useId();
  return (
    <fieldset className={className}>
      <legend className="sr-only">{legend}</legend>
      <div className={track}>
        {options.map((o) => {
          const checked = o.value === value;
          return (
            <label key={o.value} className={cx(item, "cursor-pointer has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-focus", checked && selectedText)}>
              <input
                type="radio"
                name={name}
                value={o.value}
                checked={checked}
                onChange={() => onChange(o.value)}
                className="sr-only"
              />
              {checked && <Thumb group={group} />}
              <span className="relative truncate">{o.label}</span>
            </label>
          );
        })}
      </div>
    </fieldset>
  );
}
