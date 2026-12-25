import { expect, type Page, test } from "@playwright/test";
import { ownerWithKos, ownIp } from "./flows";

/**
 * Every owner screen at the smallest phone we design for (390px), in light and
 * dark, with Indonesian-length text: nothing reaches past the screen's edge.
 * Indonesian has no messages yet, so each word on the page is made a third
 * longer in place, as /dev/components' Indonesian samples run. Screens are
 * found by following links from Home, one page per screen (rooms 7B, 2D and 9B
 * as well, for two people, a notice and an empty room).
 */
test.use({ viewport: { width: 390, height: 844 }, reducedMotion: "reduce" });
test.beforeEach(async ({ page }) => {
  await ownIp(page);
  // Each page prefetches every link on it, and each prefetch reads the database, so waiting for the network to settle would wait for all of them.
  await page.route("**/*", (route) => (route.request().headers()["next-router-prefetch"] ? route.abort() : route.fallback()));
});

/** Session 2's screens, by route. The demo reaches all of them. */
const SESSION_2 = [
  "/owner",
  "/owner/inbox",
  "/owner/account",
  "/owner/kos",
  "/owner/kos/new",
  "/owner/kos/:id",
  "/owner/room-types",
  "/owner/room-types/new",
  "/owner/room-types/:id",
  "/owner/rooms",
  "/owner/rooms/new",
  "/owner/rooms/waiting",
  "/owner/rooms/:id",
  "/owner/rooms/:id/edit",
  "/owner/rooms/:id/invite",
  "/owner/rooms/:id/move",
  "/owner/rooms/:id/check-out",
  "/owner/invites/:id",
  "/owner/invites/:id/print",
  "/owner/tenants",
  "/owner/tenants?show=upcoming",
  "/owner/tenants?show=former",
  "/owner/tenants/:id",
  "/owner/moves/:id",
  "/owner/notices/:id",
  "/owner/caretakers",
  "/owner/caretakers/:id",
  "/owner/caretakers/invite",
];

/** A URL's screen: ids become ":id", and only `show` (a segment or filter) is kept from the query. */
function screenOf(url: URL): string {
  const path = url.pathname.replace(/\/[A-Za-z0-9]{32}(?=\/|$)/g, "/:id");
  const show = url.searchParams.get("show");
  return show ? `${path}?show=${show}` : path;
}

async function ownerLinks(page: Page): Promise<URL[]> {
  const hrefs = await page.locator("a[href^='/owner']").evaluateAll((links) => links.map((a) => (a as HTMLAnchorElement).href));
  return hrefs.map((href) => new URL(href));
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

/**
 * Opens one page per screen, starting with `start`, and returns what
 * overflowed on each, by screen and theme, and every screen it saw.
 */
async function crawl(page: Page, start: string[]): Promise<{ problems: Record<string, string[]>; seen: string[] }> {
  const queue = start.map((href) => new URL(href, page.url()));
  const seen = new Set<string>();
  const problems: Record<string, string[]> = {};
  // The start pages may share a screen, and each is opened once for what it shows.
  let starts = start.length;
  for (let url = queue.shift(); url; url = queue.shift()) {
    const screen = screenOf(url);
    const forced = starts-- > 0;
    if (seen.has(screen) && !forced) continue;
    seen.add(screen);
    await page.goto(url.toString());
    // Hydration has to finish before the text changes, or React would put it back.
    await page.waitForLoadState("networkidle", { timeout: 15_000 });
    queue.push(...(await ownerLinks(page)));
    await lengthenText(page);
    for (const theme of ["light", "dark"] as const) {
      await page.evaluate((t) => (document.documentElement.dataset.theme = t), theme);
      const found = await overflowing(page);
      if (found.length) problems[`${url.pathname}${url.search} (${theme})`] = found;
    }
  }
  return { problems, seen: [...seen].sort() };
}

async function roomHref(page: Page, name: string): Promise<string> {
  const href = await page.getByRole("link", { name: new RegExp(`^${name}\\b`) }).getAttribute("href");
  return href!;
}

test("the demo owner's screens fit 390px in both themes with longer text", async ({ page }) => {
  test.setTimeout(15 * 60_000);
  await page.goto("/sign-in");
  await page.getByRole("button", { name: /^As an owner/ }).click();
  await expect(page).toHaveURL(/\/owner$/, { timeout: 20_000 });

  await page.goto("/owner/rooms");
  const kos = page.getByRole("group", { name: "Kos" });
  await kos.getByRole("button", { name: "Kos Anggrek", exact: true }).click();
  await expect(kos.getByRole("button", { name: "Kos Anggrek", exact: true })).toHaveAttribute("aria-pressed", "true");
  const rooms = [await roomHref(page, "7B"), await roomHref(page, "2D"), await roomHref(page, "9B")];
  // Back to All kos, so Home and the Inbox show the kos at the start of each line. Only Home offers it.
  await page.goto("/owner");
  await kos.getByRole("button", { name: "All kos", exact: true }).click();
  await expect(kos.getByRole("button", { name: "All kos", exact: true })).toHaveAttribute("aria-pressed", "true");

  const { problems, seen } = await crawl(page, ["/owner", ...rooms]);
  expect(SESSION_2.filter((screen) => !seen.includes(screen))).toEqual([]);
  expect(problems).toEqual({});
});

test("a new owner's screens, before there are rooms, fit 390px in both themes with longer text", async ({ page }) => {
  test.setTimeout(10 * 60_000);
  await ownerWithKos(page, "fit-new");
  const { problems } = await crawl(page, ["/owner"]);
  expect(problems).toEqual({});
});
