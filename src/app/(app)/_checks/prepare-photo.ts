import { MAX_PHOTO_BYTES } from "@/lib/photo-limit";

export type PhotoRefusal = "not-an-image" | "photo-too-large";

const TIMEOUT_MS = 30_000;
const TARGET_BYTES = 200 * 1024;

const tooLong = () => new Promise<never>((_, reject) => setTimeout(() => reject(new Error("compressing took too long")), TIMEOUT_MS));

/**
 * A picked file as the JPEG we upload, about 200 KB, or why it can't be one.
 * Drawing it again also leaves the location behind. `useWebWorker` stays off
 * because the library would load its worker from a public CDN.
 * `exifOrientation` is given because the browser already turns the photo
 * upright, and the library never answers when a photo's EXIF is damaged.
 *
 * The library encodes the photo again until it's small enough, and each time
 * can take a second on a busy phone, since the browser waits for a quiet
 * moment. Starting at 70% quality takes fewer goes and keeps more pixels. A
 * photo that's already small gets one more go, or the library would make up to
 * ten to beat its size.
 */
export async function preparePhoto(file: File): Promise<Blob | PhotoRefusal> {
  if (!file.type.startsWith("image/")) return "not-an-image";
  let photo: Blob;
  try {
    const { default: compress } = await import("browser-image-compression");
    photo = await Promise.race([
      compress(file, {
        maxSizeMB: TARGET_BYTES / 1024 / 1024,
        maxWidthOrHeight: 1600,
        initialQuality: 0.7,
        maxIteration: file.size <= TARGET_BYTES ? 1 : 10,
        fileType: "image/jpeg",
        useWebWorker: false,
        preserveExif: false,
        exifOrientation: 1,
      }),
      tooLong(),
    ]);
  } catch {
    // The name said image and the browser couldn't draw it.
    return "not-an-image";
  }
  return photo.size > MAX_PHOTO_BYTES ? "photo-too-large" : photo;
}
