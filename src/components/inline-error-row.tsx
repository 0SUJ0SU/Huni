import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import { ListRow } from "./list-row";

/**
 * An error where the action was (StatesErrors, "Couldn't save"): the row keeps
 * its title and icon, the second line says what went wrong in danger-text, and
 * a row button retries. The form around it keeps what was typed.
 */
export function InlineErrorRow({
  title,
  message,
  icon,
  retry,
  className,
}: {
  title: ReactNode;
  message: ReactNode;
  icon?: LucideIcon;
  /** A row Button ("Try again"). */
  retry: ReactNode;
  className?: string;
}) {
  return <ListRow title={title} secondary={message} icon={icon} action={retry} error className={className} />;
}
