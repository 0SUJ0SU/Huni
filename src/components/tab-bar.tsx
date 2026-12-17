"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { type ReactNode, useId } from "react";
import { cx } from "@/lib/cx";
import { m, spring } from "@/motion/react";

/** `icon` is a rendered <Icon />: server layouts can't pass components to this client component. */
export type Tab = { href: string; label: string; icon: ReactNode };

/** Active on its own path and anything under it. The home tab is active only on its own path. */
export function isTabActive(pathname: string, tab: Tab, home: string): boolean {
  if (tab.href === home) return pathname === home;
  return pathname === tab.href || pathname.startsWith(`${tab.href}/`);
}

/**
 * The floating tab bar (design system, TabBar): four equal slots, icon over
 * label, the active tab a black pill inset 4px that slides between tabs as one
 * shape (snappy spring). Floats 16px from the sides and 24px from the bottom,
 * with a light hint of glass that falls back to near-solid without blur.
 */
export function TabBar({
  label,
  tabs,
  home,
  floating = true,
}: {
  label: string;
  tabs: Tab[];
  home: string;
  /** False only on /dev/components, where the bar sits in its panel. */
  floating?: boolean;
}) {
  const pathname = usePathname();
  const pill = useId();
  return (
    <nav
      aria-label={label}
      className={cx(
        floating && "fixed inset-x-4 bottom-6 z-20 mx-auto max-w-[calc(var(--container-app)-2rem)]",
        "grid h-tabbar grid-cols-4 items-center rounded-full border border-tabbar-glass-edge p-[3px] shadow-tabbar",
        "bg-tabbar-glass backdrop-blur-[16px] backdrop-saturate-[1.6]",
        "supports-[not(backdrop-filter:blur(1px))]:bg-surface",
      )}
    >
      {tabs.map((tab) => {
        const active = isTabActive(pathname, tab, home);
        return (
          <Link
            key={tab.href}
            href={tab.href}
            aria-current={active ? "page" : undefined}
            className={cx(
              "relative flex h-14 min-w-0 flex-col items-center justify-center gap-1 rounded-[28px] text-caption",
              active ? "font-semibold text-on-action" : "text-ink-2",
            )}
          >
            {active && (
              <m.span
                layoutId={`tab-pill-${pill}`}
                transition={spring("snappy")}
                aria-hidden="true"
                className="absolute inset-0 rounded-[28px] bg-action"
              />
            )}
            <span className="relative flex">{tab.icon}</span>
            <span className="relative max-w-full truncate px-1">{tab.label}</span>
          </Link>
        );
      })}
    </nav>
  );
}
