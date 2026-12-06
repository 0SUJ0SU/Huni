import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import design from "./design-tokens.json";

/**
 * The stylesheets must hold exactly the design system's values. When the
 * design system changes, replace design-tokens.json with its tokens.json and
 * this test lists what to update.
 */
const tokensCss = readFileSync(new URL("./tokens.css", import.meta.url), "utf8");
const globalsCss = readFileSync(new URL("../app/globals.css", import.meta.url), "utf8");

function block(css: string, selector: string): Record<string, string> {
  const start = css.indexOf(`${selector} {`);
  if (start < 0) throw new Error(`No ${selector} block`);
  const body = css.slice(start, css.indexOf("\n}", start));
  const vars: Record<string, string> = {};
  for (const [, name, value] of body.matchAll(/--([\w-]+):\s*([^;]+);/g)) vars[name!] = value!.trim();
  return vars;
}

const norm = (v: string) => v.toLowerCase().replace(/\s+/g, "");
const light = block(tokensCss, ":root");
const dark = { ...light, ...block(tokensCss, '[data-theme="dark"]') };
const theme = block(globalsCss, "@theme");
const themed = (v: string | { light: string; dark: string }) => (typeof v === "string" ? { light: v, dark: v } : v);

describe("design tokens", () => {
  it.each(design.color.tokens)("colour $name matches in light and dark", ({ name, value }) => {
    expect(norm(light[name] ?? "")).toBe(norm(value.light));
    expect(norm(dark[name] ?? "")).toBe(norm(value.dark));
  });

  it.each(design.shadow.tokens)("shadow $name matches in light and dark", ({ name, value }) => {
    const v = themed(value);
    expect(norm(light[name] ?? "")).toBe(norm(v.light));
    expect(norm(dark[name] ?? "")).toBe(norm(v.dark));
  });

  it.each([...design.spacing.tokens, ...design.size.tokens, ...design.radius.tokens])(
    "$name is $value",
    ({ name, value }) => {
      expect(light[name]).toBe(value);
    },
  );

  it.each(design.radius.tokens)("Tailwind's $name is $value", ({ name, value }) => {
    expect(theme[name]).toBe(value);
  });

  it("keeps Tailwind's spacing scale on the 4px grid", () => {
    expect(theme.spacing).toBe(design.spacing.tokens.find((t) => t.name === "space-1")!.value);
  });

  // Row titles and tile labels are body and secondary at 500 (font-medium).
  const textUtility: Record<string, string> = { "row-title": "body", "tile-label": "secondary" };
  const styles = design.type.groups.flatMap((g) => g.styles);
  const px = (rem: string | undefined) => (rem ? `${Number.parseFloat(rem) * 16}px` : undefined);

  it.each(styles)("type style $name is $fontSize/$lineHeight at $fontWeight", (style) => {
    const name = textUtility[style.name] ?? style.name;
    expect(px(theme[`text-${name}`])).toBe(style.fontSize);
    expect(px(theme[`text-${name}--line-height`])).toBe(style.lineHeight);
    const weight = Number(theme[`text-${name}--font-weight`] ?? 400);
    if (textUtility[style.name]) expect(style.fontWeight).toBe(500);
    else expect(weight).toBe(style.fontWeight);
    const tracking = "letterSpacing" in style ? style.letterSpacing : undefined;
    expect(theme[`text-${name}--letter-spacing`]).toBe(tracking);
  });
});
