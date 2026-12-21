import { createTranslator } from "use-intl/core";
import type { Locale } from "@/i18n/config";
import { messagesFor } from "@/i18n/messages";

/**
 * Auth email content, from the `email` messages. Plain text with the link on
 * its own line, so it works in every client and tests can read the link.
 */
export type AuthEmail = { subject: string; text: string };

type Options = { name: string; url: string; locale?: Locale };

function translator(locale: Locale = "en") {
  return createTranslator({ locale, messages: messagesFor(locale), namespace: "email" });
}

function firstName(name: string): string {
  return name.trim().split(/\s+/)[0] ?? "";
}

function body(lines: string[]): string {
  return lines.join("\n");
}

function greeting(t: ReturnType<typeof translator>, name: string): string {
  const first = firstName(name);
  return first ? t("greeting", { name: first }) : t("greetingNoName");
}

export function verifyEmail({ name, url, locale }: Options): AuthEmail {
  const t = translator(locale);
  return {
    subject: t("verify.subject"),
    text: body([greeting(t, name), "", t("verify.intro"), "", url, "", t("verify.ignore")]),
  };
}

export function resetPasswordEmail({ name, url, locale }: Options): AuthEmail {
  const t = translator(locale);
  return {
    subject: t("reset.subject"),
    text: body([greeting(t, name), "", t("reset.intro"), "", url, "", t("reset.ignore")]),
  };
}

/** Someone signed up with an email that already has an account: tell the owner, don't tell the visitor. */
export function existingAccountEmail({ name, url, locale }: Options): AuthEmail {
  const t = translator(locale);
  return {
    subject: t("existing.subject"),
    text: body([greeting(t, name), "", t("existing.intro"), "", url, "", t("existing.ignore")]),
  };
}
