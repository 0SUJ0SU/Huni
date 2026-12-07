import { useTranslations } from "next-intl";
import { Card } from "@/components/card";
import { ListRow } from "@/components/list-row";
import { ROLE_ICONS } from "@/components/role-icons";
import { Section } from "@/components/section";

export const DEMO_ROLES = ["tenant", "owner", "caretaker"] as const;
export type DemoRoleRow = (typeof DEMO_ROLES)[number];

/**
 * "Try the demo" (or "Continue your demo"): one row per role, each a submit
 * button carrying the role. The form's action launches the demo (checkpoint 9).
 */
export function DemoRows({ heading, action, riseStep }: { heading: "tryTitle" | "continueTitle"; action?: (form: FormData) => void | Promise<void>; riseStep?: number }) {
  const t = useTranslations("auth.demo");
  return (
    <form action={action} data-intro-rise={riseStep}>
      <Section title={t(heading)}>
        <Card>
          {DEMO_ROLES.map((role) => (
            <ListRow
              key={role}
              icon={ROLE_ICONS[role]}
              title={t(role)}
              secondary={t(`${role}Detail`)}
              chevron
              button={{ type: action ? "submit" : "button", name: "role", value: role }}
            />
          ))}
        </Card>
      </Section>
    </form>
  );
}
