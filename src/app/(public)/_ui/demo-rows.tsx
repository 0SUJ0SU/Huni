"use client";

import { useTranslations } from "next-intl";
import { useActionState, useState } from "react";
import { Button } from "@/components/button";
import { Card } from "@/components/card";
import { InlineErrorRow } from "@/components/inline-error-row";
import { ListRow } from "@/components/list-row";
import { ROLE_ICONS } from "@/components/role-icons";
import { Section } from "@/components/section";
import { type DemoState, tryDemo } from "../../demo-actions";

export const DEMO_ROLES = ["tenant", "owner", "caretaker"] as const;
export type DemoRoleRow = (typeof DEMO_ROLES)[number];

/**
 * "Try the demo" (or "Continue your demo"): one row per role, each a submit
 * button carrying the role. The tapped row breathes while the demo opens and
 * every row ignores taps until it has; a refused launch adds an error row
 * with Try again for the same role (spec section 11).
 */
export function DemoRows({ heading, riseStep, next }: { heading: "tryTitle" | "continueTitle"; riseStep?: number; next?: string }) {
  const t = useTranslations("auth.demo");
  const tButton = useTranslations("common.button");
  const [state, action, pending] = useActionState<DemoState, FormData>(tryDemo, {});
  const [tapped, setTapped] = useState<string | null>(null);
  const ignore = pending ? (event: { preventDefault(): void }) => event.preventDefault() : undefined;

  return (
    <form
      action={(form) => {
        setTapped(String(form.get("role")));
        action(form);
      }}
      data-intro-rise={riseStep}
    >
      {next !== undefined && <input type="hidden" name="next" value={next} />}
      <Section title={t(heading)}>
        <Card>
          {DEMO_ROLES.map((role) => (
            <ListRow
              key={role}
              icon={ROLE_ICONS[role]}
              title={t(role)}
              secondary={t(`${role}Detail`)}
              chevron
              className={pending && tapped === role ? "motion-breath" : undefined}
              button={{
                type: "submit",
                name: "role",
                value: role,
                "aria-busy": (pending && tapped === role) || undefined,
                "aria-disabled": pending || undefined,
                onClick: ignore,
              }}
            />
          ))}
          {state.error && !pending && (
            <InlineErrorRow
              title={t("errors.title")}
              message={t(`errors.${state.error}`)}
              retry={
                <Button type="submit" variant="row" name="role" value={state.role ?? tapped ?? "tenant"}>
                  {tButton("tryAgain")}
                </Button>
              }
            />
          )}
        </Card>
      </Section>
    </form>
  );
}
