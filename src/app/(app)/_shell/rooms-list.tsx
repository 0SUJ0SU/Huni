import { Card } from "@/components/card";
import { ListRow } from "@/components/list-row";
import { Section } from "@/components/section";
import type { RoomGroup } from "@/server/shell/rooms";

/**
 * Rooms, read-only (CareRooms board): one card per floor, each room's name.
 * Rooms without a floor come last, in a card of their own.
 */
export function RoomsList({ groups }: { groups: RoomGroup[] }) {
  return groups.map((group) => {
    const card = (
      <Card>
        {group.rooms.map((room) => (
          <ListRow key={room.id} title={room.name} />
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
