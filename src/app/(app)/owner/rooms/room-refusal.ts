"use client";

import { useLocale, useTranslations } from "next-intl";
import { parseLocale } from "@/i18n/config";
import { type RefusalData, refusalMessage } from "@/i18n/refusal";

/** The fields of Add rooms and Edit room a refusal can point at. */
export type RoomField = "numbers" | "name" | "roomTypeId" | "groupLabel" | "rent" | "status" | "from";

/** `invalid` names the writer's field, which isn't always the form's. */
const INVALID_FIELDS: Record<string, RoomField> = { name: "name", groupLabel: "groupLabel", rentOverride: "rent", status: "status" };

const CODE_FIELDS: Record<string, RoomField> = {
  "room-full-for-type": "roomTypeId",
  "type-archived": "roomTypeId",
  "room-not-empty-repair": "status",
  "date-needed": "from",
  "date-in-past": "from",
};

/** The refusal's message, and the field it goes under. Null field: it goes above the button. */
export function useRoomRefusal(refusal: RefusalData | undefined, form: "add" | "edit"): { field: RoomField | null; message: string | undefined } {
  const t = useTranslations("refusal");
  const locale = parseLocale(useLocale());
  if (!refusal) return { field: null, message: undefined };
  const { code } = refusal;
  const names = form === "add" ? "numbers" : "name";
  const field =
    code === "invalid"
      ? (INVALID_FIELDS[String(refusal.params.field)] ?? null)
      : code === "names-taken" || code.startsWith("range-")
        ? names
        : (CODE_FIELDS[code] ?? null);
  return { field, message: refusalMessage(t, refusal, locale) };
}
