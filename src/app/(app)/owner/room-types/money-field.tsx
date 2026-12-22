"use client";

import { type ComponentProps, useState } from "react";
import { TextField } from "@/components/text-field";
import { formatRupiah } from "@/i18n/format";

/** Whole rupiah, shown as Rp1.850.000 while it's typed. The form posts the digits. */
export function MoneyField({ name, initial, ...field }: Omit<ComponentProps<typeof TextField>, "value" | "onChange" | "defaultValue"> & { name: string; initial: number | null }) {
  const [digits, setDigits] = useState(initial === null ? "" : String(initial));
  return (
    <>
      <TextField
        {...field}
        inputMode="numeric"
        autoComplete="off"
        value={digits === "" ? "" : formatRupiah(Number(digits))}
        onChange={(event) => setDigits(event.target.value.replace(/\D/g, "").replace(/^0+/, "").slice(0, 9))}
      />
      <input type="hidden" name={name} value={digits} />
    </>
  );
}
