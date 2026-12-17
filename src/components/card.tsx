import type { ComponentProps } from "react";
import { cx } from "@/lib/cx";

/** A white card on bg: radius 20 and the card shadow in light, one surface step up with no shadow in dark. */
export function Card({ className, ...props }: ComponentProps<"div">) {
  return <div className={cx("rounded-xl bg-surface shadow-card", className)} {...props} />;
}
