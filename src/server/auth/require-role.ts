import "server-only";
import { redirect } from "next/navigation";
import type { Actor } from "../permissions/can";
import type { Role } from "./roles";
import { memberHome, requireMember } from "./session";

/**
 * The actor for a role's pages (spec section 10, Role routing): anyone signed
 * in with another role is sent to their own home instead of an error.
 */
export async function requireRole(role: Role): Promise<Actor> {
  const actor = await requireMember();
  if (actor.role !== role) redirect(memberHome(actor));
  return actor;
}
