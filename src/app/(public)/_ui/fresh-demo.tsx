"use client";

import { RotateCcw } from "lucide-react";
import { useTranslations } from "next-intl";
import { useId, useState } from "react";
import { Button } from "@/components/button";
import { Card } from "@/components/card";
import { ListRow } from "@/components/list-row";
import { Sheet } from "@/components/sheet";

/**
 * "Start a fresh demo" in its own card, and the sheet that confirms it
 * (AuthFreshConfirm board): Start fresh, or Keep my demo. Start fresh submits
 * `action` (wired to the demo in checkpoint 9).
 */
export function FreshDemo({ action, riseStep }: { action?: (form: FormData) => void | Promise<void>; riseStep?: number }) {
  const t = useTranslations("auth.demo");
  const [open, setOpen] = useState(false);
  const heading = useId();
  return (
    <div data-intro-rise={riseStep}>
      <Card>
        <ListRow icon={RotateCcw} title={t("fresh")} secondary={t("freshDetail")} chevron button={{ onClick: () => setOpen(true), "aria-haspopup": "dialog" }} />
      </Card>
      <Sheet open={open} onClose={() => setOpen(false)} labelledBy={heading}>
        <div className="flex flex-col gap-2 px-1">
          <h2 id={heading} className="font-display text-sheet">
            {t("confirmTitle")}
          </h2>
          <p className="text-body text-ink-2">{t("confirmText")}</p>
        </div>
        <form action={action} className="flex flex-col gap-2">
          <Button type={action ? "submit" : "button"} block>
            {t("confirmYes")}
          </Button>
          <Button variant="white" edge block autoFocus onClick={() => setOpen(false)}>
            {t("confirmNo")}
          </Button>
        </form>
      </Sheet>
    </div>
  );
}
