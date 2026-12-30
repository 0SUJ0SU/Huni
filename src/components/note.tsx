import type { LucideIcon } from "lucide-react";
import { Info, TriangleAlert, Wifi } from "lucide-react";
import type { ReactNode } from "react";
import { cx } from "@/lib/cx";
import { Icon } from "./icon";

/**
 * A quiet grey note (StatesErrors board): offline under the header ("You're
 * offline. Saved at 09:12") or "someone else got there first" ("Pak Joko
 * recorded this at 09:05"). `warning` is the amber callout, for something that
 * stops working if the form is sent as it is. It can appear as a field changes,
 * so it's announced.
 */
export function Note({
  kind,
  children,
  icon,
  className,
}: {
  kind: "offline" | "info" | "warning";
  children: ReactNode;
  icon?: LucideIcon;
  className?: string;
}) {
  return (
    <div
      role={kind === "info" ? undefined : "status"}
      className={cx("flex items-start gap-2.5 rounded-sm px-4 py-3 text-secondary", kind === "warning" ? "bg-warn-bg text-warn-ink" : "bg-surface-sunken text-ink", className)}
    >
      <Icon icon={icon ?? { offline: Wifi, info: Info, warning: TriangleAlert }[kind]} className="flex-none" />
      <span className="min-w-0 break-words">{children}</span>
    </div>
  );
}
