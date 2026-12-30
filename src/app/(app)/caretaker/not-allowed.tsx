import { getTranslations } from "next-intl/server";
import { ScreenHeader } from "@/components/screen-header";
import type { Actor } from "@/server/permissions/can";
import { NotAllowedCard } from "../_shell/states";
import { CARE_ROOMS_PATH } from "./paths";

/** A room or check in a kos this caretaker isn't given, naming the owner to ask. */
export async function CareNotAllowed({ actor }: { actor: Actor }) {
  const [t, tCommon] = await Promise.all([getTranslations("shell.notAllowed"), getTranslations("common.button")]);
  const owner = actor.ownerName;
  return (
    <>
      <ScreenHeader variant="sub" title={t("page")} backHref={CARE_ROOMS_PATH} backLabel={tCommon("back")} />
      <NotAllowedCard title={owner ? t("kosTitle", { owner }) : t("kosTitleNoName")} reason={owner ? t("kosText", { owner }) : t("kosTextNoName")} />
    </>
  );
}
