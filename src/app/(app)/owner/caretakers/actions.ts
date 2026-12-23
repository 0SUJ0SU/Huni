"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import type { RefusalData } from "@/i18n/refusal";
import { text } from "@/server/auth/form-input";
import { requireRole } from "@/server/auth/require-role";
import { assignCaretaker, type CaretakerToggles, removeCaretaker, setCaretakerToggles, unassignCaretaker } from "@/server/caretakers/caretakers";
import { createCaretakerInvite } from "@/server/invites/invites";
import { refusalData } from "@/server/refusal-data";
import { invitePath } from "../invites/paths";
import { CARETAKERS_PATH } from "./paths";

export type CaretakerFormState = { refusal?: RefusalData };

/** A switch saves as it's flipped. The page keeps the new state unless this returns a refusal. */
export type SwitchResult = { refusal?: RefusalData };

export type ToggleKey = keyof CaretakerToggles;

/** One of a kos's three toggles. */
export async function setToggleAction(kosId: string, key: ToggleKey, on: boolean): Promise<SwitchResult> {
  const actor = await requireRole("owner");
  try {
    await setCaretakerToggles(actor, kosId, { [key]: on });
  } catch (error) {
    return { refusal: refusalData(error, "caretakers") };
  }
  revalidatePath(CARETAKERS_PATH);
  return {};
}

/** Caretaker detail's kos switch. */
export async function setAssignedAction(memberId: string, kosId: string, on: boolean): Promise<SwitchResult> {
  const actor = await requireRole("owner");
  try {
    await (on === true ? assignCaretaker : unassignCaretaker)(actor, memberId, kosId);
  } catch (error) {
    return { refusal: refusalData(error, "caretakers") };
  }
  revalidatePath("/owner", "layout");
  return {};
}

/** Remove caretaker, then the list, where they're gone. */
export async function removeCaretakerAction(memberId: string): Promise<CaretakerFormState> {
  const actor = await requireRole("owner");
  try {
    await removeCaretaker(actor, memberId);
  } catch (error) {
    return { refusal: refusalData(error, "caretakers") };
  }
  revalidatePath("/owner", "layout");
  redirect(CARETAKERS_PATH);
}

/** Invite a caretaker: a code for the chosen kos, then its page. */
export async function createCaretakerInviteAction(_: CaretakerFormState, form: FormData): Promise<CaretakerFormState> {
  const actor = await requireRole("owner");
  let inviteId: string;
  try {
    ({ inviteId } = await createCaretakerInvite(actor, text(form.get("kosId"))));
  } catch (error) {
    return { refusal: refusalData(error, "invite") };
  }
  revalidatePath("/owner", "layout");
  redirect(invitePath(inviteId));
}
