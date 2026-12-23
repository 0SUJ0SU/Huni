"use client";

import { Search } from "lucide-react";
import { useTranslations } from "next-intl";
import { useId, useState } from "react";
import { Card } from "@/components/card";
import { Icon } from "@/components/icon";
import { ListRow } from "@/components/list-row";

export type TenantListRow = { id: string; name: string; room: string; secondary: string; value?: string; href: string };

/** The search field (OwnerTenants), then the rows that match by name or room, as typed. */
export function TenantList({ rows }: { rows: TenantListRow[] }) {
  const t = useTranslations("owner.tenants");
  const id = useId();
  const [query, setQuery] = useState("");
  const q = query.trim().toLocaleLowerCase("id");
  const shown = q ? rows.filter((r) => r.name.toLocaleLowerCase("id").includes(q) || r.room.toLocaleLowerCase("id").includes(q)) : rows;
  return (
    <>
      <div className="relative">
        <label htmlFor={id} className="sr-only">
          {t("search")}
        </label>
        <Icon icon={Search} className="pointer-events-none absolute top-1/2 left-4 -translate-y-1/2 text-ink-muted" />
        <input
          id={id}
          type="search"
          autoComplete="off"
          placeholder={t("search")}
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          className="block min-h-field w-full rounded-md bg-surface py-3.5 pr-4 pl-12 text-body text-ink shadow-[inset_0_0_0_1px_var(--control-line)] outline-offset-2 placeholder:text-ink-muted"
        />
      </div>
      {shown.length > 0 ? (
        <Card>
          {shown.map((r) => (
            <ListRow key={r.id} title={r.name} secondary={r.secondary} value={r.value} href={r.href} />
          ))}
        </Card>
      ) : (
        <p role="status" className="px-1 text-body text-ink-muted">
          {t("noMatch", { query: query.trim() })}
        </p>
      )}
    </>
  );
}
