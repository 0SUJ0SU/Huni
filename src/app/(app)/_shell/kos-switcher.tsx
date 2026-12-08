import { useTranslations } from "next-intl";
import { cx } from "@/lib/cx";
import { ALL_KOS, type KosChoice } from "@/server/kos/selection";
import { selectKos } from "../shell-actions";

/**
 * The kos switcher (OwnerHome, OwnerMoney, OwnerRooms, CareToday boards): a
 * row of chips under the header, the chosen one filled. Each chip submits the
 * choice, so it works before JavaScript loads. Hidden with one kos or none.
 * `withAll={false}` is for pages about one kos (Rooms).
 */
export function KosSwitcher({ choice, withAll = true, selected }: { choice: KosChoice; withAll?: boolean; selected?: string | null }) {
  const t = useTranslations("shell.switcher");
  if (choice.options.length < 2) return null;
  const current = selected ?? choice.selected;
  const chips = [...(withAll && choice.allowAll ? [{ id: ALL_KOS, name: t("all") }] : []), ...choice.options];
  return (
    <form action={selectKos}>
      <div role="group" aria-label={t("label")} className="-mx-4 flex gap-2 overflow-x-auto px-4 py-0.5 [scrollbar-width:none]">
        {chips.map((chip) => {
          const on = chip.id === current;
          return (
            <button
              key={chip.id}
              type="submit"
              name="kos"
              value={chip.id}
              aria-pressed={on}
              className={cx(
                "motion-press inline-flex h-target max-w-60 flex-none items-center rounded-full px-4 text-button",
                on ? "bg-action text-on-action" : "bg-surface text-ink shadow-[inset_0_0_0_1px_var(--control-line)]",
              )}
            >
              <span className="truncate">{chip.name}</span>
            </button>
          );
        })}
      </div>
    </form>
  );
}
