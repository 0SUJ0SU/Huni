"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import type { KosTimeZone } from "@/i18n/format";
import type { RefusalData } from "@/i18n/refusal";
import { text } from "@/server/auth/form-input";
import { requireRole } from "@/server/auth/require-role";
import { archiveKos, createKos, type KosDetails, restoreKos, updateKos } from "@/server/kos/kos";
import { refusalData } from "@/server/refusal-data";
import { KOS_LIST_PATH, kosPath } from "./paths";

export type KosFormState = { refusal?: RefusalData };

/** The writer checks every field. A notice period that isn't a whole number reaches it as NaN, which it refuses. */
function readDetails(form: FormData): KosDetails {
  const notice = text(form.get("noticePeriodDays")).trim();
  return {
    name: text(form.get("name")),
    address: text(form.get("address")),
    timeZone: text(form.get("timeZone")) as KosTimeZone,
    noticePeriodDays: /^\d{1,3}$/.test(notice) ? Number(notice) : Number.NaN,
  };
}

/** Add a kos, then back to Your kos with it in the list. */
export async function addKos(_: KosFormState, form: FormData): Promise<KosFormState> {
  const actor = await requireRole("owner");
  try {
    await createKos(actor, readDetails(form));
  } catch (error) {
    return { refusal: refusalData(error, "kos") };
  }
  revalidatePath("/owner", "layout");
  redirect(KOS_LIST_PATH);
}

/** Kos detail's Save, then back to Your kos. */
export async function saveKos(kosId: string, _: KosFormState, form: FormData): Promise<KosFormState> {
  const actor = await requireRole("owner");
  try {
    await updateKos(actor, kosId, readDetails(form));
  } catch (error) {
    return { refusal: refusalData(error, "kos") };
  }
  revalidatePath("/owner", "layout");
  redirect(KOS_LIST_PATH);
}

/** Archive kos, confirmed in a sheet. Refused while anyone lives there or is moving in. */
export async function archiveKosAction(kosId: string): Promise<KosFormState> {
  const actor = await requireRole("owner");
  try {
    await archiveKos(actor, kosId);
  } catch (error) {
    return { refusal: refusalData(error, "kos") };
  }
  revalidatePath("/owner", "layout");
  redirect(KOS_LIST_PATH);
}

/** Restore kos: it comes back with its rooms, and opens as an active kos. */
export async function restoreKosAction(kosId: string): Promise<KosFormState> {
  const actor = await requireRole("owner");
  try {
    await restoreKos(actor, kosId);
  } catch (error) {
    return { refusal: refusalData(error, "kos") };
  }
  revalidatePath("/owner", "layout");
  redirect(kosPath(kosId));
}
