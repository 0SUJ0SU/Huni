/** A place in a queue, 1, 2, … on a 28px grey disc (OwnerRoomWaitlist). */
export function PlaceNumber({ n }: { n: number }) {
  return (
    <span aria-hidden="true" className="flex size-7 flex-none items-center justify-center rounded-full bg-surface-sunken text-secondary font-semibold text-ink tabular-nums">
      {n}
    </span>
  );
}
