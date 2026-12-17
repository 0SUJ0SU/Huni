/**
 * Theme preference: `system` follows the phone, `light` and `dark` pin it.
 * Signed in, it's `user.theme`. Signed out, it's the `huni_theme` cookie.
 */
export const THEMES = ["system", "light", "dark"] as const;
export type ThemePreference = (typeof THEMES)[number];
export type ResolvedTheme = "light" | "dark";

export const THEME_COOKIE = "huni_theme";

/** Unknown or missing values fall back to `system`. */
export function parseTheme(value: unknown): ThemePreference {
  return typeof value === "string" && (THEMES as readonly string[]).includes(value) ? (value as ThemePreference) : "system";
}

/**
 * What the server can put on <html> before any script runs. `system` can only
 * be resolved in the browser, so it starts light and the theme script corrects
 * it before the first paint.
 */
export function serverTheme(preference: ThemePreference): ResolvedTheme {
  return preference === "dark" ? "dark" : "light";
}

/**
 * Runs in <head> before the body paints. Resolves `system` from the media
 * query, then keeps following it while the preference stays `system`. The
 * preference lives on <html data-theme-pref>, so changing it in Account (see
 * applyThemePreference) needs no new listener.
 */
export const THEME_SCRIPT = `(()=>{var d=document.documentElement,m=matchMedia("(prefers-color-scheme: dark)"),a=function(){if(d.dataset.themePref==="system")d.dataset.theme=m.matches?"dark":"light"};a();m.addEventListener("change",a)})()`;

/** Client side: switch the page to a new preference straight away. */
export function applyThemePreference(preference: ThemePreference, root: HTMLElement = document.documentElement): void {
  root.dataset.themePref = preference;
  root.dataset.theme =
    preference === "system" ? (matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light") : preference;
}
