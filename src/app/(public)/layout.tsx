import type { ReactNode } from "react";

/** Signed-out screens: one phone-width column, with content above the intro splash. */
export default function PublicLayout({ children }: { children: ReactNode }) {
  return <main className="relative z-10 mx-auto w-full max-w-app">{children}</main>;
}
