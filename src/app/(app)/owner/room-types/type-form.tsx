"use client";

import { useLocale, useTranslations } from "next-intl";
import { type ReactNode, useActionState, useEffect, useId, useRef, useState, useTransition } from "react";
import { Button } from "@/components/button";
import { Card } from "@/components/card";
import { FieldError } from "@/components/field-error";
import { ListRow } from "@/components/list-row";
import { moneyDigits } from "@/components/money-field";
import { Note } from "@/components/note";
import { Section } from "@/components/section";
import { StickyActions } from "@/components/sticky-actions";
import { TextField } from "@/components/text-field";
import { INTL_LOCALE, parseLocale } from "@/i18n/config";
import { formatDayMonth, formatRupiah } from "@/i18n/format";
import { cx } from "@/lib/cx";
import type { IsoDate } from "@/lib/dates";
import { type PriceImpact, readPriceImpact, type RoomTypeFormState, saveRoomTypeAction } from "./actions";
import { DuplicateType, type KosChoiceOption } from "./duplicate-type";
import { TypeFields, type TypeValues, useTypeRefusal } from "./type-fields";

export type TypePriceProps = {
  price: number;
  pending: { amount: number; fromDate: IsoDate } | null;
  today: IsoDate;
  defaultFrom: IsoDate;
  /** Who a change from `defaultFrom` reaches. */
  impact: { tenants: number; ownRent: string[] };
};

/**
 * The Room type page (OwnerRoomType): the type's fields, then Price with Now
 * and New price. A new price that reaches current tenants brings the note,
 * the rooms that keep their own rent, and "They pay it from", and the main
 * button becomes "Save and notify {count} tenants". The count follows the date.
 * Duplicate sits beside it.
 */
export function TypeForm({
  typeId,
  initial,
  price,
  kosOptions,
  kosId,
  archive,
}: {
  typeId: string;
  initial: TypeValues;
  price: TypePriceProps;
  kosOptions: KosChoiceOption[];
  kosId: string;
  /** Archive type, last on the page and above the sticky buttons. */
  archive: ReactNode;
}) {
  const t = useTranslations("owner.roomTypes");
  const locale = parseLocale(useLocale());
  const formId = useId();
  const priceId = useId();
  const form = useRef<HTMLFormElement>(null);
  const [state, action, pending] = useActionState<RoomTypeFormState, FormData>(saveRoomTypeAction.bind(null, typeId), {});
  const { field, message } = useTypeRefusal(state.refusal);
  const error = (f: string) => (field === f ? message : undefined);

  const [digits, setDigits] = useState(String(price.price));
  const [from, setFrom] = useState(price.defaultFrom);
  const [impact, setImpact] = useState<PriceImpact>(price.impact);
  const [, startReading] = useTransition();
  const newPrice = digits === "" ? null : Number(digits);
  const changed = newPrice !== price.price;
  const tenants = changed ? (impact?.tenants ?? 0) : 0;

  useEffect(() => {
    if (field) form.current?.querySelector<HTMLElement>(`[name="${field}"], [data-field="${field}"]`)?.focus();
  }, [state, field]);

  const pickFrom = (value: string) => {
    setFrom(value);
    startReading(async () => setImpact(await readPriceImpact(typeId, value)));
  };

  return (
    <>
      <form ref={form} id={formId} noValidate action={action} className="flex flex-col gap-7">
        <TypeFields initial={initial} error={error} />
        <Section title={t("price")}>
          <Card>
            <ListRow title={t("now")} amount={formatRupiah(price.price)} />
            {price.pending && (
              <ListRow title={t("pendingFrom", { date: formatDayMonth(price.pending.fromDate, locale) })} amount={formatRupiah(price.pending.amount)} />
            )}
            <ListRow
              title={<label htmlFor={priceId}>{t("newPrice")}</label>}
              action={
                <input
                  id={priceId}
                  data-field="price"
                  inputMode="numeric"
                  autoComplete="off"
                  aria-invalid={error("price") !== undefined || undefined}
                  value={newPrice === null ? "" : formatRupiah(newPrice)}
                  onChange={(event) => setDigits(moneyDigits(event.target.value))}
                  className={cx(
                    "h-target w-38 flex-none rounded-md bg-surface px-3.5 text-right text-body text-ink tabular-nums shadow-[inset_0_0_0_1px_var(--control-line)] outline-offset-2",
                    error("price") !== undefined && "shadow-[inset_0_0_0_2px_var(--danger-text)]",
                  )}
                />
              }
            />
          </Card>
          {error("price") !== undefined && <FieldError>{error("price")}</FieldError>}
        </Section>
        <input type="hidden" name="price" value={digits} />
        {tenants > 0 && newPrice !== null && (
          <div className="flex flex-col gap-3">
            <Note kind="info">
              {t.rich("note", {
                price: formatRupiah(newPrice),
                count: tenants,
                type: initial.name,
                date: formatDayMonth(from, locale),
                b: (chunks) => <b className="font-semibold">{chunks}</b>,
              })}
            </Note>
            {impact && impact.ownRent.length > 0 && (
              <p className="px-1 text-secondary text-ink-muted">
                {t("keepOwnRent", { count: impact.ownRent.length, rooms: new Intl.ListFormat(INTL_LOCALE[locale], { type: "conjunction" }).format(impact.ownRent) })}
              </p>
            )}
          </div>
        )}
        {changed && (price.impact.tenants > 0 || tenants > 0) && (
          <TextField type="date" name="from" label={t("payFrom")} min={price.today} value={from} onChange={(event) => pickFrom(event.target.value)} error={error("from")} />
        )}
        {message !== undefined && field === null && (
          <p role="alert" className="-mb-2 px-1 text-secondary font-medium text-danger-text">
            {message}
          </p>
        )}
      </form>
      {archive}
      <StickyActions>
        <DuplicateType typeId={typeId} name={initial.name} kosOptions={kosOptions} kosId={kosId} />
        <Button type="submit" form={formId} pending={pending} className="flex-1 shadow-float">
          {tenants > 0 ? t("saveAndNotify", { count: tenants }) : t("save")}
        </Button>
      </StickyActions>
    </>
  );
}
