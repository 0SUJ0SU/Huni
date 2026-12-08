/**
 * Checks for the auth forms, shared by the server actions and their tests.
 * Email is trimmed and lower-cased (spec section 10); passwords are taken as typed.
 */
export const MIN_PASSWORD = 8;
export const MAX_PASSWORD = 128;
/** A person's name, as Account edits it. */
export const NAME_MAX = 60;

export type FieldError = "required" | "invalid" | "short" | "long";

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function normalizeEmail(raw: FormDataEntryValue | null): string {
  return typeof raw === "string" ? raw.trim().toLowerCase() : "";
}

export function checkEmail(email: string): FieldError | null {
  if (!email) return "required";
  return EMAIL.test(email) ? null : "invalid";
}

export function checkNewPassword(password: string): FieldError | null {
  if (!password) return "required";
  if (password.length < MIN_PASSWORD) return "short";
  if (password.length > MAX_PASSWORD) return "long";
  return null;
}

export function text(raw: FormDataEntryValue | null): string {
  return typeof raw === "string" ? raw : "";
}
