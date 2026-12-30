"use client";

import { Check, TriangleAlert } from "lucide-react";
import { useTranslations } from "next-intl";
import type { ReactNode } from "react";
import { Icon } from "@/components/icon";
import { cx } from "@/lib/cx";

/**
 * A row on the check screens (CareCheckIn, CareCheckOut). The text opens
 * something and a button or switch can sit beside it, which ListRow doesn't do.
 */
export function CheckRow({
  leading,
  title,
  line,
  tone,
  mark,
  action,
  onOpen,
}: {
  leading: ReactNode;
  title: string;
  line: string;
  tone?: "wrong" | "error";
  /** The 16px mark at the end: fine, or something's wrong. */
  mark?: "fine" | "wrong";
  action?: ReactNode;
  onOpen?: () => void;
}) {
  const t = useTranslations("checks");
  const body = (
    <>
      {leading}
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="line-clamp-2 font-medium break-words">{title}</span>
        <span
          aria-live={tone === "error" ? "polite" : undefined}
          className={cx("line-clamp-2 text-secondary break-words", tone === "error" ? "font-medium text-danger-text" : tone === "wrong" ? "font-medium text-warn-text" : "text-ink-muted")}
        >
          {line}
        </span>
      </span>
      {mark && (
        <span className={cx("flex w-trailing flex-none justify-center", mark === "wrong" && "text-warn-text")}>
          {mark === "wrong" ? (
            <span role="img" aria-label={t("wrong")}>
              <Icon icon={TriangleAlert} size={16} />
            </span>
          ) : (
            <Icon icon={Check} size={16} />
          )}
        </span>
      )}
    </>
  );
  const inner = "flex min-w-0 flex-1 items-center gap-3 py-2.5 text-left";
  return (
    <div className="group flex min-h-row w-full items-stretch text-ink not-first:border-t not-first:border-hairline">
      {onOpen ? (
        <button
          type="button"
          onClick={onOpen}
          className={cx(inner, "motion-press pl-5 active:bg-hairline group-first:rounded-tl-xl group-last:rounded-bl-xl", action ? "pr-3" : "pr-5 group-first:rounded-tr-xl group-last:rounded-br-xl")}
        >
          {body}
        </button>
      ) : (
        <div className={cx(inner, "pl-5", action ? "pr-3" : "pr-5")}>{body}</div>
      )}
      {action && <div className="flex flex-none items-center pr-5">{action}</div>}
    </div>
  );
}
