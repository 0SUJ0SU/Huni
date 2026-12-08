"use client";

import * as Sentry from "@sentry/nextjs";
import { CircleAlert } from "lucide-react";
import { useTranslations } from "next-intl";
import { useEffect } from "react";
import { Button } from "@/components/button";
import { EmptyState } from "@/components/empty-state";
import { cx } from "@/lib/cx";

/**
 * What an error boundary shows (spec section 10, Shared states): what
 * happened, and Try again, which loads the page again.
 *
 * Errors thrown on the server already reach Sentry through `onRequestError`
 * (they arrive here with only a `digest`), so only errors thrown in the
 * browser are reported from here.
 */
export function ErrorView({ error, retry, page = false }: { error: unknown; retry: () => void; /** The whole page, with its own column: no role layout around it. */ page?: boolean }) {
  const t = useTranslations("common");

  useEffect(() => {
    const fromServer = error instanceof Error && "digest" in error && typeof error.digest === "string";
    if (!fromServer) Sentry.captureException(error, { tags: { area: "error-boundary" } });
  }, [error]);

  const Frame = page ? "main" : "div";
  return (
    <Frame className={cx(page && "mx-auto flex min-h-dvh w-full max-w-app flex-col px-4 pt-14 pb-10")}>
      <EmptyState
        icon={CircleAlert}
        title={t("error.title")}
        text={t("error.text")}
        headingLevel={1}
        action={
          <Button variant="white" edge onClick={() => retry()}>
            {t("button.tryAgain")}
          </Button>
        }
      />
    </Frame>
  );
}
