import { useTranslations } from "next-intl";
import { Card } from "@/components/card";
import { ListRow } from "@/components/list-row";
import { Section } from "@/components/section";
import type { RoomGroup } from "@/server/shell/rooms";

/**
 * Rooms, read-only (OwnerRooms and CareRooms boards): one card per floor, each
 * room's name, and for the owner its status as text. Rooms without a floor
 * come last, in a card of their own.
 */
export function RoomsList({ groups, showStatus }: { groups: RoomGroup[]; showStatus: boolean }) {
  const t = useTranslations("shell.rooms");
  return groups.map((group) => {
    const card = (
      <Card>
        {group.rooms.map((room) => (
          <ListRow
            key={room.id}
            title={room.name}
            value={
              showStatus ? (
                <span className={room.status === "maintenance" ? "text-warn-text" : undefined}>{t(`status.${room.status}`)}</span>
              ) : undefined
            }
          />
        ))}
      </Card>
    );
    return group.label ? (
      <Section key={group.label} title={group.label}>
        {card}
      </Section>
    ) : (
      <div key="ungrouped">{card}</div>
    );
  });
}
