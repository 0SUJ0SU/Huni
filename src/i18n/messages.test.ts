import { createTranslator, useTranslations } from "next-intl";
import { describe, expect, it } from "vitest";
import en from "../../messages/en.json";
import id from "../../messages/id.json";
import { messagesFor, withFallback } from "./messages";

describe("messages", () => {
  it("id.json starts empty, and every key falls back to English", () => {
    expect(id).toEqual({});
    expect(messagesFor("id")).toEqual(en);
  });

  it("uses an Indonesian key where there is one and English for the rest", () => {
    const merged = withFallback({ a: { b: "Try again", c: "Back" } }, { a: { b: "Coba lagi" } });
    expect(merged).toEqual({ a: { b: "Coba lagi", c: "Back" } });
  });

  it("uses ICU plurals with one and other", () => {
    const t = createTranslator({ locale: "en", messages: en, namespace: "onboarding.choosePlace" });
    expect(t("kosAndMore", { name: "Kos Anggrek", count: 1 })).toBe("Kos Anggrek and 1 more");
    expect(t("kosAndMore", { name: "Kos Anggrek", count: 3 })).toBe("Kos Anggrek and 3 more");
  });
});

/** Never runs: typecheck proves a key that isn't in en.json is an error, through the app-wide types too. */
export function missingKeysFailTypecheck() {
  const t = createTranslator({ locale: "en", messages: en });
  // @ts-expect-error not a key in messages/en.json
  t("common.button.notAKey");

  // eslint-disable-next-line react-hooks/rules-of-hooks -- type check only, never called
  const tApp = useTranslations("common.button");
  tApp("tryAgain");
  // @ts-expect-error useTranslations is typed from en.json by the AppConfig augmentation
  tApp("notAKey");
}
