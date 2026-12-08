import { Megaphone } from "lucide-react";
import { getTranslations } from "next-intl/server";
import { requireRole } from "@/server/auth/require-role";

import { EmptyTab } from "../../../_shell/tab-page";

export default async function TenantBoard() {
  await requireRole("tenant");

  const t = await getTranslations("shell");
  return <EmptyTab title={t("tabs.board")} icon={Megaphone} emptyTitle={t("empty.tenantBoard.title")} emptyText={t("empty.tenantBoard.text")} />;
}
