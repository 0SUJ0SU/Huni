import * as Sentry from "@sentry/nextjs";
import { createEmailTransport, type EmailTransport, type OutgoingEmail } from "./transport";

export type Recipient = {
  email: string;
  /** Demo users never get email (spec section 7). */
  isDemo?: boolean | null;
};

export type SendResult = { status: "sent" } | { status: "skipped"; reason: "demo-user" | "invalid-address" };

export class EmailSendError extends Error {
  constructor(cause: unknown) {
    super("The email could not be sent", { cause });
    this.name = "EmailSendError";
  }
}

/** `.invalid` is reserved (RFC 2606) and is what demo users get. Never send to it. */
export function isInvalidAddress(email: string): boolean {
  const domain = email.trim().toLowerCase().split("@").pop() ?? "";
  return domain === "invalid" || domain.endsWith(".invalid");
}

let transport: EmailTransport | undefined;

/** For tests: swap the transport. */
export function setEmailTransport(next: EmailTransport | undefined): void {
  transport = next;
}

/**
 * Sends one email, unless the recipient is a demo user or has a `.invalid`
 * address, in which case nothing is sent and the result says why.
 * Throws EmailSendError when the transport fails, so callers can show an
 * inline error and report it.
 */
export async function sendEmail(to: Recipient, message: Omit<OutgoingEmail, "to">): Promise<SendResult> {
  if (to.isDemo) return { status: "skipped", reason: "demo-user" };
  if (isInvalidAddress(to.email)) return { status: "skipped", reason: "invalid-address" };
  transport ??= createEmailTransport();
  try {
    await transport.send({ ...message, to: to.email });
  } catch (error) {
    const failure = new EmailSendError(error);
    // The recipient stays out of the event: beforeSend scrubs any address in the message.
    Sentry.captureException(failure, { tags: { area: "email", transport: transport.kind } });
    throw failure;
  }
  return { status: "sent" };
}
