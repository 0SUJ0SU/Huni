import type { ReactNode } from "react";

/**
 * Buttons fixed 24px above the bottom (OwnerRoomTypes, OwnerRoomType), side by
 * side: give the main one `className="flex-1 shadow-float"`. The spacer brings
 * the page's bottom inset to 120px, so they never cover the last row.
 */
export function StickyActions({ children }: { children: ReactNode }) {
  return (
    <>
      <div aria-hidden="true" className="h-13 flex-none" />
      <div className="fixed inset-x-0 bottom-6 z-20 mx-auto flex w-full max-w-app gap-2 px-4">{children}</div>
    </>
  );
}
