import { ArrowLeft } from "lucide-react";
import { notFound } from "next/navigation";
import { getLocale, getTranslations } from "next-intl/server";
import { IconLink } from "@/components/icon-button";
import { QrCode } from "@/components/qr-code";
import { parseLocale } from "@/i18n/config";
import { formatDay } from "@/i18n/format";
import { todayIn } from "@/lib/dates";
import { requireRole } from "@/server/auth/require-role";
import { NotAllowed, NotFound } from "@/server/errors";
import { type InviteDetail, inviteDetail } from "@/server/invites/read";
import { requestOrigin } from "@/server/request-origin";
import { invitePath } from "../../paths";
import { AutoPrint } from "./auto-print";

/** A6 paper with no margin, and the page's own padding dropped, so the card fills the sheet. In millimetres, since CSS has no name for A6 and browsers skip the rule. */
const PRINT_CSS = "@page { size: 105mm 148mm; margin: 0 } @media print { main { padding: 0 !important } }";

/**
 * The printed invite (InvitePrint), A6 and light only, since it's paper: the
 * kos, the room or "Caretaker", the QR, the code, where to type it, and the
 * expiry. Only the card prints.
 */
export default async function PrintInvitePage({ params }: { params: Promise<{ inviteId: string }> }) {
  const actor = await requireRole("owner");
  const { inviteId } = await params;
  let invite: InviteDetail;
  try {
    invite = await inviteDetail(actor, inviteId);
  } catch (error) {
    if (error instanceof NotFound || error instanceof NotAllowed) notFound();
    throw error;
  }
  if (invite.state !== "open") notFound();
  const [t, tCommon, tBrand, locale, origin] = await Promise.all([
    getTranslations("owner.invites"),
    getTranslations("common.button"),
    getTranslations("common.brand"),
    getLocale().then(parseLocale),
    requestOrigin(),
  ]);
  const link = `${origin}/join/${encodeURIComponent(invite.code)}`;
  const site = `${origin.replace(/^https?:\/\//, "")}/join`;
  return (
    <>
      <style>{PRINT_CSS}</style>
      <div className="flex items-center justify-between gap-2 print:hidden">
        <IconLink href={invitePath(invite.id)} label={tCommon("back")} icon={ArrowLeft} />
        <AutoPrint label={t("printAgain")} />
      </div>
      <div
        data-theme="light"
        className="mx-auto flex aspect-[105/148] w-full max-w-105 flex-col items-center justify-center gap-5 rounded-xl bg-surface px-9 py-10 text-center text-ink shadow-card print:h-[148mm] print:w-[105mm] print:max-w-none print:rounded-none print:shadow-none"
      >
        <span className="font-display text-[28px] leading-8 font-bold">{tBrand("wordmark")}</span>
        <h1 className="font-display text-[30px] leading-9 font-bold break-words">{t("printJoin", { kos: invite.kosName })}</h1>
        <span className="text-[18px] leading-6 font-semibold">{invite.room ? t("room", { name: invite.room.name }) : t("printCaretaker")}</span>
        <QrCode value={link} label={t("qr", { code: invite.code })} className="size-44" />
        <span className="font-display text-[32px] leading-[38px] font-bold tracking-[0.06em] tabular-nums">{invite.code}</span>
        <p className="text-secondary text-ink-2">{t("printScan", { site })}</p>
        <p className="text-secondary text-ink-2">{t("worksUntil", { day: formatDay(todayIn(invite.timeZone, new Date(invite.expiresAt)), locale) })}</p>
      </div>
    </>
  );
}
