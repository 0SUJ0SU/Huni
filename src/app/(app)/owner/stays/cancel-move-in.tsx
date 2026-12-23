"use client";

import { CalendarX } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useActionState, useId, useState } from "react";
import { Button } from "@/components/button";
import { ListRow } from "@/components/list-row";
import { Sheet } from "@/components/sheet";
import { parseLocale } from "@/i18n/config";
import { refusalMessage } from "@/i18n/refusal";
import { cancelStayAction, type StayFormState } from "./actions";

/**
 * Cancel move-in under Manage, for someone moving in who hasn't yet: a sheet
 * confirms, since they lose access unless they live elsewhere in the kos. A
 * refusal (the day has come) shows on the row.
 */
export function CancelMoveIn({ occupancyId, name, roomName, day }: { occupancyId: string; name: string; roomName: string; day: string }) {
  const t = useTranslations("owner.rooms");
  const tRefusal = useTranslations("refusal");
  const locale = parseLocale(useLocale());
  const [state, action, pending] = useActionState<StayFormState>(cancelStayAction.bind(null, occupancyId), {});
  // The sheet belongs to the state it was opened from, so a refusal closes it.
  const [openedAt, setOpenedAt] = useState<StayFormState | null>(null);
  const heading = useId();
  const refused = state.refusal && !pending ? refusalMessage(tRefusal, state.refusal, locale) : undefined;
  return (
    <>
      <ListRow
        icon={CalendarX}
        title={t("cancelMoveIn", { name })}
        secondary={refused ?? t("movingInOn", { day })}
        error={refused !== undefined}
        button={{ onClick: () => setOpenedAt(state), "aria-haspopup": "dialog" }}
      />
      <Sheet open={openedAt === state} onClose={() => setOpenedAt(null)} labelledBy={heading}>
        <div className="flex flex-col gap-2 px-1">
          <h2 id={heading} className="font-display text-sheet break-words">
            {t("cancelMoveInTitle", { name })}
          </h2>
          <p className="text-body text-ink-2">{t("cancelMoveInText", { name, room: roomName })}</p>
        </div>
        <form action={action} className="flex flex-col gap-2">
          <Button type="submit" block pending={pending}>
            {t("cancelMoveInYes")}
          </Button>
          <Button variant="white" edge block autoFocus onClick={() => setOpenedAt(null)}>
            {t("cancelMoveInNo")}
          </Button>
        </form>
      </Sheet>
    </>
  );
}
