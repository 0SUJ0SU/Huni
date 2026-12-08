import { DoorClosed } from "lucide-react";
import { getTranslations } from "next-intl/server";
import { Card } from "@/components/card";
import { ListRow } from "@/components/list-row";
import { Section } from "@/components/section";
import { requireRole } from "@/server/auth/require-role";
import { tenantRoom } from "@/server/shell/rooms";
import { FALLBACK_TIME_ZONE } from "../../_shell/defaults";
import { HomeHeader } from "../../_shell/home-header";

/** Tenant Home in Phase 0: the greeting and "Your room". */
export default async function TenantHome() {
  const actor = await requireRole("tenant");
  const [t, room] = await Promise.all([getTranslations("shell.tenantHome"), tenantRoom(actor)]);
  return (
    <>
      <HomeHeader role="tenant" timeZone={room?.timeZone ?? FALLBACK_TIME_ZONE} />
      {room && (
        <Section title={t("room")}>
          <Card>
            <ListRow icon={DoorClosed} title={t("roomTitle", { room: room.roomName })} secondary={room.kosName} />
          </Card>
        </Section>
      )}
    </>
  );
}
