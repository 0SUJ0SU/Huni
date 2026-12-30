"use client";

import { Minus, Plus } from "lucide-react";
import { useTranslations } from "next-intl";
import { type FormEvent, useState } from "react";
import { Button } from "@/components/button";
import { IconButton } from "@/components/icon-button";
import { ListRow } from "@/components/list-row";
import { Switch } from "@/components/switch";
import { TextAreaField, TextField } from "@/components/text-field";
import type { CheckArea } from "@/server/checks/read";
import { CheckPhoto } from "./check-photo";
import { PhotoButton } from "./photo-button";


function useSave(onSaved: () => void) {
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  async function run(save: Promise<string | null>) {
    setPending(true);
    setError(null);
    const problem = await save;
    setPending(false);
    if (problem === null) onSaved();
    else setError(problem);
  }
  return { error, pending, run };
}

const Problem = ({ text }: { text: string | null }) =>
  text && (
    <p role="alert" className="px-1 text-secondary font-medium text-danger-text">
      {text}
    </p>
  );

export const SHEET_TITLE = "check-sheet-title";
const Title = ({ children }: { children: string }) => (
  <h2 id={SHEET_TITLE} className="px-1 font-display text-sheet break-words">
    {children}
  </h2>
);

/** One area: its photo, a note and whether something's wrong. */
export function AreaForm({
  area,
  title,
  photo,
  uploading,
  onFile,
  save,
  remove,
  onDone,
}: {
  area: CheckArea;
  title: string;
  photo: string | null;
  uploading: boolean;
  onFile: (file: File) => void;
  save: (input: { note: string; flagged: boolean }) => Promise<string | null>;
  remove: () => Promise<string | null>;
  onDone: () => void;
}) {
  const t = useTranslations("checks");
  const [note, setNote] = useState(area.note ?? "");
  const [flagged, setFlagged] = useState(area.flagged);
  const { error, pending, run } = useSave(onDone);
  return (
    <form
      className="flex flex-col gap-5"
      onSubmit={(event: FormEvent) => {
        event.preventDefault();
        if (!pending) void run(save({ note, flagged }));
      }}
    >
      <Title>{title}</Title>
      {photo && <CheckPhoto src={photo} alt={t("photoOf", { area: title })} className="h-44 w-full rounded-lg object-cover" />}
      <div className="flex gap-2">
        <PhotoButton camera onFile={onFile} pending={uploading} className="flex-1 px-3!">
          {photo ? t("retake") : t("takePhoto")}
        </PhotoButton>
        <PhotoButton onFile={onFile} pending={uploading} className="flex-1 px-3!">
          {t("choosePhoto")}
        </PhotoButton>
      </div>
      <TextAreaField label={t("note")} rows={2} maxLength={200} value={note} onChange={(event) => setNote(event.target.value)} />
      <div className="rounded-md shadow-[inset_0_0_0_1px_var(--control-line)]">
        <ListRow title={t("wrong")} action={<Switch checked={flagged} onChange={setFlagged} label={t("wrong")} />} />
      </div>
      <Problem text={error} />
      <div className="flex flex-col gap-2">
        <Button type="submit" block pending={pending}>
          {t("save")}
        </Button>
        {area.custom && (
          <Button variant="text" className="text-danger-text" pending={pending} onClick={() => void run(remove())}>
            {t("removeArea")}
          </Button>
        )}
      </div>
    </form>
  );
}

export function AddAreaForm({ add, onDone }: { add: (name: string) => Promise<string | null>; onDone: () => void }) {
  const t = useTranslations("checks");
  const [name, setName] = useState("");
  const { error, pending, run } = useSave(onDone);
  return (
    <form
      className="flex flex-col gap-5"
      onSubmit={(event: FormEvent) => {
        event.preventDefault();
        if (!pending) void run(add(name));
      }}
    >
      <Title>{t("addArea")}</Title>
      <TextField label={t("areaName")} hint={t("areaHint")} maxLength={40} autoComplete="off" value={name} onChange={(event) => setName(event.target.value)} error={error ?? undefined} />
      <Button type="submit" block pending={pending}>
        {t("addArea")}
      </Button>
    </form>
  );
}

/** Counting keys, one tap at a time, up to 20. */
export function KeysForm({ title, start, total, save, onDone }: { title: string; start: number; total: number | null; save: (count: number) => Promise<string | null>; onDone: () => void }) {
  const t = useTranslations("checks");
  const [count, setCount] = useState(start);
  const { error, pending, run } = useSave(onDone);
  const step = (by: number) => setCount((n) => Math.min(20, Math.max(0, n + by)));
  return (
    <div className="flex flex-col gap-5">
      <Title>{title}</Title>
      <div className="flex items-center justify-center gap-6">
        <IconButton label={t("fewerKeys")} icon={Minus} look="outline" aria-disabled={count === 0 || undefined} onClick={() => step(-1)} />
        <span aria-live="polite" className="min-w-14 text-center font-display text-value-l tabular-nums">
          {count}
        </span>
        <IconButton label={t("moreKeys")} icon={Plus} look="outline" aria-disabled={count === 20 || undefined} onClick={() => step(1)} />
      </div>
      {total !== null && <p className="text-center text-secondary text-ink-muted">{t("keysGivenAtMoveIn", { count: total })}</p>}
      <Problem text={error} />
      <Button block pending={pending} onClick={() => void run(save(count))}>
        {t("save")}
      </Button>
    </div>
  );
}

/** Asked only when something's missing, since a finished check can't be changed. */
export function FinishAnyway({ missing, label, pending, error, onFinish, onBack }: { missing: string[]; label: string; pending: boolean; error: string | null; onFinish: () => void; onBack: () => void }) {
  const t = useTranslations("checks");
  return (
    <div className="flex flex-col gap-5">
      <Title>{t("finishAnyway")}</Title>
      <div className="flex flex-col gap-2 px-1 text-ink-muted">
        {missing.map((line) => (
          <p key={line} className="break-words">
            {line}
          </p>
        ))}
        <p>{t("finishFinal")}</p>
      </div>
      <Problem text={error} />
      <div className="flex flex-col gap-2">
        <Button block pending={pending} onClick={onFinish}>
          {label}
        </Button>
        <Button block variant="white" edge onClick={onBack}>
          {t("keepChecking")}
        </Button>
      </div>
    </div>
  );
}
