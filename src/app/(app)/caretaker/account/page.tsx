import { requireRole } from "@/server/auth/require-role";
import { AccountView } from "../../_shell/account-view";

export default async function CaretakerAccountPage() {
  return <AccountView actor={await requireRole("caretaker")} />;
}
