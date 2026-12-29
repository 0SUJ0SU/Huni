"use client";

import { useLocale, useTranslations } from "next-intl";
import { type ReactNode, useActionState, useState } from "react";
import { Button } from "@/components/button";
import { ChipChoices } from "@/components/chip-choices";
import { StickyActions } from "@/components/sticky-actions";
import { TextField } from "@/components/text-field";
import { parseLocale } from "@/i18n/config";
import { formatDayLong } from "@/i18n/format";
import { refusalMessage } from "@/i18n/refusal";
import type { IsoDate } from "@/lib/dates";
import { type NoticeState, sendNotice } from "./actions";

const REASONS = ["finished_studies", "new_job", "another_kos", "too_expensive", "other"] as const;

/** The last day, why (optional) and Send notice (MoveOut). `children` is what the page says between them. */
export function NoticeForm({ earliest, noticeDays, cancelsMove, children }: { earliest: IsoDate; noticeDays: number; cancelsMove: boolean; children: ReactNode }) {
  const t = useTranslations("tenant.moveOut");
  const tReason = useTranslations("moveOutReason");
  const tRefusal = useTranslations("refusal");
  const locale = parseLocale(useLocale());
  const [state, action, pending] = useActionState<NoticeState, FormData>(sendNotice.bind(null, cancelsMove), {});
  const [lastDay, setLastDay] = useState(earliest);
  const [reason, setReason] = useState<string | null>(null);
  const refusal = pending ? undefined : state.refusal;
  const message = refusal ? refusalMessage(tRefusal, refusal, locale) : undefined;
  const aboutDate = refusal?.code === "too-soon" || (refusal?.code === "invalid" && refusal.params.field === "lastDay");
  return (
    <form noValidate action={action} className="flex flex-col gap-7">
      <TextField
        type="date"
        name="lastDay"
        label={t("lastDay")}
        min={earliest}
        value={lastDay}
        onChange={(event) => setLastDay(event.target.value)}
        hint={t("earliest", { days: noticeDays, day: formatDayLong(earliest, locale) })}
        error={aboutDate ? message : undefined}
      />
      <ChipChoices
        legend={t("why")}
        name="reason"
        type="radio"
        options={REASONS.map((value) => ({ value, label: tReason(value) }))}
        selected={reason ? [reason] : []}
        onChange={setReason}
      />
      {children}
      {message !== undefined && !aboutDate && (
        <p role="alert" className="px-1 text-secondary font-medium text-danger-text">
          {message}
        </p>
      )}
      <StickyActions>
        <Button type="submit" pending={pending} className="flex-1 shadow-float">
          {t("send")}
        </Button>
      </StickyActions>
    </form>
  );
}
