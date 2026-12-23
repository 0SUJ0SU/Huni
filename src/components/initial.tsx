import { firstName } from "@/lib/first-name";

/** The first letter of a name on a grey disc, 36px (OwnerRoomDetail's Living here, OwnerMoveRequest). */
export function Initial({ name }: { name: string }) {
  return (
    <span aria-hidden="true" className="flex size-9 flex-none items-center justify-center rounded-full bg-surface-sunken font-display text-body font-bold text-ink">
      {firstName(name).charAt(0).toLocaleUpperCase() || "?"}
    </span>
  );
}
