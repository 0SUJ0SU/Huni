"use server";

import { revalidatePath } from "next/cache";
import type { RefusalData } from "@/i18n/refusal";
import { text } from "@/server/auth/form-input";
import { requireRole } from "@/server/auth/require-role";
import { saveEmergencyContact } from "@/server/profiles/emergency";
import { checkPhone, savePhone } from "@/server/profiles/phone";
import { refusalData } from "@/server/refusal-data";
import { type NameState, saveName } from "../shell-actions";

export type ProfileState = { name?: NonNullable<NameState["error"]>; refusal?: RefusalData; saved?: number };

/** Account: your name and phone. The phone is checked first, so a bad one doesn't leave half of it saved. */
export async function saveProfile(_: ProfileState, form: FormData): Promise<ProfileState> {
  const actor = await requireRole("tenant");
  try {
    const phone = checkPhone(text(form.get("phone")));
    const named = await saveName({}, form);
    if (named.error) return { name: named.error };
    await savePhone(actor, phone);
  } catch (error) {
    return { refusal: refusalData(error, "profile") };
  }
  revalidatePath("/tenant", "layout");
  return { saved: Date.now() };
}

export type EmergencyState = { refusal?: RefusalData; saved?: number };

export async function saveEmergency(_: EmergencyState, form: FormData): Promise<EmergencyState> {
  const actor = await requireRole("tenant");
  try {
    await saveEmergencyContact(actor, { name: text(form.get("name")), relation: text(form.get("relation")), phone: text(form.get("phone")) });
  } catch (error) {
    return { refusal: refusalData(error, "profile") };
  }
  revalidatePath("/tenant", "layout");
  return { saved: Date.now() };
}
