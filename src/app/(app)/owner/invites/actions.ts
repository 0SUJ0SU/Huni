"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import type { RefusalData } from "@/i18n/refusal";
import { text } from "@/server/auth/form-input";
import { requireRole } from "@/server/auth/require-role";
import { createTenantInvite, regenerateInvite, revokeInvite } from "@/server/invites/invites";
import { inviteDetail } from "@/server/invites/read";
import { refusalData } from "@/server/refusal-data";
import { CARETAKERS_PATH } from "../caretakers/paths";
import { roomPath } from "../rooms/paths";
import { invitePath } from "./paths";

export type InviteFormState = { refusal?: RefusalData };

/** Invite a tenant: a code for the room and move-in date, then its page. */
export async function createTenantInviteAction(roomId: string, _: InviteFormState, form: FormData): Promise<InviteFormState> {
  const actor = await requireRole("owner");
  let inviteId: string;
  try {
    ({ inviteId } = await createTenantInvite(actor, roomId, { moveInOn: text(form.get("moveInOn")) }));
  } catch (error) {
    return { refusal: refusalData(error, "invite") };
  }
  revalidatePath("/owner", "layout");
  redirect(invitePath(inviteId));
}

/** "Make a new code", with the move-in date on the page. Opens the new code. */
export async function regenerateInviteAction(inviteId: string, _: InviteFormState, form: FormData): Promise<InviteFormState> {
  const actor = await requireRole("owner");
  const moveInOn = text(form.get("moveInOn"));
  let fresh: string;
  try {
    ({ inviteId: fresh } = await regenerateInvite(actor, inviteId, moveInOn ? { moveInOn } : {}));
  } catch (error) {
    return { refusal: refusalData(error, "invite") };
  }
  revalidatePath("/owner", "layout");
  redirect(invitePath(fresh));
}

/** Cancel code, then back to the room, or to Caretakers for a caretaker code. */
export async function revokeInviteAction(inviteId: string): Promise<InviteFormState> {
  const actor = await requireRole("owner");
  let roomId: string | null;
  try {
    roomId = (await inviteDetail(actor, inviteId)).room?.id ?? null;
    await revokeInvite(actor, inviteId);
  } catch (error) {
    return { refusal: refusalData(error, "invite") };
  }
  revalidatePath("/owner", "layout");
  redirect(roomId ? roomPath(roomId) : CARETAKERS_PATH);
}
