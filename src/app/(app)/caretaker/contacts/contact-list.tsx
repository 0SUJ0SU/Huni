"use client";

import { useTranslations } from "next-intl";
import { CallLink } from "@/components/call-link";
import { ListRow } from "@/components/list-row";
import { SearchedRows } from "@/components/searched-rows";

export type ContactRow = { id: string; name: string; room: string; phone: string | null; line: string };

export function ContactList({ rows }: { rows: ContactRow[] }) {
  const t = useTranslations("caretaker.contacts");
  return (
    <SearchedRows rows={rows} label={t("search")} noMatch={(query) => t("noMatch", { query })}>
      {(r) => (
        <ListRow
          key={r.id}
          title={r.name}
          secondary={r.line}
          action={r.phone ? <CallLink phone={r.phone} label={t("callName", { name: r.name })} text={t("call")} /> : undefined}
        />
      )}
    </SearchedRows>
  );
}
