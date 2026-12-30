import { ClipboardCheck, DoorOpen, KeyRound } from "lucide-react";
import { getTranslations } from "next-intl/server";
import { Button } from "@/components/button";
import { Card } from "@/components/card";
import { ListRow } from "@/components/list-row";
import type { Locale } from "@/i18n/config";
import { formatDay } from "@/i18n/format";
import { firstName } from "@/lib/first-name";
import type { OwnerTodo } from "@/server/todo/owner";
import { checkPath } from "../../_checks/paths";
import { moveRequestPath, noticePath } from "../stays/paths";

export const todoCount = (todo: OwnerTodo) => todo.notices.length + todo.moveRequests.length + todo.checks.length;

/**
 * The owner's To do rows (OwnerHome): notices to confirm with Confirm, move
 * requests to decide, then overdue check-ins and check-outs, each opening its
 * screen. With more than one kos in view, each line starts with the kos, as
 * the board's "Melati 12. Not assigned" does.
 */
export async function OwnerTodoList({ todo, showKos, locale }: { todo: OwnerTodo; showKos: boolean; locale: Locale }) {
  const t = await getTranslations("owner.todo");
  const line = (kos: string, text: string) => (showKos ? t("inKos", { kos, line: text }) : text);
  const day = (date: string) => formatDay(date, locale);
  return (
    <Card>
      {todo.notices.map((n) => (
        <ListRow
          key={n.id}
          icon={DoorOpen}
          title={t("noticeTitle", { name: firstName(n.name) })}
          secondary={line(n.kosName, t("noticeLine", { room: n.roomName, day: day(n.lastDay) }))}
          action={
            <Button href={noticePath(n.id)} variant="row" aria-label={t("noticeTitle", { name: n.name })}>
              {t("confirm")}
            </Button>
          }
        />
      ))}
      {todo.moveRequests.map((r) => {
        const from = { from: r.fromRoomName, type: r.toTypeName };
        return (
          <ListRow
            key={r.id}
            icon={KeyRound}
            title={
              r.withName
                ? t("requestTitleWith", { name: firstName(r.name), with: firstName(r.withName), room: r.toRoomName })
                : t("requestTitle", { name: firstName(r.name), room: r.toRoomName })
            }
            secondary={line(r.kosName, r.othersWaiting ? t("requestLineOthers", { ...from, count: r.othersWaiting }) : t("requestLine", from))}
            href={moveRequestPath(r.id)}
          />
        );
      })}
      {todo.checks.map((c) => (
        <ListRow
          key={`${c.kind}-${c.occupancyId}`}
          icon={ClipboardCheck}
          title={c.kind === "move_in" ? t("checkInTitle", { room: c.roomName }) : t("checkOutTitle", { room: c.roomName })}
          secondary={line(
            c.kosName,
            c.kind === "move_in" ? t("checkInLine", { name: firstName(c.name), day: day(c.date) }) : t("checkOutLine", { name: firstName(c.name), day: day(c.date) }),
          )}
          href={checkPath("/owner", c.occupancyId, c.kind)}
        />
      ))}
    </Card>
  );
}
