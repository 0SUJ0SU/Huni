"use client";

import { CircleAlert, Eye, EyeOff } from "lucide-react";
import { useTranslations } from "next-intl";
import { type ComponentProps, type ReactNode, useId, useState } from "react";
import { cx } from "@/lib/cx";
import { Icon } from "./icon";

/**
 * A text field (design system, Text field): a visible label
 * tied to the input, 52px, radius 14, 16px text so iOS doesn't zoom, at most
 * one hint line, and an error under the field linked by aria-describedby.
 * Passwords get a show button that toggles aria-pressed. A `suffix` is the
 * unit after a number ("30 days"), part of the label for screen readers.
 */
export type TextFieldProps = Omit<ComponentProps<"input">, "className" | "children" | "id"> & {
  label: string;
  hint?: ReactNode;
  error?: ReactNode;
  /** Shown under the field, linked like the hint (the live password check). */
  extra?: ReactNode;
  /** The unit after the value, inside the field. */
  suffix?: string;
  /** A decorative mark at the end of the field (the tick on a code that works). */
  trailing?: ReactNode;
  /** For a field whose text isn't the usual 16px (the invite code). */
  inputClassName?: string;
  id?: string;
  className?: string;
};

export function TextField({ label, hint, error, extra, suffix, trailing, inputClassName, id, className, type = "text", ...input }: TextFieldProps) {
  const t = useTranslations("common.a11y");
  const generated = useId();
  const inputId = id ?? generated;
  const hintId = `${inputId}-hint`;
  const errorId = `${inputId}-error`;
  const extraId = `${inputId}-extra`;
  const suffixId = `${inputId}-suffix`;
  const [shown, setShown] = useState(false);
  const isPassword = type === "password";
  const describedBy = [hint !== undefined && hintId, extra !== undefined && extraId, error !== undefined && errorId].filter(Boolean).join(" ");

  return (
    <div className={cx("flex flex-col gap-2", className)}>
      <label id={`${inputId}-label`} htmlFor={inputId} className="px-1 text-secondary font-medium text-ink-muted">
        {label}
      </label>
      <div className="relative">
        <input
          id={inputId}
          type={isPassword && shown ? "text" : type}
          aria-invalid={error !== undefined || undefined}
          aria-describedby={describedBy || undefined}
          aria-labelledby={suffix !== undefined ? `${inputId}-label ${suffixId}` : undefined}
          className={cx(
            "block min-h-field w-full rounded-md bg-surface px-4 py-3.5 text-body text-ink shadow-[inset_0_0_0_1px_var(--control-line)] outline-offset-2 placeholder:text-ink-muted",
            error !== undefined && "shadow-[inset_0_0_0_2px_var(--danger-text)]",
            isPassword && "pr-14",
            suffix !== undefined && "pr-20",
            trailing !== undefined && "pr-12",
            inputClassName,
          )}
          {...input}
        />
        {suffix !== undefined && (
          <span id={suffixId} className="pointer-events-none absolute top-1/2 right-4 -translate-y-1/2 text-body text-ink-muted">
            {suffix}
          </span>
        )}
        {trailing !== undefined && <span className="pointer-events-none absolute top-1/2 right-4 -translate-y-1/2 text-ink">{trailing}</span>}
        {isPassword && (
          <button
            type="button"
            aria-label={t("showPassword")}
            aria-pressed={shown}
            onClick={() => setShown((s) => !s)}
            className="absolute top-1/2 right-1 flex size-target -translate-y-1/2 items-center justify-center rounded-full text-ink-muted"
          >
            <Icon icon={shown ? EyeOff : Eye} />
          </button>
        )}
      </div>
      {hint !== undefined && (
        <p id={hintId} className="px-1 text-secondary text-ink-muted">
          {hint}
        </p>
      )}
      {extra !== undefined && (
        <div id={extraId} className="px-1">
          {extra}
        </div>
      )}
      {error !== undefined && (
        <p id={errorId} className="flex items-start gap-2 px-1 pt-0.5 text-secondary font-medium text-danger-text">
          <Icon icon={CircleAlert} className="mt-px flex-none" size={18} />
          <span>{error}</span>
        </p>
      )}
    </div>
  );
}

/**
 * A multi-line text field (the kos address): the same label, hint and error
 * wiring as TextField, with a box whose text starts at the top: 96px, or 72px
 * for two rows. It grows with what's typed.
 */
export type TextAreaFieldProps = Omit<ComponentProps<"textarea">, "className" | "children" | "id"> & {
  label: string;
  hint?: ReactNode;
  error?: ReactNode;
  id?: string;
  className?: string;
};

export function TextAreaField({ label, hint, error, id, className, rows = 3, ...textarea }: TextAreaFieldProps) {
  const generated = useId();
  const fieldId = id ?? generated;
  const hintId = `${fieldId}-hint`;
  const errorId = `${fieldId}-error`;
  const describedBy = [hint !== undefined && hintId, error !== undefined && errorId].filter(Boolean).join(" ");

  return (
    <div className={cx("flex flex-col gap-2", className)}>
      <label htmlFor={fieldId} className="px-1 text-secondary font-medium text-ink-muted">
        {label}
      </label>
      <textarea
        id={fieldId}
        rows={rows}
        aria-invalid={error !== undefined || undefined}
        aria-describedby={describedBy || undefined}
        className={cx(
          "block w-full resize-none rounded-md bg-surface px-4 py-3.5 text-body text-ink shadow-[inset_0_0_0_1px_var(--control-line)] outline-offset-2 field-sizing-content placeholder:text-ink-muted",
          rows === 2 ? "min-h-18" : "min-h-24",
          error !== undefined && "shadow-[inset_0_0_0_2px_var(--danger-text)]",
        )}
        {...textarea}
      />
      {hint !== undefined && (
        <p id={hintId} className="px-1 text-secondary text-ink-muted">
          {hint}
        </p>
      )}
      {error !== undefined && (
        <p id={errorId} className="flex items-start gap-2 px-1 pt-0.5 text-secondary font-medium text-danger-text">
          <Icon icon={CircleAlert} className="mt-px flex-none" size={18} />
          <span>{error}</span>
        </p>
      )}
    </div>
  );
}
