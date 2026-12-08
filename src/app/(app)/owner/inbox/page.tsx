import { requireRole } from "@/server/auth/require-role";
import { InboxView } from "../../_shell/inbox-view";

export default async function OwnerInboxPage({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  await requireRole("owner");
  return <InboxView role="owner" tab={(await searchParams).tab} />;
}
