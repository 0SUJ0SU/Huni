import { buttonClass } from "./button-class";

/** "Call" at the end of a row with a phone number. `label` names who it rings, for screen readers. */
export function CallLink({ phone, label, text }: { phone: string; label: string; text: string }) {
  return (
    <a href={`tel:${phone}`} aria-label={label} className={buttonClass({ variant: "white", edge: true, className: "h-9 min-w-0 flex-none px-4" })}>
      {text}
    </a>
  );
}
