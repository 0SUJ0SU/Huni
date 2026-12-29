"use client";

import { useLocale, useTranslations } from "next-intl";
import { useActionState, useId, useState } from "react";
import { Button } from "@/components/button";
import { Card } from "@/components/card";
import { ListRow } from "@/components/list-row";
import { Sheet } from "@/components/sheet";
import { TextField } from "@/components/text-field";
import { parseLocale } from "@/i18n/config";
import { formatPhone } from "@/i18n/format";
import { refusalMessage } from "@/i18n/refusal";
import { firstName } from "@/lib/first-name";
import { NAME_MAX } from "@/server/auth/form-input";
import { type ProfileState, saveProfile } from "../actions";

/** Who you are and your phone (MeShared). It opens a sheet to change both, which also says the email you sign in with. */
export function ProfileRow({ name, phone, email }: { name: string; phone: string | null; email: string | null }) {
  const t = useTranslations("tenant.account");
  const tShell = useTranslations("shell.accountPage");
  const tJoin = useTranslations("join");
  const tRefusal = useTranslations("refusal");
  const locale = parseLocale(useLocale());
  const [open, setOpen] = useState(false);
  const heading = useId();
  const [state, action, pending] = useActionState<ProfileState, FormData>(saveProfile, {});
  const saved = { name, phone: phone ? formatPhone(phone) : "" };
  const [values, setValues] = useState(saved);
  // Opening the sheet again starts without the last try's error.
  const [dismissed, setDismissed] = useState<ProfileState>(state);
  const [seen, setSeen] = useState(state.saved);
  if (state.saved !== seen) {
    setSeen(state.saved);
    setOpen(false);
  }
  const shown = state !== dismissed && !pending ? state : {};
  const refused = shown.refusal ? refusalMessage(tRefusal, shown.refusal, locale) : undefined;
  const aboutPhone = shown.refusal?.code === "invalid";

  return (
    <Card>
      <ListRow
        leading={
          <span aria-hidden="true" className="flex size-target flex-none items-center justify-center rounded-full bg-avatar font-display text-section font-bold text-lime">
            {firstName(name).charAt(0).toLocaleUpperCase() || "?"}
          </span>
        }
        title={name}
        secondary={saved.phone || t("noPhone")}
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
        <div className="flex flex-col gap-2 px-1">
          <h2 id={heading} className="font-display text-sheet">
            {t("editProfile")}
          </h2>
          {email && <p className="text-secondary break-words text-ink-muted">{t("signInWith", { email })}</p>}
        </div>
        <form action={action} noValidate className="flex flex-col gap-6">
          <TextField
            name="name"
            label={tShell("name")}
            autoComplete="name"
            autoCapitalize="words"
            enterKeyHint="next"
            maxLength={NAME_MAX}
            value={values.name}
            onChange={(event) => setValues((v) => ({ ...v, name: event.target.value }))}
            error={shown.name ? tShell(shown.name) : undefined}
            autoFocus
          />
          <TextField
            name="phone"
            type="tel"
            inputMode="tel"
            label={tJoin("phone")}
            hint={tJoin("phoneHintTenant")}
            autoComplete="tel"
            enterKeyHint="done"
            value={values.phone}
            onChange={(event) => setValues((v) => ({ ...v, phone: event.target.value }))}
            error={aboutPhone ? refused : undefined}
          />
          {refused !== undefined && !aboutPhone && (
            <p role="alert" className="-mb-3 px-1 text-secondary font-medium text-danger-text">
              {refused}
            </p>
          )}
          <div className="flex flex-col gap-2">
            <Button type="submit" block pending={pending}>
              {tShell("save")}
            </Button>
            <Button variant="white" edge block onClick={() => setOpen(false)}>
              {tShell("cancel")}
            </Button>
          </div>
        </form>
      </Sheet>
    </Card>
  );
}
