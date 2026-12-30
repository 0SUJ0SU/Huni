const segment = (marker: number, body: readonly number[]) => [0xff, marker, (body.length + 2) >> 8, (body.length + 2) & 0xff, ...body];
const ascii = (text: string) => [...text].map((c) => c.charCodeAt(0));

/** The text an EXIF block below carries, to look for in what was stored. */
export const GPS_TEXT = "GPS -6.2088 106.8456";

/** The smallest bytes our upload takes as a JPEG. `fill` tells two apart. */
export function jpeg(fill: number): Uint8Array<ArrayBuffer> {
  return new Uint8Array([0xff, 0xd8, ...segment(0xe0, ascii("JFIF\0")), ...segment(0xda, [1]), fill, 0xff, 0, fill, 0xff, 0xd9]);
}

/** The same picture as `jpeg(fill)` from a phone that wrote where it was taken, in EXIF, XMP, a comment and after the end. */
export function jpegWithLocation(fill: number): Uint8Array<ArrayBuffer> {
  const plain = [...jpeg(fill)];
  const jfif = 2 + 2 + 2 + 5;
  return new Uint8Array([
    ...plain.slice(0, jfif),
    ...segment(0xe1, ascii(`Exif\0\0${GPS_TEXT}`)),
    ...segment(0xe1, ascii(`http://ns.adobe.com/xap/1.0/\0${GPS_TEXT}`)),
    ...segment(0xfe, ascii(GPS_TEXT)),
    ...plain.slice(jfif),
    ...ascii(GPS_TEXT),
  ]);
}
