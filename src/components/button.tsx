"use client";

import Link from "next/link";
import type { ComponentProps, ReactNode } from "react";
import { cx } from "@/lib/cx";

export type ButtonVariant = "main" | "row" | "white" | "danger" | "text";

/**
 * Every button is a 48px pill with a 15px 600 label (design system, Button):
 * - main: the one action a screen is for (black, off-white in dark)
 * - row: a quick action in a row, at least 88px wide
 * - white: the secondary action; `edge` adds the control line it needs off a coloured block
 * - danger: Emergency only
 * - text: auth screens only ("Forgot password?", the sign-in / sign-up switch), 44px tall, never underlined
 */
const variants: Record<ButtonVariant, string> = {
  main: "h-button px-6 bg-action text-on-action",
  row: "h-button min-w-22 px-5 bg-action text-on-action flex-none",
  white: "h-button px-6 bg-surface text-ink",
  danger: "h-button px-4 bg-danger-bg text-danger-ink",
  text: "h-target px-1 text-ink",
};

const base =
  "motion-press inline-flex items-center justify-center gap-2 rounded-full text-button whitespace-nowrap select-none no-underline " +
  "aria-disabled:cursor-default aria-disabled:opacity-60 aria-busy:cursor-progress";

type Common = {
  variant?: ButtonVariant;
  /** Adds the control-line edge a white pill needs on bg or a card. */
  edge?: boolean;
  /** Stretches to the full width of its container. */
  block?: boolean;
  children: ReactNode;
  className?: string;
};

export function buttonClass({ variant = "main", edge, block, className }: Omit<Common, "children">): string {
  return cx(base, variants[variant], edge && "shadow-[inset_0_0_0_1px_var(--control-line)]", block && "w-full", className);
}

type AsButton = Common & Omit<ComponentProps<"button">, "className" | "children"> & {
  href?: undefined;
  /** Shows the action is running and ignores repeat presses; the label stays. */
  pending?: boolean;
};
type AsLink = Common & Omit<ComponentProps<typeof Link>, "className" | "children">;

export function Button(props: AsButton | AsLink) {
  if (props.href !== undefined) {
    const { variant, edge, block, className, children, ...link } = props as AsLink;
    return (
      <Link {...link} className={buttonClass({ variant, edge, block, className })}>
        {children}
      </Link>
    );
  }
  const { variant, edge, block, className, children, pending, disabled, onClick, type = "button", ...button } = props as AsButton;
  const inactive = disabled || pending;
  return (
    <button
      {...button}
      type={type}
      // aria-disabled keeps the button focusable and announced; clicks are ignored below.
      aria-disabled={inactive || undefined}
      aria-busy={pending || undefined}
      onClick={inactive ? (event) => event.preventDefault() : onClick}
      className={buttonClass({ variant, edge, block, className })}
    >
      {children}
    </button>
  );
}
