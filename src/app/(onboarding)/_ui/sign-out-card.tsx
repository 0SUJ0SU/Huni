import { LogOut } from "lucide-react";
import { useTranslations } from "next-intl";
import type { ReactNode } from "react";
import { Card } from "@/components/card";
import { ListRow } from "@/components/list-row";
import { signOut } from "../onboarding-actions";

/**
 * A card ending in the "Sign out" danger row. The card is the form, so the
 * rows stay direct children of the card and keep their dividers.
 */
export function SignOutCard({ children }: { children?: ReactNode }) {
  const t = useTranslations("onboarding");
  return (
    <form action={signOut}>
      <Card>
        {children}
        <ListRow icon={LogOut} title={t("signOut")} danger button={{ type: "submit" }} />
      </Card>
    </form>
  );
}
