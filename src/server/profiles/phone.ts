import "server-only";
import { eq } from "drizzle-orm";
import { parsePhone } from "@/lib/phone";
import { memberProfile } from "../db/schema/huni";
import { withOrg } from "../db/with-org";
import { assertCan } from "../errors";
import { invalid } from "../input";
import type { Actor } from "../permissions/can";

/** A phone as it's stored, or refused. Joining needs one, so it can be changed but not cleared. */
export function checkPhone(input: string): string {
  const phone = parsePhone(input);
  if (!phone) throw invalid("phone");
  return phone;
}

/** Saves the signed-in person's own phone, in this org only. */
export async function savePhone(actor: Actor, input: string): Promise<void> {
  assertCan(actor, "profile.update", undefined, { memberId: actor.memberId });
  const phone = checkPhone(input);
  await withOrg({ orgId: actor.orgId, userId: actor.userId }, (tx) =>
    tx.update(memberProfile).set({ phone }).where(eq(memberProfile.memberId, actor.memberId)),
  );
}
