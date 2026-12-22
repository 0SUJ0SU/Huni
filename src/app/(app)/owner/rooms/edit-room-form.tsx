"use client";

import { Lock } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useActionState, useEffect, useRef, useState, useTransition } from "react";
import { Button } from "@/components/button";
import { Card } from "@/components/card";
import { ChipChoices } from "@/components/chip-choices";
import { FieldError } from "@/components/field-error";
import { ListRow } from "@/components/list-row";
import { moneyDigits } from "@/components/money-field";
import { RadioRows } from "@/components/radio-rows";
import { TextField } from "@/components/text-field";
import { INTL_LOCALE, parseLocale } from "@/i18n/config";
import { formatRupiah } from "@/i18n/format";
import { cx } from "@/lib/cx";
import type { IsoDate } from "@/lib/dates";
import { firstName } from "@/lib/first-name";
import { ROOM_NAME_MAX_LENGTH } from "@/lib/room-range";
import { readRoomImpact, type RoomFormState, type RoomImpact, saveRoomAction } from "./actions";
import type { TypeOption } from "./add-rooms-form";
import { useRoomRefusal } from "./room-refusal";

const MANUAL = ["vacant", "reserved", "maintenance"] as const;
const FLOOR_MAX = 40;

export type EditRoomValues = {
  name: string;
  roomTypeId: string;
  groupLabel: string;
  ownRent: number | null;
  status: string;
};

/**
 * Edit room (OwnerEditRoom): name, type, floor, rent as "Same as {type}" or its
 * own, then status. When the type or rent changes what current tenants pay, it
 * asks from when ("Rani and Ayu pay Rp1.950.000 from", the 1st of next month
 * by default) and the button becomes "Save and notify". Who it reaches is read
 * from the server as the form changes. Status is locked while anyone lives
 * there or is moving in, and says why.
 */
export function EditRoomForm({
  roomId,
  initial,
  types,
  locked,
  today,
  defaultFrom,
}: {
  roomId: string;
  initial: EditRoomValues;
  types: TypeOption[];
  /** The status shown instead of the chips, while the room isn't empty. */
  locked: string | null;
  today: IsoDate;
  defaultFrom: IsoDate;
}) {
  const t = useTranslations("owner.rooms");
  const tStatus = useTranslations("shell.rooms.status");
  const locale = parseLocale(useLocale());
  const form = useRef<HTMLFormElement>(null);
  const [state, action, pending] = useActionState<RoomFormState, FormData>(saveRoomAction.bind(null, roomId), {});
  const { field, message } = useRoomRefusal(state.refusal, "edit");
  const error = (f: string) => (field === f ? message : undefined);

  const [typeId, setTypeId] = useState(initial.roomTypeId);
  const [mode, setMode] = useState<"type" | "own">(initial.ownRent === null ? "type" : "own");
  const [digits, setDigits] = useState(initial.ownRent === null ? "" : String(initial.ownRent));
  const [status, setStatus] = useState(initial.status);
  const [from, setFrom] = useState(defaultFrom);
  const [impact, setImpact] = useState<RoomImpact>(null);
  const [, startReading] = useTransition();
  const asked = useRef(0);
  const type = types.find((x) => x.id === typeId)!;

  useEffect(() => {
    if (field) form.current?.querySelector<HTMLElement>(`[data-field="${field}"]`)?.focus();
  }, [state, field]);

  // Who the change reaches, read again after each pause in typing. Only the latest answer counts.
  useEffect(() => {
    const ask = ++asked.current;
    const rentOverride = mode === "own" ? (digits === "" ? null : Number(digits)) : null;
    if (mode === "own" && rentOverride === null) return;
    const timer = setTimeout(() => {
      startReading(async () => {
        const next = await readRoomImpact(roomId, { roomTypeId: typeId, rentOverride }, from);
        if (ask === asked.current) setImpact(next);
      });
    }, 300);
    return () => clearTimeout(timer);
  }, [roomId, typeId, mode, digits, from]);

  const notify = impact?.needsDate ? impact.tenants : 0;
  const names = impact ? new Intl.ListFormat(INTL_LOCALE[locale], { type: "conjunction" }).format(impact.names.map(firstName)) : "";
  const rentError = error("rent");

  return (
    <form ref={form} noValidate action={action} className="flex flex-col gap-6">
      <TextField
        name="name"
        data-field="name"
        label={t("name")}
        autoComplete="off"
        autoCapitalize="characters"
        maxLength={ROOM_NAME_MAX_LENGTH}
        defaultValue={initial.name}
        error={error("name")}
      />
      <div className="flex flex-col gap-2">
        <ChipChoices
          legend={t("type")}
          name="roomTypeId"
          type="radio"
          options={types.map((x) => ({ value: x.id, label: x.name }))}
          selected={[typeId]}
          onChange={(value) => setTypeId(value)}
        />
        {error("roomTypeId") !== undefined && <FieldError>{error("roomTypeId")}</FieldError>}
      </div>
      <TextField name="groupLabel" data-field="groupLabel" label={t("floor")} autoComplete="off" maxLength={FLOOR_MAX} defaultValue={initial.groupLabel} error={error("groupLabel")} />
      <div className="flex flex-col gap-2">
        <RadioRows
          legend={t("rent")}
          legendStyle="field"
          name="rentMode"
          value={mode}
          onChange={setMode}
          options={[
            { value: "type", title: t("sameAs", { type: type.name }), amount: formatRupiah(type.price) },
            {
              value: "own",
              title: t("ownRent"),
              after: (
                <input
                  data-field="rent"
                  aria-label={t("ownRent")}
                  inputMode="numeric"
                  autoComplete="off"
                  value={digits === "" ? "" : formatRupiah(Number(digits))}
                  onFocus={() => setMode("own")}
                  onChange={(event) => setDigits(moneyDigits(event.target.value))}
                  aria-invalid={rentError !== undefined || undefined}
                  className={cx(
                    "h-target w-38 flex-none rounded-md bg-surface px-3.5 text-right text-body text-ink tabular-nums shadow-[inset_0_0_0_1px_var(--control-line)] outline-offset-2",
                    rentError !== undefined && "shadow-[inset_0_0_0_2px_var(--danger-text)]",
                  )}
                />
              ),
            },
          ]}
        />
        <input type="hidden" name="rent" value={digits} />
        {rentError !== undefined && <FieldError>{rentError}</FieldError>}
      </div>
      {impact?.needsDate && (
        <TextField
          type="date"
          name="from"
          data-field="from"
          label={t("payFrom", { count: impact.names.length, names, price: formatRupiah(impact.newPrice) })}
          hint={t("noticeToday")}
          min={today}
          value={from}
          onChange={(event) => setFrom(event.target.value)}
          error={error("from")}
        />
      )}
      {locked !== null ? (
        <Card>
          <ListRow icon={Lock} title={locked} secondary={t("statusLocked")} />
        </Card>
      ) : (
        <div className="flex flex-col gap-2">
          <ChipChoices
            legend={t("status")}
            name="status"
            type="radio"
            options={MANUAL.map((s) => ({ value: s, label: tStatus(s) }))}
            selected={[status]}
            onChange={(value) => setStatus(value)}
          />
          {error("status") !== undefined && <FieldError>{error("status")}</FieldError>}
        </div>
      )}
      {message !== undefined && field === null && (
        <p role="alert" className="-mb-2 px-1 text-secondary font-medium text-danger-text">
          {message}
        </p>
      )}
      <Button type="submit" block pending={pending}>
        {notify > 0 ? t("saveAndNotify", { count: notify }) : t("save")}
      </Button>
    </form>
  );
}
