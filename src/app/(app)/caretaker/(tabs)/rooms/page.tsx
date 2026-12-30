import { DoorClosed } from "lucide-react";
import { getLocale, getTranslations } from "next-intl/server";
import { Card } from "@/components/card";
import { EmptyState } from "@/components/empty-state";
import { ListRow } from "@/components/list-row";
import { ScreenHeader } from "@/components/screen-header";
import { Section } from "@/components/section";
import { INTL_LOCALE, parseLocale } from "@/i18n/config";
import { formatDay, formatDayMonth } from "@/i18n/format";
import { firstName } from "@/lib/first-name";
import { roomRowLines } from "@/lib/room-row";
import { requireRole } from "@/server/auth/require-role";
import { checksAhead } from "@/server/checks/due";
import { currentKosChoice, singleKos } from "@/server/kos/selection";
import { type RoomRow, roomsTab } from "@/server/shell/rooms";
import { CareNoKos } from "../../../_shell/care-no-kos";
import { KosSwitcher } from "../../../_shell/kos-switcher";
import { CHECK_ICON } from "../../_todo/todo-list";
import { careRoomPath } from "../../paths";

/**
 * Rooms for caretakers (CareRooms), one kos at a time: the check-ins and
 * check-outs coming up after today, then every room by floor with who lives
 * there and its status. No prices, and nothing about who's waiting for a room.
 */
export default async function CaretakerRooms() {
  const actor = await requireRole("caretaker");
  const [t, tShell, locale, choice] = await Promise.all([
    getTranslations("caretaker.rooms"),
    getTranslations("shell"),
    getLocale().then(parseLocale),
    currentKosChoice(actor),
  ]);
  const kos = singleKos(choice);
  const header = <ScreenHeader variant="tab" title={tShell("tabs.rooms")} below={<KosSwitcher choice={choice} selected={kos?.id ?? null} />} />;
  if (!kos) {
    return (
      <>
        {header}
        <CareNoKos ownerName={actor.ownerName} />
      </>
    );
  }
  const [tab, ahead] = await Promise.all([roomsTab(actor, kos.id), checksAhead(actor, kos.id)]);
  const list = (names: readonly string[]) => new Intl.ListFormat(INTL_LOCALE[locale], { type: "conjunction" }).format(names);

  const row = (room: RoomRow) => {
    const { line } = roomRowLines(room, tab.today);
    const secondary =
      line.kind === "living"
        ? line.leavingOn
          ? t("leaving", { names: list(line.names), date: formatDayMonth(line.leavingOn, locale) })
          : list(line.names)
        : line.kind === "movingIn"
          ? t("movingIn", { names: list(line.names), date: formatDayMonth(line.on, locale) })
          : line.kind === "freeNow"
            ? t("freeNow")
            : room.typeName;
    return (
      <ListRow
        key={room.id}
        title={room.name}
        secondary={secondary}
        value={<span className={room.status === "maintenance" ? "font-medium text-warn-text" : undefined}>{tShell(`rooms.status.${room.status}`)}</span>}
        href={careRoomPath(room.id)}
      />
    );
  };

  return (
    <>
      {header}
      {ahead.length > 0 && (
        <Section title={t("comingUp")}>
          <Card>
            {ahead.map((c) => (
              <ListRow
                key={`${c.kind}-${c.occupancyId}`}
                icon={CHECK_ICON[c.kind]}
                title={t(c.kind === "move_in" ? "checkIn" : "checkOut", { room: c.roomName })}
                secondary={c.fromRoomName ? t("movingFrom", { name: firstName(c.name), room: c.fromRoomName }) : firstName(c.name)}
                value={formatDay(c.date, locale)}
                href={careRoomPath(c.roomId)}
              />
            ))}
          </Card>
        </Section>
      )}
      {tab.groups.length > 0 ? (
        tab.groups.map((group) =>
          group.label ? (
            <Section key={group.label} title={group.label}>
              <Card>{group.rooms.map(row)}</Card>
            </Section>
          ) : (
            <Card key="ungrouped">{group.rooms.map(row)}</Card>
          ),
        )
      ) : (
        <EmptyState icon={DoorClosed} title={tShell("empty.careRooms.title", { kos: kos.name })} text={tShell("empty.careRooms.text")} />
      )}
    </>
  );
}
