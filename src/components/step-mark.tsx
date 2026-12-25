import { Check } from "lucide-react";
import { Icon } from "./icon";

const circle = "flex size-7 flex-none items-center justify-center rounded-full text-secondary font-semibold";

/** A done step in a numbered list: a filled tick, read out as `label`. */
export function StepDone({ label }: { label: string }) {
  return (
    <span className={`${circle} bg-action text-on-action`}>
      <Icon icon={Check} size={16} />
      <span className="sr-only">{label}</span>
    </span>
  );
}

/** An open step's number, read out as `label` ("Step 2"). */
export function StepNumber({ n, label }: { n: number; label: string }) {
  return (
    <span className={`${circle} bg-surface-sunken text-ink`}>
      <span aria-hidden="true">{n}</span>
      <span className="sr-only">{label}</span>
    </span>
  );
}
