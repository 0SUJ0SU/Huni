"use client";

import { Calendar, X } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useActionState, useId, useState } from "react";
import { Button } from "@/components/button";
import { Card } from "@/components/card";
import { ListRow } from "@/components/list-row";
import { Section } from "@/components/section";
import { Sheet } from "@/components/sheet";
import { parseLocale } from "@/i18n/config";
import { formatDay } from "@/i18n/format";
import { refusalMessage } from "@/i18n/refusal";
import type { IsoDate } from "@/lib/dates";
import { type NoticeState, withdrawNotice } from "../_move-out/actions";

/**
 * The last day on Account (MeNoticeConfirmed), with Withdraw notice while the
 * owner hasn't confirmed. If they confirm while this is open, withdrawing is
 * refused, the card turns to confirmed and the refusal stays under it. That's
 * why one component draws every state.
 */
export function MovingOutSection({ status, noticeId, lastDay, room, owner }: { status: "sent" | "confirmed" | "set"; noticeId: string; lastDay: IsoDate; room: string; owner: string }) {
  const t = useTranslations("tenant.account");
  const tRefusal = useTranslations("refusal");
  const locale = parseLocale(useLocale());
  const [state, action, pending] = useActionState<NoticeState>(withdrawNotice.bind(null, noticeId), {});
  // The sheet belongs to the state it was opened from, so a refusal closes it.
  const [openedAt, setOpenedAt] = useState<NoticeState | null>(null);
  const heading = useId();
  const line = { sent: "waiting", confirmed: "confirmedBy", set: "setBy" } as const;
  return (
    <>
      <Section title={t("movingOut")}>
        <Card>
          <ListRow icon={Calendar} title={t("lastDay", { day: formatDay(lastDay, locale) })} secondary={t(line[status], { owner })} />
          {status === "sent" && <ListRow danger icon={X} title={t("withdraw")} button={{ onClick: () => setOpenedAt(state), "aria-haspopup": "dialog" }} />}
        </Card>
      </Section>
      {state.refusal && !pending ? (
        <p role="alert" className="px-1 text-secondary font-medium text-danger-text">
          {refusalMessage(tRefusal, state.refusal, locale)}
        </p>
      ) : (
        status !== "sent" && <p className="px-1 text-secondary break-words text-ink-muted">{t("changeDate", { owner })}</p>
      )}
      <Sheet open={openedAt === state} onClose={() => setOpenedAt(null)} labelledBy={heading}>
        <div className="flex flex-col gap-2 px-1">
          <h2 id={heading} className="font-display text-sheet">
            {t("withdrawTitle")}
          </h2>
          <p className="text-body break-words text-ink-2">{t("withdrawText", { room, owner })}</p>
        </div>
        <form action={action} className="flex flex-col gap-2">
          <Button type="submit" block pending={pending}>
            {t("withdraw")}
          </Button>
          <Button variant="white" edge block autoFocus onClick={() => setOpenedAt(null)}>
            {t("withdrawNo")}
          </Button>
        </form>
      </Sheet>
    </>
  );
}
