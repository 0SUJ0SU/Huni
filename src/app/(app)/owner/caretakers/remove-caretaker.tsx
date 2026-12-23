"use client";

import { useLocale, useTranslations } from "next-intl";
import { useActionState, useId, useState } from "react";
import { Button } from "@/components/button";
import { Sheet } from "@/components/sheet";
import { parseLocale } from "@/i18n/config";
import { refusalMessage } from "@/i18n/refusal";
import { type CaretakerFormState, removeCaretakerAction } from "./actions";

/** Remove caretaker (OwnerCaretakerDetail): a sheet confirms, since access ends at once. A refusal shows under the button. */
export function RemoveCaretaker({ memberId, name }: { memberId: string; name: string }) {
  const t = useTranslations("owner.caretakers");
  const tRefusal = useTranslations("refusal");
  const locale = parseLocale(useLocale());
  const [state, action, pending] = useActionState<CaretakerFormState>(removeCaretakerAction.bind(null, memberId), {});
  // The sheet belongs to the state it was opened from, so a refusal closes it.
  const [openedAt, setOpenedAt] = useState<CaretakerFormState | null>(null);
  const heading = useId();
  const refused = state.refusal && !pending ? refusalMessage(tRefusal, state.refusal, locale) : undefined;
  return (
    <>
      <div className="flex flex-col gap-3">
        <Button variant="white" edge block onClick={() => setOpenedAt(state)} aria-haspopup="dialog">
          <span className="text-danger-text">{t("remove", { name })}</span>
        </Button>
        {refused !== undefined && (
          <p role="alert" className="px-1 text-secondary font-medium text-danger-text">
            {refused}
          </p>
        )}
        <p className="px-1 text-secondary text-ink-muted">{t("removeHint")}</p>
      </div>
      <Sheet open={openedAt === state} onClose={() => setOpenedAt(null)} labelledBy={heading}>
        <div className="flex flex-col gap-2 px-1">
          <h2 id={heading} className="font-display text-sheet break-words">
            {t("removeTitle", { name })}
          </h2>
          <p className="text-body text-ink-2">{t("removeText", { name })}</p>
        </div>
        <form action={action} className="flex flex-col gap-2">
          <Button type="submit" block pending={pending}>
            {t("removeYes")}
          </Button>
          <Button variant="white" edge block autoFocus onClick={() => setOpenedAt(null)}>
            {t("removeNo")}
          </Button>
        </form>
      </Sheet>
    </>
  );
}
