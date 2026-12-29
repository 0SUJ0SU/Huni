import { getLocale, getTranslations } from "next-intl/server";
import { Card } from "@/components/card";
import { ListRow } from "@/components/list-row";
import { Section } from "@/components/section";
import { parseLocale } from "@/i18n/config";
import { formatDay, formatDayMonth, formatDayWithYear } from "@/i18n/format";
import { firstName } from "@/lib/first-name";
import { currentSession } from "@/server/auth/current-session";
import { requireRole } from "@/server/auth/require-role";
import { tenantStay } from "@/server/tenants/stay";
import { AccountView } from "../../_shell/account-view";
import { MovingOutSection } from "../_account/moving-out";
import { ProfileRow } from "../_account/profile-row";
import { EmergencyRow } from "../_home/emergency-row";
import { MOVE_OUT_PATH } from "../_move-out/paths";

/**
 * A tenant's Account (MeShared, MeNoticeConfirmed): name and phone, who they
 * share with, their last day once there is one, the emergency contact, and
 * Give move-out notice until then. A last day from a booked move isn't moving
 * out. The shared bill and the extra person join in Phase 2.
 */
export default async function TenantAccountPage() {
  const actor = await requireRole("tenant");
  const [t, stay, session, locale] = await Promise.all([getTranslations("tenant.account"), tenantStay(actor), currentSession(), getLocale().then(parseLocale)]);
  const { room, notice, move, today } = stay;
  const owner = actor.ownerName ?? "unknown";
  const lastDay = notice?.lastDay ?? (move ? null : stay.endsOn);
  const since = (day: string) => (day.slice(0, 4) === today.slice(0, 4) ? formatDayMonth(day, locale) : formatDayWithYear(day, locale));

  return (
    <AccountView
      actor={actor}
      identity={<ProfileRow name={session?.user.name ?? ""} phone={stay.phone} email={actor.isDemo ? null : (session?.user.email ?? null)} />}
      roleSections={
        <>
          {room && stay.roommates.length > 0 && (
            <Section title={t("sharing", { room: room.name })}>
              <Card>
                {stay.roommates.map((mate) => (
                  <ListRow
                    key={mate.memberId}
                    leading={
                      <span aria-hidden="true" className="flex size-target flex-none items-center justify-center rounded-full bg-surface-sunken font-display text-section font-bold text-ink">
                        {firstName(mate.name).charAt(0).toLocaleUpperCase() || "?"}
                      </span>
                    }
                    title={mate.name}
                    secondary={mate.startsOn > today ? t("movingIn", { day: formatDay(mate.startsOn, locale) }) : t("since", { date: since(mate.startsOn) })}
                  />
                ))}
              </Card>
            </Section>
          )}
          {room && lastDay && (
            <MovingOutSection
              status={!notice ? "set" : notice.status === "confirmed" ? "confirmed" : "sent"}
              noticeId={notice?.id ?? ""}
              lastDay={lastDay}
              room={room.name}
              owner={owner}
            />
          )}
        </>
      }
      settingsRows={<EmergencyRow contact={stay.emergency} withRelation />}
      afterSettings={
        stay.earliestLastDay &&
        !lastDay && (
          <Card>
            <ListRow href={MOVE_OUT_PATH} title={t("giveNotice")} />
          </Card>
        )
      }
    />
  );
}
