import { Bell, Book, SquarePlus } from "lucide-react";
import { useTranslations } from "next-intl";
import { Card } from "@/components/card";
import { ListRow } from "@/components/list-row";
import { Section } from "@/components/section";
import { StepDone, StepNumber } from "@/components/step-mark";
import type { EmergencyContact } from "@/server/tenants/stay";
import { EmergencyRow } from "./emergency-row";

/**
 * "Get set up". Before move-in it's two numbered steps (HomeBeforeMoveIn).
 * From the first day it has icons and two more rows (HomeFirstDay).
 * Notifications, the home screen and house rules have no button until the
 * phases that build them.
 */
export function SetUpList({ contact, numbered }: { contact: EmergencyContact | null; numbered: boolean }) {
  const t = useTranslations("tenant.home");
  const mark = contact ? <StepDone label={t("done")} /> : numbered ? <StepNumber n={1} label={t("step", { n: 1 })} /> : undefined;
  return (
    <Section title={t("setUp")}>
      <Card>
        {!numbered && <ListRow icon={Bell} title={t("notifications")} secondary={t("notificationsDetail")} />}
        {!numbered && <ListRow icon={SquarePlus} title={t("homeScreen")} />}
        <EmergencyRow contact={contact} leading={mark} />
        {numbered ? <ListRow leading={<StepNumber n={2} label={t("step", { n: 2 })} />} title={t("houseRules")} /> : <ListRow icon={Book} title={t("houseRules")} />}
      </Card>
    </Section>
  );
}
