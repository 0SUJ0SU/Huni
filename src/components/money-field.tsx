"use client";

import { type ComponentProps, useState } from "react";
import { formatRupiah } from "@/i18n/format";
import { TextField } from "./text-field";

type Props = Omit<ComponentProps<typeof TextField>, "value" | "onChange" | "defaultValue"> & {
  name: string;
  initial: number | null;
  /** Controlled: the digits typed, kept by the caller (Add rooms, where the rent follows the type until changed). */
  digits?: string;
  onDigits?: (digits: string) => void;
};

/** Up to nine digits, no leading zeros. */
export const moneyDigits = (typed: string) => typed.replace(/\D/g, "").replace(/^0+/, "").slice(0, 9);

/** Whole rupiah, shown as Rp1.850.000 while it's typed. The form posts the digits. */
export function MoneyField({ name, initial, digits: controlled, onDigits, ...field }: Props) {
  const [own, setOwn] = useState(initial === null ? "" : String(initial));
  const digits = controlled ?? own;
  return (
    <>
      <TextField
        {...field}
        inputMode="numeric"
        autoComplete="off"
        value={digits === "" ? "" : formatRupiah(Number(digits))}
        onChange={(event) => {
          const next = moneyDigits(event.target.value);
          setOwn(next);
          onDigits?.(next);
        }}
      />
      <input type="hidden" name={name} value={digits} />
    </>
  );
}
