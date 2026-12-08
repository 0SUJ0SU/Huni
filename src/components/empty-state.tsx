import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import { cx } from "@/lib/cx";
import { Card } from "./card";
import { Icon } from "./icon";

/**
 * What a list shows with nothing in it: a 44px neutral circle with the
 * section's icon, a title that says what's true, one line on what will appear
 * here, and at most one white pill.
 */
export function EmptyState({
  icon,
  title,
  text,
  action,
  headingLevel = 2,
  className,
}: {
  icon: LucideIcon;
  title: string;
  text?: ReactNode;
  /** One next step: a white Button with `edge`. */
  action?: ReactNode;
  /** 1 when the state is the whole page (errors, not found). */
  headingLevel?: 1 | 2 | 3;
  className?: string;
}) {
  const Heading = headingLevel === 1 ? "h1" : headingLevel === 2 ? "h2" : "h3";
  return (
    <Card className={cx("flex flex-col items-start gap-2 px-5 py-6", className)}>
      <span className="flex size-target items-center justify-center rounded-full bg-surface-sunken text-ink-2">
        <Icon icon={icon} />
      </span>
      <Heading className="mt-1 text-body font-semibold break-words">{title}</Heading>
      {text !== undefined && <p className="text-secondary break-words text-ink-muted">{text}</p>}
      {action !== undefined && <div className="mt-2">{action}</div>}
    </Card>
  );
}
