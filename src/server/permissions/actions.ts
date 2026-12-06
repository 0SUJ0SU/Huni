/**
 * Every action `can()` decides (spec section 7). Each phase adds its actions
 * here, with rows in the matrix test.
 */
export const ACTIONS = [
  "kos.read",
  "kos.create",
  "kos.update",
  "kos.archive",
  "kos.settings.update",
  "room.read",
  "member.read",
  "board.post",
  "broadcast.send",
  "payment.recordCash",
  "org.switch",
] as const;

export type Action = (typeof ACTIONS)[number];

/** Reads stay allowed for owners on archived kos; everything else is refused there. */
export const READ_ACTIONS = ["kos.read", "room.read", "member.read"] as const satisfies readonly Action[];

/** Caretaker actions that follow a kos toggle. */
export const CARETAKER_TOGGLES = {
  "board.post": "caretakerCanPost",
  "broadcast.send": "caretakerCanBroadcast",
  "payment.recordCash": "caretakerCanRecordCash",
} as const satisfies Partial<Record<Action, string>>;
