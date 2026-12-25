"use client";

import { Users } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useActionState, useState } from "react";
import { Button } from "@/components/button";
import { Card } from "@/components/card";
import { ListRow } from "@/components/list-row";
import { StickyActions } from "@/components/sticky-actions";
import { Switch } from "@/components/switch";
import { parseLocale } from "@/i18n/config";
import { refusalMessage } from "@/i18n/refusal";
import { askToMove, type RequestState } from "./actions";

/** "Ask to move to 2C" or "Join the waitlist" (RoomDetail), with a switch for the person they share with. */
export function AskToMove({ roomId, roomName, waitlist, roommate }: { roomId: string; roomName: string; waitlist: boolean; roommate: { memberId: string; name: string } | null }) {
  const t = useTranslations("tenant.rooms");
  const tRefusal = useTranslations("refusal");
  const locale = parseLocale(useLocale());
  const [state, action, pending] = useActionState<RequestState, FormData>(askToMove.bind(null, roomId, roommate?.memberId ?? null), {});
  const [withOther, setWithOther] = useState(false);
  const label = roommate ? t("movesToo", { name: roommate.name }) : "";
  return (
    <form action={action} className="flex flex-col gap-7">
      {roommate && (
        <Card>
          <ListRow icon={Users} title={label} action={<Switch checked={withOther} onChange={setWithOther} label={label} name="withOther" />} />
        </Card>
      )}
      {state.refusal && !pending && (
        <p role="alert" className="px-1 text-secondary font-medium text-danger-text">
          {refusalMessage(tRefusal, state.refusal, locale)}
        </p>
      )}
      <StickyActions>
        <Button type="submit" pending={pending} className="flex-1 shadow-float">
          {waitlist ? t("joinWaitlist") : t("ask", { room: roomName })}
        </Button>
      </StickyActions>
    </form>
  );
}
