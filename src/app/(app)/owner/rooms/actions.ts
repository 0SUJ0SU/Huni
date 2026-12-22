"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import type { RefusalData } from "@/i18n/refusal";
import { isIsoDate, type IsoDate } from "@/lib/dates";
import type { ManualRoomStatus } from "@/server/db/schema/huni";
import { text } from "@/server/auth/form-input";
import { requireRole } from "@/server/auth/require-role";
import { refusalData } from "@/server/refusal-data";
import { addRooms, archiveRoom, restoreRoom, type RoomChanges, roomRentImpact, updateRoom } from "@/server/rooms/rooms";
import { ROOMS_PATH, roomPath } from "./paths";

export type RoomFormState = { refusal?: RefusalData };

/** Digits only, so "Rp1.850.000" and "1850000" read the same. Empty is null. Anything else reaches the writer as NaN, which it refuses. */
function readRent(form: FormData): number | null {
  const digits = text(form.get("rent")).replace(/[^\d]/g, "");
  if (digits === "") return null;
  return digits.length > 12 ? Number.NaN : Number(digits);
}

/** Add rooms, then back to Rooms. A rent equal to the type's price leaves the rooms following the type. */
export async function addRoomsAction(kosId: string, _: RoomFormState, form: FormData): Promise<RoomFormState> {
  const actor = await requireRole("owner");
  try {
    await addRooms(actor, kosId, {
      from: text(form.get("from")),
      to: text(form.get("to")),
      roomTypeId: text(form.get("roomTypeId")),
      groupLabel: text(form.get("groupLabel")),
      rentOverride: readRent(form),
      status: text(form.get("status")) as ManualRoomStatus,
    });
  } catch (error) {
    return { refusal: refusalData(error, "room") };
  }
  revalidatePath("/owner", "layout");
  redirect(ROOMS_PATH);
}

/** The rent half of Edit room: the type, and the room's own rent or none. */
function readRentChanges(form: FormData): Pick<RoomChanges, "roomTypeId" | "rentOverride"> {
  return { roomTypeId: text(form.get("roomTypeId")), rentOverride: text(form.get("rentMode")) === "own" ? readRent(form) ?? Number.NaN : null };
}

/** Edit room's Save, or "Save and notify" with the date current tenants pay from. Back to the room. */
export async function saveRoomAction(roomId: string, _: RoomFormState, form: FormData): Promise<RoomFormState> {
  const actor = await requireRole("owner");
  const status = text(form.get("status"));
  const from = text(form.get("from"));
  try {
    await updateRoom(
      actor,
      roomId,
      {
        name: text(form.get("name")),
        groupLabel: text(form.get("groupLabel")),
        ...readRentChanges(form),
        // Locked while anyone lives there or is moving in, so the form leaves it out.
        ...(status ? { status: status as ManualRoomStatus } : {}),
      },
      { rentFrom: isIsoDate(from) ? from : undefined },
    );
  } catch (error) {
    return { refusal: refusalData(error, "room") };
  }
  revalidatePath("/owner", "layout");
  redirect(roomPath(roomId));
}

export type RoomImpact = { needsDate: boolean; newPrice: number; tenants: number; names: string[]; defaultFrom: IsoDate } | null;

/** Who a type or rent change reaches from `from`, as the form changes. Null when it can't be read yet (a rent half typed, a type just archived). */
export async function readRoomImpact(roomId: string, change: { roomTypeId: string; rentOverride: number | null }, from: IsoDate): Promise<RoomImpact> {
  const actor = await requireRole("owner");
  if (!isIsoDate(from)) return null;
  try {
    const { needsDate, newPrice, tenants, names, defaultFrom } = await roomRentImpact(actor, roomId, change, from);
    return { needsDate, newPrice, tenants, names, defaultFrom };
  } catch (error) {
    refusalData(error, "room");
    return null;
  }
}

/** Archive room, confirmed in a sheet. Back to Rooms, where it's under Archived. */
export async function archiveRoomAction(roomId: string): Promise<RoomFormState> {
  const actor = await requireRole("owner");
  try {
    await archiveRoom(actor, roomId);
  } catch (error) {
    return { refusal: refusalData(error, "room") };
  }
  revalidatePath("/owner", "layout");
  redirect(ROOMS_PATH);
}

/** Restore stays on the room. A room whose type was archived comes back with the type picked in the sheet. */
export async function restoreRoomAction(roomId: string, _: RoomFormState, form: FormData): Promise<RoomFormState> {
  const actor = await requireRole("owner");
  const roomTypeId = text(form.get("roomTypeId"));
  try {
    await restoreRoom(actor, roomId, { roomTypeId: roomTypeId || undefined });
  } catch (error) {
    return { refusal: refusalData(error, "room") };
  }
  revalidatePath("/owner", "layout");
  return {};
}
