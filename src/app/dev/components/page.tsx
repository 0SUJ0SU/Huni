import { Bell, CalendarClock, DoorOpen, Home, Inbox, ReceiptText, Users, Wallet } from "lucide-react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Button } from "@/components/button";
import { Card } from "@/components/card";
import { EmptyState } from "@/components/empty-state";
import { Icon } from "@/components/icon";
import { AvatarLink, IconLink } from "@/components/icon-button";
import { InlineErrorRow } from "@/components/inline-error-row";
import { ListRow } from "@/components/list-row";
import { Note } from "@/components/note";
import { ScreenHeader } from "@/components/screen-header";
import { Section } from "@/components/section";
import { SegmentedNav } from "@/components/segmented-control";
import { Loading, SkeletonRows, SkeletonTiles } from "@/components/skeleton";
import { TabBar } from "@/components/tab-bar";
import { TextAreaField, TextField } from "@/components/text-field";
import { NotAllowed, NotAllowedCard } from "../../(app)/_shell/states";
import { BIG_AMOUNT, KOS_NAME, NEG_AMOUNT, OWNER, SAMPLES_EN, SAMPLES_ID, type Samples, TENANT } from "./samples";
import { RadioRowsDemo, ThemeChoiceDemo } from "./theme-choice";

/**
 * Every base component in light and dark, with English and Indonesian-length
 * text (spec section 15, Session 2). For development and preview deploys
 * only: production answers 404.
 */
export const dynamic = "force-dynamic";
export const metadata: Metadata = { robots: { index: false, follow: false } };

const PATH = "/dev/components";

type Lang = "en" | "id";
const SAMPLES: Record<Lang, Samples> = { en: SAMPLES_EN, id: SAMPLES_ID };

function Panel({ theme, lang }: { theme: "light" | "dark"; lang: Lang }) {
  const id = `dev-${theme}-${lang}`;
  const S = SAMPLES[lang];
  return (
    <div data-theme={theme} lang={lang} data-testid={`panel-${theme}-${lang}`} className="w-full max-w-[390px] bg-bg px-4 pt-14 pb-10 text-ink">
      <div className="flex flex-col gap-7">
        <ScreenHeader
          variant="home"
          date={S.date}
          title={S.greeting}
          actions={
            <>
              <IconLink href={PATH} label={S.inbox} icon={Bell} badge={12} />
              <AvatarLink href={PATH} label={S.account} initial={TENANT.charAt(0)} />
            </>
          }
        />
        <ScreenHeader
          variant="sub"
          title={S.subTitle}
          backHref={PATH}
          backLabel={S.back}
          below={
            <SegmentedNav
              label={S.segments}
              items={[
                { href: PATH, label: S.todo, current: true, count: 4 },
                { href: `${PATH}?view=updates`, label: S.updates, current: false },
              ]}
            />
          }
        />
        <ScreenHeader variant="tab" title={S.tabTitle} />
        <ThemeChoiceDemo name={`${id}-theme`} s={S} />

        <Note kind="offline">{S.offline}</Note>
        <Note kind="info">{S.info}</Note>

        <Section title={S.sectionTitle} value={S.sectionValue}>
          <Card>
            <ListRow icon={ReceiptText} title={S.rowTitle} secondary={S.rowSecondary} amount={BIG_AMOUNT} href={PATH} />
            <ListRow icon={CalendarClock} title={TENANT} secondary={KOS_NAME} value={S.rowValue} unread />
            <ListRow icon={Wallet} title={TENANT} secondary={NEG_AMOUNT} action={<Button variant="row">{S.row}</Button>} />
            <InlineErrorRow
              icon={Wallet}
              title={S.errorTitle}
              message={S.errorMessage}
              retry={<Button variant="row">{S.tryAgain}</Button>}
            />
          </Card>
        </Section>

        <EmptyState
          icon={ReceiptText}
          title={S.emptyTitle}
          text={S.emptyText}
          action={
            <Button variant="white" edge>
              {S.emptyAction}
            </Button>
          }
        />

        {/* "Not allowed": the real component and message in English; Indonesian has no messages yet. */}
        <div data-testid={`not-allowed-${theme}-${lang}`}>
          {lang === "en" ? (
            <NotAllowed ownerName={OWNER} reason={S.notAllowedReason} />
          ) : (
            <NotAllowedCard title={S.notAllowed} reason={S.notAllowedReason} />
          )}
        </div>

        <Card className="flex flex-col gap-4 p-5">
          <TextField id={`${id}-email`} label={S.email} type="email" autoComplete="email" hint={S.emailHint} />
          <TextField id={`${id}-password`} label={S.password} type="password" autoComplete="new-password" error={S.passwordError} />
          <TextAreaField id={`${id}-address`} label={S.address} defaultValue={S.addressValue} />
        </Card>

        <RadioRowsDemo name={`${id}-zone`} s={S} />

        <div className="flex flex-col items-stretch gap-3">
          <Button block>{S.main}</Button>
          <Button variant="white" edge block>
            {S.white}
          </Button>
          <Button pending block>
            {S.main}
          </Button>
          <Button variant="danger" block>
            {S.danger}
          </Button>
          <Button variant="text" className="self-center">
            {S.text}
          </Button>
        </div>

        <Loading>
          <SkeletonTiles />
          <Card>
            <SkeletonRows />
          </Card>
        </Loading>

        <TabBar
          floating={false}
          label={S.tabs}
          home={PATH}
          tabs={[
            { href: PATH, label: S.tabHome, icon: <Icon icon={Home} /> },
            { href: `${PATH}/bills`, label: S.tabBills, icon: <Icon icon={ReceiptText} /> },
            { href: `${PATH}/rooms`, label: S.tabRooms, icon: <Icon icon={DoorOpen} /> },
            { href: `${PATH}/people`, label: S.tabPeople, icon: <Icon icon={Users} /> },
          ]}
        />
        <IconLink href={PATH} label={S.inbox} icon={Inbox} look="outline" />
      </div>
    </div>
  );
}

export default function DevComponentsPage() {
  if (process.env.VERCEL_ENV === "production") notFound();
  return (
    <main className="flex flex-wrap items-start justify-center gap-6 bg-bg">
      <h1 className="sr-only">{SAMPLES_EN.page}</h1>
      <Panel theme="light" lang="en" />
      <Panel theme="light" lang="id" />
      <Panel theme="dark" lang="en" />
      <Panel theme="dark" lang="id" />
    </main>
  );
}
