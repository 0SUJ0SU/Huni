import { requireRole } from "@/server/auth/require-role";
import { FinishedCheck } from "../../../_checks/pages";
import { CareNotAllowed } from "../../not-allowed";
import { careRoomPath } from "../../paths";

/** A finished check, opened from Condition photos on the room. */
export default async function CareFinishedCheck({ params }: { params: Promise<{ checkId: string }> }) {
  const actor = await requireRole("caretaker");
  const { checkId } = await params;
  return <FinishedCheck actor={actor} checkId={checkId} back={careRoomPath} notAllowed={<CareNotAllowed actor={actor} />} />;
}
