"use client";

import { QrCode } from "lucide-react";
import { useTranslations } from "next-intl";
import { useEffect, useId, useRef, useState } from "react";
import { Button } from "@/components/button";
import { Icon } from "@/components/icon";
import { Note } from "@/components/note";
import { Sheet } from "@/components/sheet";
import { inviteCodeIn } from "@/lib/invite-code";

/** The browser's own barcode reader. Chrome on Android has it, Safari doesn't, and TypeScript doesn't know it yet. */
type BarcodeReader = { detect(source: HTMLVideoElement): Promise<{ rawValue: string }[]> };
type BarcodeReaderClass = { new (options: { formats: string[] }): BarcodeReader; getSupportedFormats(): Promise<string[]> };

const READ_EVERY_MS = 250;

async function qrReader(): Promise<BarcodeReader | null> {
  const Reader = (window as { BarcodeDetector?: BarcodeReaderClass }).BarcodeDetector;
  if (!Reader || !navigator.mediaDevices?.getUserMedia) return null;
  const formats = await Reader.getSupportedFormats().catch((): string[] => []);
  return formats.includes("qr_code") ? new Reader({ formats: ["qr_code"] }) : null;
}

/**
 * "Scan the QR code instead". Where the browser can read a QR code it opens a
 * sheet with the camera. Anywhere else, or with the camera refused, it points
 * to the phone's own camera app, since the QR code is a link.
 */
export function ScanCode({ onCode }: { onCode: (code: string) => void }) {
  const t = useTranslations("join");
  const [reader, setReader] = useState<BarcodeReader | null>(null);
  const [unavailable, setUnavailable] = useState(false);
  const heading = useId();

  async function open() {
    const found = await qrReader();
    setUnavailable(found === null);
    setReader(found);
  }

  return (
    <div>
      <Button variant="white" edge block onClick={open} aria-haspopup="dialog">
        <Icon icon={QrCode} size={18} />
        {t("scan")}
      </Button>
      <div role="status">
        {unavailable && (
          <Note kind="info" className="mt-3">
            {t("scanUnavailable")}
          </Note>
        )}
      </div>
      <Sheet open={reader !== null} onClose={() => setReader(null)} labelledBy={heading}>
        <h2 id={heading} className="px-1 font-display text-sheet">
          {t("scanTitle")}
        </h2>
        {reader && (
          <Camera
            reader={reader}
            onCode={(code) => {
              setReader(null);
              onCode(code);
            }}
            onBlocked={() => {
              setReader(null);
              setUnavailable(true);
            }}
          />
        )}
        <Button variant="white" edge block onClick={() => setReader(null)}>
          {t("scanCancel")}
        </Button>
      </Sheet>
    </div>
  );
}

function Camera({ reader, onCode, onBlocked }: { reader: BarcodeReader; onCode: (code: string) => void; onBlocked: () => void }) {
  const t = useTranslations("join");
  const video = useRef<HTMLVideoElement>(null);
  const [other, setOther] = useState(false);
  const done = useRef({ onCode, onBlocked });
  useEffect(() => {
    done.current = { onCode, onBlocked };
  });

  useEffect(() => {
    let stopped = false;
    let stream: MediaStream | undefined;
    let timer: number | undefined;
    async function read() {
      const el = video.current;
      if (stopped || !el) return;
      // A frame that can't be read yet is tried again on the next turn.
      const found = el.readyState >= el.HAVE_CURRENT_DATA ? await reader.detect(el).catch(() => []) : [];
      if (stopped) return;
      for (const { rawValue } of found) {
        const code = inviteCodeIn(rawValue);
        if (code) return done.current.onCode(code);
      }
      if (found.length) setOther(true);
      timer = window.setTimeout(read, READ_EVERY_MS);
    }
    navigator.mediaDevices
      .getUserMedia({ video: { facingMode: "environment" } })
      .then(async (opened) => {
        stream = opened;
        const el = video.current;
        // Closed while the browser was asking: turn the camera off again.
        if (stopped || !el) return opened.getTracks().forEach((track) => track.stop());
        el.srcObject = opened;
        await el.play();
        await read();
      })
      .catch(() => {
        if (!stopped) done.current.onBlocked();
      });
    return () => {
      stopped = true;
      window.clearTimeout(timer);
      stream?.getTracks().forEach((track) => track.stop());
    };
  }, [reader]);

  return (
    <div className="flex flex-col gap-3">
      <video ref={video} playsInline muted aria-hidden="true" className="aspect-square w-full rounded-lg bg-surface-sunken object-cover" />
      <p role="status" className="px-1 text-secondary text-ink-muted">
        {t(other ? "scanOther" : "scanHint")}
      </p>
    </div>
  );
}
