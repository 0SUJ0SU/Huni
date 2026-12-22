import { CircleAlert } from "lucide-react";
import type { ReactNode } from "react";
import { Icon } from "./icon";

/** The error line under a field or a group of chips, as TextField draws it. */
export function FieldError({ id, children }: { id?: string; children: ReactNode }) {
  return (
    <p id={id} className="flex items-start gap-2 px-1 text-secondary font-medium text-danger-text">
      <Icon icon={CircleAlert} className="mt-0.5 flex-none" size={16} />
      <span>{children}</span>
    </p>
  );
}
