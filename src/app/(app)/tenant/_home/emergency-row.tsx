"use client";

import { User } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { type ReactNode, useActionState, useId, useState } from "react";
import { Button } from "@/components/button";
import { ListRow } from "@/components/list-row";
import { Sheet } from "@/components/sheet";
import { TextField } from "@/components/text-field";
import { parseLocale } from "@/i18n/config";
import { formatPhone } from "@/i18n/format";
import { refusalMessage } from "@/i18n/refusal";
import { EMERGENCY_NAME_MAX, EMERGENCY_RELATION_MAX } from "@/server/profiles/limits";
import type { EmergencyContact } from "@/server/tenants/stay";
import { type EmergencyState, saveEmergency } from "../actions";

/** "Add an emergency contact", or who it is, with the relation on Account (MeShared). It opens a sheet with the fields and Save, and opens again to change what was saved. */
export function EmergencyRow({ contact, leading, withRelation }: { contact: EmergencyContact | null; leading?: ReactNode; withRelation?: boolean }) {
  const t = useTranslations("tenant.emergency");
  const tRefusal = useTranslations("refusal");
  const locale = parseLocale(useLocale());
  const [open, setOpen] = useState(false);
  const heading = useId();
  const [state, action, pending] = useActionState<EmergencyState, FormData>(saveEmergency, {});
  const saved = { name: contact?.name ?? "", relation: contact?.relation ?? "", phone: contact?.phone ? formatPhone(contact.phone) : "" };
  const [values, setValues] = useState(saved);
  // Opening the sheet again starts without the last try's error.
  const [dismissed, setDismissed] = useState<EmergencyState>(state);
  const [seen, setSeen] = useState(state.saved);
  if (state.saved !== seen) {
    setSeen(state.saved);
    setOpen(false);
  }

  const refusal = state !== dismissed && !pending ? state.refusal : undefined;
  const field = refusal?.code === "invalid" ? refusal.params.field : undefined;
  const errorOn = (name: string) => (refusal && field === name ? refusalMessage(tRefusal, refusal, locale) : undefined);
  const set = (key: keyof typeof values) => (event: { target: { value: string } }) => setValues((v) => ({ ...v, [key]: event.target.value }));

  return (
    <>
      <ListRow
        icon={leading ? undefined : User}
        leading={leading}
        title={contact ? t("title") : t("add")}
        secondary={contact ? [contact.name ?? saved.phone, withRelation && contact.relation].filter(Boolean).join(", ") : undefined}
        chevron
        button={{
          onClick: () => {
            setValues(saved);
            setDismissed(state);
            setOpen(true);
          },
          "aria-haspopup": "dialog",
        }}
      />
      <Sheet open={open} onClose={() => setOpen(false)} labelledBy={heading}>
        <h2 id={heading} className="px-1 font-display text-sheet">
          {t("title")}
        </h2>
        <form action={action} noValidate className="flex flex-col gap-6">
          <TextField
            name="name"
            label={t("name")}
            autoComplete="off"
            autoCapitalize="words"
            enterKeyHint="next"
            maxLength={EMERGENCY_NAME_MAX}
            value={values.name}
            onChange={set("name")}
            error={errorOn("emergencyName")}
            autoFocus
          />
          <TextField
            name="relation"
            label={t("relation")}
            hint={t("relationHint")}
            autoComplete="off"
            enterKeyHint="next"
            maxLength={EMERGENCY_RELATION_MAX}
            value={values.relation}
            onChange={set("relation")}
            error={errorOn("emergencyRelation")}
          />
          <TextField
            name="phone"
            type="tel"
            inputMode="tel"
            label={t("phone")}
            hint={t("phoneHint")}
            autoComplete="off"
            enterKeyHint="done"
            value={values.phone}
            onChange={set("phone")}
            error={errorOn("emergencyPhone")}
          />
          {refusal && field === undefined && (
            <p role="alert" className="-mb-3 px-1 text-secondary font-medium text-danger-text">
              {refusalMessage(tRefusal, refusal, locale)}
            </p>
          )}
          <div className="flex flex-col gap-2">
            <Button type="submit" block pending={pending}>
              {t("save")}
            </Button>
            <Button variant="white" edge block onClick={() => setOpen(false)}>
              {t("cancel")}
            </Button>
          </div>
        </form>
      </Sheet>
    </>
  );
}
