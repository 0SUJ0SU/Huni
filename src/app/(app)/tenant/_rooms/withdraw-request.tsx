"use client";

import { useLocale, useTranslations } from "next-intl";
import { useActionState, useId, useState } from "react";
import { Button } from "@/components/button";
import { Sheet } from "@/components/sheet";
import { StickyActions } from "@/components/sticky-actions";
import { parseLocale } from "@/i18n/config";
import { refusalMessage } from "@/i18n/refusal";
import { type RequestState, withdrawRequest } from "./actions";

/** Withdraw request (MoveRequestSent). A sheet confirms, since asking again starts at the back of the waitlist. */
export function WithdrawRequest({ requestId, roomName, waiting }: { requestId: string; roomName: string; waiting: boolean }) {
  const t = useTranslations("tenant.rooms");
  const tRefusal = useTranslations("refusal");
  const locale = parseLocale(useLocale());
  const [state, action, pending] = useActionState<RequestState>(withdrawRequest.bind(null, requestId), {});
  // The sheet belongs to the state it was opened from, so a refusal closes it.
  const [openedAt, setOpenedAt] = useState<RequestState | null>(null);
  const heading = useId();
  return (
    <>
      {state.refusal && !pending && (
        <p role="alert" className="px-1 text-secondary font-medium text-danger-text">
          {refusalMessage(tRefusal, state.refusal, locale)}
        </p>
      )}
      <StickyActions>
        <Button variant="white" className="flex-1 shadow-float" aria-haspopup="dialog" onClick={() => setOpenedAt(state)}>
          {t("withdraw")}
        </Button>
      </StickyActions>
      <Sheet open={openedAt === state} onClose={() => setOpenedAt(null)} labelledBy={heading}>
        <div className="flex flex-col gap-2 px-1">
          <h2 id={heading} className="font-display text-sheet">
            {t("withdrawTitle")}
          </h2>
          <p className="text-body break-words text-ink-2">{waiting ? t("withdrawWaiting", { room: roomName }) : t("withdrawPending", { room: roomName })}</p>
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
