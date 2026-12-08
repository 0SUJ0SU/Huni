/**
 * The name to greet someone by ("Hi, Sari"): the first word of their name,
 * skipping one of four honorifics in front: Ibu, Bu, Pak, Bapak ("Ibu Sari" →
 * "Sari", "Pak Joko" → "Joko"). The list stays short on purpose: other words
 * may be names. A name that is only an honorific is kept as it is.
 */
const HONORIFICS = new Set(["ibu", "bu", "pak", "bapak"]);

export function firstName(name: string | null | undefined): string {
  const words = name?.trim().split(/\s+/).filter(Boolean) ?? [];
  const index = words.findIndex((w) => !HONORIFICS.has(w.toLocaleLowerCase("id")));
  return words[index === -1 ? 0 : index] ?? "";
}
