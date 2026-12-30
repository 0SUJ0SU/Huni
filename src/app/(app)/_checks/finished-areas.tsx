"use client";

import { useTranslations } from "next-intl";
import { useState } from "react";
import { Card } from "@/components/card";
import type { CheckArea } from "@/server/checks/read";
import { CheckRow } from "./area-row";
import { areaKey, areaLine, photoUrl } from "./areas";
import { AreaThumb } from "./check-photo";
import { PhotoViewer, type Slide } from "./photo-viewer";

/** A finished check's areas. One with a photo opens the viewer. */
export function FinishedAreas({ areas, before, slides }: { areas: CheckArea[]; before: CheckArea[] | null; slides: Slide[] }) {
  const t = useTranslations("checks");
  const tArea = useTranslations("checkArea");
  const [open, setOpen] = useState<string | null>(null);
  return (
    <>
      <Card>
        {areas.map((area) => {
          const key = areaKey(area);
          const line = areaLine(area, before);
          return (
            <CheckRow
              key={key}
              leading={<AreaThumb src={photoUrl(area)} />}
              title={area.custom ? area.area : tArea(area.area as "bed")}
              line={line === "note" ? area.note! : line === "unchecked" ? t("notChecked") : t(`line.${line}`)}
              tone={area.flagged ? "wrong" : undefined}
              mark={line === "unchecked" ? undefined : area.flagged ? "wrong" : "fine"}
              onOpen={slides.some((s) => s.key === key) ? () => setOpen(key) : undefined}
            />
          );
        })}
      </Card>
      <PhotoViewer slides={slides} open={open} onClose={() => setOpen(null)} />
    </>
  );
}
