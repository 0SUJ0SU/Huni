import type { Messages } from "@/i18n/messages";

export type AuthErrorKey = keyof Messages["auth"]["errors"];

/** What an auth form's server action returns: errors per field (message keys) and what was typed. */
export type FormState = {
  errors?: Partial<Record<"name" | "email" | "password" | "form", AuthErrorKey | undefined>>;
  values?: { name?: string; email?: string };
  /** The reset link is unknown, used or expired. */
  expired?: boolean;
};

export const EMPTY_FORM: FormState = {};
