"use client";

import { House } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useActionState, useState } from "react";
import { Button } from "@/components/button";
import { Card } from "@/components/card";
import { ChipChoices } from "@/components/chip-choices";
import { ListRow } from "@/components/list-row";
import { parseLocale } from "@/i18n/config";
import { refusalMessage } from "@/i18n/refusal";
import { type CaretakerFormState, createCaretakerInviteAction } from "../actions";

/**
 * Invite a caretaker before there's a code (OwnerInviteCaretaker): the kos as
 * chips, or one row when there's only one, then "Make invite code".
 */
export function InviteCaretakerForm({ kos, initial }: { kos: { id: string; name: string }[]; initial: string }) {
  const t = useTranslations("owner.caretakers");
  const tInvites = useTranslations("owner.invites");
  const tRefusal = useTranslations("refusal");
  const locale = parseLocale(useLocale());
  const [state, action, pending] = useActionState<CaretakerFormState, FormData>(createCaretakerInviteAction, {});
  const [kosId, setKosId] = useState(initial);
  const refused = state.refusal && !pending ? refusalMessage(tRefusal, state.refusal, locale) : undefined;
  const only = kos.length === 1 ? kos[0] : undefined;
  return (
    <form noValidate action={action} className="flex flex-col gap-6">
      {only ? (
        <Card>
          <ListRow icon={House} title={only.name} secondary={t("kos")} />
          <input type="hidden" name="kosId" value={only.id} />
        </Card>
      ) : (
        <ChipChoices legend={t("kos")} name="kosId" type="radio" options={kos.map((k) => ({ value: k.id, label: k.name }))} selected={[kosId]} onChange={(value) => setKosId(value)} />
      )}
      {refused !== undefined && (
        <p role="alert" className="-mt-3 px-1 text-secondary font-medium text-danger-text">
          {refused}
        </p>
      )}
      <Button type="submit" block pending={pending}>
        {tInvites("make")}
      </Button>
    </form>
  );
}
