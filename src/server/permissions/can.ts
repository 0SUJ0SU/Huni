import type { IsoDate } from "@/lib/dates";
import type { Role } from "../auth/roles";
import type { TenantState } from "../auth/standing";
import type { moveOutStatus } from "../db/schema/huni";
import {
  type Action,
  CARETAKER_ACTIONS,
  CARETAKER_TOGGLES,
  KOSLESS_ACTIONS,
  READ_ACTIONS,
  TENANT_ONLY_ACTIONS,
} from "./actions";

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
 *
 * A membership that has ended (a removed caretaker, a tenant with no stay, a
 * former tenant past 90 days) never becomes an actor: `lookupMember()` treats
 * it like no membership.
 */
export type Actor = {
  userId: string;
  orgId: string;
  memberId: string;
  role: Role;
  /** A demo user: never emailed, tagged in Sentry. */
  isDemo: boolean;
  /** Assigned kos that aren't archived. */
  caretakerKosIds: readonly string[];
  /** Tenants: where they stand. Null for owners and caretakers. */
  tenantState: TenantState | null;
  /** Tenants: the kos of their current, upcoming or last stay. */
  tenantKosId: string | null;
  /** Tenants: the current room, or the upcoming one. Null for a former tenant. */
  tenantRoomId: string | null;
  /** Tenants: the stay behind `tenantState` (current, upcoming, or the last one that ended). */
  tenancyId: string | null;
  /** Former tenants: the last day of their read-only access. */
  accessUntil: IsoDate | null;
  kos: Readonly<Record<string, ActorKos>>;
  /** The org owner's display name, for "Only Ibu Sari can change this". Null if it can't be read. */
  ownerName: string | null;
};

/**
 * What the action is on, as the caller loaded it from the database. Only the
 * fields an action looks at matter; the rest are ignored.
 */
export type Target = {
  /** The room the thing is in: a room, its occupants. */
  roomId?: string;
  /** The member the thing belongs to: a profile, an emergency contact, a notification, a request or notice. */
  memberId?: string;
  /** Everyone who lived in the stay a condition check belongs to. */
  occupantIds?: readonly string[];
  /** A move-out notice's status. */
  noticeStatus?: (typeof moveOutStatus.enumValues)[number];
};

function includes<T extends Action>(list: readonly T[], action: Action): action is T {
  return (list as readonly string[]).includes(action);
}

/**
 * Pure and synchronous (spec section 7, `can()` additions). Kosless actions
 * (`kos.create`, `org.switch`, `profile.update`, `notification.read`) ignore
 * `kosId`; every other action needs it and is refused without it.
 *
 * - Owner: everything in their org except a tenant's own actions; on an
 *   archived kos, reads and `kos.restore` only.
 * - Caretaker: reads (no emergency contacts) and condition checks on assigned
 *   kos, plus the toggle actions where the kos allows them. An archived kos
 *   counts as not assigned.
 * - Tenant, current: their kos, their room and its occupants, room types and
 *   the room list, their own emergency contact and checks, move requests and
 *   move-out notices. Upcoming: the same, except the room list, move requests
 *   and notices. Former: only their kos's name and address. On an archived
 *   kos, reads only.
 * - Everyone: their own profile and notifications.
 */
export function can(actor: Actor, action: Action, kosId?: string, target: Target = {}): boolean {
  const own = target.memberId !== undefined && target.memberId === actor.memberId;
  if (includes(KOSLESS_ACTIONS, action)) {
    switch (action) {
      case "org.switch":
        return true;
      case "kos.create":
        return actor.role === "owner";
      case "profile.update":
      case "notification.read":
        return own;
    }
  }

  if (!kosId) return false;
  const kos = Object.hasOwn(actor.kos, kosId) ? actor.kos[kosId] : undefined;
  if (!kos) return false;

  switch (actor.role) {
    case "owner":
      if (includes(TENANT_ONLY_ACTIONS, action)) return false;
      return !kos.archived || action === "kos.restore" || includes(READ_ACTIONS, action);

    case "caretaker":
      if (kos.archived || !actor.caretakerKosIds.includes(kosId)) return false;
      if (action in CARETAKER_TOGGLES) return kos[CARETAKER_TOGGLES[action as keyof typeof CARETAKER_TOGGLES]];
      return includes(CARETAKER_ACTIONS, action);

    case "tenant":
      return tenantCan(actor, action, kosId, kos, target, own);
  }
}

function tenantCan(actor: Actor, action: Action, kosId: string, kos: ActorKos, target: Target, own: boolean): boolean {
  const state = actor.tenantState;
  if (!state || kosId !== actor.tenantKosId) return false;
  if (state === "former") return action === "kos.read";
  if (kos.archived && !includes(READ_ACTIONS, action)) return false;

  const current = state === "current";
  const ownRoom = target.roomId !== undefined && target.roomId === actor.tenantRoomId;
  switch (action) {
    case "kos.read":
    case "roomType.read":
      return true;
    case "room.read":
    case "occupant.read":
      return ownRoom;
    case "occupant.readEmergency":
      return own;
    case "check.read":
      return target.occupantIds?.includes(actor.memberId) ?? false;
    case "room.browse":
    case "moveRequest.create":
    case "moveOut.create":
      return current;
    case "moveRequest.withdraw":
      return current && own;
    case "moveOut.withdraw":
      return current && own && target.noticeStatus === "sent";
    default:
      return false;
  }
}
