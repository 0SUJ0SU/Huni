import { requireRole } from "@/server/auth/require-role";
import { InboxView } from "../../_shell/inbox-view";

export default async function TenantInboxPage({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  await requireRole("tenant");
  return <InboxView role="tenant" tab={(await searchParams).tab} />;
}
