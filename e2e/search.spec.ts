// The nav search box and /search (journeys F1, F2).
import { test, expect } from './test.ts';
import { svgImage } from './mockApi.ts';
import { asPlayer, cardButton, gate, openCard, gameMetaRequests } from './state.ts';
import { row, rows } from './rows.ts';
import { ALICE } from './fixtures.ts';

test('F2 edge: a search shows the Owned by tile with an account, and DLC alone as a row without one', async ({
  page,
}) => {
  await page.goto('/search?q=dead&game=588650');
  await expect(page.locator('#panel-title')).toHaveText('Dead Cells');
  const dlcRow = page.locator('.panel-card--wide#panel-section-dlc');
  await expect(dlcRow).toHaveCount(1);
  await expect(cardButton(page, 'Owned by')).toHaveCount(0);
  const first = await page.locator('#panel-title').textContent();
  await page.getByRole('link', { name: 'Next game' }).click();
  await expect(page.locator('#panel-title')).not.toHaveText(first!);
  // Stays a row: what the tiles hold doesn't depend on the game.
  await expect(dlcRow).toHaveCount(1);
  await expect(page.locator('.panel-tile-row')).toHaveCount(2);

  await asPlayer(page, ALICE);
  await page.evaluate(() => sessionStorage.clear()); // let the seed apply on reload
  await page.reload();
  await expect(cardButton(page, 'Owned by')).toBeVisible();
  await expect(page.locator('.panel-tile-row')).toHaveCount(3);
});

test("F2 edge: a failed search says so, rather than 'No games found'", { tag: '@any-width' }, async ({ page }) => {
  await page.route('**/api/search-games?*', (route) =>
    route.fulfill({ status: 502, json: { error: 'Steam store request failed' } }),
  );
  await page.goto('/search?q=hades');
  await expect(page.getByText('Search failed — try again')).toBeVisible();
  await expect(page.getByText('No games found')).toHaveCount(0);
});

test(
  "F2 edge: /search, About and the 404 page title themselves with the list routes' hero",
  { tag: '@any-width' },
  async ({ page }) => {
    for (const [path, title] of [
      ['/search?q=hades', 'Search'],
      ['/about', 'About'],
      ['/compare', 'Page not found'],
    ]) {
      await page.goto(path);
      await expect(page.locator('.list-hero-title')).toHaveText(title);
      await expect(page.locator('h1')).toHaveCount(1);
    }
  },
);

test(
  'F2 edge: on /search, the box keeps a trailing space once the search runs',
  { tag: '@any-width' },
  async ({ page }) => {
    await page.goto('/search?q=hade');
    const box = page.getByPlaceholder('Search for a game…');
    await box.fill('hades ');
    await expect(page).toHaveURL(/\?q=hades(&|$)/);
    await expect(rows(page)).toHaveCount(1);
    await expect(box).toHaveValue('hades ');
  },
);

test(
  'F2 edge: on /search, typing a search opens no panel and keeps focus in the box',
  { tag: '@any-width' },
  async ({ page }) => {
    await page.goto('/search');
    const box = page.getByPlaceholder('Search for a game…');
    await box.fill('hades');
    await expect(rows(page)).toHaveCount(1);
    await expect(page.locator('#panel-title')).toBeHidden();
    await expect(box).toBeFocused();
  },
);

test(
  "F2 edge: on /search, ↓ moves from the box into the results, and an opened result focuses the panel's title",
  { tag: '@any-width' },
  async ({ page }) => {
    await page.goto('/search?q=hades');
    await expect(rows(page)).toHaveCount(1);
    await page.getByPlaceholder('Search for a game…').press('ArrowDown');
    await expect(rows(page).first()).toBeFocused();
    await rows(page).first().press('Enter');
    await expect(page.locator('#panel-title')).toHaveText('Hades');
    await expect(page.locator('#panel-title')).toBeFocused();
  },
);

test(
  "F2 edge: on /search, a DLC's panel keeps its way back once its details land",
  { tag: '@any-width' },
  async ({ page }) => {
    await page.route(/\/api\/game-details\/9000\d\d$/, (route) =>
      route.fulfill({ json: { appid: 900001, meta: null, failed: ['meta'] } }),
    );
    const details = await gate(page, /\/api\/game-details\/9000\d\d$/);
    await page.goto('/search?q=hades');
    await expect(page.locator('#panel-title')).toHaveText('Hades');
    const card = await openCard(page, 'DLC');
    await card.locator('.panel-dlc-item').first().click();
    const back = page.getByRole('button', { name: 'Back to Hades', exact: true });
    await expect(back).toBeVisible();
    const lookup = page.waitForResponse(/\/api\/game-details\/9000\d\d$/);
    details.release();
    await lookup;
    // The page applies them right after the body parses: two frames is past that.
    await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
    await expect(back).toBeVisible();
  },
);

test(
  'F2 edge: on /search, a game outside the results gets no list nav, as on a list page',
  { tag: '@any-width' },
  async ({ page }) => {
    await page.route(/\/api\/game-details\/9000\d\d$/, (route) =>
      route.fulfill({ json: { appid: 900001, meta: null, failed: ['meta'] } }),
    );
    await page.goto('/search?q=hades');
    await expect(page.locator('#panel-reroll')).toBeVisible();
    const card = await openCard(page, 'DLC');
    await card.locator('.panel-dlc-item').first().click();
    await expect(page.getByRole('button', { name: 'Back to Hades', exact: true })).toBeVisible();
    await expect(page.locator('#panel-nav button')).toHaveCount(0);
    const dlc = await page.locator('#panel-title').textContent();
    await page.keyboard.press('r');
    await expect(page.locator('#panel-title')).toHaveText(dlc!);

    // A result restored from the address, before the results land, keeps its nav.
    await page.goto('/search?q=dead&game=550');
    await expect(page.locator('#panel-title')).toHaveText('Left 4 Dead 2');
    await expect(page.locator('#panel-reroll')).toBeVisible();
  },
);

test('F2 edge: on a phone, a search with several matches lands on the results, the first marked as the closest match', async ({
  page,
}, testInfo) => {
  const phone = testInfo.project.name === 'phone';
  await page.goto('/search?q=dead');
  await expect(rows(page)).toHaveCount(3);
  const title = page.locator('#panel-title');
  const mark = page.getByText('Closest match', { exact: true });
  if (!phone) {
    await expect(title).toHaveText('Dead Cells');
    await expect(mark).toBeHidden();
    return;
  }
  await expect(mark).toHaveCount(1);
  await expect(page.getByRole('row', { name: /Dead Cells.*Closest match/ })).toBeInViewport({ ratio: 1 });
  await expect(page.locator('#game-panel')).toBeHidden();
  await expect(page).toHaveURL(/\/search\?q=dead$/);

  // Back from an opened result returns to the results, still closed.
  await row(page, 'Left 4 Dead 2').click();
  await expect(title).toHaveText('Left 4 Dead 2');
  await page.goBack();
  await expect(page).toHaveURL(/\/search\?q=dead$/);
  await expect(page.locator('#game-panel')).toBeHidden();
  await expect(mark).toBeVisible();

  // Refining never opens the panel, even down to one match, which needs no mark.
  await page.getByPlaceholder('Search for a game…').fill('dead cells');
  await expect(rows(page)).toHaveCount(1);
  await expect(mark).toHaveCount(0);
  await expect(page.locator('#game-panel')).toBeHidden();
});

test('F2 edge: on a phone, a search with a single match, or a game in the address, opens the panel', async ({
  page,
}) => {
  await page.goto('/search?q=hades');
  await expect(page.locator('#panel-title')).toHaveText('Hades');
  await page.goto('/search?q=dead&game=550');
  await expect(page.locator('#panel-title')).toHaveText('Left 4 Dead 2');
});

test(
  'F2 edge: on /search, resizing across the phone width neither opens nor closes the panel',
  { tag: '@any-width' },
  async ({ page }) => {
    const panel = page.locator('#game-panel');
    const mark = page.getByText('Closest match', { exact: true });
    await page.setViewportSize({ width: 768, height: 900 });
    await page.goto('/search?q=dead');
    await expect(mark).toBeVisible();
    await expect(panel).toBeHidden();
    await page.setViewportSize({ width: 769, height: 900 });
    await expect(mark).toBeHidden();
    await expect(panel).toBeHidden();

    await page.goto('/search?q=dead');
    await expect(page.locator('#panel-title')).toHaveText('Dead Cells');
    await page.setViewportSize({ width: 768, height: 900 });
    await expect(mark).toHaveCSS('display', 'flex');
    await expect(panel).toBeVisible();
  },
);

test('F2 edge: on /search, a lookup that fails says so', { tag: '@any-width' }, async ({ page }) => {
  await page.route(/\/api\/game-details\/1145360$/, (route) =>
    route.fulfill({ status: 502, json: { error: 'Steam store error 500' } }),
  );
  await page.goto('/search?q=hades');
  await expect(page.getByRole('status').filter({ hasText: 'Lookup failed' })).toContainText('Steam store error 500');
  await expect(cardButton(page, 'To beat')).toContainText("didn't answer");
  await page.unrouteAll();
  await page.getByRole('button', { name: 'Refresh details' }).click();
  await expect(cardButton(page, 'To beat')).not.toContainText("didn't answer");
  // Looked up after all: it joins Recently Looked Up.
  await page.goto('/game');
  await expect(row(page, 'Hades')).toBeVisible();
});

test('F2 edge: on /search, a failed refresh says so until one succeeds', { tag: '@any-width' }, async ({ page }) => {
  let fail = true;
  await page.route(/\/api\/game-details\/1145360\?refresh=1$/, (route) =>
    fail ? route.fulfill({ status: 502, json: { error: 'Steam store error 500' } }) : route.fallback(),
  );
  await page.goto('/search?q=hades');
  const refresh = page.getByRole('button', { name: 'Refresh details' });
  await refresh.click();
  const status = page.getByRole('status').filter({ hasText: 'Refresh failed' });
  await expect(status).toBeVisible();
  fail = false;
  await refresh.click();
  await expect(status).toHaveCount(0);
});

test(
  "F2 edge: on /search, a refresh landing after another pick's lookup failed keeps that failure",
  { tag: '@any-width' },
  async ({ page }, testInfo) => {
    test.skip(testInfo.project.name === 'phone', "a phone's panel covers the results");
    // Both lookups fail, so the refresh landing adds Left 4 Dead 2 to Recently Looked Up, right after its status write.
    await page.route(/\/api\/game-details\/(550|588650)$/, (route) =>
      route.fulfill({ status: 502, json: { error: 'Steam store error 500' } }),
    );
    const refresh = await gate(page, /\/api\/game-details\/550\?refresh=1$/);
    await page.goto('/search?q=dead&game=550');
    await expect(cardButton(page, 'Rating')).toContainText("didn't answer");
    await page.getByRole('button', { name: 'Refresh details' }).click();
    await refresh.requested;
    await row(page, 'Dead Cells').click();
    await expect(page.locator('#panel-title')).toHaveText('Dead Cells');
    const status = page.getByRole('status').filter({ hasText: 'Lookup failed' });
    await expect(status).toBeVisible();
    refresh.release();
    await expect
      .poll(async () => {
        const prefs = await page.evaluate(() => localStorage.getItem('steam.isonoe.net:prefs'));
        return JSON.parse(prefs ?? '{}').recentGames?.value?.map((g: { appid: number }) => g.appid) ?? [];
      })
      .toContain(550);
    await expect(status).toBeVisible();
  },
);

test(
  'F2 edge: /search shows an image column only when a result has an image',
  { tag: '@any-width' },
  async ({ page }) => {
    await page.route('**/api/search-games?q=portal*', (route) =>
      route.fulfill({ json: { results: [{ appid: 620, name: 'Portal 2', tinyImage: '/favicon.svg' }] } }),
    );
    await page.goto('/search?q=hades');
    await expect(rows(page)).toHaveCount(1);
    const columns = page.locator('.search-table thead th');
    await expect(columns).toHaveCount(1);

    await page.getByPlaceholder('Search for a game…').fill('portal');
    await expect(page.locator('.search-table .game-search-thumb')).toHaveCount(1);
    await expect(columns).toHaveCount(2);
    await expect(columns.last()).toHaveAttribute('data-col-key', 'name');
    // The page's own box is the search: the table shows no toolbar of its own.
    await expect(page.locator('.search-table .dt-toolbar')).toHaveCount(0);
  },
);

test(
  'F2 edge: /search marks an owned result even when the library lands after the results',
  { tag: '@any-width' },
  async ({ page }) => {
    await asPlayer(page, ALICE);
    await page.route('**/api/common-games', async (route) => {
      await new Promise((resolve) => setTimeout(resolve, 1000));
      await route.fallback();
    });
    await page.goto('/search?q=hollow');
    await expect(rows(page)).toHaveCount(1);
    await expect(row(page, 'Hollow Knight').locator('.status-mark.owned')).toBeVisible();
  },
);

test('F1.1-4: look up one game from the nav search, in place', async ({ page }) => {
  await asPlayer(page, ALICE);
  await page.goto('/lists/owned');
  await expect(rows(page)).toHaveCount(6);
  await page.keyboard.press('/');
  await page.keyboard.type('hollow');
  await page.getByRole('option', { name: /Hollow Knight/ }).click();
  await expect(page).toHaveURL(/\/lists\/owned\?game=367520/);
  await expect(page.locator('.game-panel')).toContainText('Hollow Knight');
  const box = page.getByPlaceholder('Look up any game…');
  await expect(box).toHaveValue('');

  // Esc hides the dropdown, then empties and leaves the search box, so shortcuts work again.
  await page.keyboard.press('/');
  await page.keyboard.type('zz');
  await expect(page.locator('#app-search-results')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(box).toHaveValue('zz');
  await page.keyboard.press('Escape');
  await expect(box).toHaveValue('');
  expect(await page.evaluate(() => document.activeElement?.tagName)).not.toBe('INPUT');
});

test('F1 edge: a game looked up outside the list comes with its media', { tag: '@any-width' }, async ({ page }) => {
  await asPlayer(page, ALICE);
  const metaAsked = gameMetaRequests(page);
  await page.goto('/lists/wishlist');
  await expect(rows(page)).toHaveCount(4);
  await page.keyboard.press('/');
  await page.keyboard.type('hollow');
  await page.getByRole('option', { name: /Hollow Knight/ }).click();
  await expect(page.getByRole('button', { name: 'Screenshot 2 of 2' })).toBeVisible();
  expect(metaAsked).not.toContain('/api/game-meta/367520');
});

test(
  "F1 edge: the open nav search's ✓ marks follow a link's account resolving",
  { tag: '@any-width' },
  async ({ page }) => {
    await asPlayer(page, ALICE, { recentGames: [728880] }); // Overcooked! 2: Bob's, not Alice's
    const bobs = await gate(page, '**/api/common-games', (req) => !!req.postData()?.includes('bob'));
    await page.goto('/about?u=bob');
    await page.getByPlaceholder('Look up any game…').focus();
    const option = page.getByRole('option', { name: /Overcooked! 2/ });
    await expect(option).toBeVisible();
    await expect(option.locator('.status-mark.owned')).toHaveCount(0);
    bobs.release();
    await expect(option.locator('.status-mark.owned')).toBeVisible();
  },
);

test('F1 edge: a second Esc in the nav search box hands focus back to where it came from', async ({ page }) => {
  await asPlayer(page, ALICE);
  await page.goto('/lists/owned');
  await expect(rows(page)).toHaveCount(6);
  const box = page.getByPlaceholder('Look up any game…');
  const share = page.getByRole('button', { name: 'Share layout' });
  await share.focus();
  await page.keyboard.press('/');
  await expect(box).toBeFocused();
  await page.keyboard.type('zz');
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await expect(share).toBeFocused();

  // From nowhere in particular (the page's top), to the main content rather than <body>.
  await page.locator('body').evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await page.keyboard.press('/');
  await expect(box).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(page.locator('main.app-content')).toBeFocused();

  // Not to one scrolled out of sight since, which would jump the page back to it.
  await page.setViewportSize({ width: page.viewportSize()!.width, height: 360 });
  await rows(page).first().focus();
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  await expect(rows(page).first()).not.toBeInViewport();
  await page.keyboard.press('/');
  await page.keyboard.press('Escape');
  await expect(page.locator('main.app-content')).toBeFocused();
});

test('F1 edge: the nav search box’s Clear search button empties it and keeps it focused, back on the recents', async ({
  page,
}) => {
  await asPlayer(page, ALICE, { recentGames: [728880] });
  await page.goto('/about');
  const box = page.getByPlaceholder('Look up any game…');
  const clear = page.locator('.app-search-wrap').getByRole('button', { name: 'Clear search' });
  await expect(clear).toBeHidden();
  await box.fill('hollow');
  await clear.click();
  await expect(box).toHaveValue('');
  await expect(box).toBeFocused();
  await expect(clear).toBeHidden();
  await expect(page.getByRole('option', { name: /Overcooked! 2/ })).toBeVisible();
});

test('F1 edge: a search answering after Clear search leaves the recents shown', async ({ page }) => {
  await asPlayer(page, ALICE, { recentGames: [728880] });
  await page.clock.install();
  await page.goto('/about');
  const box = page.getByPlaceholder('Look up any game…');
  const held = await gate(page, '**/api/search-games?q=hollow*');
  const asked = page.waitForRequest(/search-games\?q=hollow/);
  await box.fill('hollow');
  await asked;
  await page.locator('.app-search-wrap').getByRole('button', { name: 'Clear search' }).click();
  await expect(page.getByRole('option', { name: /Overcooked! 2/ })).toBeVisible();
  held.release();
  await page.waitForResponse(/search-games\?q=hollow/);
  await page.clock.runFor(200); // let the late answer render, if it would
  await expect(page.getByRole('option', { name: /Overcooked! 2/ })).toBeVisible();
  await expect(page.getByRole('option', { name: /Hollow Knight/ })).toBeHidden();
});

test('F2 edge: the /search box’s Clear search button empties it, and refocusing it selects its text to type over', async ({
  page,
}) => {
  await page.goto('/search?q=hades');
  await expect(rows(page)).toHaveCount(1);
  await expect(page.locator('.game-panel')).toBeVisible();
  await page.keyboard.press('Escape'); // the closest match's panel covers the box on a phone
  const box = page.getByPlaceholder('Search for a game…');
  await box.click();
  expect(await box.evaluate((el: HTMLInputElement) => [el.selectionStart, el.selectionEnd])).toEqual([0, 5]);
  await box.blur();

  await page.locator('.search-page-input').getByRole('button', { name: 'Clear search' }).click();
  await expect(box).toHaveValue('');
  await expect(box).toBeFocused();
  await expect(page.getByText('Type a game name to search.')).toBeVisible();
});

test(
  'F1 edge: a first Esc with no dropdown to close leaves the nav search box but keeps its text',
  { tag: '@any-width' },
  async ({ page }) => {
    await asPlayer(page, ALICE);
    await page.goto('/lists/owned');
    await expect(rows(page)).toHaveCount(6);
    const box = page.getByPlaceholder('Look up any game…');
    await box.fill('620');
    await page.keyboard.press('Escape');
    await expect(box).not.toBeFocused();
    await expect(box).toHaveValue('620');
  },
);

test(
  'F1 edge: a search still pending when Tab, Esc or a pick leaves the nav search box opens no dropdown',
  { tag: '@any-width' },
  async ({ page }) => {
    await asPlayer(page, ALICE);
    await page.clock.install();
    await page.goto('/lists/owned');
    await expect(rows(page)).toHaveCount(6);
    const box = page.getByPlaceholder('Look up any game…');
    const dropdown = page.locator('#app-search-results');

    await box.fill('portal');
    await page.keyboard.press('Tab');
    await expect(box).not.toBeFocused();
    await page.clock.runFor(500); // past the search debounce
    await expect(dropdown, 'after Tab').toBeHidden();

    const held = await gate(page, '**/api/search-games?q=hades*');
    const asked = page.waitForRequest(/search-games\?q=hades/);
    await box.fill('hades');
    await asked;
    await page.keyboard.press('Escape');
    held.release();
    await page.waitForResponse(/search-games\?q=hades/);
    await page.clock.runFor(200); // let the late answer render, if it would
    await expect(dropdown, 'after Esc').toBeHidden();

    await box.fill('hollow');
    await expect(page.getByRole('option', { name: /Hollow Knight/ })).toBeVisible();
    await page.keyboard.press('Backspace');
    await page.keyboard.press('Enter');
    await expect(page.locator('#panel-title')).toHaveText('Hollow Knight');
    await page.clock.runFor(500);
    await expect(dropdown, 'after a pick').toBeHidden();
  },
);

test('F1 edge: Esc closes a nav popover or the search dropdown, not the open game', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name === 'phone', "a phone's panel covers the nav");
  await asPlayer(page, ALICE);
  await page.goto('/lists/owned?game=620');
  await expect(page.locator('#panel-title')).toHaveText('Portal 2');

  await page.getByLabel('Preferences').click();
  await expect(page.locator('.site-nav-prefs-panel')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('.site-nav-prefs-panel')).toBeHidden();
  await expect(page.locator('#panel-title')).toBeVisible();

  await page.getByPlaceholder('Look up any game…').fill('hollow');
  await expect(page.locator('.game-search-result', { hasText: 'Hollow Knight' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('#app-search-results')).toBeHidden();
  await page.keyboard.press('Escape');
  expect(await page.evaluate(() => document.activeElement?.tagName)).not.toBe('INPUT');
  await expect(page.locator('#panel-title')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('#panel-title')).toBeHidden();
});

test('F1 edge: a recently looked-up game recorded without a thumbnail shows its Steam capsule', async ({ page }) => {
  // Served, else its load error swaps in the letter placeholder before the check.
  await page.route('**/620/capsule_sm_120.jpg', (route) => route.fulfill(svgImage(120, 45)));
  await asPlayer(page, ALICE, { recentGames: [620] }); // seeded with no tinyImage, as older entries were
  await page.goto('/lists/owned');
  await expect(rows(page)).toHaveCount(6);
  await page.getByPlaceholder('Look up any game…').click();
  await expect(
    page.locator('.game-search-result', { hasText: 'Portal 2' }).locator('img.game-search-thumb'),
  ).toHaveAttribute('src', /\/apps\/620\/capsule_sm_120\.jpg$/);
});

test('F1 edge: Enter opens the highlighted recently looked-up game', { tag: '@any-width' }, async ({ page }) => {
  await asPlayer(page, ALICE, { recentGames: [620, 1145360] });
  await page.goto('/lists/owned');
  await expect(rows(page)).toHaveCount(6);
  await page.keyboard.press('/');
  await expect(page.locator('.game-search-result')).toHaveCount(2);
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/[?&]game=1145360\b/);
});

test(
  "F1 edge: the nav search dropdown's options are links, picked in place by a click, arrows and Enter",
  { tag: '@any-width' },
  async ({ page }) => {
    await asPlayer(page, ALICE, { recentGames: [620] });
    await page.goto('/?u=alice');
    const box = page.getByPlaceholder('Look up any game…');
    await box.click();
    const recent = page.getByRole('option', { name: /Portal 2/ });
    await expect(recent).toHaveAttribute('href', '/game/620?u=alice');
    const seeAll = page.getByRole('option', { name: 'See all Recently Looked Up' });
    await expect(seeAll).toHaveAttribute('href', '/game?u=alice');

    // A modified click is left to the browser (stopped here, once seen, so no tab opens).
    await page.evaluate(() =>
      window.addEventListener('click', (e) => {
        (window as unknown as { leftToBrowser: boolean }).leftToBrowser = !e.defaultPrevented;
        e.preventDefault();
      }),
    );
    await recent.click({ modifiers: ['ControlOrMeta'] });
    expect(await page.evaluate(() => (window as unknown as { leftToBrowser: boolean }).leftToBrowser)).toBe(true);
    await expect(page).toHaveURL(/\/\?u=alice$/);
    // The dropdown it stays open on still answers the keyboard.
    await expect(box).toBeFocused();
    await seeAll.click();
    await expect(page).toHaveURL(/\/game\?u=alice$/);

    await box.fill('hollow');
    const match = page.getByRole('option', { name: /Hollow Knight/ });
    await expect(match).toHaveAttribute('href', /^\/game\/\d+\?u=alice$/);
    const more = page.getByRole('option', { name: 'See all results for "hollow"' });
    await expect(more).toHaveAttribute('href', '/search?u=alice&q=hollow');
    // The highlight moves, not focus: it stays in the box.
    await page.keyboard.press('ArrowUp');
    await expect(box).toBeFocused();
    await expect(box).toHaveAttribute('aria-activedescendant', 'game-search-more-opt');
    await page.keyboard.press('ArrowDown');
    await expect(box).toHaveAttribute('aria-activedescendant', (await match.getAttribute('id'))!);
    await page.keyboard.press('Enter');
    await expect(page.locator('#panel-title')).toHaveText('Hollow Knight');
    await expect(page).toHaveURL(/\/game\/\d+\?u=alice$/);
  },
);

test(
  "F1 edge: a lookup that fails says the sources didn't answer, and ↻ retries it",
  { tag: '@any-width' },
  async ({ page }) => {
    await asPlayer(page, ALICE);
    await page.route(/\/api\/game-details\/1426210$/, (route) =>
      route.fulfill({ status: 502, json: { error: 'Steam store error 500' } }),
    );
    await page.goto('/lists/owned?game=1426210');
    await expect(cardButton(page, 'Rating')).toContainText("didn't answer");
    await page.getByRole('button', { name: 'Refresh details' }).click();
    await expect(cardButton(page, 'Rating')).not.toContainText("didn't answer");
    await page.goto('/game');
    await expect(row(page, 'It Takes Two')).toBeVisible();
  },
);

test(
  "F1 edge: a lookup retried by ↻ that still doesn't answer isn't added to Recently Looked Up",
  { tag: '@any-width' },
  async ({ page }) => {
    await asPlayer(page, ALICE);
    await page.route(/\/api\/game-details\/1426210(\?refresh=1)?$/, (route) =>
      route.request().url().includes('refresh=1')
        ? route.fulfill({
            json: { rating: null, hltb: null, meta: null, tags: null, protondb: null, demo: null, failed: ['meta'] },
          })
        : route.fulfill({ status: 502, json: { error: 'Steam store error 500' } }),
    );
    await page.goto('/lists/owned?game=1426210');
    await expect(cardButton(page, 'Rating')).toContainText("didn't answer");
    const refresh = page.getByRole('button', { name: 'Refresh details' });
    await refresh.click();
    // Disabled from the click until every refetch has settled.
    await expect(refresh).toBeEnabled();
    const recents = await page.evaluate(() => localStorage.getItem('steam.isonoe.net:prefs'));
    expect(JSON.parse(recents!).recentGames?.value ?? []).toEqual([]);
  },
);
