import type { CheckArea, CheckDetail } from "@/server/checks/read";
import { areaPhotos, photoUrl } from "./areas";
import type { Figure, Slide } from "./photo-viewer";

/** The viewer's slides: an area each, with the move-in photo first when there's a check-in to compare with. */
export function slidesOf(check: Pick<CheckDetail, "areas" | "moveIn">, words: { area: (area: CheckArea) => string; moveIn: string; now: string }): Slide[] {
  const figure = (label: string, area: CheckArea | null): Figure => ({ label, src: area && photoUrl(area), note: area?.note ?? null, flagged: area?.flagged ?? false });
  return areaPhotos(check).map((p) => ({
    key: p.key,
    title: words.area(p.area),
    figures: [...(check.moveIn ? [figure(words.moveIn, p.moveIn)] : []), figure(words.now, p.now)],
  }));
}
