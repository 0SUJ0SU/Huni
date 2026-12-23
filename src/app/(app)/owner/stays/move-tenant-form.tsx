"use client";

import { KeyRound, Users } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useActionState, useState } from "react";
import { Button } from "@/components/button";
import { Card } from "@/components/card";
import { ChipChoices } from "@/components/chip-choices";
import { FieldError } from "@/components/field-error";
import { ListRow } from "@/components/list-row";
import { Switch } from "@/components/switch";
import { TextField } from "@/components/text-field";
import { parseLocale } from "@/i18n/config";
import { formatRupiah } from "@/i18n/format";
import { refusalMessage } from "@/i18n/refusal";
import { type IsoDate, isIsoDate } from "@/lib/dates";
import { roomsFreeOn } from "@/lib/moves";
import { moveTenantAction, type StayFormState } from "./actions";

export type MoveTargetOption = { id: string; name: string; typeName: string; maxOccupants: number; price: number; freeFrom: IsoDate | null };

const DATE_CODES = new Set(["date-in-past", "move-before-start"]);

/**
 * Move a tenant (OwnerMoveTenant): the rooms free on the move date as chips,
 * the chosen room's rent for new tenants, the date, and "Move Ayu too" when
 * two share. Rooms for one drop out when both move.
 */
export function MoveTenantForm({
  roomId,
  occupancyId,
  name,
  mate,
  targets,
  min,
}: {
  roomId: string;
  occupancyId: string;
  /** First names. */
  name: string;
  mate: string | null;
  targets: MoveTargetOption[];
  min: IsoDate;
}) {
  const t = useTranslations("owner.moveTenant");
  const tRefusal = useTranslations("refusal");
  const locale = parseLocale(useLocale());
  const [state, action, pending] = useActionState<StayFormState, FormData>(moveTenantAction.bind(null, roomId, occupancyId), {});
  const [moveOn, setMoveOn] = useState(min);
  const [withOther, setWithOther] = useState(false);
  const [picked, setPicked] = useState<string | null>(null);
  const [unpicked, setUnpicked] = useState(false);

  const free = roomsFreeOn(targets, isIsoDate(moveOn) ? moveOn : min, withOther ? 2 : 1);
  const room = free.find((r) => r.id === picked) ?? null;
  const refusal = pending ? undefined : state.refusal;
  const message = refusal ? refusalMessage(tRefusal, refusal, locale) : undefined;
  const aboutDate = refusal !== undefined && (DATE_CODES.has(refusal.code) || (refusal.code === "invalid" && refusal.params.field === "moveOn"));

  return (
    <form
      noValidate
      action={action}
      onSubmit={(event) => {
        if (room) return;
        event.preventDefault();
        setUnpicked(true);
      }}
      className="flex flex-col gap-6"
    >
      <div className="flex flex-col gap-2">
        {free.length > 0 ? (
          <ChipChoices
            legend={t("toRoom")}
            name="toRoomId"
            type="radio"
            options={free.map((r) => ({ value: r.id, label: r.name }))}
            selected={room ? [room.id] : []}
            onChange={(value) => {
              setPicked(value);
              setUnpicked(false);
            }}
          />
        ) : (
          <p className="px-1 text-secondary font-medium text-ink-muted">{t("toRoom")}</p>
        )}
        <p className="px-1 text-secondary text-ink-muted">{free.length > 0 ? t("toRoomHint") : t("noRooms")}</p>
        {unpicked && !room && free.length > 0 && <FieldError>{t("pickRoom")}</FieldError>}
      </div>
      {room && (
        <Card>
          <ListRow icon={KeyRound} title={t("rentTitle", { room: room.name })} secondary={t("rentLine", { type: room.typeName })} amount={formatRupiah(room.price)} />
        </Card>
      )}
      <TextField type="date" name="moveOn" label={t("moveOn")} min={min} value={moveOn} onChange={(event) => setMoveOn(event.target.value)} error={aboutDate ? message : undefined} />
      {mate && (
        <Card>
          <ListRow icon={Users} title={t("withOther", { name: mate })} action={<Switch checked={withOther} onChange={setWithOther} label={t("withOther", { name: mate })} name="withOther" />} />
        </Card>
      )}
      {message !== undefined && !aboutDate && (
        <p role="alert" className="-mt-3 px-1 text-secondary font-medium text-danger-text">
          {message}
        </p>
      )}
      <Button type="submit" block pending={pending}>
        {withOther && mate ? t("submitBoth", { name, other: mate }) : t("submit", { name })}
      </Button>
    </form>
  );
}
