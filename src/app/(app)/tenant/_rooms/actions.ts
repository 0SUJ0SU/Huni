"use server";

import { revalidatePath } from "next/cache";
import type { RefusalData } from "@/i18n/refusal";
import { requireRole } from "@/server/auth/require-role";
import { refusalData } from "@/server/refusal-data";
import { createMoveRequest, withdrawMoveRequest } from "@/server/stays/move-requests";

export type RequestState = { refusal?: RefusalData };

/** Ask to move, or join the waitlist when the room is taken. The page reloads either way, since a refusal means it was out of date. */
export async function askToMove(toRoomId: string, roommateId: string | null, _: RequestState, form: FormData): Promise<RequestState> {
  const actor = await requireRole("tenant");
  let state: RequestState = {};
  try {
    await createMoveRequest(actor, { toRoomId, withMemberId: form.get("withOther") === "on" ? roommateId : null });
  } catch (error) {
    state = { refusal: refusalData(error, "stays") };
  }
  revalidatePath("/tenant", "layout");
  return state;
}

export async function withdrawRequest(requestId: string): Promise<RequestState> {
  const actor = await requireRole("tenant");
  let state: RequestState = {};
  try {
    await withdrawMoveRequest(actor, requestId);
  } catch (error) {
    state = { refusal: refusalData(error, "stays") };
  }
  revalidatePath("/tenant", "layout");
  return state;
}
