"use client";

import { House } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useState, useTransition } from "react";
import { ListRow } from "@/components/list-row";
import { Switch } from "@/components/switch";
import { parseLocale } from "@/i18n/config";
import { type RefusalData, refusalMessage } from "@/i18n/refusal";
import { setAssignedAction, setToggleAction, type SwitchResult, type ToggleKey } from "./actions";

/**
 * A row whose switch saves as it's flipped. It moves at once, then goes back
 * with the refusal under the title if the save fails.
 */
function SavingSwitchRow({ title, initial, house, save }: { title: string; initial: boolean; house?: boolean; save: (on: boolean) => Promise<SwitchResult> }) {
  const tRefusal = useTranslations("refusal");
  const locale = parseLocale(useLocale());
  const [on, setOn] = useState(initial);
  const [refusal, setRefusal] = useState<RefusalData | undefined>();
  const [, startTransition] = useTransition();
  const flip = (next: boolean) => {
    setOn(next);
    setRefusal(undefined);
    startTransition(async () => {
      const result = await save(next);
      if (result.refusal) {
        setOn(!next);
        setRefusal(result.refusal);
      }
    });
  };
  return (
    <ListRow
      icon={house ? House : undefined}
      title={title}
      secondary={refusal ? refusalMessage(tRefusal, refusal, locale) : undefined}
      error={refusal !== undefined}
      action={<Switch checked={on} onChange={flip} label={title} />}
    />
  );
}

const TOGGLES: readonly ToggleKey[] = ["canPost", "canBroadcast", "canRecordCash"];

/** "At Kos Melati 12, caretakers can" (OwnerCaretakers): the three toggles for one kos. */
export function KosToggles({ kosId, values }: { kosId: string; values: Record<ToggleKey, boolean> }) {
  const t = useTranslations("owner.caretakers");
  return TOGGLES.map((key) => <SavingSwitchRow key={key} title={t(key)} initial={values[key]} save={(on) => setToggleAction(kosId, key, on)} />);
}

/** Caretaker detail's "Looks after": every active kos, switched on where they're assigned. */
export function KosAssignments({ memberId, kos }: { memberId: string; kos: { id: string; name: string; on: boolean }[] }) {
  return kos.map((k) => <SavingSwitchRow key={k.id} house title={k.name} initial={k.on} save={(on) => setAssignedAction(memberId, k.id, on)} />);
}
