import { requireRole } from "@/server/auth/require-role";
import { FinishedCheck } from "../../../_checks/pages";
import { roomPath } from "../../_rooms/paths";

/** A finished check, opened from Condition photos on the room. */
export default async function TenantFinishedCheck({ params }: { params: Promise<{ checkId: string }> }) {
  const actor = await requireRole("tenant");
  const { checkId } = await params;
  return <FinishedCheck actor={actor} checkId={checkId} back={roomPath} />;
}
