import en from "../../messages/en.json";
import id from "../../messages/id.json";
import type { Locale } from "./config";

export type Messages = typeof en;

type Tree = { [key: string]: string | Tree };

/** `override` on top of `base`, key by key: a missing Indonesian key shows its English text. */
export function withFallback(base: Tree, override: Tree): Tree {
  const result: Tree = { ...base };
  for (const [key, value] of Object.entries(override)) {
    const below = base[key];
    result[key] = typeof value === "object" && typeof below === "object" ? withFallback(below, value) : value;
  }
  return result;
}

export function messagesFor(locale: Locale): Messages {
  return locale === "en" ? en : (withFallback(en, id as Tree) as Messages);
}
