"use client";

import { type RefObject, useEffect } from "react";
import type { FormState } from "../form-state";

/** After a submit comes back with errors, moves focus to the first field that has one. */
export function useFocusFirstError(form: RefObject<HTMLFormElement | null>, state: FormState, order: Array<"name" | "email" | "password">) {
  useEffect(() => {
    const first = order.find((field) => state.errors?.[field]);
    if (first) form.current?.querySelector<HTMLInputElement>(`[name="${first}"]`)?.focus();
  }, [state, form, order]);
}
