import "server-only";
import { eq } from "drizzle-orm";
import { parsePhone } from "@/lib/phone";
import { memberProfile } from "../db/schema/huni";
import { withOrg } from "../db/with-org";
import { assertCan } from "../errors";
import { invalid, optionalText, requiredText } from "../input";
import type { Actor } from "../permissions/can";
import { EMERGENCY_NAME_MAX, EMERGENCY_RELATION_MAX } from "./limits";

/** Saves the signed-in person's own emergency contact. It needs a name and a phone, or nobody could call. */
export async function saveEmergencyContact(actor: Actor, input: { name: string; relation: string; phone: string }): Promise<void> {
  assertCan(actor, "profile.update", undefined, { memberId: actor.memberId });
  const emergencyName = requiredText(input.name, EMERGENCY_NAME_MAX, "emergencyName");
  const emergencyRelation = optionalText(input.relation, EMERGENCY_RELATION_MAX, "emergencyRelation");
  const emergencyPhone = parsePhone(input.phone);
  if (!emergencyPhone) throw invalid("emergencyPhone");
  await withOrg({ orgId: actor.orgId, userId: actor.userId }, (tx) =>
    tx.update(memberProfile).set({ emergencyName, emergencyRelation, emergencyPhone }).where(eq(memberProfile.memberId, actor.memberId)),
  );
}
