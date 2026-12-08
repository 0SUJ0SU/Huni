import { Lock } from "lucide-react";
import { useTranslations } from "next-intl";
import { EmptyState } from "@/components/empty-state";
import { Loading, SkeletonBar, SkeletonRows } from "@/components/skeleton";

/**
 * A tab page loading (StatesErrors, Loading): the header's place name, then
 * rows, under the tab bar that stays. Never a spinner.
 */
export function TabSkeleton() {
  return (
    <Loading className="flex flex-col gap-7">
      <div className="flex flex-col gap-2 px-1 pt-1">
        <SkeletonBar width="30%" height={12} />
        <SkeletonBar width="55%" height={28} />
      </div>
      <SkeletonRows rows={3} />
    </Loading>
  );
}

/** A page with a back button loading (Inbox, Account): the back button and title, then rows. */
export function SubSkeleton() {
  return (
    <Loading className="flex flex-col gap-7">
      <div className="flex items-center gap-2">
        <span className="flex size-target items-center justify-center">
          <SkeletonBar width="28px" height={28} round />
        </span>
        <SkeletonBar width="45%" height={28} />
      </div>
      <SkeletonRows rows={3} />
    </Loading>
  );
}

/**
 * "Not allowed" (StatesErrors): what someone sees on a page their role can't
 * use, such as a caretaker opening a link to an owner-only page. It names the
 * owner ("Only Ibu Sari can change this") and says in one line what the page
 * is for. Other roles' URLs never get here: they redirect to the person's home.
 */
export function NotAllowed({ ownerName, reason }: { ownerName: string | null; reason?: string }) {
  const t = useTranslations("shell.notAllowed");
  return <NotAllowedCard title={ownerName ? t("title", { owner: ownerName }) : t("titleNoName")} reason={reason} />;
}

/** The state's look alone, for /dev/components' panels in languages that have no messages yet. */
export function NotAllowedCard({ title, reason }: { title: string; reason?: string }) {
  return <EmptyState icon={Lock} title={title} text={reason} />;
}
