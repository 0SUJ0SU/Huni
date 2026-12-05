import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { createTransport } from "nodemailer";
import { newId } from "../db/id";

export type OutgoingEmail = {
  to: string;
  subject: string;
  text: string;
  html?: string;
};

export type LoggedEmail = OutgoingEmail & { id: string; sentAt: string };

export interface EmailTransport {
  readonly kind: "smtp" | "log";
  send(message: OutgoingEmail): Promise<void>;
}

type Env = Partial<Record<string, string | undefined>>;

/** Where the log transport writes. Tests and Playwright read the same folder. */
export function mailLogDir(env: Env = process.env): string {
  return env.MAIL_LOG_DIR || path.join(process.cwd(), ".mail");
}

/**
 * Writes each message as a JSON file instead of sending it. Used in local dev
 * and CI, so tests can read verification and reset links.
 */
export function logTransport(dir = mailLogDir()): EmailTransport {
  return {
    kind: "log",
    async send(message) {
      await mkdir(dir, { recursive: true });
      const sentAt = new Date().toISOString();
      const id = `${sentAt.replace(/[:.]/g, "-")}-${newId(8)}`;
      const entry: LoggedEmail = { id, sentAt, ...message };
      await writeFile(path.join(dir, `${id}.json`), JSON.stringify(entry, null, 2));
    },
  };
}

/** Gmail SMTP with an app password (a dedicated Huni Gmail account). */
export function smtpTransport(env: Env = process.env): EmailTransport {
  const user = env.GMAIL_USER;
  const pass = env.GMAIL_APP_PASSWORD;
  if (!user || !pass) throw new Error("GMAIL_USER and GMAIL_APP_PASSWORD must be set for the smtp email transport");
  const transporter = createTransport({ service: "gmail", auth: { user, pass } });
  return {
    kind: "smtp",
    async send(message) {
      await transporter.sendMail({ from: { name: "Huni", address: user }, ...message });
    },
  };
}

/**
 * EMAIL_TRANSPORT picks the transport. When unset: smtp on Vercel (production
 * and previews), log everywhere else (local dev, CI).
 */
export function transportKind(env: Env = process.env): "smtp" | "log" {
  const explicit = env.EMAIL_TRANSPORT;
  if (explicit === "smtp" || explicit === "log") return explicit;
  if (explicit) throw new Error(`EMAIL_TRANSPORT must be "smtp" or "log", not "${explicit}"`);
  return env.VERCEL_ENV ? "smtp" : "log";
}

export function createEmailTransport(env: Env = process.env): EmailTransport {
  return transportKind(env) === "smtp" ? smtpTransport(env) : logTransport(mailLogDir(env));
}
