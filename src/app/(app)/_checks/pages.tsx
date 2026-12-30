import { notFound, redirect } from "next/navigation";
import { checkDetail, checkFor } from "@/server/checks/read";
import { NotAllowed, NotFound } from "@/server/errors";
import type { Actor } from "@/server/permissions/can";
import { CheckScreen } from "./check-screen";
import { checkKindOf, finishedCheckPath, type RoleBase } from "./paths";

/** Doing a check. Once it's finished, by anyone, this opens the finished one. */
export async function OpenCheck({
  actor,
  base,
  occupancyId,
  segment,
  back,
  notAllowed,
}: {
  actor: Actor;
  base: Exclude<RoleBase, "/tenant">;
  occupancyId: string;
  /** The last part of the address: "check-in" or "check-out". */
  segment: string;
  back: (check: { roomId: string; kind: "move_in" | "move_out" }) => string;
  notAllowed?: React.ReactNode;
}) {
  const kind = checkKindOf(segment);
  if (!kind) notFound();
  const check = await orNotFound(checkFor(actor, occupancyId, kind), notAllowed !== undefined);
  if (!check) return notAllowed;
  if (check.doneAt) redirect(finishedCheckPath(base, check.id!));
  return <CheckScreen check={check} backHref={back(check)} />;
}

/** A finished check. */
export async function FinishedCheck({ actor, checkId, back, notAllowed }: { actor: Actor; checkId: string; back: (roomId: string) => string; notAllowed?: React.ReactNode }) {
  const check = await orNotFound(checkDetail(actor, checkId), notAllowed !== undefined);
  if (!check) return notAllowed;
  return <CheckScreen check={check} backHref={back(check.roomId)} />;
}

/** The answer, or null when it isn't theirs to see and the page has its own words for that. */
async function orNotFound<T>(read: Promise<T>, saysNotAllowed: boolean): Promise<T | null> {
  try {
    return await read;
  } catch (error) {
    if (error instanceof NotAllowed && saysNotAllowed) return null;
    if (error instanceof NotFound || error instanceof NotAllowed) notFound();
    throw error;
  }
}
