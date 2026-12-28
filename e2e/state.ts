import { expect, test, type Locator, type Page, type Request } from '@playwright/test';
import { game, type Player } from './fixtures.ts';

// Seeds `player` as both my ★ account and the current one, once per tab: later reloads keep
// whatever the test did since. `withLabel: false` stores it the way an old slot was: id only.
// `recentGames`: Recently Looked Up's appids newest first, or `{ appid, lookedUpAt }` to stamp one. `updatedAt`: every key's last-write time.
// `otherAccounts`: names of extra known accounts (display only: they resolve to nothing).
// `listViews`: the listViews.ts pref, saved views per kind. `lists`/`folders`: the user's lists and folders (listsStore.ts).
// `openCards`: the panel cards open (panelOpenCards.ts), for a test that reads one rather than opening it.
// `notes`: notes written signed out (gameNotes.ts), so shown to whoever browses; `at` is when, else `updatedAt`.
// `current`: a friend looked up and current instead of `player`, who stays ★.
export async function asPlayer(
  page: Page,
  player: Player,
  {
    withLabel = true,
    recentGames = [] as (number | { appid: number; lookedUpAt?: number })[],
    updatedAt = 0,
    otherAccounts = [] as string[],
    listViews = undefined as object | undefined,
    gameStatuses = undefined as Record<number, string> | undefined,
    lists = undefined as object[] | undefined,
    folders = undefined as object[] | undefined,
    openCards = undefined as string[] | undefined,
    notes = [] as { appid: number; text: string; at?: number }[],
    current = undefined as Player | undefined,
  } = {},
): Promise<void> {
  const slotOf = (p: Player) => ({
    id: p.steamid,
    members: [p.steamid],
    rawInputs: [p.vanity],
    ...(withLabel ? { label: p.personaname } : {}),
  });
  const slot = slotOf(player);
  const entry = (value: unknown) => ({ value, updatedAt });
  const prefs = {
    schemaVersion: 2,
    myAccount: entry(slot),
    currentAccount: entry(current ? slotOf(current) : slot),
    recentAccounts: entry([
      slot,
      ...(current ? [slotOf(current)] : []),
      ...otherAccounts.map((label, i) => ({ id: `${9000 + i}`, members: [`${9000 + i}`], rawInputs: [label], label })),
    ]),
    ...(recentGames.length
      ? {
          recentGames: entry(
            recentGames.map((g) => {
              const { appid, lookedUpAt } = typeof g === 'number' ? { appid: g, lookedUpAt: undefined } : g;
              return { appid, name: game(appid).name, tinyImage: null, lookedUpAt };
            }),
          ),
        }
      : {}),
    ...(listViews ? { listViews: entry(listViews) } : {}),
    ...(gameStatuses ? { gameStatuses: entry(gameStatuses) } : {}),
    ...(lists ? { lists: entry(lists) } : {}),
    ...(folders ? { folders: entry(folders) } : {}),
    ...Object.fromEntries(
      notes.map(({ appid, text, at = updatedAt }) => [
        `note:${appid}`,
        { value: { text, name: game(appid).name }, updatedAt: at },
      ]),
    ),
    ...(openCards ? { panelOpenCards: entry(openCards) } : {}),
  };
  await page.addInitScript((blob) => {
    if (sessionStorage.getItem('e2e-seeded')) return;
    localStorage.setItem('steam.isonoe.net:prefs', blob);
    sessionStorage.setItem('e2e-seeded', '1');
  }, JSON.stringify(prefs));
}

// Holds every request to `url` (those passing `when`) until `release()`, then lets the mock, or a route registered
// before this one, answer it: register before the page asks. `requested` settles on the first; `count` says how many
// came. The page closing releases it. Until released, one that isn't an /api call makes a `goto` waiting for the load
// event throw: an image or a script asked for before that event holds it too, a 30 s timeout on some runs only.
export async function gate(page: Page, url: string | RegExp, when: (req: Request) => boolean = () => true) {
  let holding = true;
  let resolveReleased!: () => void;
  const released = new Promise<void>((resolve) => (resolveReleased = resolve));
  const release = () => {
    holding = false;
    resolveReleased();
  };
  let hit!: () => void;
  const held = { requested: new Promise<void>((resolve) => (hit = resolve)), count: 0, release };
  await page.route(url, async (route) => {
    if (!when(route.request())) return route.fallback();
    held.count++;
    hit();
    await released;
    await route.fallback().catch(() => {}); // the page may be gone by then
  });
  page.once('close', release);
  if (canHoldLoad(url)) refuseLoadWaits(page, () => holding);
  return held;
}

// mockApi.ts serves images under /api/mock-media/.
const canHoldLoad = (url: string | RegExp) => {
  const path = String(url).replaceAll('\\', '');
  return !path.includes('/api/') || path.includes('/api/mock-media/');
};

// An explicit `waitUntil: 'load'` passes: for a request only made once the page has loaded, a comment saying why.
function refuseLoadWaits(page: Page, holding: () => boolean) {
  const { goto, reload } = page;
  const check = (options?: { waitUntil?: string }) => {
    if (holding() && !options?.waitUntil)
      throw new Error(
        "A gate() holds a request that can hold the page's load event too: open the page with " +
          "`waitUntil: 'domcontentloaded'`, then wait for what the test checks (as `openOnShot` does). " +
          "If it is only asked for after the load, say why in a comment and pass `waitUntil: 'load'`.",
      );
  };
  page.goto = async (url, options) => (check(options), goto.call(page, url, options));
  page.reload = async (options) => (check(options), reload.call(page, options));
}

// A named mid-test screenshot, kept only on an `E2E_SHOTS=1` run (see playwright.config.ts).
export async function shot(page: Page, name: string): Promise<void> {
  if (test.info().project.use.screenshot !== 'on') return;
  await page.screenshot({ path: test.info().outputPath(`${name}.png`) });
}

// Closes the open panel and waits for its step back in history, which lands later: a page.goto issued before is
// aborted (net::ERR_ABORTED).
export async function closeSteppingBack(page: Page): Promise<void> {
  const steppedBack = page.evaluate(() => new Promise((r) => addEventListener('popstate', r, { once: true })));
  await page.getByRole('button', { name: 'Close', exact: true }).click();
  await steppedBack;
}

// The panel card titled `title`: its one button, named "<title>, <summary>".
export function cardButton(page: Page, title: string): Locator {
  const name = new RegExp(`^${title.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&')},`);
  const heading = page.locator('#game-panel').getByRole('heading', { level: 3 });
  return heading.getByRole('button', { name }).or(heading.getByRole('link', { name })); // Linux/Deck is a link
}

// Opens a folded panel card and returns its body: a wide card's, or the tile's part of its row's drawer.
export async function openCard(page: Page, title: string): Promise<Locator> {
  const button = cardButton(page, title);
  await expect(button).toHaveAttribute('aria-expanded', /true|false/);
  if ((await button.getAttribute('aria-expanded')) === 'false') await button.click();
  await expect(button).toHaveAttribute('aria-expanded', 'true');
  return page.locator(`[id="${await button.getAttribute('aria-controls')}"]`);
}

// `boundingBox()` doesn't wait: it's null while the element isn't shown yet.
export async function visibleBox(locator: Locator) {
  await expect(locator).toBeVisible();
  return (await locator.boundingBox())!;
}

// A Home tree row's ⋯, which holds its Move, Rename and Delete.
export const rowMenu = (page: Page, name: string) => page.getByRole('button', { name: `More actions for ${name}` });

export const PRIVATE_LIBRARY =
  "Frank's games aren't public. In Steam: Edit Profile → Privacy Settings → My profile and Game details: Public.";

// A phone folds the hero's secondary actions behind More actions; a wider screen shows them.
export async function unfoldHeroActions(page: Page) {
  // Until its list is known, a hero can show its title with no button yet: isVisible() alone would skip the unfolding.
  await expect(page.locator('.list-hero-actions').getByRole('button').first()).toBeVisible();
  const more = page.getByRole('button', { name: 'More actions' });
  if (await more.isVisible()) await more.click();
}

export const picksList = (appids: number[]) => ({
  id: 'picks',
  name: 'Picks',
  kind: 'manual',
  appids,
  parentId: null,
  order: 0,
  createdAt: 0,
  updatedAt: 0,
});

// The searches a minute the server writes in the page (sendAppShell); the static server these tests run on doesn't.
export async function allowSearches(page: Page, perMinute: number): Promise<void> {
  await page.route(/\/lists\/(shared|compare)\b/, async (route) => {
    if (!route.request().isNavigationRequest()) return route.fallback();
    const response = await route.fetch();
    const meta = `<meta name="searches-per-minute" content="${perMinute}" />`;
    await route.fulfill({ response, body: (await response.text()).replace('</head>', `${meta}</head>`) });
  });
}

// The account searches the page sends from now on.
export function searchRequests(page: Page): string[] {
  const sent: string[] = [];
  page.on('request', (req) => {
    const { pathname } = new URL(req.url());
    if (pathname === '/api/common-games' || pathname === '/api/wishlist') sent.push(pathname);
  });
  return sent;
}

export const sharedUrl = (formula: string) => `/lists/shared?f=${encodeURIComponent(formula)}`;

// The /api/game-meta paths the page asks for from now on.
export function gameMetaRequests(page: Page): string[] {
  const paths: string[] = [];
  page.on('request', (req) => {
    const { pathname } = new URL(req.url());
    if (pathname.startsWith('/api/game-meta/')) paths.push(pathname);
  });
  return paths;
}
