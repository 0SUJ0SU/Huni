"use client";

import { useLocale, useTranslations } from "next-intl";
import { useActionState, useState } from "react";
import { Button } from "@/components/button";
import { Note } from "@/components/note";
import { RadioRows } from "@/components/radio-rows";
import { TextField } from "@/components/text-field";
import { parseLocale } from "@/i18n/config";
import { formatDay, formatDayWithYear } from "@/i18n/format";
import { refusalMessage } from "@/i18n/refusal";
import { type IsoDate, isIsoDate } from "@/lib/dates";
import { freedOn } from "@/lib/moves";
import { checkOutAction, type StayFormState } from "./actions";
import { CodeWarning, type RoomCodes } from "./code-warning";

export type Leaver = {
  occupancyId: string;
  tenancyId: string;
  /** First name. */
  name: string;
  fullName: string;
  startsOn: IsoDate;
};

/** Everyone in the room's stays from today on, to say who stays and when the room frees. */
export type InStay = { occupancyId: string; tenancyId: string; name: string; endsOn: IsoDate | null };

/**
 * Check out (OwnerCheckOut): who's leaving when two live here, the last day
 * (today by default, earlier to record what already happened), and a note on
 * who stays or who hears the room is free. With `savedLastDay` it changes the
 * last day of the one leaver given.
 */
export function CheckOutForm({
  roomId,
  roomName,
  today,
  leavers,
  people,
  waitingPeople,
  codes,
  savedLastDay,
}: {
  roomId: string;
  roomName: string;
  today: IsoDate;
  leavers: Leaver[];
  people: InStay[];
  waitingPeople: number;
  codes: RoomCodes;
  savedLastDay?: IsoDate;
}) {
  const t = useTranslations("owner.checkOut");
  const tRefusal = useTranslations("refusal");
  const locale = parseLocale(useLocale());
  const [state, action, pending] = useActionState<StayFormState, FormData>(checkOutAction.bind(null, roomId), {});
  const [who, setWho] = useState(leavers[0]!.occupancyId);
  const [lastDay, setLastDay] = useState(savedLastDay ?? today);
  const leaver = leavers.find((l) => l.occupancyId === who) ?? leavers[0]!;
  const refusal = pending ? undefined : state.refusal;
  const message = refusal ? refusalMessage(tRefusal, refusal, locale) : undefined;
  const aboutDate = refusal?.code === "before-start" || refusal?.code === "last-day-booked" || (refusal?.code === "invalid" && refusal.params.field === "lastDay");

  const mates = people.filter((p) => p.tenancyId === leaver.tenancyId && p.occupancyId !== leaver.occupancyId);
  const staying = mates.find((m) => m.endsOn === null);
  const freed = isIsoDate(lastDay) ? freedOn(lastDay, mates) : null;
  const note = staying
    ? t("mateStays", { name: staying.name, room: roomName })
    : freed && waitingPeople > 0
      ? t("freed", { count: waitingPeople, room: roomName, day: formatDay(freed, locale) })
      : t("roomCheck");

  return (
    <form noValidate action={action} className="flex flex-col gap-6">
      {leavers.length > 1 ? (
        <RadioRows
          legend={t("who")}
          legendStyle="field"
          name="occupancyId"
          value={who}
          onChange={setWho}
          options={leavers.map((l) => ({ value: l.occupancyId, title: l.fullName, secondary: t("since", { date: formatDayWithYear(l.startsOn, locale) }) }))}
        />
      ) : (
        <input type="hidden" name="occupancyId" value={leaver.occupancyId} />
      )}
      <TextField
        type="date"
        name="lastDay"
        label={t("lastDay")}
        min={leaver.startsOn}
        value={lastDay}
        onChange={(event) => setLastDay(event.target.value)}
        hint={savedLastDay ? t("changeHint", { name: leaver.name }) : lastDay === today ? t("todayHint") : t("dayHint")}
        error={aboutDate ? message : undefined}
      />
      {/* Nobody hears about a date that was refused. */}
      {refusal?.code !== "last-day-booked" && <Note kind="info">{note}</Note>}
      <CodeWarning room={codes} leaver={leaver.occupancyId} name={leaver.name} lastDay={lastDay} />
      {message !== undefined && !aboutDate && (
        <p role="alert" className="-mt-3 px-1 text-secondary font-medium text-danger-text">
          {message}
        </p>
      )}
      <Button type="submit" block pending={pending}>
        {savedLastDay ? t("changeTitle") : t("submit", { name: leaver.name })}
      </Button>
    </form>
  );
}
