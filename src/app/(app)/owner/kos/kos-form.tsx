"use client";

import { useLocale, useTranslations } from "next-intl";
import { useActionState, useEffect, useId, useRef, useState } from "react";
import { Button } from "@/components/button";
import { RadioRows } from "@/components/radio-rows";
import { TextAreaField, TextField } from "@/components/text-field";
import { parseLocale } from "@/i18n/config";
import { KOS_TIME_ZONES, type KosTimeZone } from "@/i18n/format";
import { refusalMessage } from "@/i18n/refusal";
import { zoneFromAddress } from "@/lib/zone-from-address";
import { KOS_ADDRESS_MAX, KOS_NAME_MAX } from "@/server/onboarding/limits";
import type { KosFormState } from "./actions";

// A time zone can only be refused from a forged form, so its message shows above the button.
const FIELDS = ["name", "address", "noticePeriodDays"] as const;
type Field = (typeof FIELDS)[number];

export type KosValues = { name: string; address: string; timeZone: KosTimeZone; noticePeriodDays: number };

/**
 * Name, address, time zone and notice period: Add a kos (OwnerAddKos) and kos
 * detail (OwnerKosDetail). Adding works like setup: the time zone follows the
 * address until the owner picks one, with the hint while it does. Kos detail
 * keeps the zone it has and explains the notice period instead.
 */
export function KosForm({
  mode,
  action: submit,
  initial,
}: {
  mode: "add" | "edit";
  action: (state: KosFormState, form: FormData) => Promise<KosFormState>;
  initial: KosValues;
}) {
  const t = useTranslations("owner.kos");
  const setUp = useTranslations("onboarding.setUp");
  const tRefusal = useTranslations("refusal");
  const locale = parseLocale(useLocale());
  const form = useRef<HTMLFormElement>(null);
  const hintId = useId();
  const [state, action, pending] = useActionState<KosFormState, FormData>(submit, {});
  const [name, setName] = useState(initial.name);
  const [address, setAddress] = useState(initial.address);
  const [timeZone, setTimeZone] = useState<KosTimeZone>(initial.timeZone);
  const [notice, setNotice] = useState(String(initial.noticePeriodDays));
  const [picked, setPicked] = useState(mode === "edit");

  const refusal = state.refusal;
  const field = refusal?.code === "invalid" ? (FIELDS.find((f) => f === refusal.params.field) ?? null) : null;
  const message = refusal ? refusalMessage(tRefusal, refusal, locale) : undefined;
  const error = (f: Field) => (field === f ? message : undefined);

  useEffect(() => {
    if (field) form.current?.querySelector<HTMLElement>(`[name="${field}"]`)?.focus();
  }, [state, field]);

  const fromAddress = mode === "add" && !picked && zoneFromAddress(address) !== null;

  return (
    <form ref={form} noValidate action={action} className="flex flex-col gap-6">
      <TextField
        name="name"
        label={t("name")}
        autoComplete="off"
        autoCapitalize="words"
        enterKeyHint="next"
        maxLength={KOS_NAME_MAX}
        value={name}
        onChange={(event) => setName(event.target.value)}
        error={error("name")}
      />
      <TextAreaField
        name="address"
        label={t("address")}
        rows={2}
        autoComplete="street-address"
        autoCapitalize="words"
        maxLength={KOS_ADDRESS_MAX}
        value={address}
        onChange={(event) => {
          setAddress(event.target.value);
          if (!picked) setTimeZone(zoneFromAddress(event.target.value) ?? timeZone);
        }}
        error={error("address")}
      />
      <RadioRows
        legend={setUp("timeZone")}
        name="timeZone"
        value={timeZone}
        onChange={(zone) => {
          setTimeZone(zone);
          setPicked(true);
        }}
        options={KOS_TIME_ZONES.map((zone) => ({ value: zone, title: setUp(`zones.${zone}`), secondary: setUp(`zoneCities.${zone}`) }))}
        hint={fromAddress ? setUp("hint") : undefined}
        hintId={hintId}
        legendStyle="field"
      />
      <TextField
        name="noticePeriodDays"
        label={t("noticePeriod")}
        inputMode="numeric"
        autoComplete="off"
        maxLength={2}
        suffix={t("days")}
        value={notice}
        onChange={(event) => setNotice(event.target.value.replace(/\D/g, ""))}
        hint={mode === "edit" ? t("noticeHint") : undefined}
        error={error("noticePeriodDays")}
      />
      {message !== undefined && field === null && (
        <p role="alert" className="-mb-2 px-1 text-secondary font-medium text-danger-text">
          {message}
        </p>
      )}
      <Button type="submit" block pending={pending}>
        {mode === "add" ? t("create") : t("save")}
      </Button>
    </form>
  );
}
