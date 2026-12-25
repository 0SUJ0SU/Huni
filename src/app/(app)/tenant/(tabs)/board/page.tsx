import { Megaphone } from "lucide-react";
import { getTranslations } from "next-intl/server";
import { requireTabTenant } from "../../tab-actor";

import { EmptyTab } from "../../../_shell/tab-page";

export default async function TenantBoard() {
  await requireTabTenant();

  const t = await getTranslations("shell");
  return <EmptyTab title={t("tabs.board")} icon={Megaphone} emptyTitle={t("empty.tenantBoard.title")} emptyText={t("empty.tenantBoard.text")} />;
}
