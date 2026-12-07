"use client";

import { PenLine, RotateCcw } from "lucide-react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useEffect, useRef, useState, useTransition } from "react";
import { Card } from "@/components/card";
import { ListRow } from "@/components/list-row";
import { Section } from "@/components/section";
import { checkConfirmed, resendEmail } from "../auth-actions";

const POLL_MS = 3000;

/** m:ss, for "Available in 0:42". */
export function countdown(ms: number): string {
  const seconds = Math.ceil(ms / 1000);
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

/**
 * "Didn't get it?": Send it again (disabled with a countdown, then once a
 * minute) and Use a different email. The countdown is announced politely when
 * it starts and when it ends, never every second (spec section 10).
 */
export function ResendSection({ initialWaitMs, differentHref }: { initialWaitMs: number; differentHref: string }) {
  const t = useTranslations("auth.checkEmail");
  const tErrors = useTranslations("auth.errors");
  const [readyAt, setReadyAt] = useState(() => Date.now() + initialWaitMs);
  const [now, setNow] = useState(() => Date.now());
  const [announce, setAnnounce] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [sending, startSending] = useTransition();
  const waitMs = Math.max(0, readyAt - now);
  const waiting = waitMs > 0;

  useEffect(() => {
    if (!waiting) return;
    const timer = window.setInterval(() => setNow(Date.now()), 250);
    return () => window.clearInterval(timer);
  }, [waiting]);

  const wasWaiting = useRef(waiting);
  useEffect(() => {
    if (wasWaiting.current && !waiting) setAnnounce(t("availableNow"));
    wasWaiting.current = waiting;
  }, [waiting, t]);

  function send() {
    if (waiting || sending) return;
    setError(null);
    startSending(async () => {
      const result = await resendEmail();
      if (result.ok) {
        setReadyAt(result.sentAt + 60_000);
        setNow(Date.now());
        setAnnounce(t("sentAgain"));
      } else if ("waitMs" in result) {
        setReadyAt(Date.now() + result.waitMs);
        setNow(Date.now());
      } else {
        setError(tErrors(result.error));
      }
    });
  }

  return (
    <Section title={t("didntGet")}>
      <Card>
        <ListRow
          icon={RotateCcw}
          title={t("resend")}
          secondary={error ?? (waiting ? t("availableIn", { time: countdown(waitMs) }) : undefined)}
          error={error !== null}
          button={{ onClick: send, "aria-disabled": waiting || sending || undefined, "aria-busy": sending || undefined }}
        />
        <ListRow icon={PenLine} title={t("differentEmail")} href={differentHref} />
      </Card>
      <p aria-live="polite" className="sr-only">
        {announce}
      </p>
    </Section>
  );
}

/** Checks in the background and moves on once the email is confirmed. */
export function ConfirmedWatcher() {
  const router = useRouter();
  useEffect(() => {
    let stopped = false;
    async function check() {
      if (stopped || document.visibilityState !== "visible") return;
      const result = await checkConfirmed().catch(() => null);
      if (!stopped && result?.status === "confirmed") {
        stopped = true;
        router.replace(result.next);
      }
    }
    const timer = window.setInterval(check, POLL_MS);
    document.addEventListener("visibilitychange", check);
    return () => {
      stopped = true;
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", check);
    };
  }, [router]);
  return null;
}
