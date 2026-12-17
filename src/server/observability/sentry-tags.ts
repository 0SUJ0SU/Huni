import "server-only";
import { createHash } from "node:crypto";
import * as Sentry from "@sentry/nextjs";
import type { Actor } from "../permissions/can";

/** Org ids never go to Sentry as they are. A short one-way hash still groups events by org. */
export function hashOrgId(orgId: string): string {
  return createHash("sha256").update(orgId).digest("hex").slice(0, 16);
}

export function actorTags(actor: Pick<Actor, "role" | "isDemo" | "orgId">): Record<string, string> {
  return { role: actor.role, is_demo: String(actor.isDemo), org: hashOrgId(actor.orgId) };
}

/** Tags every event from the rest of this request with the member's role, demo flag and org hash. */
export function tagSentryActor(actor: Actor): void {
  Sentry.getIsolationScope().setTags(actorTags(actor));
}
