/**
 * Every action `can()` decides (spec section 7). Each phase adds its actions
 * here, with rows in the matrix test.
 */
export const ACTIONS = [
  "kos.read",
  "kos.create",
  "kos.update",
  "kos.archive",
  "kos.restore",
  "kos.settings.update",
  "room.read",
  "room.create",
  "room.update",
  "room.archive",
  "room.restore",
  "room.setRent",
  "room.browse",
  "roomType.read",
  "roomType.create",
  "roomType.update",
  "roomType.archive",
  "roomType.changePrice",
  "member.read",
  "occupant.read",
  "occupant.readEmergency",
  "invite.tenant.create",
  "invite.tenant.revoke",
  "invite.caretaker.create",
  "invite.caretaker.revoke",
  "caretaker.manage",
  "stay.move",
  "stay.end",
  "stay.cancel",
  "check.perform",
  "check.read",
  "moveRequest.create",
  "moveRequest.withdraw",
  "moveRequest.decide",
  "moveOut.create",
  "moveOut.withdraw",
  "moveOut.confirm",
  "moveOut.cancel",
  "board.post",
  "broadcast.send",
  "payment.recordCash",
  "profile.update",
  "notification.read",
  "org.switch",
] as const;

export type Action = (typeof ACTIONS)[number];

/** Reads stay allowed on an archived kos. Everything else is refused there, except `kos.restore` for owners. */
export const READ_ACTIONS = [
  "kos.read",
  "room.read",
  "roomType.read",
  "member.read",
  "occupant.read",
  "occupant.readEmergency",
  "check.read",
] as const satisfies readonly Action[];

/** Actions that don't belong to a kos: `kosId` is ignored. */
export const KOSLESS_ACTIONS = ["kos.create", "org.switch", "profile.update", "notification.read"] as const satisfies readonly Action[];

/** What a caretaker may do on an assigned kos, besides the toggle actions. Emergency contacts are left out on purpose. */
export const CARETAKER_ACTIONS = [
  "kos.read",
  "room.read",
  "roomType.read",
  "member.read",
  "occupant.read",
  "check.read",
  "check.perform",
] as const satisfies readonly Action[];

/** Caretaker actions that follow a kos toggle. */
export const CARETAKER_TOGGLES = {
  "board.post": "caretakerCanPost",
  "broadcast.send": "caretakerCanBroadcast",
  "payment.recordCash": "caretakerCanRecordCash",
} as const satisfies Partial<Record<Action, string>>;

/** A tenant's own actions: owners and caretakers never take them, even in their own org. */
export const TENANT_ONLY_ACTIONS = [
  "room.browse",
  "moveRequest.create",
  "moveRequest.withdraw",
  "moveOut.create",
  "moveOut.withdraw",
] as const satisfies readonly Action[];
