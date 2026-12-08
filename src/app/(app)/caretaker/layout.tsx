import type { ReactNode } from "react";
import { requireRole } from "@/server/auth/require-role";
import { RoleMain } from "../_shell/frames";

/** Every caretaker page: anyone signed in with another role goes to their own home. */
export default async function CaretakerLayout({ children }: { children: ReactNode }) {
  await requireRole("caretaker");
  return <RoleMain>{children}</RoleMain>;
}
