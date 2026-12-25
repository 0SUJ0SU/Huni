"use client";

import { useRouter } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import { useRef, useState, useTransition } from "react";
import { Button } from "@/components/button";
import { TextField } from "@/components/text-field";
import { parseLocale } from "@/i18n/config";
import { type RefusalData, refusalMessage } from "@/i18n/refusal";
import { joinPath } from "@/server/auth/paths";
import type { JoinView } from "@/server/invites/join-view";
import { choosePlace } from "../../../(onboarding)/onboarding-actions";
import { joinWithCode, leaveDemoToJoin, lookUpCode } from "../actions";
import { CodeField } from "./code-field";
import { JoinCardSection } from "./join-card";
import { ScanCode } from "./scan-code";
import { TryDemoAsTenant } from "./try-demo-as-tenant";

const WHOLE_CODE = "XXX-XXXXXX".length;

/**
 * The code field, then the card, phone and Join once the code works (Join,
 * JoinCaretaker), or the error under the field with what was typed still in it
 * (StatesJoin). A whole code is looked up as soon as it's in.
 */
export function JoinForm({ initial, visitor, knownPhone }: { initial: JoinView | null; visitor: "signed-out" | "demo" | "person"; knownPhone: string }) {
  const t = useTranslations("join");
  const tRefusal = useTranslations("joinRefusal");
  const locale = parseLocale(useLocale());
  const router = useRouter();
  const [code, setCode] = useState(initial?.code ?? "");
  const [view, setView] = useState(initial);
  const [incomplete, setIncomplete] = useState(false);
  const [phone, setPhone] = useState(knownPhone);
  const [failure, setFailure] = useState<{ on: "phone" | "form"; refusal: RefusalData } | null>(null);
  const [checking, startChecking] = useTransition();
  const [joining, startJoining] = useTransition();
  const latest = useRef(code);
  const codeField = useRef<{ focus: () => void }>(null);
  const phoneField = useRef<HTMLInputElement>(null);

  const card = view?.status === "card" ? view.card : null;
  const refused = view?.status === "refused" ? view : null;
  const owner = card?.ownerName || "unknown";

  function check(next: string) {
    startChecking(async () => {
      const found = await lookUpCode(next).catch((): JoinView => ({ status: "refused", code: next, refusal: { code: "generic", params: {} }, homeOrgId: null }));
      // They typed on while this was looked up.
      if (latest.current !== next) return;
      if (visitor === "signed-out" && found.status === "card") router.push(joinPath(next));
      else setView(found);
    });
  }

  function change(next: string) {
    if (next === latest.current) return;
    latest.current = next;
    setCode(next);
    setView(null);
    setFailure(null);
    setIncomplete(false);
    if (next.length === WHOLE_CODE) check(next);
  }

  function submit() {
    if (checking || joining) return;
    if (!card) {
      if (code.length === WHOLE_CODE) check(code);
      else {
        setView(null);
        setIncomplete(true);
        codeField.current?.focus();
      }
      return;
    }
    if (visitor !== "person") return;
    setFailure(null);
    startJoining(async () => {
      const failed = await joinWithCode(code, phone).catch(() => ({ on: "form" as const, refusal: { code: "generic", params: {} } }));
      // A join that worked is on its way to their home.
      if (!failed) return;
      if (failed.on === "code") {
        setView(failed.view);
        codeField.current?.focus();
      } else {
        setFailure(failed);
        if (failed.on === "phone") phoneField.current?.focus();
      }
    });
  }

  const codeError = incomplete
    ? refusalMessage(tRefusal, { code: "invalid", params: { field: "code" } }, locale)
    : refused
      ? refusalMessage(tRefusal, refused.refusal, locale)
      : undefined;
  const failed = failure && !joining ? refusalMessage(tRefusal, failure.refusal, locale) : undefined;
  const hint = codeError ? undefined : checking ? t("checking") : card ? t("codeFrom", { owner }) : t("codeHint");

  return (
    <>
      <p role="status" className="sr-only">
        {checking ? t("checking") : (codeError ?? (card ? t("joiningKos", { kos: card.kosName }) : ""))}
      </p>
      <div className="flex flex-col gap-2.5">
        <form
          id="join"
          noValidate
          onSubmit={(event) => {
            event.preventDefault();
            submit();
          }}
        >
          <CodeField ref={codeField} value={code} onChange={change} works={card !== null} hint={hint} error={codeError} />
        </form>
        {/* Opening the demo would sign a person out of their own account. */}
        {refused?.refusal.code === "code-demo" && visitor !== "person" && <TryDemoAsTenant />}
        {refused?.homeOrgId && (
          <form action={choosePlace}>
            <input type="hidden" name="orgId" value={refused.homeOrgId} />
            <Button type="submit" variant="white" edge block>
              {t("goHome")}
            </Button>
          </form>
        )}
      </div>
      <ScanCode onCode={change} />
      {card && <JoinCardSection card={card} />}
      {card && visitor === "demo" && (
        <form action={leaveDemoToJoin} className="flex flex-col gap-6">
          <input type="hidden" name="code" value={code} />
          <p className="px-1 text-secondary text-ink-muted">{refusalMessage(tRefusal, { code: "demo-user", params: {} }, locale)}</p>
          <Button type="submit" block>
            {t("leaveDemo")}
          </Button>
        </form>
      )}
      {card && visitor === "person" && (
        <>
          <TextField
            ref={phoneField}
            form="join"
            name="phone"
            type="tel"
            inputMode="tel"
            autoComplete="tel"
            enterKeyHint="go"
            label={t("phone")}
            hint={card.kind === "caretaker" ? t("phoneHintCaretaker", { owner }) : t("phoneHintTenant")}
            value={phone}
            onChange={(event) => setPhone(event.target.value)}
            error={failure?.on === "phone" ? failed : undefined}
          />
          {failure?.on === "form" && failed && (
            <p role="alert" className="-mb-3 px-1 text-secondary font-medium text-danger-text">
              {failed}
            </p>
          )}
          <Button form="join" type="submit" block pending={joining}>
            {card.kind === "caretaker" ? t("joinCaretaker") : t("joinTenant", { kos: card.kosName })}
          </Button>
        </>
      )}
    </>
  );
}
