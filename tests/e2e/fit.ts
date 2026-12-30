import { expect, type Page } from "@playwright/test";
import { ownIp } from "./flows";

/**
 * Screens at the smallest phone we design for (390px), in light and dark, with
 * Indonesian-length text: nothing reaches past the screen's edge. Indonesian
 * has no messages yet, so each word on the page is made a third longer in
 * place, as /dev/components' Indonesian samples run.
 */
export const PHONE = { viewport: { width: 390, height: 844 }, reducedMotion: "reduce" } as const;

/** For beforeEach. Each page prefetches every link on it, and each prefetch reads the database, so waiting for the network to settle would wait for all of them. */
export async function readyToFit(page: Page): Promise<void> {
  await ownIp(page);
  await page.route("**/*", (route) => (route.request().headers()["next-router-prefetch"] ? route.abort() : route.fallback()));
}

/** A URL's screen: ids become ":id", and only `show` and `tab` (a segment or filter) are kept from the query. */
export function screenOf(url: URL): string {
  const path = url.pathname.replace(/\/[A-Za-z0-9]{32}(?=\/|$)/g, "/:id");
  const kept = ["show", "tab"].flatMap((key) => (url.searchParams.get(key) ? [`${key}=${url.searchParams.get(key)}`] : []));
  return kept.length ? `${path}?${kept.join("&")}` : path;
}

/** Makes every word without a digit a third longer. Amounts, dates and room names keep their length, as they do in Indonesian. */
async function lengthenText(page: Page): Promise<void> {
  await page.evaluate(() => {
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    const nodes: Text[] = [];
    while (walker.nextNode()) nodes.push(walker.currentNode as Text);
    for (const node of nodes) {
      if (node.parentElement?.closest("script, style, noscript")) continue;
      node.data = node.data.replace(/\S+/g, (word) => (/\d/.test(word) ? word : word + word.slice(0, Math.ceil(word.length / 3))));
    }
  });
}

/** Everything that reaches past the screen's sides, outside a box that clips or scrolls it. */
async function overflowing(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const width = document.documentElement.clientWidth;
    const clipped = (el: Element) => {
      for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) if (getComputedStyle(p).overflowX !== "visible") return true;
      return false;
    };
    const out: string[] = [];
    for (const el of document.body.querySelectorAll("*")) {
      const r = el.getBoundingClientRect();
      if (r.width === 0 || r.height === 0 || (r.right <= width + 0.5 && r.left >= -0.5) || clipped(el)) continue;
      const text = (el.textContent ?? "").trim().slice(0, 60);
      out.push(`${el.tagName.toLowerCase()} ${Math.round(r.left)} to ${Math.round(r.right)}: ${text}`);
    }
    if (document.documentElement.scrollWidth > width) out.push(`the page scrolls sideways to ${document.documentElement.scrollWidth}px`);
    return out;
  });
}

/** What each place overflowed on, by screen and theme. Expect it to be empty at the end of a test. */
export type Problems = Record<string, string[]>;

/** Checks what's on screen now, a sheet included. The page has to be loaded again before it's used further. */
export async function checkFit(page: Page, name: string, problems: Problems): Promise<void> {
  await lengthenText(page);
  for (const theme of ["light", "dark"] as const) {
    await page.evaluate((t) => (document.documentElement.dataset.theme = t), theme);
    const found = await overflowing(page);
    if (found.length) problems[`${name} (${theme})`] = found;
  }
}

/** Opens a page and checks it. */
export async function visit(page: Page, href: string, problems: Problems): Promise<void> {
  await page.goto(href);
  // Hydration has to finish before the text changes, or React would put it back.
  await page.waitForLoadState("networkidle", { timeout: 15_000 });
  await checkFit(page, `${new URL(page.url()).pathname}${new URL(page.url()).search}`, problems);
}

/** Opens a page, presses the button that opens a sheet, and checks the sheet. */
export async function visitSheet(page: Page, href: string, button: string | RegExp, problems: Problems): Promise<void> {
  await page.goto(href);
  await page.waitForLoadState("networkidle", { timeout: 15_000 });
  await page.getByRole("button", { name: button }).first().click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await checkFit(page, `${href}, ${button}`, problems);
}

/**
 * Opens one page per screen under `base` ("/owner"), starting with `start`,
 * and returns every screen it saw. The start pages may share a screen, and
 * each is opened once for what it shows.
 */
export async function crawl(page: Page, base: string, start: string[], problems: Problems): Promise<string[]> {
  const queue = start.map((href) => new URL(href, page.url()));
  const seen = new Set<string>();
  let starts = start.length;
  for (let url = queue.shift(); url; url = queue.shift()) {
    const screen = screenOf(url);
    const forced = starts-- > 0;
    if (seen.has(screen) && !forced) continue;
    seen.add(screen);
    await visit(page, url.toString(), problems);
    const hrefs = await page.locator(`a[href^='${base}']`).evaluateAll((links) => links.map((a) => (a as HTMLAnchorElement).href));
    queue.push(...hrefs.map((href) => new URL(href)));
  }
  return [...seen].sort();
}

/** Opens a fresh demo as one role, on its home. */
export async function demoAs(page: Page, role: "owner" | "caretaker" | "tenant"): Promise<void> {
  await page.goto("/sign-in");
  await page.getByRole("button", { name: new RegExp(`^As an? ${role}`) }).click();
  await expect(page).toHaveURL(new RegExp(`/${role}$`), { timeout: 20_000 });
}

export async function roomHref(page: Page, name: string): Promise<string> {
  return (await page.getByRole("link", { name: new RegExp(`^${name}\\b`) }).getAttribute("href"))!;
}
