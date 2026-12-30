import { requireRole } from "@/server/auth/require-role";
import { OpenCheck } from "../../../../_checks/pages";
import { roomPath } from "../../../rooms/paths";

/** An owner doing a check-in or check-out, opened from the room or To do. */
export default async function OwnerCheckPage({ params }: { params: Promise<{ occupancyId: string; check: string }> }) {
  const actor = await requireRole("owner");
  const { occupancyId, check } = await params;
  return <OpenCheck actor={actor} base="/owner" occupancyId={occupancyId} segment={check} back={({ roomId }) => roomPath(roomId)} />;
}
