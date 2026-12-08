import type { ReactNode } from "react";
import { TabsFrame } from "../../_shell/frames";

export default function CaretakerTabsLayout({ children }: { children: ReactNode }) {
  return <TabsFrame role="caretaker">{children}</TabsFrame>;
}
