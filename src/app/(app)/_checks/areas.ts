import type { CheckArea, CheckDetail } from "@/server/checks/read";

/** Someone looked at it: there's a photo, a note or a flag. */
export const isChecked = (area: CheckArea) => area.photo !== null || area.note !== null || area.flagged;

/** The same for a default area before and after its check is started, when its id changes. */
export const areaKey = (area: CheckArea) => (area.custom ? area.id : area.area);

/** What makes two areas the same place in two checks: the default area, or the typed name whatever its case. */
const placeOf = (area: CheckArea) => (area.custom ? `own:${area.area.trim().toLowerCase()}` : area.area);

export const sameArea = (area: CheckArea, others: readonly CheckArea[]) => others.find((o) => placeOf(o) === placeOf(area)) ?? null;

export type AreaPhotos = { key: string; area: CheckArea; moveIn: CheckArea | null; now: CheckArea | null };

/**
 * What the photo viewer goes through: every area with a photo in this check or
 * the move-in one, side by side. Areas only the check-in had come last.
 */
export function areaPhotos(check: Pick<CheckDetail, "areas" | "moveIn">): AreaPhotos[] {
  const before = check.moveIn?.areas ?? [];
  const pairs: AreaPhotos[] = check.areas.map((now) => ({ key: areaKey(now), area: now, moveIn: sameArea(now, before), now }));
  for (const old of before) if (!sameArea(old, check.areas)) pairs.push({ key: old.id, area: old, moveIn: old, now: null });
  return pairs.filter((p) => p.moveIn?.photo || p.now?.photo);
}

export type AreaLine = "note" | "wrong" | "same" | "good" | "unchecked";

/** What an area's second line says. With nothing written, a check-out area is the same as at move-in, if it was checked then. */
export function areaLine(area: CheckArea, before: readonly CheckArea[] | null): AreaLine {
  if (area.note !== null) return "note";
  if (area.flagged) return "wrong";
  if (area.photo === null) return "unchecked";
  const old = before && sameArea(area, before);
  return old && isChecked(old) ? "same" : "good";
}

export const photoUrl = (area: CheckArea) => (area.photo === null ? null : `/api/checks/items/${area.id}/photo?v=${area.photo}`);
