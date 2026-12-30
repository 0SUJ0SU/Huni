import { requireRole } from "@/server/auth/require-role";
import { InboxView } from "../../_shell/inbox-view";

export default async function TenantInboxPage({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  const actor = await requireRole("tenant");
  return <InboxView actor={actor} tab={(await searchParams).tab} />;
}
