import { Hourglass } from "lucide-react";
import { redirect } from "next/navigation";
import { getLocale, getTranslations } from "next-intl/server";
import { Card } from "@/components/card";
import { EmptyState } from "@/components/empty-state";
import { ListRow } from "@/components/list-row";
import { PlaceNumber } from "@/components/place-number";
import { ScreenHeader } from "@/components/screen-header";
import { Section } from "@/components/section";
import { parseLocale } from "@/i18n/config";
import { formatDayMonth } from "@/i18n/format";
import { todayIn } from "@/lib/dates";
import { requireRole } from "@/server/auth/require-role";
import { currentKosChoice, singleKos } from "@/server/kos/selection";
import { waitingIn } from "@/server/stays/read";
import { KOS_LIST_PATH } from "../../kos/paths";
import { moveRequestPath } from "../../stays/paths";
import { ROOMS_PATH } from "../paths";

/**
 * Waiting for a room, from the Rooms tab: everyone waiting in the selected
 * kos, one section per room in waitlist order. Each row opens the request.
 * A request the owner can decide straight away says "To decide".
 */
export default async function WaitingPage() {
  const actor = await requireRole("owner");
  const [t, tRooms, tCommon, locale, choice] = await Promise.all([
    getTranslations("owner.waiting"),
    getTranslations("owner.rooms"),
    getTranslations("common.button"),
    getLocale().then(parseLocale),
    currentKosChoice(actor),
  ]);
  const kos = singleKos(choice);
  if (!kos) redirect(KOS_LIST_PATH);
  const { timeZone, rooms } = await waitingIn(actor, kos.id);
  const asked = (at: string) => formatDayMonth(todayIn(timeZone, new Date(at)), locale);

  return (
    <>
      <ScreenHeader variant="sub" title={t("title")} backHref={ROOMS_PATH} backLabel={tCommon("back")} />
      {rooms.length === 0 ? (
        <EmptyState icon={Hourglass} title={t("emptyTitle")} text={t("emptyText")} />
      ) : (
        rooms.map((room) => (
          <Section key={room.roomId} title={t("room", { room: room.roomName })}>
            <Card>
              {room.entries.map((entry, i) => (
                <ListRow
                  key={entry.requestId}
                  leading={<PlaceNumber n={i + 1} />}
                  title={entry.withName ? tRooms("waitlistWith", { name: entry.name, with: entry.withName }) : entry.name}
                  secondary={t("entry", { room: entry.fromRoomName, date: asked(entry.askedAt) })}
                  value={entry.status === "pending" ? t("toDecide") : undefined}
                  href={moveRequestPath(entry.requestId)}
                />
              ))}
            </Card>
          </Section>
        ))
      )}
    </>
  );
}
