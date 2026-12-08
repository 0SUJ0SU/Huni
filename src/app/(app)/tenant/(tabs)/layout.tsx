import type { ReactNode } from "react";
import { TabsFrame } from "../../_shell/frames";

export default function TenantTabsLayout({ children }: { children: ReactNode }) {
  return <TabsFrame role="tenant">{children}</TabsFrame>;
}
