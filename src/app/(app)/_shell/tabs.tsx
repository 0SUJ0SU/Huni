import { Banknote, Building, DoorClosed, House, Megaphone, ReceiptText, Sun, Wrench } from "lucide-react";
import { getTranslations } from "next-intl/server";
import { Icon } from "@/components/icon";
import type { Tab } from "@/components/tab-bar";
import { ROLE_HOME } from "@/server/auth/paths";
import type { Role } from "@/server/auth/roles";

/** Each role's four tabs. */
export async function roleTabs(role: Role): Promise<Tab[]> {
  const t = await getTranslations("shell.tabs");
  const home = ROLE_HOME[role];
  const tab = (path: string, label: string, icon: typeof House): Tab => ({ href: path ? `${home}/${path}` : home, label, icon: <Icon icon={icon} /> });
  switch (role) {
    case "tenant":
      return [tab("", t("home"), House), tab("bills", t("bills"), ReceiptText), tab("board", t("board"), Megaphone), tab("kos", t("kos"), Building)];
    case "owner":
      return [tab("", t("home"), House), tab("money", t("money"), Banknote), tab("rooms", t("rooms"), DoorClosed), tab("board", t("board"), Megaphone)];
    case "caretaker":
      return [tab("", t("today"), Sun), tab("requests", t("requests"), Wrench), tab("rooms", t("rooms"), DoorClosed), tab("board", t("board"), Megaphone)];
  }
}
