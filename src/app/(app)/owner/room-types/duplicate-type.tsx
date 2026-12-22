"use client";

import { useLocale, useTranslations } from "next-intl";
import { useActionState, useId, useState } from "react";
import { Button } from "@/components/button";
import { RadioRows } from "@/components/radio-rows";
import { Sheet } from "@/components/sheet";
import { parseLocale } from "@/i18n/config";
import { refusalMessage } from "@/i18n/refusal";
import { duplicateRoomTypeAction, type RoomTypeFormState } from "./actions";

export type KosChoiceOption = { id: string; name: string };

/**
 * Duplicate, beside Save. With one kos it copies straight away. With more, a
 * sheet asks which kos the copy goes into, this one first. The copy opens next.
 */
export function DuplicateType({ typeId, name, kosOptions, kosId }: { typeId: string; name: string; kosOptions: KosChoiceOption[]; kosId: string }) {
  const t = useTranslations("owner.roomTypes");
  const tRefusal = useTranslations("refusal");
  const locale = parseLocale(useLocale());
  const [state, action, pending] = useActionState<RoomTypeFormState, FormData>(duplicateRoomTypeAction.bind(null, typeId), {});
  const [open, setOpen] = useState(false);
  const [target, setTarget] = useState(kosId);
  const heading = useId();
  const refused = state.refusal && !pending ? refusalMessage(tRefusal, state.refusal, locale) : undefined;
  const button = "flex-none shadow-float";

  if (kosOptions.length < 2) {
    return (
      <form action={action} className="flex flex-none">
        <Button type="submit" variant="white" edge pending={pending} className={button} aria-describedby={refused ? heading : undefined}>
          {t("duplicate")}
        </Button>
        {refused && (
          <p id={heading} role="alert" className="sr-only">
            {refused}
          </p>
        )}
      </form>
    );
  }

  return (
    <>
      <Button variant="white" edge className={button} aria-haspopup="dialog" onClick={() => setOpen(true)}>
        {t("duplicate")}
      </Button>
      <Sheet open={open} onClose={() => setOpen(false)} labelledBy={heading}>
        <h2 id={heading} className="px-1 font-display text-sheet break-words">
          {t("duplicateTitle", { name })}
        </h2>
        <form action={action} className="flex flex-col gap-5">
          <RadioRows
            legend={t("duplicateInto")}
            legendStyle="field"
            name="kos"
            value={target}
            onChange={setTarget}
            options={[...kosOptions.filter((k) => k.id === kosId), ...kosOptions.filter((k) => k.id !== kosId)].map((k) => ({ value: k.id, title: k.name }))}
          />
          {refused && (
            <p role="alert" className="-mb-2 px-1 text-secondary font-medium text-danger-text">
              {refused}
            </p>
          )}
          <Button type="submit" block pending={pending}>
            {t("duplicate")}
          </Button>
        </form>
      </Sheet>
    </>
  );
}
