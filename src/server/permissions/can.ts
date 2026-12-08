import type { Role } from "../auth/roles";
import { type Action, CARETAKER_TOGGLES, READ_ACTIONS } from "./actions";

/** What `can()` needs to know about one kos. Loaded with the actor. */
export type ActorKos = {
  archived: boolean;
  caretakerCanPost: boolean;
  caretakerCanBroadcast: boolean;
  caretakerCanRecordCash: boolean;
};

/**
 * The signed-in member, built once per request by `requireMember()`.
 * `kos` holds the kos this member can see in the active org: all of them for
 * an owner, the assigned ones for a caretaker, their own for a tenant.
 * A kos that isn't in the map (another org's, say) is refused.
 */
export type Actor = {
  userId: string;
  orgId: string;
  memberId: string;
  role: Role;
  /** A demo user: never emailed, tagged in Sentry. */
  isDemo: boolean;
  caretakerKosIds: readonly string[];
  tenantKosId: string | null;
  tenantRoomId: string | null;
  kos: Readonly<Record<string, ActorKos>>;
  /** The org owner's display name, for "Only Ibu Sari can change this". Null if it can't be read. */
  ownerName: string | null;
};

const readActions: readonly Action[] = READ_ACTIONS;

function isToggleAction(action: Action): action is keyof typeof CARETAKER_TOGGLES {
  return action in CARETAKER_TOGGLES;
}

/**
 * Pure and synchronous. `kos.create` and `org.switch` ignore `kosId`; every other
 * action needs it and is refused without it.
 *
 * - Owner: everything in their org; on an archived kos, reads only.
 * - Caretaker: reads on assigned kos, plus the toggle actions where the kos
 *   allows them. An archived kos counts as not assigned.
 * - Tenant: reads their own kos, even after it's archived. `room.read` also
 *   needs `roomId`, and is yes only for their own room.
 *
 * `roomId` matters only for a tenant's `room.read` for now; owners and
 * caretakers ignore it. Room-level actions in later phases use it too.
 */
export function can(actor: Actor, action: Action, kosId?: string, roomId?: string): boolean {
  if (action === "org.switch") return true;
  if (action === "kos.create") return actor.role === "owner";

  if (!kosId) return false;
  const kos = Object.hasOwn(actor.kos, kosId) ? actor.kos[kosId] : undefined;
  if (!kos) return false;

  switch (actor.role) {
    case "owner":
      return !kos.archived || readActions.includes(action);
    case "caretaker":
      if (kos.archived || !actor.caretakerKosIds.includes(kosId)) return false;
      if (isToggleAction(action)) return kos[CARETAKER_TOGGLES[action]];
      return readActions.includes(action);
    case "tenant":
      if (kosId !== actor.tenantKosId) return false;
      if (action === "kos.read") return true;
      if (action === "room.read") return roomId !== undefined && roomId === actor.tenantRoomId;
      return false;
  }
}
