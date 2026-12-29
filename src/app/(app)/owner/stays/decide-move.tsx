"use client";

import { X } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useActionState, useId, useState } from "react";
import { Button } from "@/components/button";
import { ListRow } from "@/components/list-row";
import { Sheet } from "@/components/sheet";
import { TextField } from "@/components/text-field";
import { parseLocale } from "@/i18n/config";
import { type RefusalData, refusalMessage } from "@/i18n/refusal";
import type { IsoDate } from "@/lib/dates";
import { approveMoveAction, cancelMoveAction, declineMoveAction, type StayFormState } from "./actions";

/** Refusals about the date go under it. */
const DATE_CODES = new Set(["date-in-past", "move-before-start"]);

function useDateRefusal(refusal: RefusalData | undefined, field: string): { date?: string; other?: string } {
  const t = useTranslations("refusal");
  const locale = parseLocale(useLocale());
  if (!refusal) return {};
  const message = refusalMessage(t, refusal, locale);
  const aboutDate = DATE_CODES.has(refusal.code) || (refusal.code === "invalid" && refusal.params.field === field);
  return aboutDate ? { date: message } : { other: message };
}

/**
 * Approve with a move date, or Decline (OwnerMoveRequest). The date starts at
 * the first day the room is free. When someone's booked in or an open code
 * holds the room, the request is back on the waitlist, and the message says so.
 */
export function DecideMove({
  requestId,
  toRoomId,
  toRoomName,
  name,
  defaultMoveOn,
  min,
}: {
  requestId: string;
  toRoomId: string;
  toRoomName: string;
  name: string;
  defaultMoveOn: IsoDate;
  min: IsoDate;
}) {
  const t = useTranslations("owner.moves");
  const [approveState, approve, approving] = useActionState<StayFormState, FormData>(approveMoveAction.bind(null, requestId, toRoomId), {});
  const [declineState, decline, declining] = useActionState<StayFormState>(declineMoveAction.bind(null, requestId, toRoomId), {});
  const [moveOn, setMoveOn] = useState(defaultMoveOn);
  const busy = approving || declining;
  const refused = useDateRefusal(busy ? undefined : (approveState.refusal ?? declineState.refusal), "moveOn");
  const takenBack = !busy && ["room-taken", "room-code-held"].includes(approveState.refusal?.code ?? "");
  return (
    <form noValidate action={approve} className="flex flex-col gap-6">
      <TextField
        type="date"
        name="moveOn"
        label={t("moveOn")}
        min={min}
        value={moveOn}
        onChange={(event) => setMoveOn(event.target.value)}
        hint={t("answerHint", { name })}
        error={refused.date}
      />
      {refused.other !== undefined && (
        <p role="alert" className="-mt-3 px-1 text-secondary font-medium text-danger-text">
          {takenBack ? `${refused.other} ${t("backOnWaitlist", { name, room: toRoomName })}` : refused.other}
        </p>
      )}
      <div className="flex gap-2">
        <Button variant="white" edge className="flex-none" formAction={decline} type="submit" pending={declining} disabled={approving}>
          {t("decline")}
        </Button>
        <Button type="submit" className="flex-1" pending={approving} disabled={declining}>
          {t("approve")}
        </Button>
      </div>
    </form>
  );
}

/**
 * A booked move's Cancel move, as a row confirmed in a sheet: the movers stay
 * where they are. A refusal (the date has come) shows on the row.
 */
export function CancelMove({ requestId, fromRoomId, fromRoomName, names, count }: { requestId: string; fromRoomId: string; fromRoomName: string; names: string; count: number }) {
  const t = useTranslations("owner.moves");
  const tRefusal = useTranslations("refusal");
  const locale = parseLocale(useLocale());
  const [state, action, pending] = useActionState<StayFormState>(cancelMoveAction.bind(null, requestId, fromRoomId), {});
  // The sheet belongs to the state it was opened from, so a refusal closes it.
  const [openedAt, setOpenedAt] = useState<StayFormState | null>(null);
  const heading = useId();
  const refused = state.refusal && !pending ? refusalMessage(tRefusal, state.refusal, locale) : undefined;
  return (
    <>
      <ListRow
        danger
        icon={X}
        title={t("cancel")}
        secondary={refused ?? t("cancelHint", { room: fromRoomName })}
        error={refused !== undefined}
        button={{ onClick: () => setOpenedAt(state), "aria-haspopup": "dialog" }}
      />
      <Sheet open={openedAt === state} onClose={() => setOpenedAt(null)} labelledBy={heading}>
        <div className="flex flex-col gap-2 px-1">
          <h2 id={heading} className="font-display text-sheet break-words">
            {t("cancelTitle")}
          </h2>
          <p className="text-body text-ink-2">{t("cancelText", { names, count, room: fromRoomName })}</p>
        </div>
        <form action={action} className="flex flex-col gap-2">
          <Button type="submit" block pending={pending}>
            {t("cancelYes")}
          </Button>
          <Button variant="white" edge block autoFocus onClick={() => setOpenedAt(null)}>
            {t("cancelNo")}
          </Button>
        </form>
      </Sheet>
    </>
  );
}
