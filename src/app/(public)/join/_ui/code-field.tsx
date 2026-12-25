"use client";

import { Check } from "lucide-react";
import { useTranslations } from "next-intl";
import { type ReactNode, type Ref, useImperativeHandle, useLayoutEffect, useRef } from "react";
import { Icon } from "@/components/icon";
import { TextField } from "@/components/text-field";
import { formatInviteCodeInput, inviteCodeIn } from "@/lib/invite-code";

/** Where the caret belongs once the dash has moved: after the same number of letters and digits. */
function caretAfter(shown: string, characters: number): number {
  return characters > 3 ? characters + 1 : Math.min(characters, shown.length);
}

/**
 * The invite code, uppercase with its dash as it's typed. A pasted invite link
 * becomes its code. The tick is for a code that works, which the page also
 * announces.
 */
export function CodeField({
  value,
  onChange,
  works,
  hint,
  error,
  ref,
}: {
  value: string;
  onChange: (code: string) => void;
  works: boolean;
  hint: ReactNode;
  error?: ReactNode;
  ref: Ref<{ focus: () => void }>;
}) {
  const t = useTranslations("join");
  const input = useRef<HTMLInputElement>(null);
  const caret = useRef<number | null>(null);
  useImperativeHandle(ref, () => ({ focus: () => input.current?.focus() }), []);

  // React puts the caret at the end when it changes what was typed.
  useLayoutEffect(() => {
    if (caret.current !== null && document.activeElement === input.current) input.current?.setSelectionRange(caret.current, caret.current);
    caret.current = null;
  });

  return (
    <TextField
      ref={input}
      name="code"
      label={t("code")}
      hint={hint}
      error={error}
      autoComplete="off"
      autoCapitalize="characters"
      autoCorrect="off"
      spellCheck={false}
      enterKeyHint="go"
      value={value}
      onChange={(event) => {
        const { value: typed, selectionStart } = event.target;
        const shown = (typed.includes("/") ? inviteCodeIn(typed) : null) ?? formatInviteCodeInput(typed);
        const before = typed.slice(0, selectionStart ?? typed.length).replace(/[^A-Za-z0-9]/g, "").length;
        caret.current = Math.min(caretAfter(shown, before), shown.length);
        onChange(shown);
      }}
      trailing={works ? <Icon icon={Check} /> : undefined}
      inputClassName="text-[1.375rem]! font-semibold tracking-[0.08em]"
    />
  );
}
