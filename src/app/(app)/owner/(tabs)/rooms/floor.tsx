"use client";

import { useTranslations } from "next-intl";
import { type ReactNode, useState } from "react";
import { Card } from "@/components/card";
import { ListRow } from "@/components/list-row";
import { Section } from "@/components/section";

/**
 * One floor of the Rooms tab. A closed floor is one row, "See floor 3" with its
 * room count (OwnerRooms), that opens the floor in place. Rooms without a
 * floor have no heading.
 */
export function Floor({ label, heading, count, open: initiallyOpen, children }: { label: string | null; heading: string; count: number; open: boolean; children: ReactNode }) {
  const t = useTranslations("owner.rooms");
  const [open, setOpen] = useState(initiallyOpen);
  if (!open) {
    return (
      <Card>
        <ListRow title={t("seeFloor", { floor: heading.charAt(0).toLocaleLowerCase("en") + heading.slice(1) })} secondary={t("floorRooms", { count })} chevron button={{ onClick: () => setOpen(true), "aria-expanded": false }} />
      </Card>
    );
  }
  return label ? (
    <Section title={label}>
      <Card>{children}</Card>
    </Section>
  ) : (
    <Card>{children}</Card>
  );
}
