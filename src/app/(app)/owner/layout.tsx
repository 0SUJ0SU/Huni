import type { ReactNode } from "react";
import { requireRole } from "@/server/auth/require-role";
import { RoleMain } from "../_shell/frames";

/** Every owner page: anyone signed in with another role goes to their own home. */
export default async function OwnerLayout({ children }: { children: ReactNode }) {
  await requireRole("owner");
  return <RoleMain>{children}</RoleMain>;
}
