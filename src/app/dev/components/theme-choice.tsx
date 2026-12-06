"use client";

import { useState } from "react";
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
