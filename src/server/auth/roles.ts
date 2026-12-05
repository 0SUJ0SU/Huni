import { createAccessControl } from "better-auth/plugins/access";
import { defaultStatements, memberAc, ownerAc } from "better-auth/plugins/organization/access";

/**
 * Organization plugin roles (spec section 7). Only `owner` may use the plugin's
 * member and invitation endpoints; caretakers and tenants get no plugin
 * permissions. What each role may do inside Huni is decided by `can()`, not here.
 */
export const ROLES = ["owner", "caretaker", "tenant"] as const;
export type Role = (typeof ROLES)[number];

export const ac = createAccessControl(defaultStatements);

export const roles = {
  owner: ac.newRole(ownerAc.statements),
  caretaker: ac.newRole(memberAc.statements),
  tenant: ac.newRole(memberAc.statements),
};

export function isRole(value: unknown): value is Role {
  return typeof value === "string" && (ROLES as readonly string[]).includes(value);
}
