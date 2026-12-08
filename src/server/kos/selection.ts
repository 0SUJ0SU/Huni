import "server-only";
import { and, asc, eq, inArray, isNull } from "drizzle-orm";
import { cookies } from "next/headers";
import type { KosTimeZone } from "@/i18n/format";
import { kos } from "../db/schema/huni";
import { withOrg } from "../db/with-org";
import { type Actor, can } from "../permissions/can";

/**
 * The kos switcher (spec section 10, Kos switchers). The choice is stored per
 * user in the `huni_kos` cookie as `userId.orgId.kosId` (or `all`), and checked
 * with can() on every request: a stored kos that's gone, archived or not this
 * member's falls back to the first valid one.
 */
export const KOS_COOKIE = "huni_kos";
export const ALL_KOS = "all";

export type KosOption = { id: string; name: string; timeZone: KosTimeZone };

export type KosChoice = {
  /** The active kos this member can switch between, oldest first. */
  options: KosOption[];
  /** Owners may choose "All kos"; caretakers can't. */
  allowAll: boolean;
  /** A kos id, or ALL_KOS. Null when there's no kos to show. */
  selected: string | null;
};

export function kosCookieValue(actor: Pick<Actor, "userId" | "orgId">, choice: string): string {
  return `${actor.userId}.${actor.orgId}.${choice}`;
}

/** The stored choice for this user and org, or null when the cookie belongs to someone or somewhere else. */
export function parseKosCookie(actor: Pick<Actor, "userId" | "orgId">, value: string | undefined): string | null {
  if (!value) return null;
  const [userId, orgId, choice, ...rest] = value.split(".");
  if (rest.length || userId !== actor.userId || orgId !== actor.orgId || !choice) return null;
  return choice;
}

/** Picks the choice to show: the stored one if it's still valid, else All (owners) or the first kos. */
export function resolveKosChoice(actor: Actor, options: KosOption[], stored: string | null): KosChoice {
  const allowAll = actor.role === "owner";
  const valid = (id: string) => options.some((o) => o.id === id) && can(actor, "kos.read", id) && !actor.kos[id]?.archived;
  let selected: string | null;
  if (stored === ALL_KOS && allowAll) selected = ALL_KOS;
  else if (stored && stored !== ALL_KOS && valid(stored)) selected = stored;
  else if (allowAll && options.length > 0) selected = ALL_KOS;
  else selected = options.find((o) => valid(o.id))?.id ?? null;
  return { options, allowAll, selected };
}

/** The active kos the member may switch between: every kos for an owner, the assigned ones for a caretaker. */
export async function kosOptions(actor: Actor): Promise<KosOption[]> {
  if (actor.role === "tenant") return [];
  const ids = Object.entries(actor.kos)
    .filter(([, k]) => !k.archived)
    .map(([id]) => id);
  if (!ids.length) return [];
  return withOrg({ orgId: actor.orgId, userId: actor.userId }, (tx) =>
    tx
      .select({ id: kos.id, name: kos.name, timeZone: kos.timezone })
      .from(kos)
      .where(and(inArray(kos.id, ids), eq(kos.orgId, actor.orgId), isNull(kos.archivedAt)))
      .orderBy(asc(kos.createdAt), asc(kos.name)),
  );
}

export async function currentKosChoice(actor: Actor): Promise<KosChoice> {
  const stored = parseKosCookie(actor, (await cookies()).get(KOS_COOKIE)?.value);
  return resolveKosChoice(actor, await kosOptions(actor), stored);
}

/** The kos one-kos pages show (Rooms): the selected kos, or the first when "All kos" is selected. */
export function singleKos(choice: KosChoice): KosOption | null {
  if (choice.selected === ALL_KOS) return choice.options[0] ?? null;
  return choice.options.find((o) => o.id === choice.selected) ?? null;
}
