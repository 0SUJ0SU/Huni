import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { JoinScreen } from "../_ui/join-screen";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("join");
  return { title: t("title") };
}

/** Where an invite's link and QR code open: Join with the code filled in, or JoinSignedOut. */
export default async function JoinWithCodePage({ params }: { params: Promise<{ code: string }> }) {
  return <JoinScreen code={(await params).code} />;
}
