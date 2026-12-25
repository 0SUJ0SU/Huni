import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { JoinScreen } from "./_ui/join-screen";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("join");
  return { title: t("title") };
}

/** Join with a code typed or scanned here (Join and JoinCaretaker boards). */
export default function JoinPage() {
  return <JoinScreen />;
}
