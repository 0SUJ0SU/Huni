import { ArrowLeft } from "lucide-react";
import type { ReactNode } from "react";
import { cx } from "@/lib/cx";
import { IconLink } from "./icon-button";
import { OfflineNote } from "./offline-note";

/**
 * Page headers, one h1 per screen, no subtitles (design system, ScreenHeader):
 * - home: the date above the greeting, Inbox and the avatar on the right
 * - tab: the place name alone ("Bills")
 * - sub: a round back button, 8px, then the title (28/34) on one line. With
 *   no back link (finishing setup) the title stands alone, inset 4px.
 * `below` holds what sits under the title row (the Inbox segmented control).
 * The offline note comes last, under everything else in the header.
 */
type HeaderProps =
  | { variant: "home"; title: string; date: string; actions?: ReactNode; below?: ReactNode; className?: string }
  | { variant: "tab"; title: string; actions?: ReactNode; below?: ReactNode; className?: string }
  | { variant: "sub"; title: string; backHref?: string; backLabel?: string; below?: ReactNode; className?: string };

export function ScreenHeader(props: HeaderProps) {
  const { title, below, className } = props;
  let row: ReactNode;
  if (props.variant === "sub") {
    row = (
      <div className="flex items-center gap-2">
        {props.backHref !== undefined && props.backLabel !== undefined && <IconLink href={props.backHref} label={props.backLabel} icon={ArrowLeft} />}
        <h1 className={cx("min-w-0 truncate font-display text-title-sub text-ink", props.backHref === undefined && "px-1")}>{title}</h1>
      </div>
    );
  } else {
    row = (
      <div className="flex items-center justify-between gap-3 px-1">
        <div className="flex min-w-0 flex-col gap-0.5">
          {props.variant === "home" && <span className="text-secondary text-ink-muted">{props.date}</span>}
          <h1 className="font-display text-title break-words text-ink">{title}</h1>
        </div>
        {props.actions !== undefined && <div className="flex flex-none gap-2">{props.actions}</div>}
      </div>
    );
  }
  return (
    <header className={cx("flex flex-col gap-4", className)}>
      {row}
      {below}
      <OfflineNote />
    </header>
  );
}
