import "server-only";
import * as Sentry from "@sentry/nextjs";
import { unstable_rethrow } from "next/navigation";
import type { RefusalData } from "@/i18n/refusal";
import { NotAllowed, NotFound, Refused } from "./errors";

/**
 * What a server action sends back when a writer throws: a `Refused` as its
 * code and params, for `refusalMessage()`. A page left open after something
 * was removed or access changed gets `NotFound` or `NotAllowed`, which says
 * "Try again" without reporting a bug. Anything else is a bug: reported, then
 * shown the same way. Next's redirect and notFound signals pass through.
 */
export function refusalData(error: unknown, area: string): RefusalData {
  unstable_rethrow(error);
  if (error instanceof Refused) return { code: error.code, params: error.params };
  if (!(error instanceof NotFound || error instanceof NotAllowed)) Sentry.captureException(error, { tags: { area } });
  return { code: "generic", params: {} };
}
