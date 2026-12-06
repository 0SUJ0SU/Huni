import type { LucideIcon } from "lucide-react";
import Link from "next/link";
import type { ComponentProps } from "react";
import { cx } from "@/lib/cx";
import { Icon } from "./icon";

/**
 * Round 44px buttons: back, Inbox and the avatar in headers ("card": white with
 * the card shadow), and call or copy inside rows ("outline"). The label is
 * required and carries any count ("Inbox, 4 to do"); the badge is aria-hidden.
 */
type Common = {
  label: string;
  icon: LucideIcon;
  look?: "card" | "outline";
  /** A count shown on the corner: numbers only, "9+" above 9, hidden at 0. */
  badge?: number;
  className?: string;
};

function body(icon: LucideIcon, badge?: number) {
  const count = badge !== undefined && badge > 9 ? "9+" : badge;
  return (
    <>
      <Icon icon={icon} />
      {badge !== undefined && badge > 0 && (
        <span
          aria-hidden="true"
          className="absolute -top-1 -right-1 h-5 min-w-5 rounded-full bg-ink px-1.5 text-center text-caption leading-5 font-semibold text-bg"
        >
          {count}
        </span>
      )}
    </>
  );
}

const looks = {
  card: "bg-surface text-ink shadow-card",
  outline: "text-ink shadow-[inset_0_0_0_1px_var(--control-line)]",
};

export function iconButtonClass(look: "card" | "outline" = "card", className?: string) {
  return cx("motion-press relative inline-flex size-target flex-none items-center justify-center rounded-full", looks[look], className);
}

export function IconButton({ label, icon, look, badge, className, ...button }: Common & Omit<ComponentProps<"button">, "className" | "children">) {
  return (
    <button type="button" aria-label={label} className={iconButtonClass(look, className)} {...button}>
      {body(icon, badge)}
    </button>
  );
}

export function IconLink({ label, icon, look, badge, className, ...link }: Common & Omit<ComponentProps<typeof Link>, "className" | "children">) {
  return (
    <Link aria-label={label} className={iconButtonClass(look, className)} {...link}>
      {body(icon, badge)}
    </Link>
  );
}

/** The account button: the first letter of the name, lime on the dark hero block. */
export function AvatarLink({ label, initial, className, ...link }: { label: string; initial: string; className?: string } & Omit<ComponentProps<typeof Link>, "className" | "children">) {
  return (
    <Link
      aria-label={label}
      data-ring="on-hero"
      className={cx(
        "motion-press inline-flex size-target flex-none items-center justify-center rounded-full bg-hero font-display text-section font-bold tracking-[-0.025em] text-lime",
        className,
      )}
      {...link}
    >
      <span aria-hidden="true">{initial}</span>
    </Link>
  );
}
