import { Printer, TicketX } from "lucide-react";
import { notFound } from "next/navigation";
import { getLocale, getTranslations } from "next-intl/server";
import { Button } from "@/components/button";
import { Card } from "@/components/card";
import { EmptyState } from "@/components/empty-state";
import { Icon } from "@/components/icon";
import { Note } from "@/components/note";
import { QrCode } from "@/components/qr-code";
import { ScreenHeader } from "@/components/screen-header";
import { Section } from "@/components/section";
import { ShareLink } from "@/components/share-link";
import { parseLocale } from "@/i18n/config";
import { formatDay } from "@/i18n/format";
import { todayIn } from "@/lib/dates";
import { requireRole } from "@/server/auth/require-role";
import { NotAllowed, NotFound } from "@/server/errors";
import { type InviteDetail, inviteDetail } from "@/server/invites/read";
import { requestOrigin } from "@/server/request-origin";
import { roomPath } from "../../rooms/paths";
import { OpenInviteForm } from "../invite-forms";
import { printInvitePath } from "../paths";
import { InviteRoomCard } from "../room-card";

/**
 * A tenant code (OwnerInviteTenant): the room, the move-in date, the code card
 * with its QR, Share link and Print QR, then Make a new code and Cancel code.
 * A code that's been used, cancelled or has expired says so. Caretaker codes
 * get their own page with Invite a caretaker.
 */
export default async function InvitePage({ params }: { params: Promise<{ inviteId: string }> }) {
  const actor = await requireRole("owner");
  const { inviteId } = await params;
  let invite: InviteDetail;
  try {
    invite = await inviteDetail(actor, inviteId);
  } catch (error) {
    if (error instanceof NotFound || error instanceof NotAllowed) notFound();
    throw error;
  }
  const room = invite.room;
  if (!room || !invite.moveInOn) notFound();
  const [t, tCommon, locale, origin] = await Promise.all([getTranslations("owner.invites"), getTranslations("common.button"), getLocale().then(parseLocale), requestOrigin()]);
  const header = <ScreenHeader variant="sub" title={t("title", { room: room.name })} backHref={roomPath(room.id)} backLabel={tCommon("back")} />;

  if (invite.state !== "open") {
    return (
      <>
        {header}
        <EmptyState
          icon={TicketX}
          title={t(`closed.${invite.state}`)}
          action={
            <Button href={roomPath(room.id)} variant="white" edge>
              {t("backToRoom", { room: room.name })}
            </Button>
          }
        />
      </>
    );
  }

  const link = `${origin}/join/${encodeURIComponent(invite.code)}`;
  const until = formatDay(todayIn(invite.timeZone, new Date(invite.expiresAt)), locale);
  return (
    <div className="flex flex-col gap-6">
      {header}
      <InviteRoomCard name={room.name} typeName={room.typeName} groupLabel={room.groupLabel} price={room.price} />
      <OpenInviteForm
        inviteId={invite.id}
        moveInOn={invite.moveInOn}
        card={
          <Section title={t("code")}>
            <Card className="flex flex-col items-center gap-4 p-5">
              <div data-theme="light" className="rounded-lg bg-surface p-3 shadow-[inset_0_0_0_1px_rgba(17,19,21,0.1)]">
                <QrCode value={link} label={t("qr", { code: invite.code })} className="size-40" />
              </div>
              <span className="font-display text-[32px] leading-[38px] font-bold tracking-[0.06em] text-ink tabular-nums">{invite.code}</span>
              <span className="text-center text-secondary text-ink-muted">{t("worksUntil", { day: until })}</span>
              <div className="flex w-full gap-2">
                <ShareLink
                  url={link}
                  title={t("printJoin", { kos: invite.kosName })}
                  text={t("shareText", { kos: invite.kosName, code: invite.code })}
                  label={t("share")}
                  copiedLabel={t("copied")}
                  className="flex-1"
                />
                <Button href={printInvitePath(invite.id)} variant="white" edge className="flex-1">
                  <Icon icon={Printer} />
                  {t("print")}
                </Button>
              </div>
            </Card>
          </Section>
        }
      />
      <Note kind="info">{t("reservedNote", { room: room.name })}</Note>
    </div>
  );
}
