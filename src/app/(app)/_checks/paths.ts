import type { CheckKind } from "@/server/checks/checks";

/** Each role has its own copy of these routes, under its own layout. */
export type RoleBase = "/owner" | "/caretaker" | "/tenant";

const SEGMENTS = { move_in: "check-in", move_out: "check-out" } as const;

/** Where a check is done, started or not. Owners and caretakers. */
export const checkPath = (base: Exclude<RoleBase, "/tenant">, occupancyId: string, kind: CheckKind) => `${base}/stays/${occupancyId}/${SEGMENTS[kind]}`;

/** A finished check with its photos. */
export const finishedCheckPath = (base: RoleBase, checkId: string) => `${base}/checks/${checkId}`;

export function checkKindOf(segment: string): CheckKind | null {
  return segment === SEGMENTS.move_in ? "move_in" : segment === SEGMENTS.move_out ? "move_out" : null;
}
