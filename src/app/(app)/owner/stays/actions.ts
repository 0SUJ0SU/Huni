"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import type { RefusalData } from "@/i18n/refusal";
import { text } from "@/server/auth/form-input";
import { requireRole } from "@/server/auth/require-role";
import { refusalData } from "@/server/refusal-data";
import { cancelMoveOutNotice, confirmMoveOutNotice } from "@/server/stays/move-out";
import { approveMoveRequest, cancelMove, declineMoveRequest } from "@/server/stays/move-requests";
import { cancelStay, endStay, moveTenant } from "@/server/stays/stays";
import { roomPath } from "../rooms/paths";

export type StayFormState = { refusal?: RefusalData };

/** Approve with the move date, then the room they're moving to. A refusal can put the request back on the waitlist, so the page reloads with that. */
export async function approveMoveAction(requestId: string, toRoomId: string, _: StayFormState, form: FormData): Promise<StayFormState> {
  const actor = await requireRole("owner");
  try {
    await approveMoveRequest(actor, requestId, { moveOn: text(form.get("moveOn")) });
  } catch (error) {
    revalidatePath("/owner", "layout");
    return { refusal: refusalData(error, "stays") };
  }
  revalidatePath("/owner", "layout");
  redirect(roomPath(toRoomId));
}

/** Decline, then the room they asked for, where they're off the waitlist. */
export async function declineMoveAction(requestId: string, toRoomId: string): Promise<StayFormState> {
  const actor = await requireRole("owner");
  try {
    await declineMoveRequest(actor, requestId);
  } catch (error) {
    return { refusal: refusalData(error, "stays") };
  }
  revalidatePath("/owner", "layout");
  redirect(roomPath(toRoomId));
}

/** Cancel a booked move, the owner's or an approved request, then the room they stay in. */
export async function cancelMoveAction(requestId: string, fromRoomId: string): Promise<StayFormState> {
  const actor = await requireRole("owner");
  try {
    await cancelMove(actor, requestId);
  } catch (error) {
    return { refusal: refusalData(error, "stays") };
  }
  revalidatePath("/owner", "layout");
  redirect(roomPath(fromRoomId));
}

/** Move a tenant, and the other occupant when the switch is on, then back to the room they're leaving. */
export async function moveTenantAction(roomId: string, occupancyId: string, _: StayFormState, form: FormData): Promise<StayFormState> {
  const actor = await requireRole("owner");
  try {
    await moveTenant(actor, occupancyId, {
      toRoomId: text(form.get("toRoomId")),
      moveOn: text(form.get("moveOn")),
      withOther: form.get("withOther") === "on",
    });
  } catch (error) {
    return { refusal: refusalData(error, "stays") };
  }
  revalidatePath("/owner", "layout");
  redirect(roomPath(roomId));
}

/** Check out whoever was picked on the last day given, or change the last day they have, then back to the room. */
export async function checkOutAction(roomId: string, _: StayFormState, form: FormData): Promise<StayFormState> {
  const actor = await requireRole("owner");
  try {
    await endStay(actor, text(form.get("occupancyId")), { lastDay: text(form.get("lastDay")) });
  } catch (error) {
    return { refusal: refusalData(error, "stays") };
  }
  revalidatePath("/owner", "layout");
  redirect(roomPath(roomId));
}

/** Cancel a move-in that hasn't happened, confirmed in a sheet. Stays on the room. */
export async function cancelStayAction(occupancyId: string): Promise<StayFormState> {
  const actor = await requireRole("owner");
  try {
    await cancelStay(actor, occupancyId);
  } catch (error) {
    return { refusal: refusalData(error, "stays") };
  }
  revalidatePath("/owner", "layout");
  return {};
}

/** Confirm a notice with its date or another, or change a confirmed one's date. Then the room. */
export async function confirmNoticeAction(noticeId: string, roomId: string, _: StayFormState, form: FormData): Promise<StayFormState> {
  const actor = await requireRole("owner");
  try {
    await confirmMoveOutNotice(actor, noticeId, { lastDay: text(form.get("lastDay")) });
  } catch (error) {
    return { refusal: refusalData(error, "stays") };
  }
  revalidatePath("/owner", "layout");
  redirect(roomPath(roomId));
}

/** Cancel a confirmed notice, confirmed in a sheet. Stays where it was asked from. */
export async function cancelNoticeAction(noticeId: string): Promise<StayFormState> {
  const actor = await requireRole("owner");
  try {
    await cancelMoveOutNotice(actor, noticeId);
  } catch (error) {
    return { refusal: refusalData(error, "stays") };
  }
  revalidatePath("/owner", "layout");
  return {};
}
