import "server-only";
import { redirect } from "next/navigation";
import { ROLE_HOME } from "@/server/auth/paths";
import { requireRole } from "@/server/auth/require-role";
import type { Actor } from "@/server/permissions/can";

/** The actor for Bills, Board and Kos. After moving out only Home is left. */
export async function requireTabTenant(): Promise<Actor> {
  const actor = await requireRole("tenant");
  if (actor.tenantState === "former") redirect(ROLE_HOME.tenant);
  return actor;
}
