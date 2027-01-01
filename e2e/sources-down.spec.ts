// Freshness and failing upstreams (journeys D1-D2).
import type { Page } from '@playwright/test';
import { test, expect } from './test.ts';
import {
  HLTB_DOWN_APPIDS,
  LIMITED,
  mockApi,
  respond,
  patchReply,
  patchJson,
  patchStreamEvent,
  svgImage,
} from './mockApi.ts';
import { asPlayer, cardButton, gate, openCard, gameMetaRequests, picksList } from './state.ts';
import { row, rows, groupRows, rankChosen } from './rows.ts';
import { ALICE, BUNDLE, PICK_BUNDLE } from './fixtures.ts';

test(
  'D1 edge: the Updated tile keeps the rows and the selection while it refreshes',
  { tag: '@any-width' },
  async ({ page }) => {
    await asPlayer(page, ALICE);
    await page.goto('/lists/owned');
    await expect(rows(page)).toHaveCount(6);
    await row(page, 'Portal 2').getByRole('checkbox').check();
    // Holds the library refresh, so the table can be checked mid-way.
    const held = await gate(page, /\/api\/common-games\?refresh=1$/);
    await page.getByRole('button', { name: /^Updated\b/ }).click();
    await expect(page.locator('.list-stat', { hasText: /^Updated/ })).toContainText('Refreshing');
    await expect(rows(page)).toHaveCount(6);
    await expect(row(page, 'Hades')).toContainText('44.5'); // details still on screen
    held.release();
    await expect(page.locator('.list-stat', { hasText: /^Updated/ })).not.toContainText('Refreshing');
    await expect(rows(page)).toHaveCount(6);
    await expect(row(page, 'Portal 2').getByRole('checkbox')).toBeChecked();
  },
);

// The Updated figure of a list's header, or Home's account card.
const updated = (page: Page) =>
  page.locator('.list-stat', { hasText: /^Updated/ }).or(page.locator('.btn--text-updated'));
const AMBER = 'rgb(242, 184, 75)'; // --warn
const OLD_COPY = 'refresh to see recent changes';

test("D1.2-3: a library's or wishlist's age stands out from 7 days, in words too, until refreshed", async ({
  page,
}) => {
  await mockApi(page, { states: ['stale'] }); // 12 days
  // Else Home fetches the library again, for the games she doesn't own (A6).
  await patchJson(page, '**/api/recently-played**', (body) => void (body.games = []));
  const sources = [
    { kind: 'account-owned', accountId: ALICE.steamid },
    { kind: 'user', listId: 'picks' },
  ];
  await asPlayer(page, ALICE, {
    lists: [picksList([620]), { ...picksList([]), id: 'mix', name: 'Mix', kind: 'dynamic', op: 'union', sources }],
  });
  for (const path of ['/', '/lists/owned', '/lists/wishlist', '/lists/mix']) {
    await page.goto(path);
    await expect(updated(page)).toContainText('12 days ago');
    await expect(updated(page)).toContainText(OLD_COPY);
    await expect(updated(page).getByText('12 days ago')).toHaveCSS('color', AMBER);
    await page.getByRole('button', { name: /12 days ago/ }).click();
    await expect(updated(page)).toContainText('just now');
    await expect(updated(page)).not.toContainText(OLD_COPY);
    await expect(updated(page).getByText('just now')).not.toHaveCSS('color', AMBER);
  }
});

test("D1 edge: a 6-day-old library, or another source's old copy, isn't highlighted", async ({ page }) => {
  const days = (n: number) => Date.now() - n * 86400_000;
  await patchJson(page, '**/api/common-games**', (body) => void (body.fetchedAt = days(6)));
  await patchJson(page, '**/api/creator-games**', (body) => void (body.fetchedAt = days(200)));
  const sources = [
    { kind: 'account-owned', accountId: ALICE.steamid },
    { kind: 'developer', name: 'Re-Logic' },
  ];
  await asPlayer(page, ALICE, {
    lists: [{ ...picksList([]), id: 'mix', name: 'Mix', kind: 'dynamic', op: 'union', sources }],
  });
  for (const [path, age] of [
    ['/', '6 days ago'],
    ['/lists/owned', '6 days ago'],
    ['/lists/mix', '6 months ago'],
    ['/lists/developer?name=Re-Logic', '6 months ago'],
  ]) {
    await page.goto(path);
    await expect(updated(page)).toContainText(age);
    await expect(updated(page)).not.toContainText(OLD_COPY);
    await expect(updated(page).getByText(age)).not.toHaveCSS('color', AMBER);
  }
});

// The first details stream sends Hades whole and Portal 2 without its store part, then stays open until `cutStream()`.
// Returns the appids of each stream after it.
async function streamCutMidway(page: Page): Promise<number[][]> {
  const asked: number[][] = [];
  await page.exposeFunction('streamAsked', (appids: number[]) => void asked.push(appids));
  const hades = JSON.parse(respond('GET', new URL('http://localhost/api/game-details/1145360'), null).body);
  const portal = JSON.parse(respond('GET', new URL('http://localhost/api/game-details/620'), null).body);
  const events = [
    { ...hades, appid: 1145360 },
    { ...portal, appid: 620, part: 'fast' },
  ];
  await page.addInitScript(
    (body) => {
      const { fetch } = window;
      let first = true;
      window.fetch = (input, init) => {
        if (input !== '/api/game-details/stream') return fetch(input, init);
        const { games } = JSON.parse(init!.body as string) as { games: { appid: number }[] };
        if (!first)
          (window as unknown as { streamAsked(appids: number[]): void }).streamAsked(games.map((g) => g.appid));
        else {
          first = false;
          const stream = new ReadableStream({
            start: (c) => {
              c.enqueue(new TextEncoder().encode(body));
              Object.assign(window, { cutStream: () => c.close() });
            },
          });
          return Promise.resolve(new Response(stream));
        }
        return fetch(input, init);
      };
    },
    events.map((event) => `data: ${JSON.stringify(event)}\n\n`).join(''),
  );
  return asked;
}
const NOT_IN_YET = ALICE.owned.filter((appid) => appid !== 1145360).toSorted();

test(
  'D1 edge: Updated clicked while details still stream asks again for the games not in yet, and only them',
  { tag: '@any-width' },
  async ({ page }) => {
    await asPlayer(page, ALICE);
    const asked = await streamCutMidway(page);
    await page.goto('/lists/owned');
    await expect(row(page, 'Hades')).toContainText('44.5');
    await expect(page.locator('.list-status')).toContainText('2 / 6 games loaded');
    await page.getByRole('button', { name: /^Updated\b/ }).click();
    await expect.poll(() => asked.map((appids) => appids.toSorted())).toEqual([NOT_IN_YET]);
    await expect(rows(page)).toHaveCount(6);
    await expect(row(page, 'Stardew Valley').locator('[data-col-key="hltbAll"]')).not.toBeEmpty();
    await expect(page.locator('.list-status')).not.toContainText('games loaded');
  },
);

test(
  "D1 edge: while details stream, a row's thumbnail waits until the row has stayed in view",
  { tag: '@any-width' },
  async ({ page }) => {
    await page.route('**/capsule_231x87.jpg', (route) => route.fulfill(svgImage(231, 87)));
    await page.setViewportSize({ width: page.viewportSize()!.width, height: 300 }); // the rows start below it
    await asPlayer(page, ALICE);
    await streamCutMidway(page);
    await page.goto('/lists/owned');
    await expect(row(page, 'Hades')).toContainText('44.5');
    const thumb = (name: string) => row(page, name).locator('img.game-thumb');
    await expect(row(page, 'Hades')).not.toBeInViewport();
    await expect(thumb('Hades')).not.toHaveAttribute('src');
    await thumb('Hades').scrollIntoViewIfNeeded();
    await expect(thumb('Hades')).toHaveAttribute('src', /capsule_231x87/);
    await expect(page.locator('.list-status')).toContainText('2 / 6 games loaded');
    // The stream over, every row's image is the browser's to load.
    await page.evaluate(() => (window as unknown as { cutStream(): void }).cutStream());
    await expect(thumb('Portal 2')).toHaveAttribute('src', /capsule_231x87/);
  },
);

test(
  'D1 edge: a failed Updated refresh while details still stream loads the rest of them',
  { tag: '@any-width' },
  async ({ page }) => {
    await asPlayer(page, ALICE);
    const asked = await streamCutMidway(page);
    await page.route(/\/api\/common-games\?refresh=1$/, (route) =>
      route.fulfill({ status: 502, json: { error: 'Steam request failed' } }),
    );
    await page.goto('/lists/owned');
    await expect(page.locator('.list-status')).toContainText('2 / 6 games loaded');
    await page.getByRole('button', { name: /^Updated\b/ }).click();
    await expect.poll(() => asked.map((appids) => appids.toSorted())).toEqual([NOT_IN_YET]);
    await expect(row(page, 'Stardew Valley').locator('[data-col-key="hltbAll"]')).not.toBeEmpty();
    await expect(page.getByRole('main')).toContainText('Steam request failed');
  },
);

test(
  'D1 edge: a refresh whose details stream is cut short fails only what a half-loaded game still lacked',
  { tag: '@any-width' },
  async ({ page }) => {
    await asPlayer(page, ALICE);
    const asked = await streamCutMidway(page);
    await page.route('**/api/game-details/stream', (route) =>
      route.fulfill({ contentType: 'text/event-stream', body: '' }),
    );
    await page.goto('/lists/owned');
    const hltb = row(page, 'Portal 2').locator('[data-col-key="hltbAll"]');
    await expect(hltb).toHaveText(/\d/);
    const before = (await hltb.textContent())!;
    await page.getByRole('button', { name: /^Updated\b/ }).click();
    await expect.poll(() => asked.length).toBe(1);
    await expect(page.locator('.list-status')).toContainText('HowLongToBeat');
    await expect(hltb).toHaveText(before);
    await expect(row(page, 'Portal 2').getByTitle(/HowLongToBeat didn't answer/)).toHaveCount(0);
    await expect(row(page, 'Portal 2').getByTitle(/Steam store didn't answer/)).not.toHaveCount(0);
  },
);

test(
  'D1 edge: a details stream cut short keeps the store details an opened game loaded itself',
  { tag: '@any-width' },
  async ({ page }) => {
    await asPlayer(page, ALICE);
    await streamCutMidway(page);
    await page.goto('/lists/owned?game=620');
    const genres = row(page, 'Portal 2').locator('[data-col-key="genres"]');
    await expect(genres).toHaveText(/\w/);
    const before = (await genres.textContent())!;
    await page.evaluate(() => (window as unknown as { cutStream(): void }).cutStream());
    await expect(page.locator('.list-status')).toContainText("didn't answer for 4 games");
    await expect(genres).toHaveText(before);
    await expect(row(page, 'Portal 2').getByTitle(/didn't answer/)).toHaveCount(0);
  },
);

test('D1 edge: the Updated tile keeps focus while it refreshes', { tag: '@any-width' }, async ({ page }) => {
  await asPlayer(page, ALICE);
  await page.goto('/lists/owned');
  await expect(rows(page)).toHaveCount(6);
  const held = await gate(page, /\/api\/common-games\?refresh=1$/);
  const tile = page.getByRole('button', { name: /^Updated/ });
  await tile.click();
  await expect(tile).toContainText('Refreshing');
  await expect(tile).toBeFocused();
  held.release();
  await expect(tile).not.toContainText('Refreshing');
  await expect(tile).toBeFocused();
});

test(
  'D1 edge: a failed Updated refresh leaves the tile there to try again',
  { tag: '@any-width' },
  async ({ page }) => {
    await asPlayer(page, ALICE);
    await page.goto('/lists/compare?u=alice&u=bob');
    await expect(groupRows(page)).toHaveCount(3);
    await page.route(/\/api\/common-games\?refresh=1$/, (route) =>
      route.fulfill({ status: 502, json: { error: 'Steam request failed' } }),
    );
    const updated = page.locator('.list-stat', { hasText: /^Updated/ });
    const updatedBtn = page.getByRole('button', { name: /^Updated\b/ });
    await updatedBtn.click();
    await expect(page.getByRole('main')).toContainText('Steam request failed');
    await expect(updated).not.toContainText('Refreshing');
    await expect(page.locator('.list-formula')).toBeVisible();

    await page.unroute(/\/api\/common-games\?refresh=1$/);
    await updatedBtn.click();
    await expect(page.getByRole('main')).not.toContainText('Steam request failed');
  },
);

test("D1 edge: Home's ↻ updates the ✓ marks shown elsewhere", { tag: '@any-width' }, async ({ page }) => {
  await asPlayer(page, ALICE, { recentGames: [728880] }); // Overcooked! 2: Bob's, not Alice's
  await page.goto('/');
  await expect(page.locator('.account-counts')).toContainText('Owned: 6');
  const box = page.getByPlaceholder('Look up any game…');
  const option = page.getByRole('option', { name: /Overcooked! 2/ });
  await box.focus();
  await expect(option).toBeVisible();
  await expect(option.locator('.status-mark.owned')).toHaveCount(0);
  await page.keyboard.press('Escape');

  // Bought since: the refreshed library has it.
  await patchJson(page, /\/api\/common-games\?refresh=1$/, (body) => {
    body.games.push({ appid: 728880, name: 'Overcooked! 2' });
    body.playtime[728880] = { [ALICE.steamid]: 0 };
  });
  await page.locator('.btn--text-updated').click();
  await expect(page.locator('.account-counts')).toContainText('Owned: 7');
  await box.focus();
  await expect(option.locator('.status-mark.owned')).toBeVisible();
});

test("D1 edge: an open panel's In library badge follows a ↻ of the account", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name === 'phone', 'the open panel covers the Updated tile on a phone');
  await asPlayer(page, ALICE);
  await page.goto('/lists/compare?u=alice&u=bob');
  await expect(groupRows(page)).toHaveCount(3);
  await row(page, 'Overcooked! 2').getByText('Overcooked! 2').click(); // Bob's, not Alice's
  await expect(page.locator('.game-panel')).toContainText('Overcooked! 2');
  const badge = page.locator('.chip--status-owner.owned');
  await expect(badge).toHaveCount(0);

  // Bought since: Alice's refreshed library has it.
  await patchJson(page, /\/api\/common-games\?refresh=1$/, (body, req) => {
    if (req.postData()?.includes(ALICE.steamid)) {
      body.games.push({ appid: 728880, name: 'Overcooked! 2' });
      body.playtime[728880] = { [ALICE.steamid]: 0 };
    }
  });
  await page.getByRole('button', { name: /^Updated\b/ }).click();
  await expect(page.locator('.list-stat', { hasText: /^Updated/ })).not.toContainText('Refreshing');
  await expect(badge).toBeVisible();
});

test(
  'D1 edge: an Owned list that failed to load still offers the Updated tile',
  { tag: '@any-width' },
  async ({ page }) => {
    await asPlayer(page, ALICE);
    await page.route('**/api/common-games', (route) =>
      route.fulfill({ status: 502, json: { error: 'Steam request failed' } }),
    );
    await page.goto('/lists/owned');
    await expect(page.getByRole('main')).toContainText('Steam request failed');
    await page.unroute('**/api/common-games');
    await page.getByRole('button', { name: /^Updated\b/ }).click();
    await expect(rows(page)).toHaveCount(6);
  },
);

test('D1 edge: a refresh keeps the title and the scroll position', { tag: '@any-width' }, async ({ page }) => {
  await page.setViewportSize({ width: page.viewportSize()!.width, height: 400 });
  await asPlayer(page, ALICE);
  await page.goto('/lists/owned');
  await expect(rows(page)).toHaveCount(6);
  await expect(page.locator('.list-status')).not.toContainText('games');
  const held = await gate(page, /\/api\/common-games\?refresh=1$/);
  await page.getByRole('button', { name: /^Updated\b/ }).click();
  await held.requested;
  // `.app-scroll` scrolls on a wide screen, the document on a phone.
  const scrollers = () => [document.querySelector('.app-scroll')!, document.scrollingElement!];
  await page.evaluate(`(${scrollers})().forEach((el) => (el.scrollTop = 300))`);
  const scrollTop = () => page.evaluate<number>(`(${scrollers})().reduce((top, el) => Math.max(top, el.scrollTop), 0)`);
  await expect.poll(scrollTop).toBe(300);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText("Alice's Owned games");
  held.release();
  await expect(page.locator('.list-stat', { hasText: /^Updated/ })).not.toContainText('Refreshing');
  await expect(rows(page)).toHaveCount(6);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText("Alice's Owned games");
  // The progress line above the rows goes, which the browser may scroll by.
  expect(Math.abs((await scrollTop()) - 300)).toBeLessThan(50);
});

test('D1 edge: a failed refresh keeps the title, the rows and the selection', async ({ page }) => {
  await asPlayer(page, ALICE);
  await page.goto('/lists/owned');
  await expect(rows(page)).toHaveCount(6);
  await row(page, 'Portal 2').getByRole('checkbox').check();
  await page.route(/\/api\/common-games\?refresh=1$/, (route) =>
    route.fulfill({ status: 502, json: { error: 'Steam request failed' } }),
  );
  await page.getByRole('button', { name: /^Updated\b/ }).click();
  await expect(page.locator('.list-status')).toContainText('Steam request failed');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText("Alice's Owned games");
  await expect(rows(page)).toHaveCount(6);
  await expect(row(page, 'Portal 2').getByRole('checkbox')).toBeChecked();
});

test('D1 edge: a slow, then failed, first load keeps the title', async ({ page }) => {
  await asPlayer(page, ALICE);
  await page.route('**/api/common-games', (route) =>
    route.fulfill({ status: 502, json: { error: 'Steam request failed' } }),
  );
  const held = await gate(page, '**/api/common-games'); // registered last: runs first
  await page.goto('/lists/owned');
  await held.requested;
  await expect(page.getByRole('heading', { level: 1 })).toHaveText("Alice's Owned games");
  await expect(page.locator('.list-status')).toContainText('Fetching library…');
  held.release();
  await expect(page.locator('.list-status')).toContainText('Steam request failed');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText("Alice's Owned games");
});

test('D1 edge: a list landing after its page was left is ignored', async ({ page }) => {
  await asPlayer(page, ALICE);
  await page.goto('/bundles');
  await page.getByRole('cell', { name: BUNDLE.title }).click();
  const games = rows(page).filter({ hasText: 'Hades' });
  await expect(games).toHaveCount(1);
  const count = await rows(page).count();
  const held = await gate(page, new RegExp(`/api/bundles/${PICK_BUNDLE.id}\\b`));
  await page.getByRole('link', { name: 'Next bundle' }).click();
  await held.requested;
  await page.goBack();
  await expect(games).toHaveCount(1);
  const late = page.waitForResponse(new RegExp(`/api/bundles/${PICK_BUNDLE.id}\\b`));
  held.release();
  await late;
  await page.evaluate(() => new Promise(requestAnimationFrame));
  await expect(page.getByRole('heading', { level: 1, name: BUNDLE.title })).toBeVisible();
  await expect(rows(page)).toHaveCount(count);
});

test('D1 edge: a manual list with no games says so', { tag: '@any-width' }, async ({ page }) => {
  await asPlayer(page, ALICE, { lists: [picksList([])] });
  await page.goto('/lists/picks');
  await expect(page.getByText('No games in this list.')).toBeVisible();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Picks');
  await expect(page.locator('.dt-toolbar')).toBeHidden();
});

test('D2.1-2: with upstreams down, every game is still listed', async ({ page }) => {
  await mockApi(page, { states: ['upstream-down'] });
  await asPlayer(page, ALICE);
  await page.goto('/lists/owned');
  await expect(rows(page)).toHaveCount(6);
  await expect(row(page, 'Hades')).toContainText('0.8'); // playtime comes from the library, not an upstream
  // A failed source is marked apart from "no data", and counted where the list says how it loaded.
  await expect(row(page, 'Hades').getByTitle(/HowLongToBeat didn't answer/)).toBeVisible();
  await expect(page.locator('.list-status')).toContainText(
    "Steam reviews, HowLongToBeat and ProtonDB didn't answer for 6 games",
  );
  await row(page, 'Hades').getByText('Hades').click();
  await expect(cardButton(page, 'To beat')).toContainText("didn't answer");
});

test(
  'D2 edge: past its share of lookups, the list says so once, as do the Price and Achievements cards',
  { tag: '@any-width' },
  async ({ page }) => {
    await mockApi(page, { states: ['client-limited'] });
    await asPlayer(page, ALICE);
    await page.goto('/lists/wishlist');
    await expect(rows(page)).toHaveCount(4);
    const status = page.locator('.list-status');
    await expect(status.locator('.list-failed')).toHaveText(LIMITED);
    await expect(status).not.toContainText("didn't answer");
    await expect(status.getByRole('button', { name: 'Retry' })).toHaveCount(0); // only refusals: nothing to retry
    await expect(page.locator('.price-status')).toHaveText(LIMITED);
    await expect(page.locator('.price-status')).toHaveClass(/list-failed/);
    // Refused, not unanswered: nothing to retry or show, no ⚠.
    await expect(row(page, 'Overcooked! 2').getByTitle(/IsThereAnyDeal didn't answer/)).toHaveCount(0);
    await row(page, 'Overcooked! 2').getByText('Overcooked! 2').click();
    const price = await openCard(page, 'Price');
    await expect(price).toContainText(`Not looked up: ${LIMITED}`);
    await expect(price.getByRole('button', { name: 'Retry' })).toHaveCount(0);
    await page.goto('/lists/owned?game=1145360');
    await expect(page.locator('#panel-section-price')).toContainText(LIMITED);
    await expect(await openCard(page, 'Achievements')).toContainText(LIMITED);
    // Refused sources are not looked up, not unanswered: muted, quoting the limit, with no retry.
    await expect(row(page, 'Hades').getByTitle(`Not looked up: ${LIMITED}`).first()).toBeVisible();
    await expect(row(page, 'Hades').getByTitle(/HowLongToBeat didn't answer/)).toHaveCount(0);
    await expect(cardButton(page, 'To beat')).toContainText('not looked up');
    const toBeat = await openCard(page, 'To beat');
    await expect(toBeat).toContainText(`Not looked up: ${LIMITED}`);
    await expect(toBeat.getByRole('button', { name: 'Retry' })).toHaveCount(0);
  },
);

test('D2 edge: refused and unanswered sources at once are each said for what they are', async ({ page }) => {
  await mockApi(page, { states: ['client-limited', 'upstream-down'] });
  await asPlayer(page, ALICE);
  await page.goto('/lists/owned');
  await expect(rows(page)).toHaveCount(6);
  await expect(page.locator('.list-status .list-failed').first()).toContainText(
    `${LIMITED} · ProtonDB didn't answer for 6 games`,
  );
  await expect(page.locator('.list-status')).not.toContainText('HowLongToBeat');
  await row(page, 'Hades').getByText('Hades').click();
  await expect(cardButton(page, 'To beat')).toContainText('not looked up');
  await expect(cardButton(page, 'Linux/Deck')).toContainText("didn't answer");
});

test('D2 edge: past its share, Refresh details, a lookup and the ranking say so rather than inviting a retry', async ({
  page,
}) => {
  await mockApi(page);
  await asPlayer(page, ALICE);
  await page.goto('/lists/owned');
  await row(page, 'Hades').getByText('Hades').click();
  await mockApi(page, { states: ['client-limited'] }); // routes registered last take precedence
  await page.locator('.btn--sm-refresh').click();
  const status = page.locator('.list-status');
  await expect(status.locator('.list-failed')).toHaveText(LIMITED);
  await expect(status).not.toContainText("didn't answer");

  await page.goto('/search?q=hades');
  await expect(page.locator('.search-page-status[role="status"]')).toHaveText(LIMITED);

  await page.goto('/lists/owned');
  await rankChosen(page, ['Portal 2', 'Hades']);
  await expect(page.locator('.rank-route .list-status')).toHaveText(LIMITED);
});

test("D2 edge: on the ranking, a later card's past-its-share reply doesn't hide a failed Refresh details", async ({
  page,
}) => {
  await asPlayer(page, ALICE);
  await page.route('**/api/game-details/*', async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    if (url.searchParams.has('refresh')) return route.fulfill({ status: 502, json: { error: 'Steam is down' } });
    const reply = respond(req.method(), url, null, new Set(['client-limited']));
    await route.fulfill({ status: reply.status, contentType: reply.contentType, body: reply.body });
  });
  await page.goto('/lists/owned');
  const names = ['Portal 2', 'Terraria', 'Hades'];
  await rankChosen(page, names);
  const cards = page.locator('.rank-card-name');
  for (const i of [0, 1]) await expect(cards.nth(i)).not.toHaveText(/^App /);
  const shown = await cards.allTextContents();
  const third = names.find((name) => !shown.includes(name))!;

  await page.getByRole('link', { name: 'Details', exact: true }).first().click();
  await page.locator('.btn--sm-refresh').click();
  const status = page.locator('.rank-route .list-status');
  await expect(status).toContainText('Refresh failed');
  await page.keyboard.press('Escape');
  await expect(page.locator('.game-panel')).toBeHidden();
  await page.keyboard.press('ArrowLeft');
  await expect(cards.filter({ hasText: third })).toBeVisible();
  await expect(status).toContainText('Refresh failed');
});

test('D2 edge: on the ranking, a retried Refresh details answered past its share replaces its earlier failure', async ({
  page,
}) => {
  await asPlayer(page, ALICE);
  let refreshes = 0;
  await page.route('**/api/game-details/*', async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    if (!url.searchParams.has('refresh')) return route.fallback();
    if (++refreshes === 1) return route.fulfill({ status: 502, json: { error: 'Steam is down' } });
    const reply = respond(req.method(), url, null, new Set(['client-limited']));
    await route.fulfill({ status: reply.status, contentType: reply.contentType, body: reply.body });
  });
  await page.goto('/lists/owned');
  await rankChosen(page, ['Portal 2', 'Hades']);
  await page.getByRole('link', { name: 'Details', exact: true }).first().click();
  const refresh = page.locator('.btn--sm-refresh');
  const status = page.locator('.rank-route .list-status');
  await refresh.click();
  await expect(status).toContainText('Refresh failed');
  await refresh.click();
  await expect(status).toHaveText(LIMITED);
});

async function openHadesInBundle(page: Page) {
  await asPlayer(page, ALICE);
  await page.goto('/bundles');
  await page.getByRole('cell', { name: BUNDLE.title }).click();
  await row(page, 'Hades').getByText('Hades').click();
}

// Steps to the next bundle while the open game's request is held, then lets it answer there.
async function answerOnNextBundle(page: Page, held: Awaited<ReturnType<typeof gate>>) {
  await held.requested;
  await page.keyboard.press('Escape');
  await page.getByRole('link', { name: 'Next bundle' }).click();
  await expect(page.getByRole('heading', { level: 1, name: PICK_BUNDLE.title })).toBeVisible();
  await expect(rows(page)).not.toHaveCount(0);
  held.release();
}

test("D2 edge: a Refresh details answered past its share after stepping to another bundle doesn't mark the new one", async ({
  page,
}) => {
  await openHadesInBundle(page);
  await page.route('**/api/game-details/1145360**', async (route) => {
    const req = route.request();
    const reply = respond(req.method(), new URL(req.url()), null, new Set(['client-limited']));
    await route.fulfill({ status: reply.status, contentType: reply.contentType, body: reply.body });
  });
  const refresh = await gate(page, '**/api/game-details/1145360**'); // registered last: runs first
  await page.locator('.btn--sm-refresh').click();
  await answerOnNextBundle(page, refresh);
  // The late reply still lands on the Hades row both bundles share.
  await expect(row(page, 'Hades').getByTitle(`Not looked up: ${LIMITED}`)).not.toHaveCount(0);
  await expect(page.locator('.list-status')).not.toContainText(LIMITED);
});

test("D2 edge: a Refresh details that fails after stepping to another bundle doesn't say so on the new one", async ({
  page,
}) => {
  await openHadesInBundle(page);
  await page.route('**/api/game-details/1145360?refresh=1', (route) =>
    route.fulfill({ status: 502, json: { error: 'Steam is down' } }),
  );
  const refresh = await gate(page, '**/api/game-details/1145360?refresh=1'); // registered last: runs first
  await page.locator('.btn--sm-refresh').click();
  await answerOnNextBundle(page, refresh);
  // The button is disabled until the refresh has settled.
  await row(page, 'Hades').getByText('Hades').click();
  await expect(page.locator('.btn--sm-refresh')).toBeEnabled();
  await expect(page.locator('.list-status')).not.toContainText('Refresh failed');
});

test("D2 edge: a lookup answered past its share after stepping to another bundle doesn't mark the new one", async ({
  page,
}) => {
  await openHadesInBundle(page);
  await page.route('**/api/game-details/9000*', (route) =>
    route.fulfill({ json: { appid: 900001, name: 'Test DLC', meta: null, failed: ['meta'], limited: LIMITED } }),
  );
  const lookup = await gate(page, '**/api/game-details/9000*'); // registered last: runs first
  const card = await openCard(page, 'DLC');
  await card.locator('.panel-dlc-item').first().click();
  await answerOnNextBundle(page, lookup);
  // Recorded as looked up once its reply has landed.
  await page.getByPlaceholder('Look up any game…').click();
  await expect(page.locator('.game-search-result').first()).toContainText('Test DLC');
  await expect(page.locator('.list-status')).not.toContainText(LIMITED);
});

test("D2.3: once the upstream is back, the panel's Refresh details fills in what didn't answer", async ({ page }) => {
  await mockApi(page, { states: ['upstream-down'] });
  await asPlayer(page, ALICE);
  await page.goto('/lists/owned');
  await row(page, 'Hades').getByText('Hades').click();
  const hltb = cardButton(page, 'To beat');
  await expect(hltb).toContainText("didn't answer");

  await mockApi(page); // the upstream is back: routes registered last take precedence
  await page.locator('.btn--sm-refresh').click();
  await expect(hltb).not.toContainText("didn't answer");
  await expect(row(page, 'Hades').getByTitle(/HowLongToBeat didn't answer/)).toHaveCount(0);
});

// The owned list with HowLongToBeat down for two games: its failed line and that line's Retry.
async function twoGamesFailed(page: Page, { hideHltb = false } = {}) {
  await mockApi(page, { states: ['hltb-two-down'] });
  await asPlayer(page, ALICE);
  if (hideHltb) await hideHltbColumn(page);
  await page.goto('/lists/owned');
  await expect(rows(page)).toHaveCount(6);
  const line = page.locator('.list-status .list-failed');
  await expect(line).toContainText("HowLongToBeat didn't answer for 2 games");
  return { line, retry: line.getByRole('button', { name: /^Retry/ }) };
}

// The bodies of the details streams the page asks for from now on.
function streamBodies(page: Page): { games: { appid: number }[]; refresh?: unknown }[] {
  const bodies: { games: { appid: number }[] }[] = [];
  page.on('request', (req) => {
    if (new URL(req.url()).pathname === '/api/game-details/stream') bodies.push(req.postDataJSON());
  });
  return bodies;
}

test('D2: Retry on the status line refetches only the failed games and clears the ⚠', async ({ page }) => {
  const { line, retry } = await twoGamesFailed(page);
  await expect(line).not.toContainText('Refresh details');
  await expect(row(page, 'Hades').getByTitle(/HowLongToBeat didn't answer — Retry above the table/)).toBeVisible();
  await mockApi(page); // HowLongToBeat is back: routes registered last take precedence
  const bodies = streamBodies(page);
  await retry.click();
  await expect(page.locator('.list-status')).not.toContainText("didn't answer");
  expect(bodies.map((b) => b.games.map((g) => g.appid).toSorted())).toEqual([HLTB_DOWN_APPIDS.toSorted()]);
  expect(bodies[0].refresh).toBeUndefined();
  await expect(row(page, 'Hades').getByTitle(/HowLongToBeat didn't answer/)).toHaveCount(0);
  await expect(row(page, 'Hades')).not.toContainText('⚠');
  await expect(row(page, 'Hades').locator('[data-col-key="hltbAll"]')).toHaveText('44.5');
});

test("D2 edge: no Retry while the list's own details stream runs", async ({ page }) => {
  const { line, retry } = await twoGamesFailed(page);
  // The refresh lists one more game: only its details stream, the others' rows kept.
  await patchJson(page, '**/api/common-games*', (body) => {
    body.games.push({ appid: 1426210, name: 'It Takes Two' });
  });
  const held = await gate(page, '**/api/game-details/stream');
  await page.getByRole('button', { name: /^Updated\b/ }).click();
  await held.requested;
  await expect(line).toContainText("HowLongToBeat didn't answer for 2 games");
  await expect(line.getByRole('button', { name: 'Show only these' })).toBeVisible();
  await expect(retry).toHaveCount(0);
  held.release();
  await expect(retry).toBeVisible();
});

test("D2 edge: a Retry that fails again says it still didn't answer and can be tried again", async ({ page }) => {
  const { line, retry } = await twoGamesFailed(page);
  await retry.click();
  await expect(line).toContainText("HowLongToBeat still didn't answer for 2 games — try again in a few minutes");
  await expect(retry).toHaveText('Retry');
  await expect(retry).toBeEnabled();
});

test('D2 edge: a Retry the server refuses leaves the rows as they were and says why on the line', async ({ page }) => {
  const { line, retry } = await twoGamesFailed(page);
  await page.route('**/api/game-details/stream', (route) =>
    route.fulfill({ status: 429, json: { error: 'Too many requests. Please wait a minute and try again.' } }),
  );
  await retry.click();
  await expect(line).toContainText('Too many requests');
  await expect(line).toContainText("HowLongToBeat didn't answer for 2 games");
  await expect(retry).toBeEnabled();
  await expect(row(page, 'Hades').getByTitle(/HowLongToBeat didn't answer/)).toBeVisible();
  // The other sources keep their values: no row reads as every source failed.
  await expect(line).not.toContainText('Steam store');
});

test('D2 edge: reloading the list mid-Retry leaves no Retry stuck running', async ({ page }) => {
  const { retry } = await twoGamesFailed(page);
  const held = await gate(page, '**/api/game-details/stream');
  await retry.click();
  await held.requested;
  await expect(retry).toHaveText(/^Retrying… 0 \/ 2/);
  await expect(retry).toBeDisabled();
  await page.getByRole('button', { name: /^Updated\b/ }).click();
  await expect(retry).toHaveText('Retry');
  held.release();
  await expect(retry).toBeEnabled();
  await expect(retry).toHaveText('Retry');
});

test('D2 edge: a Retry answered past its share drops the Retry and says so', async ({ page }) => {
  const { line, retry } = await twoGamesFailed(page);
  await patchReply(
    page,
    '**/api/game-details/stream',
    (body) => `data: ${JSON.stringify({ limited: LIMITED })}\n\n${body}`,
    ['hltb-two-down'],
  );
  await retry.click();
  await expect(line).toContainText(LIMITED);
  await expect(retry).toHaveCount(0);
});

// Owned's stored layout without HowLongToBeat's column, which it shows by default: after asPlayer's seed.
async function hideHltbColumn(page: Page) {
  await page.addInitScript(() => {
    const key = 'steam.isonoe.net:prefs';
    const prefs = JSON.parse(localStorage.getItem(key) ?? '{}');
    if (prefs.ownedListView) return;
    const visibleCols = ['capsule', 'name', 'steamdbRating', 'releaseDate', 'genres', 'playtime'];
    prefs.ownedListView = { value: { visibleCols }, updatedAt: 0 };
    localStorage.setItem(key, JSON.stringify(prefs));
  });
}

const hltbHeader = (page: Page) => page.getByRole('columnheader', { name: /^HLTB \(h\)/ });

test("D2: Show only these filters the table to the games an upstream didn't answer for", async ({ page }) => {
  const { line, retry } = await twoGamesFailed(page, { hideHltb: true });
  await expect(hltbHeader(page)).toHaveCount(0);
  const show = line.getByRole('button', { name: 'Show only these' });
  await expect(show).toHaveAttribute('aria-pressed', 'false');
  await show.click();
  await expect(show).toHaveAttribute('aria-pressed', 'true');
  await expect(rows(page)).toHaveCount(2);
  await expect(row(page, 'Hades')).toBeVisible();
  await expect(row(page, 'Portal 2')).toBeVisible();
  await expect(hltbHeader(page)).not.toHaveCount(0);
  await expect(page.getByText('Unsaved changes to')).toHaveCount(0);

  await mockApi(page); // HowLongToBeat is back
  await retry.click();
  await expect(rows(page)).toHaveCount(6);
  await expect(show).toHaveCount(0);
  await expect(hltbHeader(page)).toHaveCount(0);
  await expect(page.getByText('Unsaved changes to')).toHaveCount(0);
});

test('D2 edge: a Refresh details that fixes the shown games one by one ends the filter, its panel still open', async ({
  page,
}) => {
  const { line } = await twoGamesFailed(page);
  await line.getByRole('button', { name: 'Show only these' }).click();
  await expect(rows(page)).toHaveCount(2);
  await mockApi(page); // HowLongToBeat is back
  await row(page, 'Hades').getByText('Hades').click();
  await page.locator('.btn--sm-refresh').click();
  await expect(line).toContainText("HowLongToBeat didn't answer for 1 game");
  await expect(rows(page)).toHaveCount(1); // one failed game left
  await page.keyboard.press('Escape'); // the phone's panel covers the table
  await row(page, 'Portal 2').getByText('Portal 2').click();
  await page.locator('.btn--sm-refresh').click();
  await expect(page.locator('.list-status')).not.toContainText("didn't answer");
  await expect(rows(page)).toHaveCount(6);
  await expect(page.locator('#panel-title')).toHaveText('Portal 2');
});

test("D2 edge: a layout shared while Show only these is pressed doesn't carry the filter", async ({ page }) => {
  const { line } = await twoGamesFailed(page);
  await line.getByRole('button', { name: 'Show only these' }).click();
  await expect(rows(page)).toHaveCount(2);
  await page.evaluate(() => {
    (window as unknown as { copied: string[] }).copied = [];
    navigator.clipboard.writeText = async (text) => void (window as unknown as { copied: string[] }).copied.push(text);
  });
  await page.getByRole('button', { name: /Share layout/ }).click();
  const link = await page.evaluate(() => (window as unknown as { copied: string[] }).copied[0]);
  expect(new URL(link).searchParams.get('tv') ?? '').not.toContain('failed');
});

test('D2 edge: Show only these with a search matching none of them shows the empty table', async ({ page }) => {
  const { line } = await twoGamesFailed(page);
  await line.getByRole('button', { name: 'Show only these' }).click();
  await expect(rows(page)).toHaveCount(2);
  await page.locator('.dt-search-input').fill('terraria');
  await expect(line).toContainText("HowLongToBeat didn't answer for 2 games");
  await expect(page.locator('.dt-empty')).toBeVisible();
});

// IsThereAnyDeal fails the first price lookup, then answers; `bodies` holds each lookup's request.
async function firstPricesFail(page: Page) {
  const bodies: { appids?: number[]; gids?: string[] }[] = [];
  await page.route('**/api/prices**', (route) => {
    bodies.push(route.request().postDataJSON());
    return bodies.length === 1
      ? route.fulfill({ status: 502, json: { error: 'IsThereAnyDeal request failed' } })
      : route.fallback();
  });
  return bodies;
}

test('D2: a failed price batch retries from the list and from the Price card', async ({ page }) => {
  await firstPricesFail(page);
  await asPlayer(page, ALICE);
  await page.goto('/lists/wishlist');
  await expect(rows(page)).toHaveCount(4);
  const line = page.locator('.price-status');
  await expect(line).toContainText("IsThereAnyDeal didn't answer for prices of 4 games");
  await expect(
    row(page, 'Overcooked! 2').getByTitle(/IsThereAnyDeal didn't answer — Retry above the table/),
  ).not.toHaveCount(0);

  await row(page, 'Overcooked! 2').getByText('Overcooked! 2').click();
  const card = await openCard(page, 'Price');
  await expect(card).toContainText("IsThereAnyDeal didn't answer");
  await card.getByRole('button', { name: 'Retry' }).click();
  await expect(card).not.toContainText("didn't answer");
  await expect(line).toContainText("IsThereAnyDeal didn't answer for prices of 3 games");
  await page.keyboard.press('Escape');

  await line.getByRole('button', { name: 'Show only these' }).click();
  await expect(rows(page)).toHaveCount(3);
  await line.getByRole('button', { name: 'Retry' }).click();
  await expect(line).not.toContainText("didn't answer");
  await expect(rows(page)).toHaveCount(4);
  await expect(row(page, 'It Takes Two').getByTitle(/IsThereAnyDeal didn't answer/)).toHaveCount(0);
});

test("D2 edge: a Price card's Retry clicked twice asks once", async ({ page }) => {
  await firstPricesFail(page);
  await asPlayer(page, ALICE);
  await page.goto('/lists/wishlist');
  await expect(page.locator('.price-status')).toContainText("didn't answer for prices of 4 games");
  await row(page, 'Overcooked! 2').getByText('Overcooked! 2').click();
  const card = await openCard(page, 'Price');
  const held = await gate(page, '**/api/prices**');
  const retry = card.getByRole('button', { name: 'Retry' });
  await retry.click();
  await held.requested;
  await retry.click();
  held.release();
  await expect(card).not.toContainText("didn't answer");
  expect(held.count).toBe(1);
});

test('D2 edge: a price refresh that fails over loaded prices says so and keeps them', async ({ page }) => {
  await asPlayer(page, ALICE);
  await page.goto('/lists/wishlist');
  await expect(rows(page)).toHaveCount(4);
  const line = page.locator('.price-status');
  await expect(row(page, 'Overcooked! 2')).toContainText('€');
  await page.route('**/api/prices**', (route) =>
    route.fulfill({ status: 502, json: { error: 'IsThereAnyDeal request failed' } }),
  );
  await page.getByTitle(/^Re-fetch current prices/).click();
  await expect(line).toHaveText("IsThereAnyDeal didn't answer — prices shown are from an earlier lookup");
  await expect(line).toHaveClass(/list-failed/);
  await expect(row(page, 'Overcooked! 2')).toContainText('€');
});

test('D2 edge: a price Retry answered past its share drops every price Retry and says so', async ({ page }) => {
  await firstPricesFail(page);
  await asPlayer(page, ALICE);
  await page.goto('/lists/wishlist');
  const line = page.locator('.price-status');
  await expect(line).toContainText("IsThereAnyDeal didn't answer for prices of 4 games");
  await page.route('**/api/prices**', (route) => route.fulfill({ status: 429, json: { error: LIMITED } }));
  await row(page, 'Overcooked! 2').getByText('Overcooked! 2').click();
  const card = await openCard(page, 'Price');
  await card.getByRole('button', { name: 'Retry' }).click();
  await expect(card).toContainText(`Not looked up: ${LIMITED}`);
  await expect(card.getByRole('button', { name: 'Retry' })).toHaveCount(0);
  await expect(line).toContainText(`${LIMITED} · IsThereAnyDeal didn't answer for prices of 3 games`);
  await expect(line.getByRole('button', { name: 'Retry' })).toHaveCount(0);
  await page.keyboard.press('Escape');
  await row(page, 'It Takes Two').getByText('It Takes Two').click();
  const other = await openCard(page, 'Price');
  await expect(other).toContainText("IsThereAnyDeal didn't answer");
  await expect(other.getByRole('button', { name: 'Retry' })).toHaveCount(0);
});

test("D2 edge: a bundle's failed prices retry by its games' IsThereAnyDeal ids", async ({ page }) => {
  const bodies = await firstPricesFail(page);
  await asPlayer(page, ALICE);
  await page.goto(`/lists/bundle/${BUNDLE.id}`);
  await expect(rows(page)).toHaveCount(4);
  const line = page.locator('.price-status');
  await expect(line).toContainText("IsThereAnyDeal didn't answer for prices of 4 games");
  await line.getByRole('button', { name: 'Retry' }).click();
  await expect(line).not.toContainText("didn't answer");
  expect(bodies.at(-1)!.gids?.toSorted()).toEqual(BUNDLE.games.flatMap((g) => (g.appid ? [g.gid] : [])).toSorted());
});

test("D2 edge: a looked-up game's Price card retries its own price", async ({ page }) => {
  await firstPricesFail(page);
  await asPlayer(page, ALICE);
  await page.goto('/lists/owned?game=1426210'); // It Takes Two: not in the library
  await expect(page.locator('#panel-title')).toHaveText('It Takes Two');
  const card = await openCard(page, 'Price');
  await expect(card).toContainText("IsThereAnyDeal didn't answer");
  await card.getByRole('button', { name: 'Retry' }).click();
  await expect(card).not.toContainText("didn't answer");
});

test('D2 edge: a failed Steam store page is marked, not shown as missing data', async ({ page }, testInfo) => {
  await mockApi(page, { states: ['store-down'] });
  await asPlayer(page, ALICE);
  const metaAsked = gameMetaRequests(page);
  await page.clock.install();
  await page.goto('/lists/owned');
  await expect(rows(page)).toHaveCount(6);
  await expect(page.locator('.list-status')).toContainText("Steam store didn't answer for 6 games");
  // The phone layout hides the store columns; the status line above still says it.
  if (testInfo.project.name === 'desktop')
    await expect(
      row(page, 'Hades')
        .getByTitle(/Steam store didn't answer/)
        .first(),
    ).toBeVisible();
  // Opened, it asks for no media: they come with the store page ↻ retries.
  await row(page, 'Hades').getByText('Hades').click();
  await expect(page.locator('#panel-title')).toHaveText('Hades');
  await page.clock.runFor(300);
  expect(metaAsked).toEqual([]);
});

test(
  'D2 edge: a refused details stream marks every game failed, not loading forever',
  { tag: '@any-width' },
  async ({ page }) => {
    await page.route('**/api/game-details/stream', (route) =>
      route.fulfill({ status: 429, json: { error: 'Too many requests. Please wait a minute and try again.' } }),
    );
    await asPlayer(page, ALICE);
    await page.goto('/lists/owned');
    await expect(rows(page)).toHaveCount(6);
    await expect(page.locator('.list-status')).toContainText('Too many requests');
    await expect(page.locator('.list-status')).toContainText("Steam store and Steam tags didn't answer for 6 games");
    await expect(page.locator('.list-status')).not.toContainText('/ 6 games loaded');
    await expect(row(page, 'Hades').getByTitle(/HowLongToBeat didn't answer/)).toBeVisible();
  },
);

test("D2 edge: a link's screenshot of a game with no store page isn't opened on the next game", async ({ page }) => {
  // Hades' store page answers with nothing: no metadata, and no failure to retry.
  await patchStreamEvent(page, 1145360, { meta: null });
  await asPlayer(page, ALICE);
  const metaAsked = gameMetaRequests(page);
  await page.clock.install();
  await page.goto('/lists/owned?game=1145360&shot=s1');
  await expect(rows(page)).toHaveCount(6);
  await expect(page.locator('#panel-title')).toHaveText('Hades');
  // No more media will come: the link opens on what there is.
  const lightbox = page.locator('#screenshot-lightbox');
  await expect(lightbox.locator('.lb-status')).toContainText('Cover');
  await page.keyboard.press('Escape');
  await expect(lightbox).not.toHaveAttribute('open');
  // A phone's panel covers the table.
  await page.getByRole('button', { name: 'Close', exact: true }).click();
  await row(page, 'Portal 2').getByText('Portal 2').click();
  await expect(page.locator('#panel-title')).toHaveText('Portal 2');
  await page.clock.runFor(300);
  await expect(lightbox).not.toHaveAttribute('open');
  expect(metaAsked).not.toContain('/api/game-meta/1145360'); // no store page, no media to ask for
});

test('D2 edge: a game with no store page keeps its CDN thumbnail and the panel says why it is empty', async ({
  page,
}) => {
  await patchStreamEvent(page, 1145360, { meta: null });
  // Served, else its load error swaps in the smaller capsule before the check.
  await page.route('**/1145360/capsule_231x87.jpg', (route) => route.fulfill(svgImage(231, 87)));
  await asPlayer(page, ALICE);
  await page.goto('/lists/owned?game=1145360');
  await expect(row(page, 'Hades').locator('.game-thumb')).toHaveAttribute(
    'src',
    'https://cdn.akamai.steamstatic.com/steam/apps/1145360/capsule_231x87.jpg',
  );
  await expect(cardButton(page, 'About')).toHaveAccessibleName('About, Delisted: no description');
});

test(
  'D2 edge: a looked-up game with no store page is named from its achievement schema',
  { tag: '@any-width' },
  async ({ page }) => {
    await patchStreamEvent(page, 1145360, { meta: null, name: 'Hades Schema Name' });
    await page.goto('/game/1145360');
    await expect(page.locator('#panel-title')).toHaveText('Hades Schema Name');
    await expect(cardButton(page, 'About')).toHaveAccessibleName('About, Delisted: no description');
  },
);

test(
  "D2 edge: a game the details stream refused shows no age, and its link's screenshot waits for ↻",
  { tag: '@any-width' },
  async ({ page }) => {
    await page.route('**/api/game-details/stream', (route) =>
      route.fulfill({ status: 429, json: { error: 'Too many requests. Please wait a minute and try again.' } }),
    );
    await asPlayer(page, ALICE);
    const metaAsked = gameMetaRequests(page);
    await page.goto('/lists/owned?game=1145360&shot=s1');
    await expect(page.locator('.list-status')).toContainText('Too many requests');
    await expect(cardButton(page, 'To beat')).toContainText("didn't answer");
    // Nothing was fetched, so nothing is "just now".
    await expect(page.locator('.panel-refresh-age')).toHaveCount(0);
    const lightbox = page.locator('#screenshot-lightbox');
    await expect(lightbox).not.toHaveAttribute('open');
    // With no age to show, ↻ still says it's working.
    const refresh = await gate(page, /\/api\/game-details\/1145360\?refresh=1$/);
    await page.getByRole('button', { name: 'Refresh details' }).click();
    await expect(page.locator('.panel-refresh-age')).toHaveText('Refreshing…');
    refresh.release();
    await expect(lightbox).toHaveAttribute('open');
    await expect(page).toHaveURL(/[?&]shot=s1\b/);
    expect(metaAsked).not.toContain('/api/game-meta/1145360'); // ↻'s details carry the media
  },
);

test(
  'D2 edge: a details stream cut short marks the games it never sent failed',
  { tag: '@any-width' },
  async ({ page }) => {
    // The first two games' events only, and no `done`: the connection dropped.
    await patchReply(
      page,
      '**/api/game-details/stream',
      (body) => body.split('\n\n').slice(0, 2).join('\n\n') + '\n\n',
    );
    await asPlayer(page, ALICE);
    await page.goto('/lists/owned');
    await expect(rows(page)).toHaveCount(6);
    await expect(page.locator('.list-status')).toContainText("didn't answer for 4 games");
    await expect(page.locator('.list-status')).not.toContainText('/ 6 games loaded');
  },
);

// The server sends an uncached game as a fast part, then a store part under Steam's store details cap.
test(
  "D2 edge: a game's store part, in either order or cut off, fails only the Steam store",
  { tag: '@any-width' },
  async ({ page }) => {
    const BASICS = ['name', 'type', 'capsule', 'thumb', 'banner', 'description', 'releaseDate', 'comingSoon'] as const;
    await patchReply(page, '**/api/game-details/stream', (body) => {
      const lines = body.split('\n\n').flatMap((line: string) => {
        if (!line.startsWith('data: ')) return [line];
        const { meta, fetchedAts, failed, ...event } = JSON.parse(line.slice(6));
        if (!event.appid) return [line];
        const basics = meta && Object.fromEntries(BASICS.map((key) => [key, meta[key]]));
        const fast = { ...event, part: 'fast', basics, failed: failed?.filter((s: string) => s !== 'meta') };
        const store = { appid: event.appid, part: 'store', meta };
        // Portal 2's store part first; Hades' never comes: the connection dropped before it.
        const parts = event.appid === 1145360 ? [fast] : event.appid === 620 ? [store, fast] : [fast, store];
        return parts.map((part) => `data: ${JSON.stringify(part)}`);
      });
      return lines.filter((line: string) => !line.includes('"done"')).join('\n\n') + '\n\n';
    });
    await asPlayer(page, ALICE);
    await page.goto('/lists/owned');
    await expect(rows(page)).toHaveCount(6);
    await expect(page.locator('.list-status')).toContainText("Steam store didn't answer for 1 game");
    await expect(row(page, 'Hades').getByTitle(/HowLongToBeat didn't answer/)).toHaveCount(0);
    await expect(row(page, 'Portal 2').getByTitle(/didn't answer/)).toHaveCount(0);
    await row(page, 'Portal 2').getByText('Portal 2').click();
    const rating = await openCard(page, 'Rating');
    await expect(rating).toContainText('Metacritic');
    await expect(rating).not.toContainText('still loading');
  },
);

test("D2.3: a tile whose source didn't answer opens on a Retry, which fills it in once it's back", async ({ page }) => {
  await mockApi(page, { states: ['upstream-down'] });
  await asPlayer(page, ALICE);
  await page.goto('/lists/owned?game=1145360');
  const toBeat = cardButton(page, 'To beat');
  await expect(toBeat).toHaveAccessibleName("To beat, didn't answer");
  const body = await openCard(page, 'To beat');
  await expect(body).toContainText("HowLongToBeat didn't answer");
  await mockApi(page); // the upstream is back: routes registered last take precedence
  await body.getByRole('button', { name: 'Retry' }).click();
  await expect(toBeat).toHaveAccessibleName(/^To beat, 26\.7 h, main/);
  await expect(body).toContainText('Main Story');
});
