import type { LucideIcon } from "lucide-react";
import { Info, Wifi } from "lucide-react";
import type { ReactNode } from "react";
import { cx } from "@/lib/cx";
import { Icon } from "./icon";

/**
 * A quiet grey note (StatesErrors board): offline under the header ("You're
 * offline. Saved at 09:12") or "someone else got there first" ("Pak Joko
 * recorded this at 09:05"). Not a warning: warnings are amber callouts.
 */
export function Note({
  kind,
  children,
  icon,
  className,
}: {
  kind: "offline" | "info";
  children: ReactNode;
  icon?: LucideIcon;
  className?: string;
}) {
  return (
    <div
      role={kind === "offline" ? "status" : undefined}
      className={cx("flex items-start gap-2.5 rounded-sm bg-surface-sunken px-4 py-3 text-secondary text-ink", className)}
    >
      <Icon icon={icon ?? (kind === "offline" ? Wifi : Info)} className="flex-none" />
      <span className="min-w-0 break-words">{children}</span>
    </div>
  );
}
