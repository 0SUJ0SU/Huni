import { Check, Circle } from "lucide-react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import type { ReactNode } from "react";
import { buttonClass } from "@/components/button-class";
import { Icon } from "@/components/icon";
import { cx } from "@/lib/cx";

/** The page around an auth form (AuthSignIn and the other form boards): 56px top, 40px bottom, 28px between blocks. */
export function AuthPage({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cx("flex min-h-dvh flex-col gap-7 px-4 pt-14 pb-10", className)}>{children}</div>;
}

/** "or" between the main button and Google, with a control line on each side. */
export function OrDivider() {
  const t = useTranslations("auth.signIn");
  return (
    <p className="flex items-center gap-3 text-secondary text-ink-muted before:h-px before:flex-1 before:bg-control-line after:h-px after:flex-1 after:bg-control-line">
      {t("or")}
    </p>
  );
}

/** The switch at the foot of a form: "New to Huni? Create an account". */
export function AuthSwitch({ prompt, label, href }: { prompt: string; label: string; href: string }) {
  return (
    <p className="mt-auto flex flex-wrap items-center justify-center gap-x-1 text-button font-normal text-ink-muted">
      <span>{prompt}</span>
      <Link href={href} className={buttonClass({ variant: "text" })}>
        {label}
      </Link>
    </p>
  );
}

/**
 * The live "At least 8 characters" check under a new password: a tick and
 * the words when met, an empty circle when not, and a hidden "done" or "not
 * yet" for screen readers, so it never relies on colour.
 */
export function PasswordRule({ met }: { met: boolean }) {
  const t = useTranslations("auth.fields");
  return (
    <span className="flex items-center gap-1.5 text-secondary text-ink-muted">
      <Icon icon={met ? Check : Circle} size={16} className="flex-none" />
      <span>
        {t("passwordRule")}
        <span className="sr-only">{t(met ? "ruleDone" : "ruleNotYet")}</span>
      </span>
    </span>
  );
}
