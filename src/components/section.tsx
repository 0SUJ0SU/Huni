import type { ReactNode } from "react";
import { cx } from "@/lib/cx";

/**
 * A section: an 18px 600 heading, inset 4px, 12px above one card or tile grid.
 * Sections sit 28px apart (the page's gap-7). `value` is the one right-aligned
 * value a heading may carry on its baseline.
 */
export function Section({
  title,
  value,
  headingLevel = 2,
  children,
  className,
  id,
}: {
  title: string;
  value?: ReactNode;
  headingLevel?: 2 | 3;
  children: ReactNode;
  className?: string;
  /** For a link to this section, such as Account's "Archived kos". */
  id?: string;
}) {
  const Heading = headingLevel === 2 ? "h2" : "h3";
  return (
    <section id={id} className={cx("flex flex-col gap-3 scroll-mt-4", className)}>
      <div className="flex items-baseline justify-between gap-3 px-1">
        <Heading className="text-section text-ink">{title}</Heading>
        {value !== undefined && <span className="flex-none text-secondary text-ink-muted">{value}</span>}
      </div>
      {children}
    </section>
  );
}
