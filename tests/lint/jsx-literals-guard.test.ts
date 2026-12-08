import { describe, expect, it } from "vitest";
import { ruleIds } from "./lint-helper";

const FILE = "src/app/owner/page.tsx";

describe("JSX literal text guard", () => {
  it.each([
    ["text child", `export default function P() { return <p>Welcome back</p>; }`],
    ["string expression", `export default function P() { return <p>{"Welcome back"}</p>; }`],
    ["aria-label", `export default function P() { return <button aria-label="Close" />; }`],
    ["alt", `export default function P() { return <img alt="Room photo" src="/a.png" />; }`],
    ["placeholder", `export default function P() { return <input placeholder="Email" />; }`],
  ])("fails on a literal %s", async (_label, code) => {
    const ids = await ruleIds(FILE, code);
    expect(ids.some((id) => id === "react/jsx-no-literals" || id === "no-restricted-syntax")).toBe(true);
  });

  it.each([
    ["message lookup", `export default function P({ t }: { t: (k: string) => string }) { return <p>{t("owner.home.title")}</p>; }`],
    ["allowlisted Rp", `export default function P({ n }: { n: string }) { return <p>Rp{n}</p>; }`],
    ["className", `export default function P() { return <main className="flex" />; }`],
    ["aria-label from messages", `export default function P({ t }: { t: (k: string) => string }) { return <button aria-label={t("common.button.close")} />; }`],
  ])("passes with %s", async (_label, code) => {
    const ids = await ruleIds(FILE, code);
    expect(ids).not.toContain("react/jsx-no-literals");
    expect(ids).not.toContain("no-restricted-syntax");
  });
});
