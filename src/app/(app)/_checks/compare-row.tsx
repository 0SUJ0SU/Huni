"use client";

import { Camera } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { ListRow } from "@/components/list-row";
import { PhotoViewer, type Slide } from "./photo-viewer";

/** "Compare with move-in photos" (CareCheckOut), opening the viewer, or a line saying there are none. */
export function CompareRow({ slides, date }: { slides: Slide[]; date: string | null }) {
  const t = useTranslations("checks");
  const [open, setOpen] = useState<string | null>(null);
  if (date === null || slides.length === 0) return <ListRow icon={Camera} title={t("noMoveInPhotos")} secondary={date === null ? t("noCheckIn") : date} />;
  return (
    <>
      <ListRow icon={Camera} title={t("compare")} secondary={date} chevron button={{ onClick: () => setOpen(slides[0]!.key) }} />
      <PhotoViewer slides={slides} open={open} onClose={() => setOpen(null)} />
    </>
  );
}
