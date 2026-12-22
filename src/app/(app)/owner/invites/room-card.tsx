import { DoorClosed } from "lucide-react";
import { useTranslations } from "next-intl";
import { Card } from "@/components/card";
import { ListRow } from "@/components/list-row";
import { formatRupiah } from "@/i18n/format";

/** The room a tenant code is for (OwnerInviteTenant): "Room 3D", "Standard, floor 3", its price for new tenants. */
export function InviteRoomCard({ name, typeName, groupLabel, price }: { name: string; typeName: string; groupLabel: string | null; price: number | null }) {
  const t = useTranslations("owner.invites");
  const floor = groupLabel ? groupLabel.charAt(0).toLocaleLowerCase("en") + groupLabel.slice(1) : null;
  return (
    <Card>
      <ListRow
        icon={DoorClosed}
        title={t("room", { name })}
        secondary={floor ? t("typeFloor", { type: typeName, floor }) : typeName}
        amount={price === null ? undefined : formatRupiah(price)}
      />
    </Card>
  );
}
