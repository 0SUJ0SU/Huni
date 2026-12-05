/**
 * Reads what the log transport wrote. For Vitest and Playwright only: the log
 * transport is never used on Vercel.
 */
import { readdir, readFile, rm } from "node:fs/promises";
import path from "node:path";
import { type LoggedEmail, mailLogDir } from "./transport";

export async function readMailLog(dir = mailLogDir()): Promise<LoggedEmail[]> {
  const files = await readdir(dir).catch((e: NodeJS.ErrnoException) => {
    if (e.code === "ENOENT") return [] as string[];
    throw e;
  });
  const entries = await Promise.all(
    files.filter((f) => f.endsWith(".json")).map(async (f) => JSON.parse(await readFile(path.join(dir, f), "utf8")) as LoggedEmail),
  );
  return entries.sort((x, y) => x.id.localeCompare(y.id));
}

/** The newest message to `to` (case-insensitive), optionally only those sent after `since`. */
export async function latestMailTo(to: string, options: { since?: Date; dir?: string } = {}): Promise<LoggedEmail | undefined> {
  const wanted = to.trim().toLowerCase();
  const mail = (await readMailLog(options.dir)).filter(
    (m) => m.to.toLowerCase() === wanted && (!options.since || new Date(m.sentAt) >= options.since),
  );
  return mail.at(-1);
}

/** The first https?:// link in a message's text. */
export function firstLink(mail: Pick<LoggedEmail, "text">): string | undefined {
  return mail.text.match(/https?:\/\/\S+/)?.[0];
}

export async function clearMailLog(dir = mailLogDir()): Promise<void> {
  await rm(dir, { recursive: true, force: true });
}
