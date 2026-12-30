"use client";

import { ArrowRight, Banknote, CalendarCheck, CalendarX, DoorOpen, KeyRound, type LucideIcon, UserPlus } from "lucide-react";
import { useEffect, useState } from "react";
import { Card } from "@/components/card";
import { ListRow } from "@/components/list-row";
import { Section } from "@/components/section";
import type { NotificationKind } from "@/server/notifications/notify";
import { readUpdates } from "../shell-actions";

const ICONS: Record<NotificationKind, LucideIcon> = {
  "tenant.joined": UserPlus,
  "caretaker.joined": UserPlus,
  "moveRequest.decided": KeyRound,
  "room.freed": KeyRound,
  "moveOut.sent": DoorOpen,
  "moveOut.withdrawn": CalendarX,
  "moveOut.confirmed": CalendarCheck,
  "moveOut.cancelled": CalendarX,
  "stay.moved": ArrowRight,
  "stay.ended": DoorOpen,
  "price.changed": Banknote,
};

export type UpdateGroup = {
  key: string;
  title: string;
  rows: { id: string; kind: NotificationKind; title: string; line: string | null; when: string; href?: string; unread: boolean }[];
};

/**
 * The rows, and marking them read once they're on screen. Their dots stay
 * until the page is left, so what's new can still be told apart. When it can't
 * be saved, they stay unread for next time.
 */
export function UpdateRows({ groups }: { groups: UpdateGroup[] }) {
  const unread = groups.flatMap((g) => g.rows.filter((r) => r.unread).map((r) => r.id));
  const [fresh, setFresh] = useState<ReadonlySet<string>>(() => new Set(unread));
  if (unread.some((id) => !fresh.has(id))) setFresh(new Set([...fresh, ...unread]));

  const ids = unread.join(",");
  useEffect(() => {
    if (ids) readUpdates(ids.split(",")).catch(() => {});
  }, [ids]);

  return groups.map((group) => (
    <Section key={group.key} title={group.title}>
      <Card>
        {group.rows.map((row) => (
          <ListRow key={row.id} icon={ICONS[row.kind]} title={row.title} secondary={row.line ?? undefined} value={row.when} href={row.href} unread={fresh.has(row.id)} />
        ))}
      </Card>
    </Section>
  ));
}
