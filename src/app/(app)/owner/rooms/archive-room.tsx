"use client";

import { Archive, ArchiveRestore } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useActionState, useId, useState } from "react";
import { Button } from "@/components/button";
import { ChipChoices } from "@/components/chip-choices";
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
 * An archived room: Restore, with the day it was archived. A room whose type
 * was archived too comes back as another type, picked from the kos's active
 * types in a sheet. With none, the row is disabled and says so. A refusal
 * (another room took its name) shows in place of the date.
 */
export function RestoreRoom({
  roomId,
  name,
  archivedOn,
  archivedType,
  types,
}: {
  roomId: string;
  name: string;
  archivedOn: string;
  /** The room's own type's name, when that type is archived. */
  archivedType: string | null;
  /** The kos's active types, to pick from when `archivedType` is set. */
  types: { id: string; name: string }[];
}) {
  const t = useTranslations("owner.rooms");
  const tRefusal = useTranslations("refusal");
  const locale = parseLocale(useLocale());
  const [state, action, pending] = useActionState<RoomFormState, FormData>(restoreRoomAction.bind(null, roomId), {});
  const [openedAt, setOpenedAt] = useState<RoomFormState | null>(null);
  const [typeId, setTypeId] = useState(types[0]?.id ?? "");
  const heading = useId();
  const refused = state.refusal && !pending ? refusalMessage(tRefusal, state.refusal, locale) : undefined;
  const secondary = refused ?? t("archivedOn", { date: archivedOn });

  if (archivedType === null) {
    return (
      <form action={action}>
        <ListRow icon={ArchiveRestore} title={t("restore")} secondary={secondary} error={refused !== undefined} button={{ type: "submit", "aria-busy": pending || undefined }} />
      </form>
    );
  }
  if (types.length === 0) {
    return <ListRow icon={ArchiveRestore} title={t("restore")} secondary={t("restoreNoTypes", { type: archivedType })} button={{ "aria-disabled": true }} />;
  }
  return (
    <>
      <ListRow
        icon={ArchiveRestore}
        title={t("restore")}
        secondary={secondary}
        error={refused !== undefined}
        button={{ onClick: () => setOpenedAt(state), "aria-haspopup": "dialog" }}
      />
      <Sheet open={openedAt === state} onClose={() => setOpenedAt(null)} labelledBy={heading}>
        <div className="flex flex-col gap-2 px-1">
          <h2 id={heading} className="font-display text-sheet break-words">
            {t("restoreTitle", { name })}
          </h2>
          <p className="text-body text-ink-2">{t("restoreTypeText", { type: archivedType })}</p>
        </div>
        <form action={action} className="flex flex-col gap-6">
          <ChipChoices
            legend={t("type")}
            name="roomTypeId"
            type="radio"
            options={types.map((x) => ({ value: x.id, label: x.name }))}
            selected={[typeId]}
            onChange={(value) => setTypeId(value)}
          />
          <div className="flex flex-col gap-2">
            <Button type="submit" block pending={pending}>
              {t("restoreYes")}
            </Button>
            <Button variant="white" edge block onClick={() => setOpenedAt(null)}>
              {t("restoreNo")}
            </Button>
          </div>
        </form>
      </Sheet>
    </>
  );
}
