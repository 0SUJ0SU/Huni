import { requireRole } from "@/server/auth/require-role";
import { RoomsPage } from "../../../_shell/rooms-page";

export default async function OwnerRooms() {
  return <RoomsPage actor={await requireRole("owner")} />;
}
