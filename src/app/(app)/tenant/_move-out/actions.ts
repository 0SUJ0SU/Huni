"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import type { RefusalData } from "@/i18n/refusal";
import { text } from "@/server/auth/form-input";
import { ROLE_HOME } from "@/server/auth/paths";
import { requireRole } from "@/server/auth/require-role";
import { refusalData } from "@/server/refusal-data";
import { type MoveOutReason, sendMoveOutNotice, withdrawMoveOutNotice } from "@/server/stays/move-out";

export type NoticeState = { refusal?: RefusalData };

/** Send notice, then Home, which shows the last day. `cancelsMove` says the page told them their approved move goes. */
export async function sendNotice(cancelsMove: boolean, _: NoticeState, form: FormData): Promise<NoticeState> {
  const actor = await requireRole("tenant");
  const reason = text(form.get("reason"));
  try {
    await sendMoveOutNotice(actor, { lastDay: text(form.get("lastDay")), reason: reason ? (reason as MoveOutReason) : null, cancelsMove });
  } catch (error) {
    // The page may be out of date, such as a move approved since it opened.
    revalidatePath("/tenant", "layout");
    return { refusal: refusalData(error, "stays") };
  }
  revalidatePath("/tenant", "layout");
  redirect(ROLE_HOME.tenant);
}

/** Withdraw notice. Account reloads either way, since a refusal means the owner has confirmed it. */
export async function withdrawNotice(noticeId: string): Promise<NoticeState> {
  const actor = await requireRole("tenant");
  let state: NoticeState = {};
  try {
    await withdrawMoveOutNotice(actor, noticeId);
  } catch (error) {
    state = { refusal: refusalData(error, "stays") };
  }
  revalidatePath("/tenant", "layout");
  return state;
}
