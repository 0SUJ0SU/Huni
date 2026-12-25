import { Building } from "lucide-react";
import { getTranslations } from "next-intl/server";
import { requireTabTenant } from "../../tab-actor";

import { EmptyTab } from "../../../_shell/tab-page";

export default async function TenantKos() {
  await requireTabTenant();

  const t = await getTranslations("shell");
  return <EmptyTab title={t("tabs.kos")} icon={Building} emptyTitle={t("empty.tenantKos.title")} emptyText={t("empty.tenantKos.text")} />;
}
