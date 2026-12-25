import { ReceiptText } from "lucide-react";
import { getTranslations } from "next-intl/server";
import { requireTabTenant } from "../../tab-actor";

import { EmptyTab } from "../../../_shell/tab-page";

export default async function TenantBills() {
  await requireTabTenant();

  const t = await getTranslations("shell");
  return <EmptyTab title={t("tabs.bills")} icon={ReceiptText} emptyTitle={t("empty.tenantBills.title")} emptyText={t("empty.tenantBills.text")} />;
}
