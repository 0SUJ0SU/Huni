import { getTranslations } from "next-intl/server";
import { Button } from "@/components/button";
import { Card } from "@/components/card";
import { ScreenHeader } from "@/components/screen-header";
import { StickyActions } from "@/components/sticky-actions";
import type { Locale } from "@/i18n/config";
import { formatDayMonth } from "@/i18n/format";
import { firstName } from "@/lib/first-name";
import { currentSession } from "@/server/auth/current-session";
import type { Actor } from "@/server/permissions/can";
import type { TenantStay } from "@/server/tenants/stay";
import { signOut } from "../../../session-actions";
import { SwitchPlace } from "../../_shell/account-parts";
import { InboxButton } from "../../_shell/home-header";
import { placeChoices } from "../../_shell/place-choices";

/**
 * Home for 90 days after moving out (MovedOut). Receipts and the deposit come
 * in Phase 2. The Inbox stays, for Updates about the end of the stay. With no Account here, someone with another place switches from
 * this page.
 */
export async function MovedOut({ actor, stay, locale }: { actor: Actor; stay: TenantStay; locale: Locale }) {
  const [t, tShell, session, places] = await Promise.all([getTranslations("tenant.home"), getTranslations("shell"), currentSession(), placeChoices(actor)]);
  const name = firstName(session?.user.name);
  return (
    <>
      <ScreenHeader
        className="pt-0.5"
        variant="home"
        date={t("formerTenant", { kos: stay.kosName })}
        title={name ? tShell("greeting", { name }) : tShell("greetingNoName")}
        actions={<InboxButton role="tenant" />}
      />
      {stay.endsOn && stay.accessUntil && (
        <Card className="flex flex-col gap-2 p-5">
          <h2 className="font-semibold text-ink">{t("movedOut", { date: formatDayMonth(stay.endsOn, locale) })}</h2>
          <p className="text-secondary text-ink-muted">{t("movedOutDetail", { date: formatDayMonth(stay.accessUntil, locale) })}</p>
        </Card>
      )}
      {places.length > 1 && (
        <Card>
          <SwitchPlace places={places} detail={tShell("accountPage.switchPlaceDetail", { count: places.length })} />
        </Card>
      )}
      <StickyActions>
        <form action={signOut} className="flex-1">
          <Button type="submit" variant="white" block className="shadow-float">
            {tShell("accountPage.signOut")}
          </Button>
        </form>
      </StickyActions>
    </>
  );
}
