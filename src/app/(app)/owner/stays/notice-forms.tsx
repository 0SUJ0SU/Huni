"use client";

import { X } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useActionState, useId, useState } from "react";
import { Button } from "@/components/button";
import { ListRow } from "@/components/list-row";
import { Note } from "@/components/note";
import { Sheet } from "@/components/sheet";
import { TextField } from "@/components/text-field";
import { parseLocale } from "@/i18n/config";
import { formatDay } from "@/i18n/format";
import { refusalMessage } from "@/i18n/refusal";
import { type IsoDate, isIsoDate } from "@/lib/dates";
import { freedOn } from "@/lib/moves";
import { cancelNoticeAction, confirmNoticeAction, type StayFormState } from "./actions";
import { CodeWarning, type RoomCodes } from "./code-warning";

/**
 * Confirm last day (OwnerMoveOutNotice), or Change last day once confirmed.
 * Before confirming, the note says who hears that the room is free and from
 * when, following the date as it changes.
 */
export function ConfirmNotice({
  noticeId,
  roomId,
  roomName,
  name,
  lastDay: saved,
  min,
  confirmed,
  mates,
  waitingPeople,
  occupancyId,
  codes,
}: {
  noticeId: string;
  roomId: string;
  roomName: string;
  /** The tenant's first name. */
  name: string;
  lastDay: IsoDate;
  min: IsoDate;
  confirmed: boolean;
  mates: { name: string; endsOn: IsoDate | null }[];
  waitingPeople: number;
  occupancyId: string;
  codes: RoomCodes;
}) {
  const t = useTranslations("owner.notices");
  const tRefusal = useTranslations("refusal");
  const locale = parseLocale(useLocale());
  const [state, action, pending] = useActionState<StayFormState, FormData>(confirmNoticeAction.bind(null, noticeId, roomId), {});
  const [lastDay, setLastDay] = useState(saved);
  const refusal = pending ? undefined : state.refusal;
  const message = refusal ? refusalMessage(tRefusal, refusal, locale) : undefined;
  const aboutDate = refusal?.code === "before-start" || refusal?.code === "last-day-booked" || (refusal?.code === "invalid" && refusal.params.field === "lastDay");

  const staying = mates.find((m) => m.endsOn === null);
  const freed = isIsoDate(lastDay) ? freedOn(lastDay, mates) : null;
  const note = staying
    ? t("mateStays", { name: staying.name, room: roomName })
    : freed && waitingPeople > 0
      ? t("freed", { count: waitingPeople, room: roomName, day: formatDay(freed, locale) })
      : t("onlyYou");

  return (
    <form noValidate action={action} className="flex flex-col gap-6">
      <TextField
        type="date"
        name="lastDay"
        label={t("lastDay")}
        min={min}
        value={lastDay}
        onChange={(event) => setLastDay(event.target.value)}
        hint={confirmed ? t("changeHint", { name }) : t("lastDayHint", { name })}
        error={aboutDate ? message : undefined}
      />
      {!confirmed && <Note kind="info">{note}</Note>}
      <CodeWarning room={codes} leaver={occupancyId} name={name} lastDay={lastDay} />
      {message !== undefined && !aboutDate && (
        <p role="alert" className="-mt-3 px-1 text-secondary font-medium text-danger-text">
          {message}
        </p>
      )}
      <Button type="submit" block pending={pending}>
        {confirmed ? t("change") : t("confirm")}
      </Button>
    </form>
  );
}

/**
 * Cancel notice on a confirmed notice (OwnerRoomWaitlist), confirmed in a
 * sheet: the tenant stays on with no last day. A refusal (a move into the room
 * depends on it) shows on the row.
 */
export function CancelNotice({
  noticeId,
  name,
  roomName,
  shared,
  occupancyId,
  codes,
}: {
  noticeId: string;
  name: string;
  roomName: string;
  shared: boolean;
  occupancyId: string;
  codes: RoomCodes;
}) {
  const t = useTranslations("owner.notices");
  const tRefusal = useTranslations("refusal");
  const locale = parseLocale(useLocale());
  const [state, action, pending] = useActionState<StayFormState>(cancelNoticeAction.bind(null, noticeId), {});
  // The sheet belongs to the state it was opened from, so a refusal or a done cancel closes it.
  const [openedAt, setOpenedAt] = useState<StayFormState | null>(null);
  const heading = useId();
  const refused = state.refusal && !pending ? refusalMessage(tRefusal, state.refusal, locale) : undefined;
  return (
    <>
      <ListRow
        danger
        icon={X}
        title={shared ? t("cancelName", { name }) : t("cancel")}
        secondary={refused ?? t("cancelHint", { name })}
        error={refused !== undefined}
        button={{ onClick: () => setOpenedAt(state), "aria-haspopup": "dialog" }}
      />
      <Sheet open={openedAt === state} onClose={() => setOpenedAt(null)} labelledBy={heading}>
        <div className="flex flex-col gap-2 px-1">
          <h2 id={heading} className="font-display text-sheet break-words">
            {t("cancelTitle", { name })}
          </h2>
          <p className="text-body text-ink-2">{t("cancelText", { name, room: roomName })}</p>
        </div>
        <CodeWarning room={codes} leaver={occupancyId} name={name} lastDay={null} />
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
