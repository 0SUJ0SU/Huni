import { Users } from "lucide-react";
import { redirect } from "next/navigation";
import { getLocale, getTranslations } from "next-intl/server";
import { EmptyState } from "@/components/empty-state";
import { ScreenHeader } from "@/components/screen-header";
import { SegmentedNav } from "@/components/segmented-control";
import { parseLocale } from "@/i18n/config";
import { formatDayMonth } from "@/i18n/format";
import { firstName } from "@/lib/first-name";
import type { TenantState } from "@/server/auth/standing";
import { requireRole } from "@/server/auth/require-role";
import { currentKosChoice, singleKos } from "@/server/kos/selection";
import { type TenantRow, tenantsOf } from "@/server/tenants/read";
import { KosSwitcher } from "../../_shell/kos-switcher";
import { KOS_LIST_PATH } from "../kos/paths";
import { ROOMS_PATH } from "../rooms/paths";
import { tenantPath, TENANTS_PATH } from "./paths";
import { type TenantListRow, TenantList } from "./tenant-list";

const SEGMENTS: readonly TenantState[] = ["current", "upcoming", "former"];

/**
 * Tenants (OwnerTenants), one kos at a time: Current, Moving in and Moved out
 * (the last 90 days) as segments, a search by name or room, then each tenant
 * with their room and who they share it with. Billing values wait for Phase 2.
 */
export default async function TenantsPage({ searchParams }: { searchParams: Promise<{ show?: string }> }) {
  const actor = await requireRole("owner");
  const [{ show }, t, tCommon, locale, choice] = await Promise.all([
    searchParams,
    getTranslations("owner.tenants"),
    getTranslations("common.button"),
    getLocale().then(parseLocale),
    currentKosChoice(actor),
  ]);
  const kos = singleKos(choice);
  if (!kos) redirect(KOS_LIST_PATH);
  const segment: TenantState = (SEGMENTS as readonly string[]).includes(show ?? "") ? (show as TenantState) : "current";
  const segments = await tenantsOf(actor, kos.id);
  const day = (date: string) => formatDayMonth(date, locale);

  const shape = (r: TenantRow): TenantListRow => ({
    id: r.occupancyId,
    name: r.name,
    room: r.roomName,
    secondary: r.sharedWith ? t("roomWith", { room: r.roomName, name: firstName(r.sharedWith) }) : t("room", { room: r.roomName }),
    value:
      r.state === "upcoming"
        ? t("from", { date: day(r.startsOn) })
        : r.state === "former"
          ? r.endsOn
            ? t("left", { date: day(r.endsOn) })
            : undefined
          : r.endsOn
            ? t("leaving", { date: day(r.endsOn) })
            : undefined,
    href: tenantPath(r.memberId),
  });
  const rows = segments[segment].map(shape);

  return (
    <>
      <ScreenHeader
        variant="sub"
        title={t("title")}
        backHref={ROOMS_PATH}
        backLabel={tCommon("back")}
        below={<KosSwitcher choice={choice} withAll={false} selected={kos.id} />}
      />
      <SegmentedNav
        label={t("segments")}
        items={SEGMENTS.map((s) => ({
          href: s === "current" ? TENANTS_PATH : `${TENANTS_PATH}?show=${s}`,
          label: t(s),
          current: s === segment,
          count: segments[s].length,
          ariaLabel: t("segmentCount", { label: t(s), count: segments[s].length }),
        }))}
      />
      {rows.length > 0 ? (
        <div className="flex flex-col gap-3">
          <TenantList key={segment} rows={rows} />
          {segment === "former" && <p className="px-1 text-secondary text-ink-muted">{t("formerHint")}</p>}
        </div>
      ) : (
        <EmptyState icon={Users} title={t(`empty.${segment}.title`)} text={t(`empty.${segment}.text`)} />
      )}
    </>
  );
}
