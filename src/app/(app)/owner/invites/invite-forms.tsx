"use client";

import { RefreshCw, X } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { type ReactNode, useActionState, useId, useState } from "react";
import { Button } from "@/components/button";
import { Card } from "@/components/card";
import { ListRow } from "@/components/list-row";
import { Sheet } from "@/components/sheet";
import { TextField } from "@/components/text-field";
import { parseLocale } from "@/i18n/config";
import { type RefusalData, refusalMessage } from "@/i18n/refusal";
import type { IsoDate } from "@/lib/dates";
import { createTenantInviteAction, type InviteFormState, regenerateInviteAction, revokeInviteAction } from "./actions";

/** A refusal about the date goes under it. Anything else goes under the actions. */
function useInviteRefusal(refusal: RefusalData | undefined): { date?: string; other?: string } {
  const t = useTranslations("refusal");
  const locale = parseLocale(useLocale());
  if (!refusal) return {};
  const message = refusalMessage(t, refusal, locale);
  return refusal.code === "invalid" && refusal.params.field === "moveInOn" ? { date: message } : { other: message };
}

function MoveInField({ value, onChange, hint, error, form }: { value: IsoDate; onChange: (v: IsoDate) => void; hint: string; error?: string; form?: string }) {
  const t = useTranslations("owner.invites");
  return <TextField type="date" name="moveInOn" form={form} label={t("moveIn")} value={value} onChange={(event) => onChange(event.target.value)} hint={hint} error={error} />;
}

function Refused({ children }: { children: ReactNode }) {
  return (
    <p role="alert" className="-mt-3 px-1 text-secondary font-medium text-danger-text">
      {children}
    </p>
  );
}

/** Invite a tenant before there's a code: the move-in date (today by default), then "Make invite code". */
export function NewInviteForm({ roomId, today }: { roomId: string; today: IsoDate }) {
  const t = useTranslations("owner.invites");
  const [state, action, pending] = useActionState<InviteFormState, FormData>(createTenantInviteAction.bind(null, roomId), {});
  const [moveInOn, setMoveInOn] = useState(today);
  const refused = useInviteRefusal(pending ? undefined : state.refusal);
  return (
    <form noValidate action={action} className="flex flex-col gap-6">
      <MoveInField value={moveInOn} onChange={setMoveInOn} hint={t("moveInHint")} error={refused.date} />
      {refused.other !== undefined && <Refused>{refused.other}</Refused>}
      <Button type="submit" block pending={pending}>
        {t("make")}
      </Button>
    </form>
  );
}

/**
 * The open code's page around its card (OwnerInviteTenant): the move-in date,
 * which "Make a new code" uses, then the card, then Make a new code and
 * Cancel code, which a sheet confirms since a link already shared stops
 * working. The card sits between, so the date posts through `form`. A
 * caretaker code has no date.
 */
export function OpenInviteForm({ inviteId, moveInOn: saved, card }: { inviteId: string; moveInOn: IsoDate | null; card: ReactNode }) {
  const t = useTranslations("owner.invites");
  const formId = useId();
  const [regenState, regenerate, regenerating] = useActionState<InviteFormState, FormData>(regenerateInviteAction.bind(null, inviteId), {});
  const [revokeState, revoke, revoking] = useActionState<InviteFormState>(revokeInviteAction.bind(null, inviteId), {});
  const [moveInOn, setMoveInOn] = useState(saved);
  // The sheet belongs to the state it was opened from, so a refusal closes it.
  const [confirmAt, setConfirmAt] = useState<InviteFormState | null>(null);
  const heading = useId();
  const regenRefused = useInviteRefusal(regenerating ? undefined : regenState.refusal);
  const revokeRefused = useInviteRefusal(revoking ? undefined : revokeState.refusal);
  const other = regenRefused.other ?? revokeRefused.other;
  return (
    <>
      {moveInOn !== null && (
        <MoveInField form={formId} value={moveInOn} onChange={setMoveInOn} hint={moveInOn === saved ? t("moveInHint") : t("moveInChanged")} error={regenRefused.date} />
      )}
      {card}
      <form id={formId} noValidate action={regenerate} className="flex flex-col gap-3">
        <Card>
          <ListRow icon={RefreshCw} title={t("regenerate")} secondary={t("regenerateHint")} button={{ type: "submit", "aria-busy": regenerating || undefined }} />
          <ListRow danger icon={X} title={t("cancel")} button={{ onClick: () => setConfirmAt(revokeState), "aria-haspopup": "dialog" }} />
        </Card>
        {other !== undefined && <p role="alert" className="px-1 text-secondary font-medium text-danger-text">{other}</p>}
      </form>
      <Sheet open={confirmAt === revokeState} onClose={() => setConfirmAt(null)} labelledBy={heading}>
        <div className="flex flex-col gap-2 px-1">
          <h2 id={heading} className="font-display text-sheet break-words">
            {t("cancelTitle")}
          </h2>
          <p className="text-body text-ink-2">{t("cancelText")}</p>
        </div>
        <form action={revoke} className="flex flex-col gap-2">
          <Button type="submit" block pending={revoking}>
            {t("cancelYes")}
          </Button>
          <Button variant="white" edge block autoFocus onClick={() => setConfirmAt(null)}>
            {t("cancelNo")}
          </Button>
        </form>
      </Sheet>
    </>
  );
}
