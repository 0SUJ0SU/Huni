import { CircleAlert } from "lucide-react";
import type { ReactNode } from "react";
import { Icon } from "./icon";

/** The error line under a field or a group of chips, as TextField draws it. */
export function FieldError({ id, children }: { id?: string; children: ReactNode }) {
  return (
    <p id={id} className="flex items-start gap-2 px-1 pt-0.5 text-secondary font-medium text-danger-text">
      <Icon icon={CircleAlert} className="mt-px flex-none" size={18} />
      <span>{children}</span>
    </p>
  );
}
