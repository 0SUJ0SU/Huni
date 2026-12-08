"use client";

import * as Sentry from "@sentry/nextjs";
import { useEffect } from "react";
import en from "../../messages/en.json";
import { buttonClass } from "@/components/button-class";
import "./globals.css";

/**
 * The root layout itself failed, so there's no theme, locale or message
 * provider: English text straight from the messages file, the light theme,
 * and Try again. Server errors already reached Sentry through onRequestError.
 */
export default function GlobalError({ error, retry }: { error: unknown; retry: () => void }) {
  useEffect(() => {
    const fromServer = error instanceof Error && "digest" in error && typeof error.digest === "string";
    if (!fromServer) Sentry.captureException(error, { tags: { area: "error-boundary" } });
  }, [error]);

  return (
    <html lang="en" data-theme="light">
      <body>
        <main className="mx-auto flex min-h-dvh w-full max-w-app flex-col items-start gap-2 px-4 pt-14 pb-10">
          <h1 className="font-display text-title">{en.common.error.title}</h1>
          <p className="text-body text-ink-muted">{en.common.error.text}</p>
          <button type="button" onClick={() => retry()} className={buttonClass({ variant: "white", edge: true, className: "mt-4" })}>
            {en.common.button.tryAgain}
          </button>
        </main>
      </body>
    </html>
  );
}
