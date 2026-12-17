"use client";

import { RotateCcw } from "lucide-react";
import { useTranslations } from "next-intl";
import { useActionState, useId, useState } from "react";
import { Button } from "@/components/button";
import { Card } from "@/components/card";
import { InlineErrorRow } from "@/components/inline-error-row";
import { ListRow } from "@/components/list-row";
import { Sheet } from "@/components/sheet";
import { type DemoState, startFreshDemo } from "../../demo-actions";

/**
 * "Start a fresh demo" in its own card, and the sheet that confirms it
 * (AuthFreshConfirm board): Start fresh, or Keep my demo. Start fresh makes a
 * new copy and opens it. If that's refused, the sheet closes and the card says
 * why, with Try again. Shown on sign-in and in a demo user's Account.
 */
export function FreshDemo({ riseStep, title, detail }: { riseStep?: number; title?: string; detail?: string }) {
  const t = useTranslations("auth.demo");
  const tButton = useTranslations("common.button");
  const [state, action, pending] = useActionState<DemoState>(startFreshDemo, {});
  // The sheet belongs to the state it was opened from: a new result (an error) closes it, and it opens again on the next tap.
  const [openedAt, setOpenedAt] = useState<DemoState | null>(null);
  const open = openedAt === state;
  const heading = useId();
  const failed = state.error !== undefined && !pending;
  return (
    <div data-intro-rise={riseStep}>
      <Card>
        <ListRow icon={RotateCcw} title={title ?? t("fresh")} secondary={detail ?? t("freshDetail")} chevron button={{ onClick: () => setOpenedAt(state), "aria-haspopup": "dialog" }} />
        {failed && (
          <form action={action} className="border-t border-hairline">
            <InlineErrorRow
              title={t("errors.title")}
              message={t(`errors.${state.error!}`)}
              retry={
                <Button type="submit" variant="row" pending={pending}>
                  {tButton("tryAgain")}
                </Button>
              }
            />
          </form>
        )}
      </Card>
      <Sheet open={open} onClose={() => setOpenedAt(null)} labelledBy={heading}>
        <div className="flex flex-col gap-2 px-1">
          <h2 id={heading} className="font-display text-sheet">
            {t("confirmTitle")}
          </h2>
          <p className="text-body text-ink-2">{t("confirmText")}</p>
        </div>
        <form action={action} className="flex flex-col gap-2">
          <Button type="submit" block pending={pending}>
            {t("confirmYes")}
          </Button>
          <Button variant="white" edge block autoFocus onClick={() => setOpenedAt(null)}>
            {t("confirmNo")}
          </Button>
        </form>
      </Sheet>
    </div>
  );
}
