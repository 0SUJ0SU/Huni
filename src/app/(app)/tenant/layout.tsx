import type { ReactNode } from "react";
import { requireRole } from "@/server/auth/require-role";
import { RoleMain } from "../_shell/frames";

/** Every tenant page: anyone signed in with another role goes to their own home. */
export default async function TenantLayout({ children }: { children: ReactNode }) {
  await requireRole("tenant");
  return <RoleMain>{children}</RoleMain>;
}
