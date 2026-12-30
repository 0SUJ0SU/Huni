import type { LucideIcon } from "lucide-react";
import { ChevronRight } from "lucide-react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import type { ComponentProps, ReactNode } from "react";
import { cx } from "@/lib/cx";
import { Icon } from "./icon";

/**
 * The list row (design system, ListRow): 68px minimum, 10×20 padding, an
 * optional icon, a title and at most one secondary line (each wraps to two
 * lines, then clamps), an optional right value, and a 16px trailing slot so
 * values line up across a card. A row with a `href` is a link with a chevron.
 * A row with an `action` (a row button) isn't itself a link. A row with
 * `button` is itself a button (a demo role, "Send it again"). It gets a chevron
 * only when it opens somewhere, and `aria-disabled` mutes its title.
 */
export type ListRowProps = {
  title: ReactNode;
  secondary?: ReactNode;
  /** Secondary style: a time, date, count. Never wraps. */
  value?: ReactNode;
  /** Body style, for money. Never wraps. */
  amount?: ReactNode;
  icon?: LucideIcon;
  /** A custom leading mark in place of the icon (a step number), up to 28px. */
  leading?: ReactNode;
  href?: string;
  /** A row button (Button variant="row"). Rows with an action have no chevron. */
  action?: ReactNode;
  /** Makes the whole row a button. */
  button?: Omit<ComponentProps<"button">, "className" | "children">;
  /** Shows the chevron on a button row that opens another screen. */
  chevron?: boolean;
  /** Given at all, true or false, the trailing slot is kept, so values line up with rows that open nothing. */
  unread?: boolean;
  /** The secondary line is an error: danger-text, 500, announced politely. */
  error?: boolean;
  /** A destructive row (Sign out): icon and title in danger-text. */
  danger?: boolean;
  className?: string;
};

const rowBase = "flex min-h-row w-full items-center gap-3 px-5 py-2.5 text-left text-ink not-first:border-t not-first:border-hairline";

export function ListRow({ title, secondary, value, amount, icon, leading, href, action, button, chevron, unread, error, danger, className }: ListRowProps) {
  const t = useTranslations("common.a11y");
  const muted = button?.["aria-disabled"] === true || button?.["aria-disabled"] === "true";
  const showChevron = !action && (href !== undefined || chevron === true);
  const content = (
    <>
      {icon && <Icon icon={icon} className={cx("flex-none", muted && "text-ink-muted", danger && "text-danger-text")} />}
      {!icon && leading}
      <span className="flex min-w-0 flex-1 flex-col">
        <span className={cx("line-clamp-2 break-words", unread ? "font-semibold" : "font-medium", muted && "text-ink-muted", danger && "text-danger-text")}>{title}</span>
        {secondary !== undefined && (
          <span
            className={cx("line-clamp-2 break-words text-secondary", error ? "font-medium text-danger-text" : "text-ink-muted")}
            aria-live={error ? "polite" : undefined}
          >
            {secondary}
          </span>
        )}
      </span>
      {value !== undefined && <span className="flex-none text-right text-secondary whitespace-nowrap text-ink-muted">{value}</span>}
      {amount !== undefined && <span className="flex-none text-right text-body whitespace-nowrap text-ink">{amount}</span>}
      {action}
      {(showChevron || unread !== undefined) && (
        <span className="flex w-trailing flex-none justify-center">
          {unread ? (
            <span role="img" aria-label={t("unread")} className="size-2 rounded-full bg-ink" />
          ) : (
            showChevron && <Icon icon={ChevronRight} size={16} className="text-ink-faint" />
          )}
        </span>
      )}
    </>
  );

  if (button && !action) {
    return (
      <button
        type="button"
        {...button}
        className={cx(rowBase, "motion-press active:bg-hairline aria-disabled:cursor-default aria-disabled:active:transform-none aria-disabled:active:bg-transparent first:rounded-t-xl last:rounded-b-xl", className)}
      >
        {content}
      </button>
    );
  }

  if (href && !action) {
    return (
      <Link href={href} className={cx(rowBase, "motion-press active:bg-hairline first:rounded-t-xl last:rounded-b-xl", className)}>
        {content}
      </Link>
    );
  }
  return <div className={cx(rowBase, className)}>{content}</div>;
}
