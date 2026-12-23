import { requireRole } from "@/server/auth/require-role";
import { AccountView } from "../../_shell/account-view";
import { OwnerAccountSections } from "./owner-sections";

export default async function OwnerAccountPage() {
  const actor = await requireRole("owner");
  return <AccountView actor={actor} roleSections={<OwnerAccountSections actor={actor} />} />;
}
