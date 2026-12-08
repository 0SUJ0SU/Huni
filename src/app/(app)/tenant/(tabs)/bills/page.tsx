import { Receipt } from "lucide-react";
import { getTranslations } from "next-intl/server";
import { requireRole } from "@/server/auth/require-role";

import { EmptyTab } from "../../../_shell/tab-page";

export default async function TenantBills() {
  await requireRole("tenant");

  const t = await getTranslations("shell");
  return <EmptyTab title={t("tabs.bills")} icon={Receipt} emptyTitle={t("empty.tenantBills.title")} emptyText={t("empty.tenantBills.text")} />;
}
