/**
 * The area a kos is in, for "14 rooms, Tebet": the part of the address after
 * the street, split at commas and line breaks. An address with one part is
 * its own area. Kos have no area field, so this reads what owners type.
 */
export function areaFromAddress(address: string): string | null {
  const parts = address
    .split(/[,\n]/)
    .map((part) => part.trim())
    .filter(Boolean);
  return parts[1] ?? parts[0] ?? null;
}
