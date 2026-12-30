"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import type { CheckArea } from "@/server/checks/read";
import { areaKey } from "./areas";
import { type PhotoRefusal, preparePhoto } from "./prepare-photo";

export type Upload =
  | { state: "uploading"; preview: string | null }
  /** Kept, so Try again sends the same photo. */
  | { state: "failed"; preview: string; photo: Blob }
  | { state: "refused"; code: PhotoRefusal; preview: null }
  /** Shown from here until the page brings the saved one, which has a tag other than `was`. */
  | { state: "saved"; preview: string; was: string | null };

/** A photo that hasn't arrived after this long has failed. */
const TIMEOUT_MS = 60_000;

/**
 * Photos of one check, by area. Each uploads as soon as it's taken, on its own,
 * so one that fails doesn't hold up the others.
 */
export function useUploads(itemIdOf: (area: CheckArea) => Promise<string>) {
  const router = useRouter();
  const [uploads, setUploads] = useState<Record<string, Upload>>({});
  const previews = useRef<string[]>([]);
  useEffect(() => {
    const urls = previews.current;
    return () => urls.forEach((url) => URL.revokeObjectURL(url));
  }, []);
  const set = (key: string, upload: Upload) => setUploads((all) => ({ ...all, [key]: upload }));

  async function send(area: CheckArea, photo: Blob, preview: string) {
    const key = areaKey(area);
    set(key, { state: "uploading", preview });
    try {
      const itemId = await itemIdOf(area);
      const form = new FormData();
      form.set("photo", photo, "photo.jpg");
      const response = await fetch(`/api/checks/items/${itemId}/photo`, { method: "POST", body: form, signal: AbortSignal.timeout(TIMEOUT_MS) });
      if (!response.ok) {
        // Signed out, no longer their kos, or someone finished the check. The page knows what to show.
        if (response.status < 500) router.refresh();
        set(key, { state: "failed", preview, photo });
        return;
      }
      set(key, { state: "saved", preview, was: area.photo });
      router.refresh();
    } catch {
      set(key, { state: "failed", preview, photo });
    }
  }

  async function take(area: CheckArea, file: File) {
    const key = areaKey(area);
    set(key, { state: "uploading", preview: null });
    const photo = await preparePhoto(file);
    if (typeof photo === "string") return set(key, { state: "refused", code: photo, preview: null });
    const preview = URL.createObjectURL(photo);
    previews.current.push(preview);
    await send(area, photo, preview);
  }

  function retry(area: CheckArea) {
    const upload = uploads[areaKey(area)];
    if (upload?.state === "failed") void send(area, upload.photo, upload.preview);
  }

  return { uploads, take, retry };
}
