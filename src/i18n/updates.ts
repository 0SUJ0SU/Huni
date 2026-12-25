import type { createTranslator } from "next-intl";
import type en from "../../messages/en.json";
import type { Update } from "@/server/notifications/read";
import type { Locale } from "./config";
import { formatDay, formatRupiah } from "./format";

/** next-intl's translator for the `updates` namespace. */
type UpdatesTranslator = ReturnType<typeof createTranslator<typeof en, "updates">>;

/**
 * An Update as its row's title and second line, worded from the names as they are today.
 * `owner` is the org owner's display name. A person or room that can't be
 * found any more reads "Someone" and "a room". A decided move says it all in the title.
 */
export function updateText(t: UpdatesTranslator, update: Update, ownerName: string | null, locale: Locale): { title: string; line: string | null } {
  const owner = ownerName ?? t("theOwner");
  const name = update.names.person ?? t("someone");
  const room = update.names.room ?? t("aRoom");
  const day = (date: string) => formatDay(date, locale);

  switch (update.kind) {
    case "tenant.joined":
      return { title: t("tenantJoined.title", { name }), line: t("tenantJoined.line", { room }) };
    case "caretaker.joined":
      return { title: t("caretakerJoined.title", { name }), line: t("caretakerJoined.line", { kos: update.kosName }) };
    case "moveRequest.decided":
      if (update.params.outcome === "approved") return { title: t("moveApproved", { owner, room, day: day(update.params.moveOn) }), line: null };
      if (update.params.outcome === "cancelled") return { title: t("moveCancelled", { room, day: day(update.params.moveOn) }), line: null };
      return { title: t("moveDeclined", { owner, room }), line: null };
    case "room.freed":
      return { title: t("roomFreed.title", { room, day: day(update.params.freeFrom) }), line: t("roomFreed.line", { owner }) };
    case "moveOut.sent":
      return { title: t("moveOutSent.title", { name }), line: t("moveOutSent.line", { room, day: day(update.params.lastDay) }) };
    case "moveOut.withdrawn":
      return { title: t("moveOutWithdrawn.title", { name }), line: t("moveOutWithdrawn.line", { room }) };
    case "moveOut.confirmed":
      return { title: t("moveOutConfirmed.title", { owner }), line: day(update.params.lastDay) };
    case "moveOut.cancelled":
      return { title: t("moveOutCancelled.title", { owner }), line: t("moveOutCancelled.line", { room }) };
    case "stay.moved": {
      const from = update.names.fromRoom ?? t("aRoom");
      return { title: t("stayMoved.title", { owner, room }), line: t("stayMoved.line", { from, day: day(update.params.moveOn) }) };
    }
    case "stay.ended":
      return { title: t("stayEnded.title", { owner, room }), line: t("stayEnded.line", { day: day(update.params.lastDay) }) };
    case "price.changed":
      return {
        title: t("priceChanged.title", { room }),
        line: t("priceChanged.line", { amount: formatRupiah(update.params.amount), day: day(update.params.fromDate) }),
      };
  }
}
