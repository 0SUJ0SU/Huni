import { ROLE_HOME } from "@/server/auth/paths";
import { requireRole } from "@/server/auth/require-role";
import { OpenCheck } from "../../../../_checks/pages";
import { CareNotAllowed } from "../../../not-allowed";
import { CARE_ROOMS_PATH } from "../../../paths";

/** A caretaker doing a check-in, back to Today, or a check-out, back to Rooms, as the boards have it. */
export default async function CareCheckPage({ params }: { params: Promise<{ occupancyId: string; check: string }> }) {
  const actor = await requireRole("caretaker");
  const { occupancyId, check } = await params;
  return (
    <OpenCheck
      actor={actor}
      base="/caretaker"
      occupancyId={occupancyId}
      segment={check}
      back={({ kind }) => (kind === "move_in" ? ROLE_HOME.caretaker : CARE_ROOMS_PATH)}
      notAllowed={<CareNotAllowed actor={actor} />}
    />
  );
}
