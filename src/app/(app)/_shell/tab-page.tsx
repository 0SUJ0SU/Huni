import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import { EmptyState } from "@/components/empty-state";
import { ScreenHeader } from "@/components/screen-header";

/** A tab page in Phase 0: the place name, the kos switcher where it applies, and the list's empty state. */
export function EmptyTab({ title, below, icon, emptyTitle, emptyText }: { title: string; below?: ReactNode; icon: LucideIcon; emptyTitle: string; emptyText: string }) {
  return (
    <>
      <ScreenHeader variant="tab" title={title} below={below} />
      <EmptyState icon={icon} title={emptyTitle} text={emptyText} />
    </>
  );
}
