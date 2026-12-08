import { requireRole } from "@/server/auth/require-role";
import { AccountView } from "../../_shell/account-view";

export default async function TenantAccountPage() {
  return <AccountView actor={await requireRole("tenant")} />;
}
