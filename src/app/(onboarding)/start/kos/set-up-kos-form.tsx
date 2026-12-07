"use client";

import { useTranslations } from "next-intl";
import { useActionState, useEffect, useId, useRef, useState } from "react";
import { Button } from "@/components/button";
import { RadioRows } from "@/components/radio-rows";
import { TextAreaField, TextField } from "@/components/text-field";
import { KOS_TIME_ZONES, type KosTimeZone } from "@/i18n/format";
import { zoneFromAddress } from "@/lib/zone-from-address";
import { KOS_ADDRESS_MAX, KOS_NAME_MAX } from "@/server/onboarding/limits";
import { createKos, type SetUpState } from "../../onboarding-actions";

const ORDER = ["name", "address", "timeZone"] as const;

/**
 * Kos name, address and time zone, then "Create kos". The time zone follows
 * the address as it's typed, until the owner picks one themselves. The hint
 * shows only while the address is what set the zone.
 */
export function SetUpKosForm() {
  const t = useTranslations("onboarding.setUp");
  const form = useRef<HTMLFormElement>(null);
  const hintId = useId();
  const [state, action, pending] = useActionState<SetUpState, FormData>(createKos, {});
  const [name, setName] = useState(state.values?.name ?? "");
  const [address, setAddress] = useState(state.values?.address ?? "");
  const [timeZone, setTimeZone] = useState<KosTimeZone>("Asia/Jakarta");
  const [picked, setPicked] = useState(false);

  useEffect(() => {
    const first = ORDER.find((field) => state.errors?.[field]);
    if (first) form.current?.querySelector<HTMLElement>(`[name="${first}"]`)?.focus();
  }, [state]);

  const error = (field: (typeof ORDER)[number]) => {
    const key = state.errors?.[field];
    return key ? t(`errors.${key}`) : undefined;
  };
  const formError = state.errors?.form;
  // "Picked from the address" only while the address is what chose the zone.
  const fromAddress = !picked && zoneFromAddress(address) !== null;

  return (
    <form ref={form} noValidate action={action} className="flex flex-col gap-7">
      <div className="flex flex-col gap-6">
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
      </div>
      <RadioRows
        legend={t("timeZone")}
        name="timeZone"
        value={timeZone}
        onChange={(zone) => {
          setTimeZone(zone);
          setPicked(true);
        }}
        options={KOS_TIME_ZONES.map((zone) => ({ value: zone, title: t(`zones.${zone}`), secondary: t(`zoneCities.${zone}`) }))}
        hint={fromAddress ? t("hint") : undefined}
        hintId={hintId}
      />
      {formError && (
        <p role="alert" className="-mb-4 px-1 text-secondary font-medium text-danger-text">
          {t(`errors.${formError}`)}
        </p>
      )}
      <Button type="submit" block pending={pending}>
        {t("create")}
      </Button>
    </form>
  );
}
