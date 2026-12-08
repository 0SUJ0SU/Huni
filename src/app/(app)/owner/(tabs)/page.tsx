import { requireRole } from "@/server/auth/require-role";
import { currentKosChoice, singleKos } from "@/server/kos/selection";
import { FALLBACK_TIME_ZONE } from "../../_shell/defaults";
import { FirstDayList } from "../../_shell/first-day";
import { HomeHeader } from "../../_shell/home-header";
import { KosSwitcher } from "../../_shell/kos-switcher";

/** Owner Home in Phase 0: the header with the kos switcher, then the first-day list. */
export default async function OwnerHome() {
  const actor = await requireRole("owner");
  const choice = await currentKosChoice(actor);
  const kos = singleKos(choice);
  return (
    <>
      <HomeHeader role="owner" timeZone={kos?.timeZone ?? FALLBACK_TIME_ZONE} below={<KosSwitcher choice={choice} />} />
      {kos && <FirstDayList kosName={kos.name} />}
    </>
  );
}
