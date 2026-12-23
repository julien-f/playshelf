// What to play next and a studio's games (journeys F3, F4).
import type { Page } from '@playwright/test';
import { test, expect } from './test.ts';
import { mockApi, respond } from './mockApi.ts';
import { asPlayer, visibleBox, unfoldHeroActions, sharedUrl } from './state.ts';
import { row, rows, filterColumn } from './rows.ts';
import { ALICE, DAVE } from './fixtures.ts';

test('F3 edge: the Played (h) filter range reads in rounded hours', { tag: '@any-width' }, async ({ page }) => {
  await asPlayer(page, ALICE);
  await page.goto('/lists/owned');
  await expect(rows(page)).toHaveCount(6);
  await filterColumn(page, 'Played', 'playtime');
  // Empty until a bound is set; the column's bounds show as placeholders in its own format (0 h is "—").
  const bounds = () =>
    page.locator('.dt-range-input').evaluateAll((inputs) => inputs.map((i) => (i as HTMLInputElement).placeholder));
  await expect.poll(bounds).toEqual(['—', '20.0']);
});

test("F3 edge: the table's digits all have one width, so numbers line up", async ({ page }) => {
  await asPlayer(page, ALICE);
  await page.goto('/lists/owned');
  await expect(row(page, 'Hades').locator('td', { hasText: '44.5' })).toHaveCSS('font-variant-numeric', 'tabular-nums');
});

test("F3 edge: a game's thumbnail falls back to its smaller capsule, then to its initial", async ({
  page,
}, testInfo) => {
  await page.route('**/capsule_231x87.jpg', (route) => route.fulfill({ status: 404 }));
  await page.route('**/capsule_184x69.jpg', (route) =>
    route.request().url().includes('/620/')
      ? route.fulfill({ status: 404 })
      : route.fulfill({
          contentType: 'image/svg+xml',
          body: '<svg xmlns="http://www.w3.org/2000/svg" width="184" height="69"/>',
        }),
  );
  await asPlayer(page, ALICE);
  await page.goto('/lists/owned');
  const thumb = row(page, 'Hades').locator('img.game-thumb');
  await expect(thumb).toHaveAttribute('src', /capsule_184x69/);
  await expect(thumb).toBeVisible();
  // The same box either way, so the row doesn't move as the image loads or fails (2px each side clipped off).
  expect(await visibleBox(thumb)).toMatchObject(
    testInfo.project.name === 'phone' ? { width: 64, height: 26 } : { width: 164, height: 64 },
  );
  // U39: a quiet box with the game's initial, in the image's own visible box.
  const placeholder = row(page, 'Portal 2').locator('.game-thumb');
  await expect(placeholder).toHaveAttribute('data-initial', 'P');
  await expect(placeholder).toHaveAttribute('aria-hidden', 'true');
  expect(await visibleBox(placeholder)).toMatchObject(
    testInfo.project.name === 'phone' ? { width: 60, height: 22 } : { width: 160, height: 60 },
  );
});

test("F3 edge: the open game's row keeps its bar under forced colors, where a tint or shadow is dropped", async ({
  page,
}) => {
  await page.emulateMedia({ forcedColors: 'active' });
  await asPlayer(page, ALICE);
  await page.goto('/lists/owned?game=1145360');
  const current = row(page, 'Hades');
  await expect(current).toHaveAttribute('aria-current', 'true');
  const bar = () =>
    current
      .locator('td')
      .first()
      .evaluate((el) => getComputedStyle(el, '::before').borderLeftWidth);
  expect(await bar()).toBe('3px');
});

test('F3 edge: the Played (h) filter has a "never played" preset', { tag: '@any-width' }, async ({ page }) => {
  await asPlayer(page, ALICE);
  await page.goto('/lists/owned');
  await expect(rows(page)).toHaveCount(6);
  await filterColumn(page, 'Played', 'playtime');
  await page.getByRole('button', { name: 'never played' }).click();
  await expect(rows(page)).toHaveCount(3);
  await expect(page.getByRole('button', { name: /Played \(h\): never played/ })).toBeVisible();
});

test('F3.5: the table toolbar picks a random game from the filtered rows', async ({ page }) => {
  await asPlayer(page, ALICE);
  await page.goto('/lists/owned');
  await expect(rows(page)).toHaveCount(6);
  await filterColumn(page, 'Played', 'playtime');
  await page.getByRole('button', { name: 'never played' }).click();
  await expect(rows(page)).toHaveCount(3);
  await page.keyboard.press('Escape');
  await page.locator('.dt-toolbar').getByRole('button', { name: 'Pick a random game' }).click();
  await expect(page.locator('#panel-title')).not.toBeEmpty();
  await expect(row(page, await page.locator('#panel-title').innerText())).toHaveCount(1); // one of the 3
});

test("F3 edge: a column header's filter lists values as the cells write them", async ({ page }) => {
  await asPlayer(page, ALICE);
  await page.goto('/lists/owned');
  await expect(rows(page)).toHaveCount(6);
  const menuButton = page.getByRole('button', { name: 'Genres options' });
  await menuButton.click();
  await page.getByRole('dialog', { name: 'Genres options' }).getByRole('button', { name: 'Filter' }).click();
  // innerText, unlike textContent, applies CSS text-transform
  const labels = () =>
    page.locator('.dt-th-filter-flyout label').evaluateAll((ls) => ls.map((l) => (l as HTMLElement).innerText));
  await expect.poll(labels).toContain('Action\n5');
});

test(
  'F3 edge: Owned says which tags the account plays most, each filtering the list',
  { tag: '@any-width' },
  async ({ page }) => {
    await asPlayer(page, ALICE);
    // 10 h on every game: Alice's own fixture has too few played games for a profile.
    await page.route('**/api/common-games', (route) => {
      const req = route.request();
      const body = JSON.parse(respond(req.method(), new URL(req.url()), req.postData()).body);
      for (const perPlayer of Object.values(body.playtime) as Record<string, number>[])
        for (const id of Object.keys(perPlayer)) perPlayer[id] = 600;
      return route.fulfill({ json: body });
    });
    await page.goto('/lists/owned');
    await expect(rows(page)).toHaveCount(6);
    const note = page.locator('.profile');
    // Singleplayer: on fewer games, so rarer here than Action and Co-op.
    await expect(note.locator('.profile-bar-name')).toHaveText(['Singleplayer', 'Action', 'Co-op']);
    await expect(note.locator('.profile-bar').first()).toHaveAttribute('title', /· the top tag$/);

    const why = note.getByRole('button', { name: 'Why these?' });
    const games = note.locator('.profile-bar-games');
    await expect(games).toHaveCount(0);
    await why.click();
    await expect(why).toHaveAttribute('aria-expanded', 'true');
    // Under each tag, the played games counting most toward it.
    await expect(games.first().getByRole('button').first()).toContainText(/10h$/);
    await why.click();
    await expect(games).toHaveCount(0);

    const coop = note.getByRole('button', { name: /^Co-op \d+%$/ });
    await coop.click();
    await expect(rows(page)).toHaveCount(4);
    await expect(page.getByRole('columnheader', { name: /Tag Match/ })).toBeVisible();
    await expect(coop).toHaveAttribute('aria-pressed', 'true');
  },
);

test('F3 edge: a game marked Finished in its panel leaves Play next and its count, and stays marked', async ({
  page,
}) => {
  await asPlayer(page, DAVE);
  await page.goto('/lists/owned');
  await expect(rows(page)).toHaveCount(DAVE.owned.length);
  await page.getByRole('button', { name: 'Play next: 3 games played 2 h or less' }).click();
  await expect(rows(page)).toHaveCount(3);
  await row(page, 'Counter-Strike 2').getByText('Counter-Strike 2').click();
  const status = page.locator('.game-panel').getByRole('combobox', { name: 'Status' });
  await status.selectOption('Finished');
  await expect(rows(page)).toHaveCount(2);
  await expect(page.getByRole('link', { name: 'Play next: 2 games played 2 h or less' })).toBeVisible();
  await page.reload();
  await expect(rows(page)).toHaveCount(2);
  await page.keyboard.press('Escape'); // the reload reopened the panel, over the page on a phone
  await page.getByRole('link', { name: 'Play next: 2 games played 2 h or less' }).click(); // back to All games
  await expect(row(page, 'Counter-Strike 2').getByRole('cell', { name: 'Finished' })).toHaveCount(0); // Status is hidden
  await row(page, 'Counter-Strike 2').getByText('Counter-Strike 2').click();
  await expect(status).toHaveValue('finished');
});

test("F3 edge: someone else's library from a link offers no status to set", { tag: '@any-width' }, async ({ page }) => {
  await asPlayer(page, DAVE);
  await page.goto(`/lists/owned?u=${ALICE.steamid}&game=620`);
  const panel = page.locator('.game-panel');
  await expect(panel.getByRole('link', { name: 'In library' })).toBeVisible();
  await expect(panel.getByRole('combobox', { name: 'Status' })).toHaveCount(0);
});

test(
  "F3 edge: Tab onto a control behind the panel's ↑/↓ bar scrolls it clear",
  { tag: '@any-width' },
  async ({ page }) => {
    await asPlayer(page, ALICE);
    await page.goto('/lists/owned?game=1145360');
    const nav = page.locator('#panel-nav');
    await expect(page.locator('.panel-nav-pos')).toHaveText(/ \/ 6$/);
    const target = page.locator('#panel-body').getByRole('button', { name: /^About/ });
    await page.waitForLoadState('networkidle'); // tiles still filling in would move it after the Tab
    // Scroll About's tile under the bar, focus the control before it without scrolling, then Tab.
    await target.evaluate((el) => {
      const body = document.getElementById('panel-body')!;
      const navTop = document.getElementById('panel-nav')!.getBoundingClientRect().top;
      body.scrollTop += el.getBoundingClientRect().top - navTop + 8;
      const all = [...body.querySelectorAll<HTMLElement>('a[href], button, select, [tabindex="0"]')];
      all[all.indexOf(el as HTMLElement) - 1].focus({ preventScroll: true });
    });
    await page.keyboard.press('Tab');
    await expect(target).toBeFocused();
    const navTop = (await nav.boundingBox())!.y;
    const box = (await target.boundingBox())!;
    expect(box.y + box.height).toBeLessThanOrEqual(navTop);
  },
);

test(
  "F3 edge: the panel's ↑/↓ follow the table's current search, and hide once the game is out of it",
  { tag: '@any-width' },
  async ({ page }) => {
    await asPlayer(page, ALICE);
    await page.goto('/lists/owned?game=1145360');
    const pos = page.locator('.panel-nav-pos');
    await expect(pos).toHaveText(/ \/ 6$/);
    const search = page.locator('.dt-search-input');

    await search.fill('Hollow');
    await expect(pos).toHaveText(''); // Hades isn't in the search any more
    await expect(page.getByRole('link', { name: 'Next game' })).toBeHidden();

    await search.fill('Ha');
    await expect(pos).toHaveText('1 / 1');
    await page.getByRole('link', { name: 'Next game' }).click(); // the search's only game: itself
    await expect(page.locator('#panel-title')).toHaveText('Hades');
  },
);

const moreFrom = (page: Page) => page.locator('#panel-section-similar .panel-similar-more');

test("F4.1-2,5: a game's publisher lists its games, the open game's panel kept, and Back returns", async ({ page }) => {
  await asPlayer(page, ALICE, { openCards: ['similar'] });
  await page.goto('/lists/owned');
  await row(page, 'Terraria').getByText('Terraria').click();
  await moreFrom(page).getByRole('link', { name: 'All games by indie.io (publisher)' }).click();

  await expect(page).toHaveURL(
    (url) => url.pathname === '/lists/publisher' && url.searchParams.get('name') === 'indie.io',
  );
  await expect(page.locator('.list-hero-title')).toHaveText('Published by indie.io');
  await expect(page.locator('.list-hero')).toContainText('Every game on Steam whose publisher is exactly "indie.io"');
  await expect(rows(page)).toHaveCount(3);
  await expect(page.locator('#panel-title')).toHaveText('Terraria');
  // The list on screen is named, not linked.
  await expect(moreFrom(page).locator('[aria-current="page"]')).toHaveText('indie.io');

  // The panel is its own history entry, as on every list: Back closes it, then leaves.
  await page.goBack();
  await expect(page.locator('#panel-title')).toBeHidden();
  await page.goBack();
  await expect(page).toHaveURL(/\/lists\/owned/);
});

test(
  'F4 edge: a developer that also publishes is one link, and one developer leads to another',
  { tag: '@any-width' },
  async ({ page }) => {
    await asPlayer(page, ALICE, { openCards: ['similar'] });
    await page.goto('/game/1145360');
    await expect(moreFrom(page)).toContainText('Supergiant Games (developer & publisher)');
    await expect(moreFrom(page).getByRole('link')).toHaveCount(1);
    await moreFrom(page)
      .getByRole('link', { name: /Supergiant Games/ })
      .click();
    await expect(page.locator('.list-hero-title')).toHaveText('Games by Supergiant Games');
    await expect(rows(page)).toHaveCount(2);

    await page.goto('/lists/developer?name=Supergiant%20Games&game=367520');
    await expect(page.locator('#panel-title')).toHaveText('Hollow Knight');
    await moreFrom(page).getByRole('link', { name: 'All games by Team Cherry (developer)' }).click();
    await expect(page.locator('.list-hero-title')).toHaveText('Games by Team Cherry');
    await expect(rows(page)).toHaveCount(1);
  },
);

test(
  "F4 edge: on that creator's own list, More from marks it current, whatever the path's case",
  { tag: '@any-width' },
  async ({ page }) => {
    await asPlayer(page, ALICE, { openCards: ['similar'] });
    await page.goto('/Lists/Developer/?name=Supergiant%20Games&game=1145360');
    await expect(page.locator('#panel-title')).toHaveText('Hades');
    await expect(moreFrom(page).locator('[aria-current="page"]')).toHaveText('Supergiant Games');
  },
);

test(
  "F4 edge: no game under that exact name says so and links Steam's own search",
  { tag: '@any-width' },
  async ({ page }) => {
    await page.goto('/lists/developer?name=Nobody');
    await expect(page.locator('.list-empty')).toHaveText(
      'Steam\'s store has no games under the exact developer name "Nobody".',
    );
    await expect(page.getByRole('link', { name: 'Search the Steam store for "Nobody" ↗' })).toHaveAttribute(
      'href',
      'https://store.steampowered.com/search/?term=Nobody',
    );
  },
);

test(
  "F4 edge: Steam's store search down says so rather than no games, and Updated retries",
  { tag: '@any-width' },
  async ({ page }) => {
    await mockApi(page, { states: ['store-down'] });
    await page.goto('/lists/developer?name=Re-Logic');
    await expect(page.locator('.list-status')).toContainText("Steam's store search didn't answer");
    await expect(page.locator('.list-empty')).toHaveCount(0);
    await mockApi(page);
    await page.getByRole('button', { name: /^Updated\b/ }).click();
    await expect(rows(page)).toHaveCount(1);
  },
);

test(
  "F4 edge: past Steam's first page, the list says only those are ranked",
  { tag: '@any-width' },
  async ({ page }) => {
    await mockApi(page, { states: ['creator-capped'] });
    await page.goto('/lists/publisher?name=indie.io');
    await expect(rows(page)).toHaveCount(3);
    await expect(page.locator('.list-hero')).toContainText("Steam's 3 most relevant of about 523");
    await expect(page.getByRole('link', { name: 'All on Steam ↗' })).toHaveAttribute(
      'href',
      'https://store.steampowered.com/search/?publisher=indie.io',
    );
  },
);

test("F4.3: a publisher's games I don't own open as a shared list, linked back and saved as my own", async ({
  page,
}) => {
  await asPlayer(page, ALICE);
  await page.goto('/lists/publisher?name=indie.io');
  await expect(rows(page)).toHaveCount(3);
  await page.getByRole('link', { name: "What don't I own?" }).click();

  await expect(page).toHaveURL(/\/lists\/shared\?f=/);
  await expect(page.locator('.list-hero-title')).toHaveText('Published by indie.io − Alice — Owned');
  await expect(rows(page)).toHaveCount(2);
  await expect(row(page, 'Terraria')).toHaveCount(0);
  await expect(page.locator('.list-formula').getByRole('link', { name: 'Published by indie.io' })).toHaveAttribute(
    'href',
    /\/lists\/publisher\?name=indie\.io/,
  );

  await unfoldHeroActions(page);
  await page.getByRole('button', { name: 'Save as a list' }).click();
  await expect(page).toHaveURL(/\/lists\/(?!shared)/);
  await expect(rows(page)).toHaveCount(2);
});

test(
  "F4 edge: Steam's store search down in a combined list names the source, and Updated retries it",
  { tag: '@any-width' },
  async ({ page }) => {
    await mockApi(page, { states: ['store-down'] });
    await asPlayer(page, ALICE);
    await page.goto(sharedUrl(`subtract:(p:indie.io;o:${ALICE.steamid})`));
    await expect(page.locator('.list-status')).toContainText('Published by indie.io: Steam store search error');
    await mockApi(page);
    const forced = page.waitForRequest((req) => /\/api\/creator-games\?.*refresh=1/.test(req.url()));
    await page.getByRole('button', { name: /^Updated\b/ }).click();
    await forced;
    await expect(rows(page)).toHaveCount(2);
  },
);

test(
  "F4 edge: past Steam's first page, a combined list's source says only those count",
  { tag: '@any-width' },
  async ({ page }) => {
    await mockApi(page, { states: ['creator-capped'] });
    await asPlayer(page, ALICE);
    await page.goto(sharedUrl(`subtract:(p:indie.io;o:${ALICE.steamid})`));
    await expect(rows(page)).toHaveCount(2);
    await expect(page.locator('.list-formula')).toContainText('(first 3 of about 523)');
  },
);

test('F4 edge: a game with no Steam tags still offers More from', { tag: '@any-width' }, async ({ page }) => {
  await mockApi(page, { states: ['tagless'] });
  await asPlayer(page, ALICE, { openCards: ['similar'] });
  await page.goto('/lists/owned?game=105600');
  await expect(moreFrom(page).getByRole('link', { name: 'All games by Re-Logic (developer)' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Sort list by similarity' })).toHaveCount(0);
});
