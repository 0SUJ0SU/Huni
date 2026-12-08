import { Building } from "lucide-react";
import { getTranslations } from "next-intl/server";
import { requireRole } from "@/server/auth/require-role";

import { EmptyTab } from "../../../_shell/tab-page";

export default async function TenantKos() {
  await requireRole("tenant");

  const t = await getTranslations("shell");
  return <EmptyTab title={t("tabs.kos")} icon={Building} emptyTitle={t("empty.tenantKos.title")} emptyText={t("empty.tenantKos.text")} />;
}
