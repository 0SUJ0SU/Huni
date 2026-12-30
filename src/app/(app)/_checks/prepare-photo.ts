import { MAX_PHOTO_BYTES } from "@/lib/photo-limit";

export type PhotoRefusal = "not-an-image" | "photo-too-large";

const TIMEOUT_MS = 30_000;

const tooLong = () => new Promise<never>((_, reject) => setTimeout(() => reject(new Error("compressing took too long")), TIMEOUT_MS));

/**
 * A picked file as the JPEG we upload, about 200 KB, or why it can't be one.
 * Drawing it again also leaves the location behind. `useWebWorker` stays off
 * because the library would load its worker from a public CDN.
 * `exifOrientation` is given because the browser already turns the photo
 * upright, and the library never answers when a photo's EXIF is damaged.
 */
export async function preparePhoto(file: File): Promise<Blob | PhotoRefusal> {
  if (!file.type.startsWith("image/")) return "not-an-image";
  let photo: Blob;
  try {
    const { default: compress } = await import("browser-image-compression");
    photo = await Promise.race([
      compress(file, { maxSizeMB: 0.2, maxWidthOrHeight: 1600, fileType: "image/jpeg", useWebWorker: false, preserveExif: false, exifOrientation: 1 }),
      tooLong(),
    ]);
  } catch {
    // The name said image and the browser couldn't draw it.
    return "not-an-image";
  }
  return photo.size > MAX_PHOTO_BYTES ? "photo-too-large" : photo;
}
