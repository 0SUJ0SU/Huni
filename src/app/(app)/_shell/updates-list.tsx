import { getLocale, getTranslations } from "next-intl/server";
import { parseLocale } from "@/i18n/config";
import { formatDayMonth, formatTime } from "@/i18n/format";
import { updateText } from "@/i18n/updates";
import { addDays, todayIn } from "@/lib/dates";
import { type Opens, UPDATES_DAYS, type UpdateRow } from "@/server/notifications/read";
import type { Actor } from "@/server/permissions/can";
import { caretakerPath } from "../owner/caretakers/paths";
import { noticePath } from "../owner/stays/paths";
import { tenantPath } from "../owner/tenants/paths";
import { roomPath } from "../tenant/_rooms/paths";
import { type UpdateGroup, UpdateRows } from "./update-rows";

function pathTo(opens: Opens): string | undefined {
  switch (opens?.screen) {
    case "tenant":
      return tenantPath(opens.id);
    case "caretaker":
      return caretakerPath(opens.id);
    case "notice":
      return noticePath(opens.id);
    case "room":
      return roomPath(opens.id);
    case "home":
      return "/tenant";
    default:
      return undefined;
  }
}

/**
 * Updates (InboxUpdates): newest first under Today, Yesterday and Earlier, by
 * the date in each one's kos. Today's show the time, the rest their date.
 */
export async function UpdatesList({ actor, updates, now = new Date() }: { actor: Actor; updates: UpdateRow[]; now?: Date }) {
  const [t, tUpdate, locale] = await Promise.all([getTranslations("shell.inboxPage"), getTranslations("updates"), getLocale().then(parseLocale)]);
  const showKos = actor.role === "owner" && Object.keys(actor.kos).length > 1;
  const groups: UpdateGroup[] = (["today", "yesterday", "earlier"] as const).map((key) => ({ key, title: t(key), rows: [] }));
  for (const update of updates) {
    const at = new Date(update.at);
    const day = todayIn(update.timeZone, at);
    const today = todayIn(update.timeZone, now);
    const group = groups[day >= today ? 0 : day === addDays(today, -1) ? 1 : 2]!;
    const { title, line } = updateText(tUpdate, update, actor.ownerName, locale, { showKos });
    group.rows.push({
      id: update.id,
      kind: update.kind,
      title,
      line,
      when: day >= today ? formatTime(at, { locale, timeZone: update.timeZone }) : formatDayMonth(day, locale),
      href: pathTo(update.opens),
      unread: update.unread,
    });
  }
  return (
    <>
      <UpdateRows groups={groups.filter((g) => g.rows.length > 0)} />
      <p className="px-1 text-secondary text-ink-muted">{t("updatesHint", { days: UPDATES_DAYS })}</p>
    </>
  );
}
