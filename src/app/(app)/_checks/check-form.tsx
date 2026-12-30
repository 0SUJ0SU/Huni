"use client";

import { Camera, Key, Plus } from "lucide-react";
import { unstable_rethrow, useRouter } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import { type ReactNode, useRef, useState, useTransition } from "react";
import { Button } from "@/components/button";
import { Card } from "@/components/card";
import { Icon } from "@/components/icon";
import { ListRow } from "@/components/list-row";
import { Section } from "@/components/section";
import { Sheet } from "@/components/sheet";
import { StickyActions } from "@/components/sticky-actions";
import { Switch } from "@/components/switch";
import { formatList } from "@/i18n/format";
import { parseLocale } from "@/i18n/config";
import { refusalMessage } from "@/i18n/refusal";
import type { CheckArea, CheckDetail } from "@/server/checks/read";
import { addArea, type CheckState, finish, removeArea, saveArea, saveKeys, startRoomCheck } from "./actions";
import { CheckRow } from "./area-row";
import { areaKey, areaLine, isChecked, photoUrl } from "./areas";
import { AreaThumb } from "./check-photo";
import { AddAreaForm, AreaForm, FinishAnyway, KeysForm, SHEET_TITLE } from "./check-sheets";
import { PhotoButton } from "./photo-button";
import { type Upload, useUploads } from "./use-uploads";

type Open = { sheet: "area"; key: string } | { sheet: "add" | "keys" | "finish" } | null;

/** The check couldn't be started. `refusal` says why, when the server did. */
class NotStarted extends Error {
  constructor(readonly state: CheckState) {
    super("check not started");
  }
}

/**
 * The room check itself (CareCheckIn, CareCheckOut): each area with its photo,
 * note and flag, Add an area, the keys, and Finish. Everything saves as it's
 * done. The check starts with the first thing saved, so just looking makes none.
 */
export function CheckForm({ check, hint }: { check: CheckDetail; hint: ReactNode }) {
  const t = useTranslations("checks");
  const tArea = useTranslations("checkArea");
  const tCommon = useTranslations("common.button");
  const tRefusal = useTranslations("refusal");
  const locale = parseLocale(useLocale());
  const router = useRouter();
  const [open, setOpen] = useState<Open>(null);
  const [keys, setKeys] = useState<number | null>(check.keysCount);
  const [problem, setProblem] = useState<string | null>(null);
  const [finishing, startFinishing] = useTransition();
  const starting = useRef<ReturnType<typeof startRoomCheck> | null>(null);

  /** The check's id and its default areas' ids, starting it when this is the first thing saved. */
  async function started(): Promise<{ checkId: string; ids: Record<string, string> }> {
    if (check.id) return { checkId: check.id, ids: {} };
    // One start for photos taken in quick succession.
    starting.current ??= startRoomCheck(check.occupancyId, check.kind);
    try {
      const result = await starting.current;
      if (result.refusal) throw new NotStarted({ refusal: result.refusal });
      return result;
    } catch (error) {
      starting.current = null;
      throw error;
    }
  }

  async function itemIdOf(area: CheckArea): Promise<string> {
    if (check.id || area.custom) return area.id;
    return (await started()).ids[area.area] ?? area.id;
  }

  const { uploads, take, retry } = useUploads(itemIdOf);

  /** Runs a save and says what went wrong, or null. A save that never reached the server is most likely the connection. */
  async function run(work: () => Promise<CheckState>): Promise<string | null> {
    try {
      // A redirect can also arrive as no answer at all.
      const refusal = ((await work()) as CheckState | undefined)?.refusal;
      if (refusal) router.refresh();
      return refusal ? refusalMessage(tRefusal, refusal, locale) : null;
    } catch (error) {
      // Finishing goes to another page, which arrives here as a redirect.
      unstable_rethrow(error);
      if (error instanceof NotStarted && error.state.refusal) return refusalMessage(tRefusal, error.state.refusal, locale);
      return t("notSaved");
    }
  }

  const checkIn = check.kind === "move_in";
  const nameOf = (area: CheckArea) => (area.custom ? area.area : tArea(area.area as "bed"));
  const keysTitle = checkIn ? t("keysGiven") : t("keysReturned");
  const finishLabel = checkIn ? t("finishIn") : t("finishOut");
  /** A saved photo stays on screen until the page has it. */
  const shown = (area: CheckArea, upload: Upload | undefined) =>
    upload?.preview && (upload.state !== "saved" || upload.was === area.photo) ? upload.preview : photoUrl(area);

  const uploading = Object.values(uploads).some((u) => u.state === "uploading");
  const failed = check.areas.filter((a) => uploads[areaKey(a)]?.state === "failed");
  const unchecked = check.areas.filter((a) => !isChecked(a) && !uploads[areaKey(a)]?.preview);
  const missing = [
    ...(unchecked.length ? [t("missingAreas", { areas: formatList(unchecked.map(nameOf), locale) })] : []),
    ...(failed.length ? [t("missingPhotos", { areas: formatList(failed.map(nameOf), locale) })] : []),
  ];

  async function keepKeys(count: number): Promise<string | null> {
    const before = keys;
    setKeys(count);
    const wrong = await run(async () => saveKeys((await started()).checkId, count));
    if (wrong) setKeys(before);
    return wrong;
  }

  function finishNow() {
    setProblem(null);
    startFinishing(async () => {
      const wrong = await run(async () => {
        const { checkId } = await started();
        return finish({ checkId, roomId: check.roomId, kind: check.kind, keysCount: keys! });
      });
      setProblem(wrong);
    });
  }

  function pressFinish() {
    setProblem(null);
    if (keys === null) setOpen({ sheet: "keys" });
    else if (missing.length > 0) setOpen({ sheet: "finish" });
    else finishNow();
  }

  function row(area: CheckArea) {
    const key = areaKey(area);
    const upload = uploads[key];
    const name = nameOf(area);
    const src = shown(area, upload);
    const line = areaLine(src && area.photo === null ? { ...area, photo: "new" } : area, check.moveIn?.areas ?? null);
    const words = line === "note" ? area.note! : t(`line.${line}`);
    const add = (
      <PhotoButton camera variant="white" className="min-w-22 px-5!" label={t("addPhotoOf", { area: name })} onFile={(file) => void take(area, file)}>
        {t("addPhoto")}
      </PhotoButton>
    );
    const common = { title: name, onOpen: () => setOpen({ sheet: "area", key }) };
    const thumb = <AreaThumb src={src} icon={line === "unchecked" ? Camera : undefined} dim={upload?.state === "uploading"} />;
    if (upload?.state === "uploading") return <CheckRow key={key} {...common} leading={thumb} line={t("uploading")} />;
    if (upload?.state === "failed") {
      return (
        <CheckRow
          key={key}
          {...common}
          leading={thumb}
          line={t("uploadFailed")}
          tone="error"
          action={
            <Button variant="white" edge className="px-5!" aria-label={t("tryAgainOf", { area: name })} onClick={() => retry(area)}>
              {tCommon("tryAgain")}
            </Button>
          }
        />
      );
    }
    if (upload?.state === "refused") {
      return <CheckRow key={key} {...common} leading={thumb} line={tRefusal(upload.code)} tone="error" action={area.photo === null ? add : undefined} />;
    }
    return (
      <CheckRow
        key={key}
        {...common}
        leading={thumb}
        line={words}
        tone={area.flagged ? "wrong" : undefined}
        mark={line === "unchecked" ? undefined : area.flagged ? "wrong" : "fine"}
        action={line === "unchecked" ? add : undefined}
      />
    );
  }

  const openArea = open?.sheet === "area" ? check.areas.find((a) => areaKey(a) === open.key) : undefined;
  const close = () => setOpen(null);
  const allKeys = !checkIn && check.keysTotal ? check.keysTotal : null;
  const keysLine = keys === null ? t("notCounted") : allKeys !== null ? t("keysOf", { count: keys, total: allKeys }) : undefined;

  return (
    <>
      <Section title={t("roomCheck")}>
        <Card>
          {check.areas.map(row)}
          <ListRow icon={Plus} title={t("addArea")} chevron button={{ onClick: () => setOpen({ sheet: "add" }) }} />
        </Card>
      </Section>
      <Card>
        {allKeys !== null ? (
          <CheckRow
            leading={<Icon icon={Key} className="flex-none" />}
            title={keysTitle}
            line={keysLine!}
            onOpen={() => setOpen({ sheet: "keys" })}
            action={<Switch checked={keys === allKeys} label={t("allKeysBack")} onChange={(all) => void keepKeys(all ? allKeys : 0).then(setProblem)} />}
          />
        ) : (
          <ListRow icon={Key} title={keysTitle} secondary={keysLine} amount={keys ?? undefined} chevron button={{ onClick: () => setOpen({ sheet: "keys" }) }} />
        )}
      </Card>
      {hint}
      {problem && open?.sheet !== "finish" && (
        <p role="alert" className="px-1 text-secondary font-medium text-danger-text">
          {problem}
        </p>
      )}
      <StickyActions>
        <Button className="flex-1 shadow-float" pending={finishing || uploading} onClick={pressFinish}>
          {finishLabel}
        </Button>
      </StickyActions>

      <Sheet open={open !== null && (open.sheet !== "area" || openArea !== undefined)} onClose={close} labelledBy={SHEET_TITLE}>
        {openArea && (
          <AreaForm
            key={areaKey(openArea)}
            area={openArea}
            title={nameOf(openArea)}
            photo={shown(openArea, uploads[areaKey(openArea)])}
            uploading={uploads[areaKey(openArea)]?.state === "uploading"}
            onFile={(file) => void take(openArea, file)}
            save={(input) => run(async () => saveArea(await itemIdOf(openArea), input))}
            remove={() => run(() => removeArea(openArea.id))}
            onDone={close}
          />
        )}
        {open?.sheet === "add" && <AddAreaForm add={(name) => run(async () => addArea((await started()).checkId, name))} onDone={close} />}
        {open?.sheet === "keys" && <KeysForm title={keysTitle} start={keys ?? allKeys ?? 1} total={allKeys} save={keepKeys} onDone={close} />}
        {open?.sheet === "finish" && <FinishAnyway missing={missing} label={finishLabel} pending={finishing} error={problem} onFinish={finishNow} onBack={close} />}
      </Sheet>
    </>
  );
}
