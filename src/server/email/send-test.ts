/**
 * pnpm email:send-test you@example.com
 *
 * Sends one real email through Gmail SMTP, to check GMAIL_USER and
 * GMAIL_APP_PASSWORD. Always uses the smtp transport.
 */
import { sendEmail, setEmailTransport } from "./send";
import { smtpTransport } from "./transport";

async function main() {
  const to = process.argv[2];
  if (!to) throw new Error("Usage: pnpm email:send-test you@example.com");
  setEmailTransport(smtpTransport());
  const result = await sendEmail(
    { email: to },
    { subject: "Huni email check", text: "This is a test email from Huni's Gmail SMTP setup. It worked." },
  );
  console.log(result.status === "sent" ? `Sent to ${to}` : `Skipped: ${result.reason}`);
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? `${error.message}: ${String((error as Error).cause ?? "")}` : error);
  process.exit(1);
});
