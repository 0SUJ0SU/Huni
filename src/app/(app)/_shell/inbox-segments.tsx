"use client";

import { useTranslations } from "next-intl";
import { useState } from "react";
import { SegmentedNav } from "@/components/segmented-control";

/**
 * To do and Updates with their counts. Opening Updates marks them read, but
 * its count stays until the tab is left, as the rows' dots do.
 */
export function InboxSegments({ path, updates, todo, unread }: { path: string; updates: boolean; todo: number; unread: number }) {
  const t = useTranslations("shell.inboxPage");
  const [held, setHeld] = useState(unread);
  const count = updates ? Math.max(held, unread) : unread;
  if (held !== count) setHeld(count);
  return (
    <SegmentedNav
      label={t("segments")}
      items={[
        { href: path, label: t("todo"), current: !updates, count: todo, ariaLabel: t("todoCount", { count: todo }) },
        { href: `${path}?tab=updates`, label: t("updates"), current: updates, count, ariaLabel: t("updatesCount", { count }) },
      ]}
    />
  );
}
