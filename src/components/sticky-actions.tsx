import type { ReactNode } from "react";
import { cx } from "@/lib/cx";

/**
 * Buttons fixed 24px above the bottom (OwnerRoomTypes, OwnerRoomType), side by
 * side: give the main one `className="flex-1 shadow-float"`. The spacer brings
 * the page's bottom inset to 120px, so they never cover the last row. On a tab
 * page (OwnerRooms) they sit 100px up, over the tab bar, and the inset is 200px.
 */
export function StickyActions({ children, overTabBar }: { children: ReactNode; overTabBar?: boolean }) {
  return (
    <>
      <div aria-hidden="true" className={cx("flex-none", overTabBar ? "h-9" : "h-13")} />
      <div className={cx("fixed inset-x-0 z-20 mx-auto flex w-full max-w-app gap-2 px-4", overTabBar ? "bottom-25" : "bottom-6")}>{children}</div>
    </>
  );
}
