import { requireRole } from "@/server/auth/require-role";
import { InboxView } from "../../_shell/inbox-view";

export default async function CaretakerInboxPage({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  await requireRole("caretaker");
  return <InboxView role="caretaker" tab={(await searchParams).tab} />;
}
