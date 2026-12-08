"use client";

import { useState } from "react";
import { RadioRows } from "@/components/radio-rows";
import { SegmentedChoice } from "@/components/segmented-control";
import type { Samples } from "./samples";

type Pref = "system" | "light" | "dark";

/** The Account theme picker's shape, with local state only. */
export function ThemeChoiceDemo({ name, s: S }: { name: string; s: Samples }) {
  const [value, setValue] = useState<Pref>("system");
  return (
    <SegmentedChoice
      legend={S.theme}
      name={name}
      value={value}
      onChange={setValue}
      options={[
        { value: "system", label: S.system },
        { value: "light", label: S.lightTheme },
        { value: "dark", label: S.darkTheme },
      ]}
    />
  );
}

/** The time zone radio rows from "Set up your kos", with local state only. */
export function RadioRowsDemo({ name, s: S }: { name: string; s: Samples }) {
  const [value, setValue] = useState<"wib" | "wita" | "wit">("wita");
  return (
    <RadioRows
      legend={S.zone}
      name={name}
      value={value}
      onChange={setValue}
      hint={S.zoneHint}
      hintId={`${name}-hint`}
      options={[
        { value: "wib", title: S.zoneWib, secondary: S.zoneWibCities },
        { value: "wita", title: S.zoneWita, secondary: S.zoneWitaCities },
        { value: "wit", title: S.zoneWit, secondary: S.zoneWitCities },
      ]}
    />
  );
}
