import type { ReactNode } from "react";
import { requireRole } from "@/server/auth/require-role";
import { TabsFrame } from "../../_shell/frames";

/** Someone who has moved out has no tabs left, so no tab bar (MovedOut). */
export default async function TenantTabsLayout({ children }: { children: ReactNode }) {
  const actor = await requireRole("tenant");
  if (actor.tenantState === "former") return <div className="motion-fade-children flex flex-col gap-7">{children}</div>;
  return <TabsFrame role="tenant">{children}</TabsFrame>;
}
