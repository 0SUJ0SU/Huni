import { useTranslations } from "next-intl";
import { Button } from "@/components/button";
import { Card } from "@/components/card";
import { ListRow } from "@/components/list-row";
import { Section } from "@/components/section";
import { StepDone, StepNumber } from "@/components/step-mark";
import type { FirstDayTicks } from "@/lib/first-day";

export type FirstDayLinks = { rooms: string; tenants: string; caretaker: string };

/**
 * Owner Home's first-day list (StatesOwner board, "New owner, first day"):
 * "Add your kos" done, then rooms, billing, tenants and a caretaker. A done
 * step has a filled tick and "Done" for screen readers. An open step shows its
 * number, and a button when its screen exists: Invite tenants only once there
 * are rooms, since a code needs one. Billing waits for Phase 2.
 */
export function FirstDayList({ kosName, ticks, links }: { kosName: string; ticks: FirstDayTicks; links: FirstDayLinks }) {
  const t = useTranslations("shell.firstDay");
  const steps = [
    { key: "rooms", title: t("rooms"), secondary: t("roomsDetail"), done: ticks.rooms, button: { label: t("add"), href: links.rooms } },
    { key: "billing", title: t("billing"), secondary: t("billingDetail"), done: false, button: null },
    {
      key: "tenants",
      title: t("tenants"),
      secondary: t("tenantsDetail"),
      done: ticks.tenants,
      button: ticks.rooms ? { label: t("invite"), href: links.tenants } : null,
    },
    { key: "caretaker", title: t("caretaker"), secondary: t("caretakerDetail"), done: ticks.caretaker, button: { label: t("invite"), href: links.caretaker } },
  ];
  return (
    <Section title={t("title")}>
      <Card>
        <ListRow leading={<StepDone label={t("done")} />} title={t("kos")} secondary={kosName} />
        {steps.map((step, i) => (
          <ListRow
            key={step.key}
            leading={
              step.done ? <StepDone label={t("done")} /> : <StepNumber n={i + 2} label={t("step", { n: i + 2 })} />
            }
            title={step.title}
            secondary={step.secondary}
            action={
              !step.done && step.button ? (
                <Button href={step.button.href} variant="row" aria-label={step.title}>
                  {step.button.label}
                </Button>
              ) : undefined
            }
          />
        ))}
      </Card>
    </Section>
  );
}
