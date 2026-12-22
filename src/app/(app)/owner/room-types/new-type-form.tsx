"use client";

import { useTranslations } from "next-intl";
import { useActionState, useEffect, useRef } from "react";
import { Button } from "@/components/button";
import { addRoomType, type RoomTypeFormState } from "./actions";
import { MoneyField } from "@/components/money-field";
import { TypeFields, useTypeRefusal } from "./type-fields";

/** New room type: the type's fields and its monthly price, then "Add room type". */
export function NewTypeForm({ kosId }: { kosId: string }) {
  const t = useTranslations("owner.roomTypes");
  const form = useRef<HTMLFormElement>(null);
  const [state, action, pending] = useActionState<RoomTypeFormState, FormData>(addRoomType.bind(null, kosId), {});
  const { field, message } = useTypeRefusal(state.refusal);
  const error = (f: string) => (field === f ? message : undefined);

  useEffect(() => {
    if (field) form.current?.querySelector<HTMLElement>(`[name="${field}"]:not([type="hidden"]), [data-field="${field}"]`)?.focus();
  }, [state, field]);

  return (
    <form ref={form} noValidate action={action} className="flex flex-col gap-6">
      <TypeFields initial={{ name: "", sizeLabel: "", maxOccupants: 1, facilities: [], customFacilities: [] }} error={error} />
      <MoneyField name="price" data-field="price" label={t("monthlyPrice")} initial={null} error={error("price")} />
      {message !== undefined && field === null && (
        <p role="alert" className="-mb-2 px-1 text-secondary font-medium text-danger-text">
          {message}
        </p>
      )}
      <Button type="submit" block pending={pending}>
        {t("create")}
      </Button>
    </form>
  );
}
