import { BedDouble, DoorClosed, Hourglass, Plus, Users } from "lucide-react";
import { getLocale, getTranslations } from "next-intl/server";
import { Button } from "@/components/button";
import { Card } from "@/components/card";
import { EmptyState } from "@/components/empty-state";
import { Icon } from "@/components/icon";
import { ListRow } from "@/components/list-row";
import { ScreenHeader } from "@/components/screen-header";
import { Section } from "@/components/section";
import { SegmentedNav } from "@/components/segmented-control";
import { StickyActions } from "@/components/sticky-actions";
import { INTL_LOCALE, parseLocale } from "@/i18n/config";
import { formatDayMonth, formatDayWithYear } from "@/i18n/format";
import { filterRoomGroups, parseRoomFilter, ROOM_FILTERS, roomFilterCounts, roomRowLines } from "@/lib/room-row";
import { requireRole } from "@/server/auth/require-role";
import { currentKosChoice, singleKos } from "@/server/kos/selection";
import { type RoomRow, roomsTab } from "@/server/shell/rooms";
import { KosSwitcher } from "../../../_shell/kos-switcher";
import { ROOM_TYPES_PATH } from "../../room-types/paths";
import { addRoomsPath, ROOMS_PATH, roomPath } from "../../rooms/paths";
import { WAITING_PATH } from "../../stays/paths";
import { TENANTS_PATH } from "../../tenants/paths";
import { Floor } from "./floor";

/** Floors after these open from a "See floor 3" row, as OwnerRooms draws them. */
const OPEN_FLOORS = 2;

/**
 * Rooms (OwnerRooms), one kos at a time: Room types, Tenants and anyone
 * waiting, the All, Vacant and Repair filter, the rooms by floor (the first
 * two open, the rest behind "See floor 3" under All), then the archived rooms. "Add rooms" floats over the tab bar.
 */
export default async function OwnerRooms({ searchParams }: { searchParams: Promise<{ show?: string }> }) {
  const actor = await requireRole("owner");
  const [{ show }, t, tShell, locale, choice] = await Promise.all([
    searchParams,
    getTranslations("owner.rooms"),
    getTranslations("shell"),
    getLocale().then(parseLocale),
    currentKosChoice(actor),
  ]);
  const kos = singleKos(choice);
  const header = <ScreenHeader variant="tab" title={tShell("tabs.rooms")} below={<KosSwitcher choice={choice} withAll={false} selected={kos?.id ?? null} />} />;
  if (!kos) return header;

  const tab = await roomsTab(actor, kos.id);
  const list = (names: readonly string[]) => new Intl.ListFormat(INTL_LOCALE[locale], { type: "conjunction" }).format(names);
  const filter = parseRoomFilter(show);
  const counts = roomFilterCounts(tab.groups);
  const groups = filterRoomGroups(tab.groups, filter);

  const row = (room: RoomRow) => {
    const { line, value } = roomRowLines(room, tab.today);
    const secondary =
      line.kind === "living"
        ? line.leavingOn
          ? t("leaving", { names: list(line.names), date: formatDayMonth(line.leavingOn, locale) })
          : t("living", { names: list(line.names) })
        : line.kind === "movingIn"
          ? t("movingIn", { names: list(line.names), date: formatDayMonth(line.on, locale) })
          : line.kind === "freeNow"
            ? t("freeNow", { type: room.typeName })
            : room.typeName;
    const shown =
      value.kind === "waiting" ? (
        t("waitingValue", { count: value.count })
      ) : value.kind === "type" ? (
        room.typeName
      ) : (
        <span className={value.status === "maintenance" ? "font-medium text-warn-text" : undefined}>{tShell(`rooms.status.${value.status}`)}</span>
      );
    return <ListRow key={room.id} title={room.name} secondary={secondary} value={shown} href={roomPath(room.id)} />;
  };

  return (
    <>
      {header}
      <Card>
        <ListRow icon={BedDouble} title={t("types")} secondary={tab.typeNames.length ? list(tab.typeNames) : t("typesNone")} href={ROOM_TYPES_PATH} />
        <ListRow
          icon={Users}
          title={t("tenants")}
          secondary={tab.living.people ? t("tenantsCount", { people: tab.living.people, rooms: tab.living.rooms }) : t("tenantsNone")}
          href={TENANTS_PATH}
        />
        {tab.waitingPeople > 0 && <ListRow icon={Hourglass} title={t("waiting")} secondary={t("waitingPeople", { count: tab.waitingPeople })} href={WAITING_PATH} />}
      </Card>
      {counts.all > 0 ? (
        <>
          <SegmentedNav
            label={t("filter")}
            items={ROOM_FILTERS.map((f) => ({
              href: f === "all" ? ROOMS_PATH : `${ROOMS_PATH}?show=${f}`,
              label: t(f),
              current: f === filter,
              count: counts[f],
              ariaLabel: t("filterCount", { label: t(f), count: counts[f] }),
            }))}
          />
          {groups.length === 0 ? (
            <p className="px-1 text-body text-ink-muted">{filter === "vacant" ? t("noneVacant") : t("noneRepair")}</p>
          ) : (
            groups.map((group, i) => (
              <Floor
                key={group.label ?? "ungrouped"}
                label={group.label}
                heading={group.label ?? tShell("rooms.ungrouped")}
                count={group.rooms.length}
                open={filter !== "all" || i < OPEN_FLOORS}
              >
                {group.rooms.map(row)}
              </Floor>
            ))
          )}
        </>
      ) : (
        <EmptyState icon={DoorClosed} title={tShell("empty.ownerRooms.title", { kos: kos.name })} text={tShell("empty.ownerRooms.text")} />
      )}
      {tab.archived.length > 0 && (
        <Section title={t("archived")}>
          <Card>
            {tab.archived.map((room) => (
              <ListRow key={room.id} title={room.name} secondary={t("archivedOn", { date: formatDayWithYear(room.archivedOn, locale) })} href={roomPath(room.id)} />
            ))}
          </Card>
        </Section>
      )}
      <StickyActions overTabBar>
        <Button href={addRoomsPath(kos.id)} className="flex-1 shadow-float">
          <Icon icon={Plus} />
          {t("add")}
        </Button>
      </StickyActions>
    </>
  );
}
