"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import type { RefusalData } from "@/i18n/refusal";
import { isIsoDate, type IsoDate } from "@/lib/dates";
import { text } from "@/server/auth/form-input";
import { requireRole } from "@/server/auth/require-role";
import { archiveRoomType, createRoomType, duplicateRoomType, priceChangeImpact, type RoomTypeDetails, saveRoomType } from "@/server/rooms/room-types";
import { refusalData } from "@/server/refusal-data";
import { ROOM_TYPES_PATH, roomTypePath } from "./paths";

export type RoomTypeFormState = { refusal?: RefusalData };

/** Digits only, so "Rp1.850.000" and "1850000" read the same. Anything else reaches the writer as NaN, which it refuses. */
function readPrice(form: FormData): number {
  const digits = text(form.get("price")).replace(/[^\d]/g, "");
  return digits === "" || digits.length > 12 ? Number.NaN : Number(digits);
}

function readDetails(form: FormData): RoomTypeDetails {
  return {
    name: text(form.get("name")),
    sizeLabel: text(form.get("sizeLabel")),
    maxOccupants: Number(text(form.get("maxOccupants"))),
    facilities: form.getAll("facilities").map(text),
    customFacilities: form.getAll("customFacilities").map(text),
  };
}

/** New room type, in the kos chosen on Room types, then back to the list with it. */
export async function addRoomType(kosId: string, _: RoomTypeFormState, form: FormData): Promise<RoomTypeFormState> {
  const actor = await requireRole("owner");
  try {
    await createRoomType(actor, kosId, { ...readDetails(form), price: readPrice(form) });
  } catch (error) {
    return { refusal: refusalData(error, "roomType") };
  }
  revalidatePath("/owner", "layout");
  redirect(ROOM_TYPES_PATH);
}

/** The Room type page's Save, or "Save and notify" when the price reaches current tenants. Back to Room types. */
export async function saveRoomTypeAction(typeId: string, _: RoomTypeFormState, form: FormData): Promise<RoomTypeFormState> {
  const actor = await requireRole("owner");
  const from = text(form.get("from"));
  try {
    await saveRoomType(actor, typeId, { ...readDetails(form), price: readPrice(form), from: isIsoDate(from) ? from : undefined });
  } catch (error) {
    return { refusal: refusalData(error, "roomType") };
  }
  revalidatePath("/owner", "layout");
  redirect(ROOM_TYPES_PATH);
}

export type PriceImpact = { tenants: number; ownRent: string[] } | null;

/** Who a price change from `from` reaches, as the date changes on the page. Null when it can't be read. */
export async function readPriceImpact(typeId: string, from: IsoDate): Promise<PriceImpact> {
  const actor = await requireRole("owner");
  if (!isIsoDate(from)) return null;
  try {
    const impact = await priceChangeImpact(actor, typeId, from);
    return { tenants: impact.tenants, ownRent: impact.roomsWithOwnRent.map((r) => r.name) };
  } catch (error) {
    refusalData(error, "roomType");
    return null;
  }
}

/** Duplicate into this kos or another, then open the copy. */
export async function duplicateRoomTypeAction(typeId: string, _: RoomTypeFormState, form: FormData): Promise<RoomTypeFormState> {
  const actor = await requireRole("owner");
  const kosId = text(form.get("kos"));
  let copyId: string;
  try {
    ({ roomTypeId: copyId } = await duplicateRoomType(actor, typeId, kosId || undefined));
  } catch (error) {
    return { refusal: refusalData(error, "roomType") };
  }
  revalidatePath("/owner", "layout");
  redirect(roomTypePath(copyId));
}

/** Archive type, confirmed in a sheet. Refused while an active room uses it. */
export async function archiveRoomTypeAction(typeId: string): Promise<RoomTypeFormState> {
  const actor = await requireRole("owner");
  try {
    await archiveRoomType(actor, typeId);
  } catch (error) {
    return { refusal: refusalData(error, "roomType") };
  }
  revalidatePath("/owner", "layout");
  redirect(ROOM_TYPES_PATH);
}
