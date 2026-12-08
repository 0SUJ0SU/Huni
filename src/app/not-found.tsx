import { MapPinOff } from "lucide-react";
import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { Button } from "@/components/button";
import { EmptyState } from "@/components/empty-state";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("common.notFound");
  return { title: t("title") };
}

/** Any path that doesn't exist, in the same style as the error state; "Go home" opens `/`, which knows where home is. */
export default async function NotFound() {
  const t = await getTranslations("common.notFound");
  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-app flex-col px-4 pt-14 pb-10">
      <EmptyState
        icon={MapPinOff}
        title={t("title")}
        text={t("text")}
        headingLevel={1}
        action={
          <Button href="/" variant="white" edge>
            {t("home")}
          </Button>
        }
      />
    </main>
  );
}
