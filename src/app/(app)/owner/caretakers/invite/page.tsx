import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { ScreenHeader } from "@/components/screen-header";
import { requireRole } from "@/server/auth/require-role";
import { currentKosChoice } from "@/server/kos/selection";
import { KOS_LIST_PATH } from "../../kos/paths";
import { CARETAKERS_PATH } from "../paths";
import { InviteCaretakerForm } from "./invite-caretaker-form";

/** Invite a caretaker: pick the kos, starting from the one selected, then make the code. Its page has the code card. */
export default async function InviteCaretakerPage() {
  const actor = await requireRole("owner");
  const [t, tCommon, choice] = await Promise.all([getTranslations("owner.caretakers"), getTranslations("common.button"), currentKosChoice(actor)]);
  const kos = choice.options.map(({ id, name }) => ({ id, name }));
  if (kos.length === 0) redirect(KOS_LIST_PATH);
  const initial = kos.find((k) => k.id === choice.selected)?.id ?? kos[0]!.id;
  return (
    <div className="flex flex-col gap-6">
      <ScreenHeader variant="sub" title={t("invite")} backHref={CARETAKERS_PATH} backLabel={tCommon("back")} />
      <InviteCaretakerForm kos={kos} initial={initial} />
    </div>
  );
}
