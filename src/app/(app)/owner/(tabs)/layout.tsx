import type { ReactNode } from "react";
import { TabsFrame } from "../../_shell/frames";

export default function OwnerTabsLayout({ children }: { children: ReactNode }) {
  return <TabsFrame role="owner">{children}</TabsFrame>;
}
