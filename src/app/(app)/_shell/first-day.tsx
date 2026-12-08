import { Check } from "lucide-react";
import { useTranslations } from "next-intl";
import { Card } from "@/components/card";
import { Icon } from "@/components/icon";
import { ListRow } from "@/components/list-row";
import { Section } from "@/components/section";

/**
 * Owner Home's first-day list (StatesOwner board, "New owner, first day"):
 * five steps, "Add your kos" already done. Done is a filled circle with a
 * tick and the word "Done" for screen readers; the rest show their number.
 * The steps' own screens arrive in later phases, so no step has a button yet.
 */
export function FirstDayList({ kosName }: { kosName: string }) {
  const t = useTranslations("shell.firstDay");
  const steps = [
    { key: "rooms", title: t("rooms"), secondary: t("roomsDetail") },
    { key: "billing", title: t("billing"), secondary: t("billingDetail") },
    { key: "tenants", title: t("tenants"), secondary: t("tenantsDetail") },
    { key: "caretaker", title: t("caretaker"), secondary: t("caretakerDetail") },
  ];
  const circle = "flex size-7 flex-none items-center justify-center rounded-full text-caption font-semibold";
  return (
    <Section title={t("title")}>
      <Card>
        <ListRow
              leading={
                <span className={`${circle} bg-action text-on-action`}>
                  <Icon icon={Check} size={16} />
                  <span className="sr-only">{t("done")}</span>
                </span>
              }
              title={t("kos")}
              secondary={kosName}
            />
          {steps.map((step, i) => (
              <ListRow
                key={step.key}
                leading={
                  <span className={`${circle} bg-surface-sunken text-ink-2`}>
                    <span aria-hidden="true">{i + 2}</span>
                    <span className="sr-only">{t("step", { n: i + 2 })}</span>
                  </span>
                }
                title={step.title}
                secondary={step.secondary}
              />
          ))}
      </Card>
    </Section>
  );
}
