"use client";

import { useLocale, useTranslations } from "next-intl";
import { useActionState, useEffect, useId, useRef, useState } from "react";
import { Button } from "@/components/button";
import { ChipChoices } from "@/components/chip-choices";
import { FieldError } from "@/components/field-error";
import { MoneyField } from "@/components/money-field";
import { StickyActions } from "@/components/sticky-actions";
import { TextField } from "@/components/text-field";
import { parseLocale } from "@/i18n/config";
import { refusalMessage } from "@/i18n/refusal";
import { cx } from "@/lib/cx";
import { parseRoomRange, ROOM_NAME_MAX_LENGTH, takenRoomNames } from "@/lib/room-range";
import { addRoomsAction, type RoomFormState } from "./actions";
import { useRoomRefusal } from "./room-refusal";

export type TypeOption = { id: string; name: string; price: number };

const MANUAL = ["vacant", "reserved", "maintenance"] as const;
const FLOOR_MAX = 40;

const rangeInput =
  "block min-h-field w-full min-w-0 flex-1 rounded-md bg-surface px-4 py-3.5 text-body text-ink tabular-nums shadow-[inset_0_0_0_1px_var(--control-line)] outline-offset-2";

/**
 * Add rooms (OwnerAddRooms): type chips, the numbers as one room or a range
 * ("3D to 3F"), the names as chips while they're typed, floor, rent from the
 * type, status. Names already used in the kos are listed under the numbers as
 * they're typed, and the server checks again. The rent follows the type
 * until it's changed, which gives these rooms their own rent.
 */
export function AddRoomsForm({ kosId, types, existing, floors }: { kosId: string; types: TypeOption[]; existing: string[]; floors: string[] }) {
  const t = useTranslations("owner.rooms");
  const tStatus = useTranslations("shell.rooms.status");
  const tRefusal = useTranslations("refusal");
  const locale = parseLocale(useLocale());
  const formId = useId();
  const legendId = useId();
  const hintId = useId();
  const errorId = useId();
  const floorList = useId();
  const form = useRef<HTMLFormElement>(null);
  const [state, action, pending] = useActionState<RoomFormState, FormData>(addRoomsAction.bind(null, kosId), {});
  const { field, message } = useRoomRefusal(state.refusal, "add");

  const [typeId, setTypeId] = useState(types[0]!.id);
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [status, setStatus] = useState<string>("vacant");
  const [ownRent, setOwnRent] = useState<string | null>(null);
  const type = types.find((x) => x.id === typeId)!;
  const rent = ownRent ?? String(type.price);

  // Shown as it's typed once there's a first name, and only the problem that stops the add.
  const range = from.trim() === "" ? null : parseRoomRange(from, to);
  const names = range?.ok ? range.names : [];
  const taken = takenRoomNames(names, existing);
  const live =
    range && !range.ok
      ? refusalMessage(tRefusal, { code: `range-${range.error}`, params: {} }, locale)
      : taken.length > 0
        ? refusalMessage(tRefusal, { code: "names-taken", params: { names: taken } }, locale)
        : undefined;
  const error = (f: string) => (field === f ? message : undefined);
  // The server's own check matters only when someone took a name meanwhile.
  const numbersError = live ?? error("numbers");

  useEffect(() => {
    if (field) form.current?.querySelector<HTMLElement>(`[data-field="${field}"]`)?.focus();
  }, [state, field]);

  return (
    <>
      <form ref={form} id={formId} noValidate action={action} className="flex flex-col gap-7">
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

        <fieldset className="m-0 flex min-w-0 flex-col gap-2 border-0 p-0" aria-describedby={cx(hintId, numbersError !== undefined && errorId)}>
          <legend id={legendId} className="mb-2 px-1 text-secondary font-medium text-ink-muted">
            {t("numbers")}
          </legend>
          <div className="flex items-center gap-2">
            <input
              name="from"
              data-field="numbers"
              aria-label={t("first")}
              autoComplete="off"
              autoCapitalize="characters"
              maxLength={ROOM_NAME_MAX_LENGTH}
              value={from}
              onChange={(event) => setFrom(event.target.value)}
              aria-invalid={numbersError !== undefined || undefined}
              className={cx(rangeInput, numbersError !== undefined && "shadow-[inset_0_0_0_2px_var(--danger-text)]")}
            />
            <span aria-hidden="true" className="flex-none text-secondary text-ink-muted">
              {t("to")}
            </span>
            <input
              name="to"
              aria-label={t("last")}
              autoComplete="off"
              autoCapitalize="characters"
              maxLength={ROOM_NAME_MAX_LENGTH}
              value={to}
              onChange={(event) => setTo(event.target.value)}
              aria-invalid={numbersError !== undefined || undefined}
              className={cx(rangeInput, numbersError !== undefined && "shadow-[inset_0_0_0_2px_var(--danger-text)]")}
            />
          </div>
          <p id={hintId} className="px-1 text-secondary text-ink-muted">
            {t("oneAtATime")}
          </p>
          {numbersError !== undefined && (
            <FieldError id={errorId}>
              <span aria-live="polite">{numbersError}</span>
            </FieldError>
          )}
        </fieldset>

        {names.length > 0 && (
          <ul aria-label={t("preview")} className="-mt-3 flex flex-wrap gap-2">
            {names.map((name) => (
              <li
                key={name}
                className={cx(
                  "inline-flex h-target max-w-full items-center rounded-full bg-surface-sunken px-4 text-button font-medium text-ink",
                  taken.includes(name) && "line-through decoration-danger-text",
                )}
              >
                <span className="truncate">{name}</span>
              </li>
            ))}
          </ul>
        )}

        <TextField
          name="groupLabel"
          data-field="groupLabel"
          label={t("floor")}
          autoComplete="off"
          list={floorList}
          maxLength={FLOOR_MAX}
          error={error("groupLabel")}
        />
        <datalist id={floorList}>
          {floors.map((f) => (
            <option key={f} value={f} />
          ))}
        </datalist>

        <MoneyField
          name="rent"
          data-field="rent"
          label={t("rent")}
          initial={type.price}
          digits={rent}
          onDigits={(d) => setOwnRent(d)}
          hint={t("rentHint", { type: type.name })}
          error={error("rent")}
        />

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

        {message !== undefined && field === null && (
          <p role="alert" className="-mb-2 px-1 text-secondary font-medium text-danger-text">
            {message}
          </p>
        )}
      </form>
      <StickyActions>
        <Button type="submit" form={formId} pending={pending} className="flex-1 shadow-float">
          {names.length > 0 ? t("addCount", { count: names.length }) : t("add")}
        </Button>
      </StickyActions>
    </>
  );
}
