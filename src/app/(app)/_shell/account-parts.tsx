"use client";

import { ArrowLeftRight } from "lucide-react";
import { useTranslations } from "next-intl";
import { useActionState, useId, useState, useTransition } from "react";
import { Button } from "@/components/button";
import { Card } from "@/components/card";
import { InlineErrorRow } from "@/components/inline-error-row";
import { ListRow } from "@/components/list-row";
import { ROLE_ICONS } from "@/components/role-icons";
import { SegmentedChoice } from "@/components/segmented-control";
import { Sheet } from "@/components/sheet";
import { TextField } from "@/components/text-field";
import type { Role } from "@/server/auth/roles";
import { NAME_MAX } from "@/server/auth/form-input";
import { applyThemePreference, type ThemePreference } from "@/theme/theme";
import { choosePlace } from "../../(onboarding)/onboarding-actions";
import { type DemoState, seeDemoAs } from "../../demo-actions";
import { type NameState, saveName, saveTheme } from "../shell-actions";

/** The Name row. It opens a sheet with the field and Save. */
export function NameRow({ name }: { name: string }) {
  const t = useTranslations("shell.accountPage");
  const [open, setOpen] = useState(false);
  const heading = useId();
  const [state, action, pending] = useActionState<NameState, FormData>(saveName, {});
  const [value, setValue] = useState(name);
  // A new save closes the sheet. The action revalidates, so the row shows the new name.
  const [seen, setSeen] = useState(state.saved);
  if (state.saved !== seen) {
    setSeen(state.saved);
    setOpen(false);
  }

  return (
    <>
      <ListRow title={t("name")} secondary={name} chevron button={{ onClick: () => { setValue(name); setOpen(true); }, "aria-haspopup": "dialog" }} />
      <Sheet open={open} onClose={() => setOpen(false)} labelledBy={heading}>
        <h2 id={heading} className="px-1 font-display text-sheet">
          {t("editName")}
        </h2>
        <form action={action} noValidate className="flex flex-col gap-7">
          <TextField
            name="name"
            label={t("name")}
            autoComplete="name"
            autoCapitalize="words"
            enterKeyHint="done"
            maxLength={NAME_MAX}
            value={value}
            onChange={(event) => setValue(event.target.value)}
            error={state.error ? t(state.error) : undefined}
            autoFocus
          />
          <div className="flex flex-col gap-2">
            <Button type="submit" block pending={pending}>
              {t("save")}
            </Button>
            <Button variant="white" edge block onClick={() => setOpen(false)}>
              {t("cancel")}
            </Button>
          </div>
        </form>
      </Sheet>
    </>
  );
}

/** Theme (Me board): Light, Dark, Match phone. Applies at once, then saves, and goes back if the save fails. */
export function ThemeSetting({ initial }: { initial: ThemePreference }) {
  const t = useTranslations("shell.accountPage");
  const [value, setValue] = useState(initial);
  const [, startTransition] = useTransition();
  const name = useId();
  const choose = (next: ThemePreference) => {
    const previous = value;
    setValue(next);
    applyThemePreference(next);
    startTransition(async () => {
      const { ok } = await saveTheme(next);
      if (!ok) {
        setValue(previous);
        applyThemePreference(previous);
      }
    });
  };
  return (
    <div className="flex flex-col gap-3 px-5 py-4 not-first:border-t not-first:border-hairline">
      <span aria-hidden="true" className="font-medium text-ink">
        {t("theme")}
      </span>
      <SegmentedChoice
        legend={t("theme")}
        name={name}
        value={value}
        onChange={choose}
        options={[
          { value: "light", label: t("themes.light") },
          { value: "dark", label: t("themes.dark") },
          { value: "system", label: t("themes.system") },
        ]}
      />
    </div>
  );
}

export type PlaceChoice = { orgId: string; title: string; secondary: string; role: Role; current: boolean };

/** "Switch place": a row that opens a sheet with the other places. Each place opens its role's home. */
export function SwitchPlace({ places, detail }: { places: PlaceChoice[]; detail: string }) {
  const t = useTranslations("shell.accountPage");
  const [open, setOpen] = useState(false);
  const heading = useId();
  return (
    <>
      <ListRow icon={ArrowLeftRight} title={t("switchPlace")} secondary={detail} chevron button={{ onClick: () => setOpen(true), "aria-haspopup": "dialog" }} />
      <Sheet open={open} onClose={() => setOpen(false)} labelledBy={heading}>
        <h2 id={heading} className="px-1 font-display text-sheet">
          {t("switchPlace")}
        </h2>
        <form action={choosePlace} className="rounded-xl bg-surface-inset">
          {places.map((place) => (
            <ListRow
              key={place.orgId}
              icon={ROLE_ICONS[place.role]}
              title={place.title}
              secondary={place.secondary}
              value={place.current ? t("current") : undefined}
              chevron={!place.current}
              button={place.current ? { "aria-disabled": true, "aria-current": "true" } : { type: "submit", name: "orgId", value: place.orgId }}
            />
          ))}
        </form>
      </Sheet>
    </>
  );
}

/**
 * "See this demo as" (demo users only): a row for each of the other two
 * roles. The tapped row breathes while the switch happens, and every row
 * ignores taps until it's done. A failure adds an error row with Try again.
 */
export function SeeDemoAs({ roles, labels }: { roles: Role[]; labels: Record<Role, string> }) {
  const t = useTranslations("auth.demo.errors");
  const tButton = useTranslations("common.button");
  const [state, action, pending] = useActionState<DemoState, FormData>(seeDemoAs, {});
  const [tapped, setTapped] = useState<string | null>(null);
  const ignore = pending ? (event: { preventDefault(): void }) => event.preventDefault() : undefined;
  return (
    <form
      action={(form) => {
        setTapped(String(form.get("role")));
        action(form);
      }}
    >
      <Card>
        {roles.map((role) => (
          <ListRow
            key={role}
            icon={ROLE_ICONS[role]}
            title={labels[role]}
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
            title={t("title")}
            message={t(state.error)}
            retry={
              <Button type="submit" variant="row" name="role" value={state.role ?? tapped ?? roles[0]}>
                {tButton("tryAgain")}
              </Button>
            }
          />
        )}
      </Card>
    </form>
  );
}
