/**
 * Auth email content. Plain text with the link on its own line, so it works in
 * every client and tests can read the link.
 *
 * The English text lives here until the i18n setup (messages/en.json and
 * next-intl's server translator) exists; it moves into messages then.
 */
export type AuthEmail = { subject: string; text: string };

export function verifyEmail({ name, url }: { name: string; url: string }): AuthEmail {
  return {
    subject: "Confirm your email for Huni",
    text: [
      `Hi ${firstName(name)},`,
      "",
      "Open this link to confirm your email and finish creating your Huni account:",
      "",
      url,
      "",
      "If you didn't create an account, you can ignore this email.",
    ].join("\n"),
  };
}

export function resetPasswordEmail({ name, url }: { name: string; url: string }): AuthEmail {
  return {
    subject: "Set a new password for Huni",
    text: [
      `Hi ${firstName(name)},`,
      "",
      "Open this link to set a new password:",
      "",
      url,
      "",
      "If you didn't ask for this, you can ignore this email. Your password stays the same.",
    ].join("\n"),
  };
}

function firstName(name: string): string {
  return name.trim().split(/\s+/)[0] || "there";
}
