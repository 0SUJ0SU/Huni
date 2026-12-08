import { requireRole } from "@/server/auth/require-role";
import { CareNoKos } from "../../../_shell/care-no-kos";
import { RoomsPage } from "../../../_shell/rooms-page";

export default async function CaretakerRooms() {
  const actor = await requireRole("caretaker");
  return <RoomsPage actor={actor} noKos={<CareNoKos ownerName={actor.ownerName} />} />;
}
