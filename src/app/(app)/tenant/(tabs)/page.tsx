import { DoorClosed } from "lucide-react";
import { getLocale, getTranslations } from "next-intl/server";
import { Card } from "@/components/card";
import { ListRow } from "@/components/list-row";
import { Section } from "@/components/section";
import { parseLocale } from "@/i18n/config";
import { formatList } from "@/i18n/format";
import { tenantHomeShows } from "@/lib/tenant-home";
import { requireRole } from "@/server/auth/require-role";
import { tenantStay } from "@/server/tenants/stay";
import { HomeHeader } from "../../_shell/home-header";
import { MovedOut } from "../_home/moved-out";
import { MovingInCard, MovingOut } from "../_home/moving";
import { SetUpList } from "../_home/set-up";

/**
 * Tenant Home: before move-in, living there, moving out, or moved out
 * (`tenantHomeShows()`). Bills, electricity and the board's posts join it in
 * later phases.
 */
export default async function TenantHome() {
  const actor = await requireRole("tenant");
  const [t, stay, locale] = await Promise.all([getTranslations("tenant.home"), tenantStay(actor), getLocale().then(parseLocale)]);
  const shows = tenantHomeShows(stay);
  if (shows.kind === "movedOut") return <MovedOut actor={actor} stay={stay} locale={locale} />;

  const owner = actor.ownerName ?? "unknown";
  // The owner does the checks in a kos without a caretaker.
  const checker = stay.caretakers.length > 0 ? formatList(stay.caretakers, locale, "disjunction") : owner;
  return (
    <>
      <HomeHeader role="tenant" timeZone={stay.timeZone} />
      {shows.kind === "beforeMoveIn" && <MovingInCard stay={stay} checker={checker} locale={locale} />}
      {shows.kind === "movingOut" && <MovingOut stay={stay} lastDay={shows.lastDay} confirmed={shows.confirmed} owner={owner} checker={checker} locale={locale} />}
      {(shows.kind === "beforeMoveIn" || (shows.kind === "living" && shows.setUp)) && <SetUpList contact={stay.emergency} numbered={shows.kind === "beforeMoveIn"} />}
      {shows.kind !== "beforeMoveIn" && stay.room && (
        <Section title={t("room")}>
          <Card>
            <ListRow icon={DoorClosed} title={t("roomTitle", { room: stay.room.name })} secondary={stay.kosName} />
          </Card>
        </Section>
      )}
    </>
  );
}
