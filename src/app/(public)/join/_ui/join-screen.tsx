import { headers } from "next/headers";
import { getTranslations } from "next-intl/server";
import { Button } from "@/components/button";
import { formatPhone } from "@/i18n/format";
import { requestIp } from "@/server/auth/request-ip";
import { joinerOfRequest, joinView, knownPhone } from "@/server/invites/join-view";
import { SmallWordmark } from "../../../(onboarding)/_ui/wordmark";
import { signInToJoin } from "../actions";
import { JoinCardSection } from "./join-card";
import { JoinForm } from "./join-form";

/**
 * The Join page. Signed out with a code that works, it's the card with Create
 * an account and Sign in, and no field. Everyone else gets the code field with
 * the card or the error under it.
 */
export async function JoinScreen({ code }: { code?: string }) {
  const h = await headers();
  const [t, joiner] = await Promise.all([getTranslations("join"), joinerOfRequest()]);
  const person = joiner && !joiner.isDemo ? joiner : null;
  const [view, phone] = await Promise.all([
    code === undefined ? null : joinView(decoded(code), joiner, requestIp(h)),
    person ? knownPhone(person.userId) : null,
  ]);
  const top = (
    <>
      <SmallWordmark />
      <h1 className="px-1 font-display text-title break-words text-ink">{t("title")}</h1>
    </>
  );

  if (!joiner && view?.status === "card") {
    return (
      <div className="flex min-h-dvh flex-col gap-7 px-4 pt-14 pb-10">
        {top}
        <JoinCardSection card={view.card} />
        <p className="px-1 text-secondary text-ink-muted">{t("signedOut")}</p>
        <form action={signInToJoin} className="flex flex-col gap-2">
          <input type="hidden" name="code" value={view.code} />
          <Button type="submit" name="to" value="sign-up" block>
            {t("createAccount")}
          </Button>
          <Button type="submit" name="to" value="sign-in" variant="white" edge block>
            {t("signIn")}
          </Button>
        </form>
      </div>
    );
  }

  return (
    <div className="flex min-h-dvh flex-col gap-6 px-4 pt-14 pb-10">
      {top}
      <JoinForm initial={view} visitor={!joiner ? "signed-out" : joiner.isDemo ? "demo" : "person"} knownPhone={phone ? formatPhone(phone) : ""} />
    </div>
  );
}

/** Route params come still encoded, and a hand-typed `%` may not decode. */
function decoded(code: string): string {
  try {
    return decodeURIComponent(code);
  } catch {
    return code;
  }
}
