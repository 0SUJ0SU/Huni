import { isIsoDate } from "@/lib/dates";
import { INTL_LOCALE, type Locale } from "./config";
import { formatDay } from "./format";

/** What a server action passes back from a `Refused`: plain data, so it crosses to the client. */
export type RefusalData = { code: string; params: Record<string, string | number | readonly string[]> };

/** What a message's `owner` select matches when the owner's name can't be read: "ask the owner". */
const NO_OWNER = "unknown";

/**
 * A translator for the `refusal` or `joinRefusal` namespace: next-intl's, from
 * useTranslations, getTranslations or createTranslator. Its keys are typed one
 * by one, and the key here is picked at run time, so only `has` is checked.
 */
type RefusalTranslator = { has(key: never): boolean };

/**
 * Fills a refusal's params for its message: a list of names becomes "3D and
 * 3E" with `count` beside it, and a calendar day becomes Sun, 31 Jan. Ids pass
 * through and are never in a message.
 */
export function refusalValues(params: RefusalData["params"], locale: Locale): Record<string, string | number> {
  const values: Record<string, string | number> = {};
  for (const [key, value] of Object.entries(params)) {
    if (Array.isArray(value)) {
      values[key] = new Intl.ListFormat(INTL_LOCALE[locale], { type: "conjunction" }).format(value);
      values.count ??= value.length;
    } else if (typeof value === "string" && isIsoDate(value)) {
      values[key] = formatDay(value, locale);
    } else {
      values[key] = value as string | number;
    }
  }
  return values;
}

/**
 * The message for a refusal. Joining has its own namespace, since the same
 * code (`room-full`, `code-used`) says something else to an owner. An
 * `invalid` field without its own message, and a code without one, fall back
 * to a general line rather than showing a key.
 */
export function refusalMessage(t: RefusalTranslator, refusal: RefusalData, locale: Locale): string {
  const say = t as unknown as { (key: string, values?: Record<string, string | number>): string; has(key: string): boolean };
  if (refusal.code === "invalid") {
    const key = `invalid.${String(refusal.params.field)}`;
    return say(say.has(key) ? key : "invalid.default");
  }
  if (!say.has(refusal.code) || refusal.code === "generic") return say("generic");
  const values = refusalValues(refusal.params, locale);
  return say(refusal.code, { ...values, owner: values.owner || NO_OWNER });
}
