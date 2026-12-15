import { type Actor, can, type Target } from "./permissions/can";
import type { Action } from "./permissions/actions";

/** Values a refusal can carry for its message: ids, names, dates, counts. */
export type RefusalParams = Record<string, string | number | readonly string[]>;

/**
 * A write that Huni refuses for a reason people should see ("There's already a
 * room 3D"). `code` picks the message; `params` fill it. Thrown inside
 * withOrg(), so nothing of the write is kept. Server actions turn it into the
 * form's error; anything else that's thrown is a bug.
 */
export class Refused<Code extends string = string> extends Error {
  constructor(
    readonly code: Code,
    readonly params: RefusalParams = {},
  ) {
    super(`Refused: ${code}`);
    this.name = "Refused";
  }
}

/** `can()` said no. Pages show "Not allowed" naming the owner. */
export class NotAllowed extends Error {
  constructor(readonly action: Action) {
    super(`Not allowed: ${action}`);
    this.name = "NotAllowed";
  }
}

/** Throws NotAllowed unless `can()` allows it. */
export function assertCan(actor: Actor, action: Action, kosId?: string, target?: Target): void {
  if (!can(actor, action, kosId, target)) throw new NotAllowed(action);
}

/** A thing that isn't there, or isn't in this org (RLS hides other orgs' rows, so both look the same). */
export class NotFound extends Error {
  constructor(readonly what: string) {
    super(`Not found: ${what}`);
    this.name = "NotFound";
  }
}
