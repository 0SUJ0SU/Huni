import { Key, type LucideIcon, User, Wrench } from "lucide-react";
import type { Role } from "@/server/auth/roles";

/** Each role's icon, the same on the demo rows, "Choose a place" and the account switcher. */
export const ROLE_ICONS: Record<Role, LucideIcon> = { tenant: User, owner: Key, caretaker: Wrench };
