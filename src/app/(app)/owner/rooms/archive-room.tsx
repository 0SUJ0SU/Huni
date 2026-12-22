"use client";

import { Archive, ArchiveRestore } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useActionState, useId, useState } from "react";
import { Button } from "@/components/button";
import { ListRow } from "@/components/list-row";
import { Sheet } from "@/components/sheet";
import { parseLocale } from "@/i18n/config";
import { refusalMessage } from "@/i18n/refusal";
import { archiveRoomAction, restoreRoomAction, type RoomFormState } from "./actions";

/**
 * Archive room, last under Manage (OwnerRoomDetail). While anyone lives there
 * or is moving in, the row is disabled and says why, as the writer would.
 * Otherwise a sheet confirms. A refusal (someone joined meanwhile) shows on the
 * row's second line.
 */
export function ArchiveRoom({ roomId, name, empty }: { roomId: string; name: string; empty: boolean }) {
  const t = useTranslations("owner.rooms");
  const tRefusal = useTranslations("refusal");
  const locale = parseLocale(useLocale());
  const [state, action, pending] = useActionState<RoomFormState>(archiveRoomAction.bind(null, roomId), {});
  // The sheet belongs to the state it was opened from, so a refusal closes it.
  const [openedAt, setOpenedAt] = useState<RoomFormState | null>(null);
  const heading = useId();
  const refused = state.refusal && !pending ? refusalMessage(tRefusal, state.refusal, locale) : undefined;

  if (!empty) return <ListRow icon={Archive} title={t("archive")} secondary={tRefusal("room-not-empty-archive")} button={{ "aria-disabled": true }} />;
  return (
    <>
      <ListRow
        icon={Archive}
        title={t("archive")}
        secondary={refused}
        error={refused !== undefined}
        button={{ onClick: () => setOpenedAt(state), "aria-haspopup": "dialog" }}
      />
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

/**
 * An archived room: Restore, with the day it was archived. With its type
 * archived too it can't come back, so the row is disabled and says so. A
 * refusal (another room took its name) shows in place of the date.
 */
export function RestoreRoom({ roomId, archivedOn, archivedType }: { roomId: string; archivedOn: string; archivedType: string | null }) {
  const t = useTranslations("owner.rooms");
  const tRefusal = useTranslations("refusal");
  const locale = parseLocale(useLocale());
  const [state, action, pending] = useActionState<RoomFormState>(restoreRoomAction.bind(null, roomId), {});
  const refused = state.refusal && !pending ? refusalMessage(tRefusal, state.refusal, locale) : undefined;
  if (archivedType !== null) {
    return <ListRow icon={ArchiveRestore} title={t("restore")} secondary={t("restoreTypeArchived", { type: archivedType })} button={{ "aria-disabled": true }} />;
  }
  return (
    <form action={action}>
      <ListRow
        icon={ArchiveRestore}
        title={t("restore")}
        secondary={refused ?? t("archivedOn", { date: archivedOn })}
        error={refused !== undefined}
        button={{ type: "submit", "aria-busy": pending || undefined }}
      />
    </form>
  );
}
