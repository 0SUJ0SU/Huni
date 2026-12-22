/**
 * The area a kos is in, for "14 rooms, Tebet": the address between its first
 * and second comma. With no comma there's no area, and the row shows only the
 * room count. Kos have no area field, so this reads what owners type.
 */
export function areaFromAddress(address: string): string | null {
  const [, area] = address.split(",");
  return area?.trim() || null;
}
