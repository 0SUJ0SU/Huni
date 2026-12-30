"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import type { RefusalData } from "@/i18n/refusal";
import { ROLE_HOME } from "@/server/auth/paths";
import { memberHome, requireMember } from "@/server/auth/session";
import { addCheckArea, type CheckKind, finishCheck, removeCheckArea, setCheckKeys, startCheck, updateCheckItem } from "@/server/checks/checks";
import { checkDetail } from "@/server/checks/read";
import type { Actor } from "@/server/permissions/can";
import { refusalData } from "@/server/refusal-data";
import { CARE_ROOMS_PATH } from "../caretaker/paths";
import { roomPath } from "../owner/rooms/paths";

export type CheckState = { refusal?: RefusalData };

/** Owners and caretakers do checks. The writers check the kos. */
async function performer(): Promise<Actor> {
  const actor = await requireMember();
  if (actor.role === "tenant") redirect(memberHome(actor));
  return actor;
}

/**
 * Runs a writer and reloads the page either way. When someone else has
 * finished the check meanwhile, the page then opens the finished one.
 */
async function write(work: (actor: Actor) => Promise<unknown>): Promise<CheckState> {
  const actor = await performer();
  let state: CheckState = {};
  try {
    await work(actor);
  } catch (error) {
    state = { refusal: refusalData(error, "checks") };
  }
  revalidatePath(ROLE_HOME[actor.role], "layout");
  return state;
}

export type Started = { checkId: string; ids: Record<string, string>; refusal?: undefined } | { refusal: RefusalData };

/** Starts the check, or finds the one already started, with each default area's id. */
export async function startRoomCheck(occupancyId: string, kind: CheckKind): Promise<Started> {
  const actor = await performer();
  try {
    const { checkId } = await startCheck(actor, occupancyId, kind);
    const { areas } = await checkDetail(actor, checkId);
    return { checkId, ids: Object.fromEntries(areas.filter((a) => !a.custom).map((a) => [a.area, a.id])) };
  } catch (error) {
    return { refusal: refusalData(error, "checks") };
  }
}

export async function saveArea(itemId: string, input: { note: string; flagged: boolean }): Promise<CheckState> {
  return write((actor) => updateCheckItem(actor, itemId, input));
}

export async function addArea(checkId: string, area: string): Promise<CheckState> {
  return write((actor) => addCheckArea(actor, checkId, area));
}

export async function removeArea(itemId: string): Promise<CheckState> {
  return write((actor) => removeCheckArea(actor, itemId));
}

export async function saveKeys(checkId: string, keysCount: number): Promise<CheckState> {
  return write((actor) => setCheckKeys(actor, checkId, keysCount));
}

/** Finishes the check, then goes back to where it was opened: the room for owners, Today or Rooms for caretakers. */
export async function finish(input: { checkId: string; roomId: string; kind: CheckKind; keysCount: number }): Promise<CheckState> {
  const actor = await performer();
  try {
    await finishCheck(actor, input.checkId, { keysCount: input.keysCount });
  } catch (error) {
    revalidatePath(ROLE_HOME[actor.role], "layout");
    return { refusal: refusalData(error, "checks") };
  }
  revalidatePath(ROLE_HOME[actor.role], "layout");
  redirect(actor.role === "owner" ? roomPath(input.roomId) : input.kind === "move_in" ? ROLE_HOME.caretaker : CARE_ROOMS_PATH);
}
