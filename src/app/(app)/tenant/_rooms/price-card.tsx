import { Card } from "@/components/card";
import { formatRupiah } from "@/i18n/format";

/** The big monthly price at the top of a room and a room type (RoomDetail). */
export function PriceCard({ label, price, detail }: { label?: string; price: number; detail: string }) {
  return (
    <Card className="flex flex-col gap-1 p-5">
      {label !== undefined && <span className="text-secondary break-words text-ink-muted">{label}</span>}
      <span className="font-display text-title text-ink tabular-nums">{formatRupiah(price)}</span>
      <span className="text-secondary text-ink-muted">{detail}</span>
    </Card>
  );
}
