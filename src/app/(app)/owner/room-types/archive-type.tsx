"use client";

import { Archive } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useActionState, useId, useState } from "react";
import { Button } from "@/components/button";
import { Card } from "@/components/card";
import { ListRow } from "@/components/list-row";
import { Sheet } from "@/components/sheet";
import { parseLocale } from "@/i18n/config";
import { refusalMessage } from "@/i18n/refusal";
import { archiveRoomTypeAction, type RoomTypeFormState } from "./actions";

/**
 * Archive type at the foot of the Room type page, as on kos detail: disabled
 * with the reason while a room uses the type, else confirmed in a sheet.
 * There's no restore for types, which the sheet says.
 */
export function ArchiveType({ typeId, name, rooms }: { typeId: string; name: string; rooms: number }) {
  const t = useTranslations("owner.roomTypes");
  const tRefusal = useTranslations("refusal");
  const locale = parseLocale(useLocale());
  const [state, action, pending] = useActionState<RoomTypeFormState>(archiveRoomTypeAction.bind(null, typeId), {});
  const [openedAt, setOpenedAt] = useState<RoomTypeFormState | null>(null);
  const heading = useId();
  const blocked = refusalMessage(tRefusal, { code: "type-in-use", params: { rooms } }, locale);
  const refused = state.refusal && !pending ? refusalMessage(tRefusal, state.refusal, locale) : undefined;

  return (
    <>
      <Card>
        {rooms > 0 ? (
          <ListRow icon={Archive} title={t("archive")} secondary={blocked} button={{ "aria-disabled": true }} />
        ) : (
          <ListRow
            icon={Archive}
            title={t("archive")}
            secondary={refused}
            error={refused !== undefined}
            button={{ onClick: () => setOpenedAt(state), "aria-haspopup": "dialog" }}
          />
        )}
      </Card>
      <Sheet open={openedAt === state} onClose={() => setOpenedAt(null)} labelledBy={heading}>
        <div className="flex flex-col gap-2 px-1">
          <h2 id={heading} className="font-display text-sheet break-words">
            {t("archiveTitle", { name })}
          </h2>
          <p className="text-body text-ink-2">{t("archiveText")}</p>
        </div>
        <form action={action} className="flex flex-col gap-2">
          <Button type="submit" block pending={pending}>
            {t("archiveYes")}
          </Button>
          <Button variant="white" edge block autoFocus onClick={() => setOpenedAt(null)}>
            {t("archiveNo")}
          </Button>
        </form>
      </Sheet>
    </>
  );
}
