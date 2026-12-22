"use client";

import { Archive, ArchiveRestore } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useActionState, useId, useState } from "react";
import { Button } from "@/components/button";
import { Card } from "@/components/card";
import { ListRow } from "@/components/list-row";
import { Sheet } from "@/components/sheet";
import { parseLocale } from "@/i18n/config";
import { refusalMessage } from "@/i18n/refusal";
import { archiveKosAction, type KosFormState, restoreKosAction } from "./actions";

/**
 * Archive kos at the foot of kos detail (OwnerKosDetail). While anyone lives
 * there or is moving in, the row is disabled and says why, in the words the
 * writer would refuse with. Otherwise it opens a sheet to confirm. A refusal
 * (someone joined meanwhile) shows on the row's second line.
 */
export function ArchiveKos({ kosId, name, people }: { kosId: string; name: string; people: number }) {
  const t = useTranslations("owner.kos");
  const tRefusal = useTranslations("refusal");
  const locale = parseLocale(useLocale());
  const [state, action, pending] = useActionState<KosFormState>(archiveKosAction.bind(null, kosId), {});
  // The sheet belongs to the state it was opened from, so a refusal closes it.
  const [openedAt, setOpenedAt] = useState<KosFormState | null>(null);
  const heading = useId();
  const blocked = refusalMessage(tRefusal, { code: "kos-has-tenants", params: { count: people } }, locale);
  const refused = state.refusal && !pending ? refusalMessage(tRefusal, state.refusal, locale) : undefined;

  return (
    <>
      <Card>
        {people > 0 ? (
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

/** An archived kos: Restore, with the day it was archived. A refusal shows in place of the date. */
export function RestoreKos({ kosId, archivedOn }: { kosId: string; archivedOn: string }) {
  const t = useTranslations("owner.kos");
  const tRefusal = useTranslations("refusal");
  const locale = parseLocale(useLocale());
  const [state, action, pending] = useActionState<KosFormState>(restoreKosAction.bind(null, kosId), {});
  const refused = state.refusal && !pending ? refusalMessage(tRefusal, state.refusal, locale) : undefined;
  return (
    <form action={action}>
      <Card>
        <ListRow
          icon={ArchiveRestore}
          title={t("restore")}
          secondary={refused ?? t("archivedOn", { date: archivedOn })}
          error={refused !== undefined}
          button={{ type: "submit", "aria-busy": pending || undefined }}
        />
      </Card>
    </form>
  );
}
