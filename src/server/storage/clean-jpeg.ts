/**
 * Segments a browser needs to draw a JPEG: JFIF (APP0), the colour profile
 * (APP2, when it is one) and Adobe's colour transform (APP14). EXIF and XMP
 * (APP1), IPTC (APP13), comments and the rest can hold where a photo was
 * taken, so they go.
 */
function keeps(marker: number, body: Uint8Array): boolean {
  if (marker === 0xfe) return false;
  if (marker < 0xe0 || marker > 0xef) return true;
  if (marker === 0xe2) return String.fromCharCode(...body.subarray(0, 11)) === "ICC_PROFILE";
  return marker === 0xe0 || marker === 0xee;
}

/**
 * A JPEG without its location or any other data about the photo, or null when
 * the bytes aren't a whole JPEG. The browser already sends a clean one. This
 * covers a request that didn't come from our page. Anything after the end of
 * the picture goes too, since phones put a second image or a video there.
 */
export function cleanJpeg(bytes: Uint8Array): Uint8Array | null {
  if (bytes[0] !== 0xff || bytes[1] !== 0xd8) return null;
  const parts: Uint8Array[] = [bytes.subarray(0, 2)];
  let at = 2;
  let scans = 0;
  while (at + 1 < bytes.length) {
    if (bytes[at] !== 0xff) return null;
    const marker = bytes[at + 1]!;
    // Fill bytes before a marker.
    if (marker === 0xff) {
      at += 1;
      continue;
    }
    if (marker === 0xd9) {
      if (scans === 0) return null;
      parts.push(bytes.subarray(at, at + 2));
      return join(parts);
    }
    if (at + 3 >= bytes.length) return null;
    const length = (bytes[at + 2]! << 8) | bytes[at + 3]!;
    let end = at + 2 + length;
    if (length < 2 || end > bytes.length) return null;
    if (marker === 0xda) {
      scans += 1;
      // The picture itself runs to the next real marker. FF00 and restart markers are part of it.
      while (end + 1 < bytes.length && !(bytes[end] === 0xff && bytes[end + 1] !== 0 && !(bytes[end + 1]! >= 0xd0 && bytes[end + 1]! <= 0xd7))) end += 1;
    }
    if (keeps(marker, bytes.subarray(at + 4, end))) parts.push(bytes.subarray(at, end));
    at = end;
  }
  return null;
}

function join(parts: readonly Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.byteLength, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.byteLength;
  }
  return out;
}
