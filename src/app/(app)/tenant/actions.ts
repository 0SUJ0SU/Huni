"use server";

import { revalidatePath } from "next/cache";
import type { RefusalData } from "@/i18n/refusal";
import { text } from "@/server/auth/form-input";
import { requireRole } from "@/server/auth/require-role";
import { saveEmergencyContact } from "@/server/profiles/emergency";
import { refusalData } from "@/server/refusal-data";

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
