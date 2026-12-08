import type { ReactNode } from "react";

/** Onboarding screens: one phone-width column, like the public screens. */
export default function OnboardingLayout({ children }: { children: ReactNode }) {
  return <main className="mx-auto w-full max-w-app">{children}</main>;
}
