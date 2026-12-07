"use client";

import Link from "next/link";
import type { ComponentProps } from "react";
import { buttonClass, type Common } from "./button-class";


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
