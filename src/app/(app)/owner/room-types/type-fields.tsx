"use client";

import { useLocale, useTranslations } from "next-intl";
import { useState } from "react";
import { Button } from "@/components/button";
import { ChipChoices } from "@/components/chip-choices";
import { FieldError } from "@/components/field-error";
import { TextField } from "@/components/text-field";
import { parseLocale } from "@/i18n/config";
import { type RefusalData, refusalMessage } from "@/i18n/refusal";
import { FACILITY_KEYS } from "@/lib/facilities";
import { CUSTOM_FACILITIES_MAX, CUSTOM_FACILITY_MAX, ROOM_TYPE_NAME_MAX, ROOM_TYPE_SIZE_MAX } from "@/server/rooms/type-limits";

export type TypeValues = { name: string; sizeLabel: string; maxOccupants: number; facilities: string[]; customFacilities: string[] };

export type TypeField = "name" | "sizeLabel" | "maxOccupants" | "facilities" | "customFacilities" | "price" | "from";
const FIELDS: readonly string[] = ["name", "sizeLabel", "maxOccupants", "facilities", "customFacilities", "price", "from"];

/** Refusals that belong to one field, beside `invalid`. */
const CODE_FIELDS: Record<string, TypeField> = {
  "type-name-taken": "name",
  "type-has-shared-room": "maxOccupants",
  "date-needed": "from",
  "date-in-past": "from",
};

/** The refusal's message, and the field it goes under. Null field: it goes above the buttons. */
export function useTypeRefusal(refusal: RefusalData | undefined): { field: TypeField | null; message: string | undefined } {
  const t = useTranslations("refusal");
  const locale = parseLocale(useLocale());
  if (!refusal) return { field: null, message: undefined };
  const named = refusal.code === "invalid" ? String(refusal.params.field) : CODE_FIELDS[refusal.code];
  const field = named !== undefined && FIELDS.includes(named) ? (named as TypeField) : null;
  return { field, message: refusalMessage(t, refusal, locale) };
}

/**
 * Name, size, people per room and facilities, for New room type and the Room
 * type page. Facilities are the fixed chips, then the owner's own, which tap
 * off like the others. "Add your own" adds one, with Enter or Add.
 */
export function TypeFields({ initial, error }: { initial: TypeValues; error: (field: TypeField) => string | undefined }) {
  const t = useTranslations("owner.roomTypes");
  const tFacility = useTranslations("facility");
  const [name, setName] = useState(initial.name);
  const [size, setSize] = useState(initial.sizeLabel);
  const [people, setPeople] = useState(String(initial.maxOccupants));
  const [facilities, setFacilities] = useState(initial.facilities);
  const [custom, setCustom] = useState(initial.customFacilities);
  const [draft, setDraft] = useState("");

  const toggle = (list: string[], value: string, on: boolean) => (on ? [...list, value] : list.filter((v) => v !== value));
  const addOwn = () => {
    const value = draft.trim();
    if (value && !custom.includes(value) && custom.length < CUSTOM_FACILITIES_MAX) setCustom([...custom, value]);
    setDraft("");
  };
  const facilityError = error("facilities") ?? error("customFacilities");

  return (
    <>
      <TextField
        name="name"
        label={t("name")}
        autoComplete="off"
        autoCapitalize="words"
        maxLength={ROOM_TYPE_NAME_MAX}
        value={name}
        onChange={(event) => setName(event.target.value)}
        error={error("name")}
      />
      <TextField
        name="sizeLabel"
        label={t("size")}
        autoComplete="off"
        maxLength={ROOM_TYPE_SIZE_MAX}
        value={size}
        onChange={(event) => setSize(event.target.value)}
        error={error("sizeLabel")}
      />
      <div className="flex flex-col gap-2">
        <ChipChoices
          legend={t("people")}
          name="maxOccupants"
          type="radio"
          options={[1, 2].map((count) => ({ value: String(count), label: t("peopleCount", { count }) }))}
          selected={[people]}
          onChange={(value) => setPeople(value)}
        />
        {error("maxOccupants") !== undefined && <FieldError>{error("maxOccupants")}</FieldError>}
      </div>
      <div className="flex flex-col gap-2">
        <ChipChoices
          legend={t("facilities")}
          name="facilities"
          type="checkbox"
          options={[
            ...FACILITY_KEYS.map((key) => ({ value: key, label: tFacility(key) })),
            ...custom.map((own) => ({ value: own, label: own, name: "customFacilities" })),
          ]}
          selected={[...facilities, ...custom]}
          onChange={(value, on) => {
            if ((FACILITY_KEYS as readonly string[]).includes(value)) setFacilities(toggle(facilities, value, on));
            else if (!on) setCustom(custom.filter((v) => v !== value));
          }}
        />
        {facilityError !== undefined && <FieldError>{facilityError}</FieldError>}
      </div>
      {custom.length < CUSTOM_FACILITIES_MAX && (
        <div className="flex items-end gap-2">
          <TextField
            className="min-w-0 flex-1"
            label={t("ownFacility")}
            autoComplete="off"
            enterKeyHint="done"
            maxLength={CUSTOM_FACILITY_MAX}
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            onKeyDown={(event) => {
              if (event.key !== "Enter") return;
              event.preventDefault();
              addOwn();
            }}
          />
          <Button variant="white" edge className="mb-0.5" onClick={addOwn}>
            {t("addFacility")}
          </Button>
        </div>
      )}
    </>
  );
}
