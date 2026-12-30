"use client";

import { useTranslations } from "next-intl";
import { ListRow } from "@/components/list-row";
import { SearchedRows } from "@/components/searched-rows";

export type TenantListRow = { id: string; name: string; room: string; secondary: string; value?: string; href: string };

export function TenantList({ rows }: { rows: TenantListRow[] }) {
  const t = useTranslations("owner.tenants");
  return (
    <SearchedRows rows={rows} label={t("search")} noMatch={(query) => t("noMatch", { query })}>
      {(r) => <ListRow key={r.id} title={r.name} secondary={r.secondary} value={r.value} href={r.href} />}
    </SearchedRows>
  );
}
