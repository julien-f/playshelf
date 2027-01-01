// Accounts (journeys A1-A6): Home, friends, families, the profile.
import type { Locator, Page, Request } from '@playwright/test';
import { test, expect } from './test.ts';
import { mockApi, patchJson, playTenHoursEach } from './mockApi.ts';
import { asPlayer, gate, picksList, visibleBox, PRIVATE_LIBRARY } from './state.ts';
import { row, rows, groupRows } from './rows.ts';
import { ALICE, BOB, CAROL, DAVE, FRANK } from './fixtures.ts';

test('A1: first visit — resolve my account, then open my library', async ({ page }) => {
  await page.goto('/');
  await page.getByPlaceholder('Steam name, profile URL, or 64-bit ID…').fill('alice');
  await page.getByRole('button', { name: 'Look up', exact: true }).click();
  await expect(page.getByRole('main')).toContainText('Owned: 6');
  await expect(page.getByText('Friends (3)')).toBeVisible();

  await page.getByRole('main').getByRole('link', { name: 'Owned', exact: true }).click();
  await expect(rows(page)).toHaveCount(6);
  await expect(row(page, 'Hades')).toContainText('44.5');

  await page.reload();
  await expect(page.getByRole('banner')).toContainText('Alice');
  await expect(rows(page)).toHaveCount(6);
});

test('A1 edge: the first account resolved becomes my ★ account; a later one does not', async ({ page }) => {
  await page.goto('/');
  const lookup = page.getByPlaceholder('Steam name, profile URL, or 64-bit ID…');
  await lookup.fill('alice');
  await page.getByRole('button', { name: 'Look up', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Unstar Alice' })).toBeVisible();

  await lookup.fill('bob');
  await page.getByRole('button', { name: 'Look up', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Star Bob as mine' })).toBeVisible();
  await expect(page.locator('.account-tiles .account-tile').first()).toHaveText(/Alice.*\(yours\)/);
});

test('A2 edge: after unstarring my account, looking up a friend does not star them', async ({ page }) => {
  await asPlayer(page, ALICE);
  await page.goto('/');
  await page.getByRole('button', { name: 'Unstar Alice' }).click();
  await page.getByPlaceholder('Steam name, profile URL, or 64-bit ID…').fill('bob');
  await page.getByRole('button', { name: 'Look up', exact: true }).click();
  await expect(page.getByRole('banner')).toContainText('Bob');
  await expect(page.getByRole('button', { name: 'Star Bob as mine' })).toBeVisible();
});

test('A1 edge: an account reached by a ?u= or compare link is never starred', async ({ page }) => {
  await page.goto('/lists/compare?u=alice&u=bob');
  await expect(rows(page).first()).toBeVisible();
  await page.goto('/?u=bob');
  await page.getByRole('button', { name: 'Set as my current account' }).click();
  await expect(page.getByRole('button', { name: 'Star Bob as mine' })).toBeVisible();
  const myAccount = await page.evaluate(
    () => JSON.parse(localStorage.getItem('steam.isonoe.net:prefs') ?? '{}').myAccount?.value ?? null,
  );
  expect(myAccount).toBeNull();
});

test('A1 edge: Home, then Owned, then a game download the library and wishlist once', async ({ page }) => {
  await asPlayer(page, ALICE);
  const asked: string[] = [];
  page.on('request', (req) => {
    const path = new URL(req.url()).pathname;
    if (path === '/api/common-games' || path === '/api/wishlist') asked.push(path);
  });
  await page.goto('/');
  await expect(page.locator('.account-counts')).toContainText('Owned: 6');
  await page.getByRole('main').getByRole('link', { name: 'Owned', exact: true }).click();
  await expect(rows(page)).toHaveCount(6);
  await row(page, 'Hades').getByText('Hades').click();
  await expect(page.locator('.chip--status-owner.owned')).toBeVisible();
  expect(asked.sort()).toEqual(['/api/common-games', '/api/wishlist']);
});

test(
  'A1 edge: a first visit says what the app does, and the account field looks it up',
  { tag: '@any-width' },
  async ({ page }) => {
    await page.goto('/');
    await expect(page.locator('.home-intro')).toContainText('ratings, completion times and prices');
    await expect(page.getByRole('button', { name: 'Look up', exact: true })).toBeVisible();
  },
);

test('A1 edge: Look up keeps focus while it resolves', { tag: '@any-width' }, async ({ page }) => {
  const held = await gate(page, '**/api/common-games');
  await page.goto('/');
  await page.getByPlaceholder('Steam name, profile URL, or 64-bit ID…').fill('alice');
  await page.getByRole('button', { name: 'Look up', exact: true }).click();
  const busy = page.getByRole('button', { name: 'Looking up…' });
  await expect(busy).toHaveAttribute('aria-disabled', 'true');
  await expect(busy).toBeFocused();
  held.release();
  await expect(page.getByRole('main')).toContainText('Owned: 6');
});

test('A1 edge: a private profile is named, with where Steam makes it public', async ({ page }) => {
  await page.goto('/');
  await page.getByPlaceholder('Steam name, profile URL, or 64-bit ID…').fill('frank');
  await page.getByRole('button', { name: 'Look up', exact: true }).click();
  const error = page.locator('.error');
  await expect(error).toContainText(PRIVATE_LIBRARY);
  await expect(error.getByRole('link', { name: /Steam privacy settings/ })).toHaveAttribute(
    'href',
    'https://steamcommunity.com/my/edit/settings',
  );
});

test("A1 edge: a link to a private profile, or a list built on one, links Steam's privacy settings", async ({
  page,
}) => {
  const link = { name: /Steam privacy settings/ };
  const unresolved = `Couldn't resolve frank from this link: ${PRIVATE_LIBRARY}`;
  const status = page.locator('.list-status');
  for (const kind of ['owned', 'wishlist']) {
    await page.goto(`/lists/${kind}?u=frank`);
    await expect(status).toContainText(unresolved);
    await expect(status.getByRole('link', link)).toBeVisible();
  }
  await page.getByRole('button', { name: 'No account' }).click();
  await expect(page.locator('.account-chip-note')).toContainText(unresolved);
  await expect(page.locator('.account-chip-note').getByRole('link', link)).toBeVisible();
  await page.goto('/?u=frank');
  await expect(page.locator('.account-override')).toContainText(unresolved);
  await expect(page.locator('.account-override').getByRole('link', link)).toBeVisible();

  // Another failure is nothing Steam's settings would fix.
  await page.goto('/lists/owned?u=nobody');
  await expect(status).toContainText('Cannot find Steam account');
  await expect(status.getByRole('link', link)).toHaveCount(0);

  // The account in use, gone private since it was added, and a ranking of its games.
  const ranked = {
    id: 'ranked',
    name: 'My top',
    kind: 'ranked',
    source: { kind: 'account-owned', accountId: FRANK.steamid },
    parentId: null,
    order: 0,
    createdAt: 0,
    updatedAt: 0,
  };
  await asPlayer(page, FRANK, { lists: [ranked] });
  for (const path of ['/lists/owned', '/lists/ranked', '/lists/ranked/rank']) {
    await page.goto(path);
    await expect(status, path).toContainText(PRIVATE_LIBRARY);
    await expect(status.getByRole('link', link), path).toBeVisible();
  }
});

test('A1 edge: an Explore card opens its list from anywhere on the card', async ({ page }) => {
  await asPlayer(page, ALICE);
  await page.goto('/');
  const card = page.locator('.explore-card').filter({ has: page.getByRole('link', { name: 'Wishlist', exact: true }) });
  await expect(page.locator('.playing-lately')).toBeVisible(); // moves the cards as it lands, on a phone
  await card.scrollIntoViewIfNeeded();
  // Off the link's text, where only its stretched ::after is.
  const box = await visibleBox(card);
  await page.mouse.click(box.x + box.width - 8, box.y + box.height - 8);
  await expect(page).toHaveURL(/\/lists\/wishlist$/);
});

const exploreLinks = (page: Page) => page.locator('.explore-card h3').getByRole('link');

test(
  "A1 edge: Home's Owned and Wishlist cards wait for an account, a `?u=` link's included",
  { tag: '@any-width' },
  async ({ page }) => {
    const others = ['Compare', 'Bundles', 'PC Game Pass', 'Recently Looked Up'];
    await page.goto('/');
    await expect(exploreLinks(page)).toHaveText(others);
    await page.goto('/?u=bob');
    await expect(exploreLinks(page)).toHaveText(['Owned', 'Wishlist', ...others]);
    await expect(exploreLinks(page).first()).toHaveAttribute('href', '/lists/owned?u=bob');
  },
);

for (const stored of [true, false])
  test(
    `A2 edge: a \`?u=\` link resolving keeps the focus an Explore card has — ${stored ? 'over my account' : 'no account yet'}`,
    { tag: '@any-width' },
    async ({ page }) => {
      if (stored) await asPlayer(page, ALICE);
      const held = await gate(page, '**/api/common-games', (req) => !!req.postData()?.includes('bob'));
      await page.goto('/?u=bob');
      await held.requested;
      const compare = exploreLinks(page).filter({ hasText: 'Compare' });
      await compare.focus();
      held.release();
      await expect(page.getByRole('button', { name: 'Set as my current account' })).toBeVisible();
      await expect(exploreLinks(page).first()).toHaveText('Owned');
      await expect(compare).toBeFocused();
    },
  );

const lately = (page: Page) => page.locator('.playing-lately');
const sections = (page: Page) => page.getByRole('main').getByRole('heading', { level: 2 });

for (const { name, options } of [
  { name: 'one account', options: {} },
  { name: 'five accounts', options: { otherAccounts: ['Dana', 'Erin', 'Gus', 'Hal'] } },
])
  test(`I1 edge: on a phone, Your lists shows without scrolling once there is a list — ${name}`, async ({
    page,
  }, testInfo) => {
    test.skip(testInfo.project.name !== 'phone', 'phone layout');
    await asPlayer(page, ALICE, { ...options, lists: [picksList([620])] });
    await page.goto('/');
    // The account card has its full height.
    await expect(page.getByText('Friends (3)')).toBeVisible();
    await expect(lately(page).getByRole('listitem')).toHaveCount(0);
    await expect(page.getByRole('heading', { name: 'Your lists' })).toBeInViewport({ ratio: 1 });
    await expect(sections(page)).toHaveText(['Account', 'Your lists', 'Explore']);
    await lately(page).getByRole('button', { name: '7 games, 4 not owned', expanded: false }).click();
    await expect(lately(page).getByRole('listitem')).toHaveCount(7);
  });

test('I1 edge: on a phone, Explore stays first until there is a list, and does not move as the first one is made', async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== 'phone', 'phone layout');
  await asPlayer(page, ALICE);
  await page.goto('/');
  await expect(sections(page)).toHaveText(['Account', 'Explore', 'Your lists']);
  await page.getByRole('button', { name: 'New list' }).click();
  await page.keyboard.type('Mine');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('link', { name: 'Mine' })).toBeVisible();
  await expect(sections(page)).toHaveText(['Account', 'Explore', 'Your lists']);
  await page.reload();
  await expect(sections(page)).toHaveText(['Account', 'Your lists', 'Explore']);
});

test('I1 edge: on a phone, the Explore cards sit two to a row without description, an odd last one full width', async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== 'phone', 'phone layout');
  const listViews = { owned: [{ id: 'short', name: 'Short', tableView: {} }] };
  await asPlayer(page, ALICE, { listViews, notes: [{ appid: 620, text: 'Co-op' }] });
  await page.goto('/');
  await expect(exploreLinks(page)).toHaveCount(7);
  const cards = page.locator('.explore-card');
  const [first, second, last] = [
    await visibleBox(cards.nth(0)),
    await visibleBox(cards.nth(1)),
    await visibleBox(cards.nth(6)),
  ];
  expect(second.y).toBe(first.y);
  expect(second.x).toBeGreaterThan(first.x + first.width);
  expect(last.width).toBeCloseTo(second.x + second.width - first.x, 0);
  await expect(page.getByText("The current account's games")).toBeHidden();
  await expect(cards.first().getByRole('link', { name: 'Short' })).toBeVisible();
});

const heroContrast = (label: Locator) =>
  label.evaluate((el) => {
    const rgb = (c: string) =>
      c
        .match(/\d+(\.\d+)?/g)!
        .slice(0, 3)
        .map(Number);
    const lum = (c: string) => {
      const [r, g, b] = rgb(c).map((v) => {
        const s = v / 255;
        return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
      });
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    };
    // The hero draws no ground of its own: the first opaque one behind the label.
    let ground: Element = el;
    while (ground.parentElement && Number(getComputedStyle(ground).backgroundColor.match(/[\d.]+/g)![3] ?? 1) < 1)
      ground = ground.parentElement;
    const fg = lum(getComputedStyle(el).color);
    const bg = lum(getComputedStyle(ground).backgroundColor);
    return (Math.max(fg, bg) + 0.05) / (Math.min(fg, bg) + 0.05);
  });

test("A1 edge: a list's stat labels meet AA contrast on the hero", { tag: '@any-width' }, async ({ page }) => {
  await asPlayer(page, ALICE);
  await page.goto('/lists/owned');
  const label = page.locator('.list-stat-label').first();
  await expect(label).toBeVisible();
  expect(await heroContrast(label)).toBeGreaterThanOrEqual(4.5);
});

test(
  "A1 edge: a list load leaves its steps' timings for DevTools, in order",
  { tag: '@any-width' },
  async ({ page }) => {
    await asPlayer(page, ALICE);
    await page.goto('/lists/owned');
    const measures = () =>
      page.evaluate(() => Object.fromEntries(performance.getEntriesByType('measure').map((m) => [m.name, m.duration])));
    await expect
      .poll(async () => Object.keys(await measures()).sort())
      .toEqual(['list:done', 'list:listed', 'list:rows']);
    const m = await measures();
    expect(m['list:rows']).toBeLessThanOrEqual(m['list:listed']);
    expect(m['list:listed']).toBeLessThanOrEqual(m['list:done']);
  },
);

test(
  'A1 edge: Owned with no account points to Home rather than showing 0 games',
  { tag: '@any-width' },
  async ({ page }) => {
    await page.goto('/lists/owned');
    await expect(page.getByText('No account selected')).toBeVisible();
    await expect(page.locator('.list-hero')).not.toContainText('Games');
    await page.getByRole('link', { name: 'pick one on Home' }).click();
    await expect(page).toHaveURL(/\/$/);
  },
);

test(
  'A1 edge: a fixed list opens with a trailing slash or other letter case',
  { tag: '@any-width' },
  async ({ page }) => {
    await mockApi(page);
    await asPlayer(page, ALICE);
    await page.goto('/lists/game-pass/');
    await expect(rows(page)).toHaveCount(4);
    await page.goto('/Lists/Owned');
    await expect(rows(page).first()).toBeVisible();
    await expect(page.getByText("isn't in this browser")).toHaveCount(0);
  },
);

test("A1 edge: a wishlist that didn't load says so on Home, rather than 0", { tag: '@any-width' }, async ({ page }) => {
  await page.route('**/api/wishlist', (route) =>
    route.fulfill({ status: 502, json: { error: 'Steam request failed' } }),
  );
  await asPlayer(page, ALICE);
  await page.goto('/');
  await expect(page.locator('.account-counts')).toContainText("Owned: 6 · Wishlisted: couldn't load");
});

test('A2.1-2,4: explore a friend, then switch back to my ★ account from the nav chip', async ({ page }) => {
  await asPlayer(page, ALICE);
  await page.goto('/');
  await page.getByPlaceholder('Steam name, profile URL, or 64-bit ID…').fill('bob');
  await page.getByRole('button', { name: 'Look up', exact: true }).click();
  await expect(page.getByRole('banner')).toContainText('Bob');

  await page.getByRole('banner').getByText('Bob', { exact: true }).click();
  const back = page.getByRole('link', { name: /Alice/ }).filter({ has: page.getByTitle(/Your account/) });
  await expect(back).toBeVisible();
  await back.click();
  await expect(page.getByRole('banner')).toContainText('Alice');
});

test('A2 edge: switching account is a link to this page as that account; a new tab leaves mine', async ({
  page,
  context,
}) => {
  await asPlayer(page, ALICE, { otherAccounts: ['Dana'] });
  await page.goto('/lists/owned');
  await page.locator('.btn--avatar-account').click();
  await expect(page.locator('#account-chip-panel').getByRole('link', { name: /Dana/ })).toHaveAttribute(
    'href',
    '/lists/owned?u=9000',
  );

  await page.goto('/');
  const tile = page.locator('.account-tiles li').filter({ hasText: 'Dana' }).getByRole('link');
  await expect(tile).toHaveAttribute('href', '/?u=9000');
  await page.getByText(/^Friends \(\d+\)$/).click();
  const explore = page.locator('.account-friends-list li').filter({ hasText: 'Bob' }).getByRole('link', {
    name: 'Explore',
  });
  await expect(explore).toHaveAttribute('href', `/?u=${BOB.vanity}`);

  const [tab] = await Promise.all([context.waitForEvent('page'), explore.click({ modifiers: ['ControlOrMeta'] })]);
  await expect(tab.locator('.btn--avatar-account')).toHaveAccessibleName(/Bob/);
  await expect(page.locator('.btn--avatar-account')).toHaveAccessibleName(/Alice/);

  await tile.click();
  await expect(page.locator('.btn--avatar-account')).toHaveAccessibleName(/Dana/);
  await expect(page).toHaveURL('/');
});

test('A2 edge: a switch link and a switch follow the panel opened or closed since the page loaded', async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name === 'phone', "a phone's panel covers the nav");
  await asPlayer(page, ALICE, { otherAccounts: ['Dana'] });
  await page.goto('/lists/owned');
  await rows(page).first().click();
  await expect(page).toHaveURL(/[?&]game=\d+/);
  const appid = new URL(page.url()).searchParams.get('game');
  await page.locator('.btn--avatar-account').click();
  const dana = page.locator('#account-chip-panel').getByRole('link', { name: /Dana/ });
  await expect(dana).toHaveAttribute('href', `/lists/owned?u=9000&game=${appid}`);
  await page.keyboard.press('Escape');

  await page.getByRole('button', { name: 'Close', exact: true }).click();
  await expect(page).toHaveURL('/lists/owned');
  await page.locator('.btn--avatar-account').click();
  await expect(dana).toHaveAttribute('href', '/lists/owned?u=9000');
  await dana.click();
  await expect(page.locator('.btn--avatar-account')).toHaveAccessibleName(/Dana/);
  await expect(page.locator('.btn--avatar-account .account-chip-initial')).toHaveText('D'); // no avatar
  await expect(page).toHaveURL('/lists/owned');
  await expect(page.locator('#panel-title')).toBeHidden();
});

test("A2 edge: the account card's star names, and says on hover, what clicking it does", async ({ page }) => {
  await asPlayer(page, ALICE);
  await page.goto('/');
  await expect(page.getByRole('button', { name: 'Unstar Alice' })).toHaveAttribute('title', 'Unstar Alice');
  await page.getByPlaceholder('Steam name, profile URL, or 64-bit ID…').fill('bob');
  await page.getByRole('button', { name: 'Look up', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Star Bob as mine' })).toHaveAttribute('title', 'Star Bob as mine');
});

test(
  'A2 edge: accounts list mine first, then by name; starring moves one first',
  { tag: '@any-width' },
  async ({ page }) => {
    await asPlayer(page, BOB, { otherAccounts: ['dave', 'Carol'] });
    await page.goto('/');
    const tiles = page.locator('.account-tiles .account-tile');
    await expect(tiles).toHaveText([/Bob.*\(yours\)/, /Carol/, /dave/]);
    await expect(tiles.first()).toHaveAttribute('aria-current', 'true');

    await tiles.filter({ hasText: 'dave' }).click();
    await page.getByRole('button', { name: 'Star dave as mine' }).click();
    await expect(tiles).toHaveText([/dave.*\(yours\)/, /Bob/, /Carol/]);
    await expect(tiles.first()).toHaveAttribute('aria-current', 'true');
  },
);

test(
  'A2 edge: many accounts can be filtered by name, and Esc clears the filter',
  { tag: '@any-width' },
  async ({ page }) => {
    const others = ['Bea', 'Cid', 'Dee', 'Eve', 'Fay', 'Gus', 'Hal', 'Ida'];
    await asPlayer(page, ALICE, { otherAccounts: others });
    await page.goto('/');
    const tiles = page.locator('.account-tiles li');
    await expect(tiles).toHaveCount(9);
    const filter = page.getByRole('searchbox', { name: 'Filter accounts' });
    await filter.fill('e');
    await expect(tiles).toHaveText([/Alice/, /Bea/, /Dee/, /Eve/]);
    await filter.fill('zz');
    await expect(page.locator('.home-recents')).toContainText('No account matches “zz”.');
    await page.getByRole('button', { name: 'Clear filter' }).click();
    await expect(tiles).toHaveCount(9);
    await expect(filter).toBeFocused();
    await filter.fill('e');
    await page.keyboard.press('Escape');
    await expect(tiles).toHaveCount(9);
  },
);

test('A2 edge: Edit shows every Remove and Clear all; Esc and Done leave it', async ({ page }) => {
  await asPlayer(page, ALICE, { otherAccounts: ['Bea'] });
  await page.goto('/');
  const remove = page.getByRole('button', { name: 'Remove Bea' });
  await expect(remove).toHaveCSS('opacity', '0');
  await page.getByRole('button', { name: 'Edit', exact: true }).click();
  await expect(remove).toHaveCSS('opacity', '1');
  await expect(page.getByRole('button', { name: 'Clear all' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('button', { name: 'Edit', exact: true })).toBeFocused();
  await expect(page.getByRole('button', { name: 'Clear all' })).toHaveCount(0);

  await page.getByRole('button', { name: 'Edit', exact: true }).click();
  await page.getByRole('button', { name: 'Clear all' }).click();
  await expect(page.locator('.home-recents')).toContainText('No accounts yet');
  await expect(page.getByRole('button', { name: /^(Edit|Done)$/ })).toHaveCount(0);
});

test('A2 edge: removing a recent account moves focus to the next one, the last to the lookup field', async ({
  page,
}) => {
  await asPlayer(page, ALICE);
  await page.goto('/');
  await page.getByPlaceholder('Steam name, profile URL, or 64-bit ID…').fill('bob');
  await page.getByRole('button', { name: 'Look up', exact: true }).click();
  await expect(page.locator('.account-tiles li')).toHaveCount(2);
  // Hidden until hovered or focused: keyboard focus reveals it.
  await page.getByRole('button', { name: 'Remove Alice' }).focus();
  await expect(page.getByRole('button', { name: 'Remove Alice' })).toHaveCSS('opacity', '1');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('button', { name: 'Remove Bob' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.locator('.account-tiles li')).toHaveCount(0);
  await expect(page.getByPlaceholder('Steam name, profile URL, or 64-bit ID…')).toBeFocused();
});

test(
  'A2 edge: switching account from the nav chip leaves focus on the chip',
  { tag: '@any-width' },
  async ({ page }) => {
    await asPlayer(page, ALICE);
    await page.goto('/');
    await page.getByPlaceholder('Steam name, profile URL, or 64-bit ID…').fill('bob');
    await page.getByRole('button', { name: 'Look up', exact: true }).click();
    await expect(page.getByRole('banner')).toContainText('Bob');

    await page.locator('.btn--avatar-account').click();
    await page
      .getByRole('link', { name: /Alice/ })
      .filter({ has: page.getByTitle(/Your account/) })
      .click();
    await expect(page.getByRole('banner')).toContainText('Alice');
    await expect(page.locator('.btn--avatar-account')).toBeFocused();
  },
);

test("A2 edge: the nav chip marks my account with Home's filled star", async ({ page }) => {
  await asPlayer(page, ALICE);
  await page.goto('/');
  const homeFill = await page
    .getByRole('button', { name: 'Unstar Alice' })
    .locator('svg')
    .evaluate((el) => getComputedStyle(el).fill);
  await page.getByPlaceholder('Steam name, profile URL, or 64-bit ID…').fill('bob');
  await page.getByRole('button', { name: 'Look up', exact: true }).click();
  await expect(page.getByRole('banner')).toContainText('Bob');
  await page.locator('.btn--avatar-account').click();
  const mine = page.getByTitle('Your account', { exact: true });
  await expect(mine).toBeVisible();
  expect(await mine.locator('svg').evaluate((el) => getComputedStyle(el).fill)).toBe(homeFill);
  expect(homeFill).not.toBe('none');
});

test('A3 edge: Add Steam Family account focuses the field it adds', { tag: '@any-width' }, async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Add Steam Family account' }).click();
  const fields = page.getByPlaceholder('Steam name, profile URL, or 64-bit ID…');
  await expect(fields).toHaveCount(2);
  await expect(fields.nth(1)).toBeFocused();
});

test('A3 edge: a Family lookup numbers its fields', { tag: '@any-width' }, async ({ page }) => {
  await page.goto('/');
  const hint = 'Steam name, profile URL, or 64-bit ID';
  const lookup = page.locator('.home-lookup');
  await expect(lookup.getByRole('textbox')).toHaveAccessibleName(hint);
  await page.getByRole('button', { name: 'Add Steam Family account' }).click();
  await expect(lookup.getByRole('textbox').nth(0)).toHaveAccessibleName(`Family member 1: ${hint}`);
  await expect(lookup.getByRole('textbox').nth(1)).toHaveAccessibleName(`Family member 2: ${hint}`);
});

test(
  'A2 edge: an account picked mid-refresh does not read "Refreshing…" while it loads',
  { tag: '@any-width' },
  async ({ page }) => {
    await asPlayer(page, ALICE);
    await page.goto('/');
    await expect(page.locator('.account-counts')).toContainText('Owned: 6');
    // Holds Alice's refresh and Bob's wishlist (his library comes with his resolve), so both are in flight.
    const held = await gate(page, /\/api\/(common-games\?refresh=1|wishlist)$/, (req) =>
      [ALICE, BOB].some((p) => req.postData()?.includes(p.steamid)),
    );
    const updated = page.locator('.btn--text-updated');
    await updated.click();
    await expect(updated).toContainText('Refreshing');

    await page.getByPlaceholder('Steam name, profile URL, or 64-bit ID…').fill('bob');
    await page.getByRole('button', { name: 'Look up', exact: true }).click();
    await expect(page.getByRole('banner')).toContainText('Bob');
    await expect(updated).not.toContainText('Refreshing');
    held.release();
    await expect(page.locator('.account-counts')).toContainText('Owned: 4');
  },
);

test(
  "A2 edge: a picked account whose library fails doesn't show the previous one's age",
  { tag: '@any-width' },
  async ({ page }) => {
    await mockApi(page, { states: ['stale'] });
    // Else Home fetches the library again, for the games she doesn't own (A6).
    await patchJson(page, '**/api/recently-played**', (body) => void (body.games = []));
    // A stored account, so no resolve brings its library along.
    await asPlayer(page, ALICE, { otherAccounts: ['Bob'] });
    await page.goto('/');
    const updated = page.locator('.btn--text-updated');
    await expect(updated).toContainText('12 days ago');
    await page.route('**/api/common-games', (route) =>
      route.request().postData()?.includes('9000') // otherAccounts' id
        ? route.fulfill({ status: 502, json: { error: 'Steam request failed' } })
        : route.fallback(),
    );

    await page.locator('.account-tiles .account-tile').filter({ hasText: 'Bob' }).click();
    await expect(page.locator('.account-counts')).toContainText("Owned: couldn't load");
    await expect(updated).not.toContainText('12 days ago');
  },
);

test('A1 edge: an account stored without its name picks it up from Home', { tag: '@any-width' }, async ({ page }) => {
  await asPlayer(page, ALICE, { withLabel: false });
  await page.goto('/');
  await expect(page.getByRole('banner')).toContainText('Alice');
  await page.reload();
  await expect(page.getByRole('banner')).toContainText('Alice');
});

const openFriends = async (page: Page) => {
  await page.goto('/');
  await page.getByText(/^Friends \(\d+\)$/).click();
};

// A friends-list entry in server.js's shape, for lists the fixtures don't hold.
const friendJson = (steamid: string, personaname: string) => ({
  steamid,
  personaname,
  avatar: '',
  profileurl: `https://steamcommunity.com/profiles/${steamid}/`,
  timecreated: 1300000000,
  loccountrycode: 'FR',
  realname: '',
});

test('A4: explore a friend from my friends list, who shows our mutual friends', async ({ page }) => {
  await asPlayer(page, ALICE);
  await openFriends(page);
  await page
    .locator('.account-friends-list li')
    .filter({ hasText: 'Bob' })
    .getByRole('link', { name: 'Explore' })
    .click();
  await expect(page.getByRole('banner')).toContainText('Bob');
  await page.getByText('Friends (2)').click();
  await expect(page.locator('.account-friends-list li').filter({ hasText: 'Carol' })).toContainText('Mutual');
});

test('A4 edge: Back from a friend explored from my friends list returns to my own account', async ({ page }) => {
  await asPlayer(page, ALICE);
  await openFriends(page);
  await page
    .locator('.account-friends-list li')
    .filter({ hasText: 'Bob' })
    .getByRole('link', { name: 'Explore' })
    .click();
  await expect(page.locator('.btn--avatar-account')).toHaveAccessibleName(/Bob/);
  await page.goBack();
  await expect(page.locator('.btn--avatar-account')).toHaveAccessibleName(/Alice/);
  await expect(page).toHaveURL('/');
  // Explored on purpose, so Home's Accounts (and Compare's player boxes) offer Bob next.
  await expect(page.locator('.account-tiles li').filter({ hasText: 'Bob' })).toHaveCount(1);
});

test("A4 edge: a friend without an avatar shows their initial, as Compare's Players do", async ({ page }) => {
  await asPlayer(page, ALICE);
  await openFriends(page);
  const carol = page.locator('.account-friends-list li').filter({ hasText: 'Carol' });
  await expect(carol.locator('.player-avatar')).toHaveText('C');
  await expect(carol.locator('.player-avatar')).toHaveCSS('border-radius', '50%');
  await expect(page.locator('.account-friends-list li').filter({ hasText: 'Bob' }).locator('img')).toHaveCount(1);
});

test('A4.5-7: select friends, then compare them with the current account, which stays current', async ({ page }) => {
  await asPlayer(page, ALICE);
  await openFriends(page);
  await expect(page.getByText('Select up to 5 friends to compare with Alice.')).toBeVisible();
  const list = page.locator('.account-friends-list');
  // Within the section: a check scrolls its box into view.
  const topInSection = async () => (await visibleBox(list)).y - (await visibleBox(page.locator('.account-friends'))).y;
  const listTop = await topInSection();
  await page.getByRole('checkbox', { name: 'Select Bob' }).check();
  expect(await topInSection()).toBeCloseTo(listTop); // the Compare link takes the hint's place, no jump
  await page.getByRole('checkbox', { name: 'Select Carol' }).check();
  await page.getByRole('link', { name: 'Compare with Alice (2)' }).click();
  await expect(page).toHaveURL(/\/lists\/shared\?f=group-by-membership:\(o:\d+;o:\d+;o:\d+\)$/);
  await expect(groupRows(page).first()).toBeVisible();
  await expect(page.locator('.btn--avatar-account')).toContainText('Alice');

  await page.goBack();
  await expect(page).toHaveURL(/\/$/);
  await expect(page.locator('.btn--avatar-account')).toContainText('Alice');
});

test('A4 edge: Back from the comparison finds the friends list open and ticked, to add a third', async ({ page }) => {
  await asPlayer(page, ALICE);
  await openFriends(page);
  await page.getByRole('checkbox', { name: 'Select Bob' }).check();
  await page.getByRole('checkbox', { name: 'Select Carol' }).check();
  await page.getByRole('link', { name: 'Compare with Alice (2)' }).click();
  await expect(groupRows(page).first()).toBeVisible();
  await page.goBack();
  const bob = page.getByRole('checkbox', { name: 'Select Bob' });
  await expect(bob).toBeChecked();
  await expect(page.getByRole('checkbox', { name: 'Select Carol' })).toBeChecked();
  await page.getByRole('checkbox', { name: 'Select Dave' }).check();
  await expect(page.getByRole('link', { name: 'Compare with Alice (3)' })).toBeVisible();
  // Kept across a reload too, as I left it.
  await bob.uncheck();
  await page.reload();
  await expect(page.getByRole('link', { name: 'Compare with Alice (2)' })).toBeVisible();
  await expect(bob).not.toBeChecked();
  // Another account's list is its own: closed, nothing ticked; mine is as I left it on the way back.
  const bobRow = page.locator('.account-friends-list li').filter({ hasText: 'Bob' });
  await bobRow.getByRole('link', { name: 'Explore' }).click();
  await expect(page.getByText('Friends (2)')).toBeVisible();
  await expect(page.locator('.account-friends')).toHaveJSProperty('open', false);
  await page.getByText('Friends (2)').click();
  await expect(page.getByText('Select up to 5 friends to compare with Bob.')).toBeVisible();
  await page.goBack();
  await expect(page.getByRole('link', { name: 'Compare with Alice (2)' })).toBeVisible();
  // Folded, it stays folded.
  await page.getByText('Friends (3)').click();
  await expect(page.locator('.account-friends')).toHaveJSProperty('open', false);
  await page.reload();
  await expect(page.getByText('Friends (3)')).toBeVisible();
  await expect(page.locator('.account-friends')).toHaveJSProperty('open', false);
});

test("A4 edge: a tick made before the account's own friends load keeps the ones kept for it", async ({ page }) => {
  await asPlayer(page, ALICE);
  await page.addInitScript(
    ([key, kept]) => sessionStorage.setItem(key, kept),
    [`steam.isonoe.net:friends:${BOB.steamid}`, JSON.stringify({ open: true, selected: [ALICE.steamid] })],
  );
  const bobs = await gate(page, '**/api/friends**', (req) => req.postData()!.includes(BOB.steamid));
  await openFriends(page);
  const list = page.locator('.account-friends-list');
  await list.locator('li').filter({ hasText: 'Bob' }).getByRole('link', { name: 'Explore' }).click();
  await bobs.requested;
  await expect(page.locator('.btn--avatar-account')).toHaveAccessibleName(/Bob/);
  await list.getByRole('checkbox', { name: 'Select Carol' }).check(); // Alice's list is still on screen
  bobs.release();
  await expect(page.getByRole('link', { name: 'Compare with Bob (2)' })).toBeVisible();
  await expect(list.getByRole('checkbox', { name: 'Select Alice' })).toBeChecked();
});

test("A4 edge: a kept friend who left the friends list isn't counted nor compared", async ({ page }) => {
  let friends = [friendJson(BOB.steamid, 'Bob'), friendJson(CAROL.steamid, 'Carol')];
  await page.route('**/api/friends**', (route) =>
    route.fulfill({ json: { friends, unavailable: [], fetchedAt: Date.now() } }),
  );
  await asPlayer(page, ALICE);
  await openFriends(page);
  await page.getByRole('checkbox', { name: 'Select Bob' }).check();
  await page.getByRole('checkbox', { name: 'Select Carol' }).check();
  friends = friends.slice(0, 1);
  await page.reload();
  const compare = page.getByRole('link', { name: /^Compare with Alice/ });
  await expect(compare).toHaveText('Compare with Alice (1)');
  await expect(compare).not.toHaveAttribute('href', new RegExp(CAROL.steamid));
});

test('A4 edge: past five friends the others are disabled, and the list says why', async ({ page }) => {
  const friends = Array.from({ length: 6 }, (_, i) => friendJson(`7656119800000010${i}`, `Friend ${i + 1}`));
  await page.route('**/api/friends**', (route) =>
    route.fulfill({ json: { friends, unavailable: [], fetchedAt: Date.now() } }),
  );
  await asPlayer(page, ALICE);
  await openFriends(page);
  for (let i = 1; i <= 5; i++) await page.getByRole('checkbox', { name: `Select Friend ${i}` }).check();
  await expect(page.getByRole('checkbox', { name: 'Select Friend 6' })).toBeDisabled();
  await expect(page.getByText('Up to 5 friends: a comparison is for one group.')).toBeVisible();
  await page.getByRole('checkbox', { name: 'Select Friend 1' }).uncheck();
  await expect(page.getByRole('checkbox', { name: 'Select Friend 6' })).toBeEnabled();
});

test('A4 edge: kept friends back in the list never make a comparison of more than five', async ({ page }) => {
  const all = Array.from({ length: 7 }, (_, i) => friendJson(`7656119800000010${i}`, `Friend ${i + 1}`));
  let friends = all;
  await page.route('**/api/friends**', (route) =>
    route.fulfill({ json: { friends, unavailable: [], fetchedAt: Date.now() } }),
  );
  await asPlayer(page, ALICE);
  await openFriends(page);
  const box = (i: number) => page.getByRole('checkbox', { name: `Select Friend ${i}` });
  const compare = page.getByRole('link', { name: /^Compare with Alice/ });
  for (let i = 1; i <= 5; i++) await box(i).check();
  friends = all.slice(2); // 1 and 2 gone
  await page.reload();
  await expect(compare).toHaveText('Compare with Alice (3)');
  await box(6).check();
  await expect(compare).toHaveText('Compare with Alice (4)');
  await box(7).check();
  await expect(compare).toHaveText('Compare with Alice (5)');
  friends = all;
  await page.reload();
  await expect(compare).toHaveText('Compare with Alice (5)');
  // What I ticked last, on the list I had, is what stays.
  for (const i of [3, 4, 5, 6, 7]) await expect(box(i)).toBeChecked();
  await expect(box(1)).toBeDisabled();
});

test('A4 edge: a private friends list is named by its owner, with where Steam makes it public', async ({ page }) => {
  await asPlayer(page, DAVE);
  await page.goto('/');
  await page.getByText('Friends (private)').click();
  const note = page.locator('.account-friends-note').first();
  await expect(note).toHaveText(
    "Dave's friends list isn't public. In Steam: Edit Profile → Privacy Settings → Friends List: Public. Steam privacy settings ↗",
  );
  await expect(note.getByRole('link', { name: /Steam privacy settings/ })).toBeVisible();
});

test("A4 edge: the account's own members, in its friends list, can't be picked", async ({ page }) => {
  await page.route('**/api/friends**', (route) =>
    route.fulfill({
      json: {
        friends: [friendJson(ALICE.steamid, 'Alice'), friendJson(BOB.steamid, 'Bob')],
        unavailable: [],
        fetchedAt: Date.now(),
      },
    }),
  );
  await asPlayer(page, ALICE);
  await openFriends(page);
  await expect(page.getByRole('checkbox', { name: 'Select Bob' })).toBeVisible();
  await expect(page.getByRole('checkbox', { name: 'Select Alice' })).toHaveCount(0);
});

test('A5: Favourite studios names the studios behind 2+ played games, each filtering Owned or opening its list', async ({
  page,
}, testInfo) => {
  await asPlayer(page, ALICE);
  await patchJson(page, '**/api/common-games', playTenHoursEach);
  await page.goto('/lists/owned?u=alice');
  await expect(rows(page)).toHaveCount(6);
  const tile = page.locator('.profile-creators');
  const developers = tile.getByRole('list', { name: 'Developers' });
  const publishers = tile.getByRole('list', { name: 'Publishers' });
  // Supergiant Games publishes its own game: shown once, as a developer; Feral publishes only one.
  if (testInfo.project.name === 'phone') {
    await expect(developers.getByRole('button').filter({ visible: true })).toHaveText(['Test Studio']);
  } else {
    await expect(developers.getByRole('button')).toHaveText(['Test Studio', 'Supergiant Games']);
  }
  await expect(publishers.getByRole('button')).toHaveText(['Test Publisher']);
  await expect(developers.getByRole('listitem').first()).toContainText('3 games');

  await page.locator('.profile').getByRole('button', { name: 'Why these?' }).click();
  const supergiant = developers.getByRole('listitem').nth(1);
  await expect(supergiant.locator('.chip--action-game')).toHaveCount(2);

  const filter = supergiant.getByRole('button', { name: 'Supergiant Games', exact: true });
  await filter.click();
  await expect(rows(page)).toHaveCount(2);
  await expect(filter).toHaveAttribute('aria-pressed', 'true');
  await filter.click();
  await expect(rows(page)).toHaveCount(6);

  const link = supergiant.getByRole('link', { name: 'Games by Supergiant Games →' });
  await expect(link).toHaveAttribute('href', /[?&]u=alice/);
  await link.click();
  await expect(page).toHaveURL(/\/lists\/developer\?.*name=Supergiant\+Games/);
  await expect(page.locator('.list-hero-title')).toHaveText('Games by Supergiant Games');
  await page.goBack();
  await expect(page).toHaveURL(/\/lists\/owned/);
  await expect(tile).toBeVisible();
});

test(
  'A5 edge: a profile too thin for an archetype or story tile shows neither, and no empty box',
  { tag: '@any-width' },
  async ({ page }) => {
    await asPlayer(page, ALICE);
    // 10 h on all 6 of Alice's games: enough for Plays mostly and studios, not for a play style or story games.
    await patchJson(page, '**/api/common-games', playTenHoursEach);
    await page.goto('/lists/owned');
    const profile = page.locator('.profile');
    await expect(profile.getByRole('heading')).toHaveText('Plays mostly');
    // Only Favourite studios: Test Studio made 3 of the played games.
    await expect(profile.locator('.profile-tile')).toHaveCount(1);
    await expect(profile.locator('.profile-tile')).toHaveClass(/profile-creators/);
  },
);

test(
  'A5 edge: the profile stays on screen through a refresh that keeps every game',
  { tag: '@any-width' },
  async ({ page }) => {
    await asPlayer(page, ALICE);
    // 10 h on each game: enough for Plays mostly.
    await patchJson(page, /\/api\/common-games(\?refresh=1)?$/, playTenHoursEach);
    await page.goto('/lists/owned');
    await expect(page.locator('.profile').getByRole('heading')).toHaveText('Plays mostly');
    await page.evaluate(() => {
      const w = window as unknown as { profileGone: boolean };
      w.profileGone = false;
      new MutationObserver(() => {
        if (!document.querySelector('.profile')) w.profileGone = true;
      }).observe(document.body, { childList: true, subtree: true });
    });
    await page.getByRole('button', { name: /^Updated\b/ }).click();
    await expect(page.locator('.list-stat', { hasText: /^Updated/ })).not.toContainText('Refreshing');
    await expect(page.locator('.profile').getByRole('heading')).toHaveText('Plays mostly');
    expect(await page.evaluate(() => (window as unknown as { profileGone: boolean }).profileGone)).toBe(false);
  },
);

test(
  'A5 edge: the profile stays on screen while a refresh streams in a new game',
  { tag: '@any-width' },
  async ({ page }) => {
    await asPlayer(page, ALICE);
    let refreshed = false;
    // 10 h on each game: enough for Plays mostly; the refresh adds Don't Starve Together (322330).
    await patchJson(page, /\/api\/common-games(\?refresh=1)?$/, (body) => {
      if (refreshed) {
        body.games.push({ appid: 322330, name: "Don't Starve Together" });
        body.playtime[322330] = { [ALICE.steamid]: 0 };
      }
      playTenHoursEach(body);
    });
    await page.goto('/lists/owned');
    await expect(page.locator('.profile').getByRole('heading')).toHaveText('Plays mostly');
    const held = await gate(page, '**/api/game-details/stream');
    refreshed = true;
    await page.getByRole('button', { name: /^Updated\b/ }).click();
    await expect(page.locator('.list-status')).toContainText('6 / 7 games loaded');
    await expect(page.locator('.profile').getByRole('heading')).toHaveText('Plays mostly');
    held.release();
    await expect(rows(page)).toHaveCount(7);
    await expect(page.locator('.list-status')).not.toContainText('games loaded');
    await expect(page.locator('.profile').getByRole('heading')).toHaveText('Plays mostly');
  },
);

test('A5.1-3: Plays mostly says what it is built from, leaving software out, and how the account plays', async ({
  page,
}) => {
  await asPlayer(page, DAVE);
  await page.goto('/lists/owned');
  await expect(rows(page)).toHaveCount(DAVE.owned.length);
  const note = page.locator('.profile');
  // 15 played, minus Wallpaper Engine's 3000 h.
  await expect(note).toContainText('from 14 played games');
  await expect(note.locator('.profile-bar-name')).not.toContainText(['Utilities']);
  await expect(note.getByRole('heading')).toHaveText('Story finisher');
  // Sekiro and Hogwarts Legacy fell short; Dead Cells and Slay the Spire are endless.
  await expect(
    note.getByRole('img', { name: "7 of 9 story games played for their main story's length" }),
  ).toBeVisible();
  await note.getByRole('button', { name: 'Why these?' }).click();
  await note.getByText("How it's counted").click();
  await expect(note.locator('.profile-how')).toContainText('Story games: single-player');
});

test('A5.4: the barely-played count opens Play next, best Taste Fit first, on a first visit', async ({ page }) => {
  await asPlayer(page, DAVE);
  await page.goto('/lists/owned');
  await expect(rows(page)).toHaveCount(DAVE.owned.length);
  const backlog = page.getByRole('button', { name: 'Play next: 3 games played 2 h or less' });
  await backlog.focus();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/view=/);
  await expect(
    page.getByRole('navigation', { name: 'Views' }).getByRole('link', { name: 'Play next' }),
  ).toHaveAttribute('aria-current', 'page');
  await expect(rows(page)).toHaveCount(3);
  // Once the view exists it's a link, here back to All games.
  const backlogLink = page.getByRole('link', { name: 'Play next: 3 games played 2 h or less' });
  await expect(backlogLink).toHaveAttribute('href', '/lists/owned');
  await expect(backlogLink).toHaveAccessibleName(/, open: back to All games$/);
  // The button it replaced had focus: the link takes it over.
  await expect(backlogLink).toBeFocused();
  await expect(page.getByRole('columnheader', { name: /Taste Fit/ })).toBeVisible();
  // Scored against the taste this visit just learned: nothing was stored before it.
  await expect(
    rows(page)
      .first()
      .getByRole('cell', { name: /^\d+%$/ }),
  ).toBeVisible();
  await backlogLink.click(); // back to All games, the view kept
  await expect(rows(page)).toHaveCount(DAVE.owned.length);
  await expect(page.getByRole('navigation', { name: 'Views' }).getByRole('link')).toHaveText([
    'All games',
    'Play next',
  ]);
  await expect(backlogLink).toHaveAttribute('href', /^\/lists\/owned\?view=[^&]+$/);
});

test(
  'A5 edge: Why these? lists the story games with their hours against the main story, each opening its panel',
  { tag: '@any-width' },
  async ({ page }) => {
    await asPlayer(page, DAVE);
    await page.goto('/lists/owned');
    await page.getByRole('button', { name: 'Why these?' }).click();
    const story = page.locator('.profile-story');
    const reached = story.locator('.profile-story-track.reached');
    // Capped, as a library may have hundreds: 5 of Dave's 7, most played first, then how many more.
    await expect(reached).toHaveCount(5);
    await expect(story.locator('.profile-more')).toHaveText('+2 more');
    await expect(story.locator('.profile-story-game').nth(5)).toContainText('Sekiro: Shadows Die Twice12 / 30 h');
    await expect(story.locator('.profile-story-game').nth(6)).toContainText('Hogwarts Legacy');
    await story.getByRole('button', { name: /^Hogwarts Legacy/ }).click();
    await expect(page.locator('#panel-title')).toHaveText('Hogwarts Legacy');
  },
);

test('A5 edge: what to play next leaves a preorder out, count included', { tag: '@any-width' }, async ({ page }) => {
  await asPlayer(page, DAVE);
  await page.goto('/lists/owned');
  await expect(rows(page)).toHaveCount(DAVE.owned.length);
  await page.getByRole('button', { name: 'Play next: 3 games played 2 h or less' }).click();
  await expect(rows(page)).toHaveCount(3);
  await expect(row(page, 'Someday Saga')).toHaveCount(0);
  await expect(row(page, 'Counter-Strike 2')).toHaveCount(1); // free, but playable now
});

// Play next as stored before unreleased games were left out of it.
const STATUS_ERA_PLAY_NEXT = {
  id: 'pn',
  name: 'Play next',
  template: 'play-next',
  tableView: {
    rangeFilters: { playtime: { min: '', max: '2' } },
    excludeFilters: { status: ['Finished', 'Abandoned'] },
    sorts: [{ key: 'tasteFit', dir: 'desc' }],
    visibleCols: ['capsule', 'name', 'tasteFit', 'steamdbRating', 'hltbAll', 'playtime', 'genres', 'status'],
    columnOrder: ['capsule', 'name', 'tasteFit', 'steamdbRating', 'hltbAll', 'playtime', 'genres', 'status'],
  },
};

test('A5 edge: a Play next view saved before leaves the preorder out too', { tag: '@any-width' }, async ({ page }) => {
  await asPlayer(page, DAVE, { listViews: { owned: [STATUS_ERA_PLAY_NEXT] } });
  await page.goto('/lists/owned');
  await expect(rows(page)).toHaveCount(DAVE.owned.length);
  await page.getByRole('link', { name: 'Play next: 3 games played 2 h or less' }).click();
  await expect(page).toHaveURL(/view=pn/);
  await expect(rows(page)).toHaveCount(3);
  await expect(row(page, 'Someday Saga')).toHaveCount(0);
});

test(
  'A5 edge: an account with no playtime at all says why it has no profile',
  { tag: '@any-width' },
  async ({ page }) => {
    await asPlayer(page, BOB);
    await page.goto('/lists/owned');
    await expect(rows(page)).toHaveCount(BOB.owned.length);
    await expect(page.locator('.list-hero-note')).toHaveText(
      "No playtime to profile: it's private, or nothing was played yet.",
    );
    await expect(page.locator('.profile')).toHaveCount(0);
  },
);

test(
  "A2 edge: a cold link to someone's Owned list loads theirs once it resolves",
  { tag: '@any-width' },
  async ({ page }) => {
    await asPlayer(page, ALICE);
    await page.goto('/lists/owned?u=bob');
    await expect(rows(page)).toHaveCount(BOB.owned.length);
  },
);

test("A2 edge: sorting someone else's Owned list leaves my own layout as it was", async ({ page }) => {
  await asPlayer(page, ALICE);
  await page.goto('/lists/owned?u=bob');
  await expect(rows(page)).toHaveCount(BOB.owned.length);
  const header = page.locator('.dt-th[data-col-key="releaseDate"]');
  await header.locator('.dt-th-sort').click();
  await expect(page.locator('.pref-unsaved-banner')).toContainText('Save makes it your Owned layout.');
  await page.goto('/lists/owned');
  await expect(rows(page)).toHaveCount(ALICE.owned.length);
  await expect(page.locator('.dt-th[data-col-key="releaseDate"]')).not.toHaveAttribute(
    'aria-sort',
    /ascending|descending/,
  );
  await expect(page.locator('.pref-unsaved-banner')).toHaveCount(0);
});

test.describe('with motion on', () => {
  test.use({ reducedMotion: 'no-preference' });

  test(
    "A1 edge: a list's first rows come in staggered, and a refresh doesn't replay it",
    { tag: '@any-width' },
    async ({ page }) => {
      await page.addInitScript(() => {
        const w = window as unknown as { arrivals: string[] };
        w.arrivals = [];
        new MutationObserver((records) => {
          for (const r of records)
            if ((r.target as Element).classList.contains('dt-tr--arrive'))
              w.arrivals.push((r.target as HTMLElement).dataset.procIdx!);
        }).observe(document, { subtree: true, attributes: true, attributeFilter: ['class'] });
      });
      const arrivals = () => page.evaluate(() => (window as unknown as { arrivals: string[] }).arrivals);
      await asPlayer(page, ALICE);
      await page.goto('/lists/owned');
      await expect(rows(page)).toHaveCount(6);
      await expect.poll(arrivals).toEqual(['0', '1', '2', '3', '4', '5']);
      await expect(page.locator('.dt-tr--arrive')).toHaveCount(0);
      await page.getByRole('button', { name: /^Updated\b/ }).click();
      await expect(page.locator('.list-stat', { hasText: /^Updated/ })).not.toContainText('Refreshing');
      await expect(rows(page)).toHaveCount(6);
      expect(await arrivals()).toHaveLength(6);
    },
  );
});

test("A1 edge: the footer's Privacy link opens About at its privacy section", async ({ page }) => {
  await asPlayer(page, ALICE);
  await page.goto('/lists/owned');
  await expect(rows(page)).toHaveCount(6);
  await page.locator('.app-footer').getByRole('link', { name: 'Privacy' }).click();
  await expect(page).toHaveURL(/\/about#privacy$/);
  const heading = page.getByRole('heading', { name: 'Privacy' });
  await expect(heading).toBeInViewport();
  await expect(page.getByRole('heading', { name: 'Data sources' })).not.toBeInViewport();
});

const NOT_OWNED_NOTE = "Not owned: such as a game borrowed through Steam Family, or a demo. Steam doesn't say which.";

test("A6: Home lists what I played lately, the games I don't own first, each opening its panel", async ({ page }) => {
  await page.goto('/?u=alice');
  const games = lately(page).getByRole('listitem');
  await expect(games).toHaveText([
    /^The Witcher 3: Wild Hunt\s*Not owned\s*7.3h · 18h in total$/,
    /^Undertale\s*Not owned\s*0.5h · 1.5h in total$/,
    /^Dead Cells\s*Not owned\s*0.3h$/,
    /^Celeste\s*Not owned\s*under 0.1h$/,
    /^Terraria\s*10h · 20h in total$/,
  ]);
  await expect(lately(page).getByRole('link', { name: 'Celeste' })).toHaveAccessibleDescription(NOT_OWNED_NOTE);
  await expect(lately(page).getByRole('link', { name: 'Terraria' })).toHaveAccessibleDescription('');

  await lately(page).getByRole('button', { name: '2 more' }).click();
  await expect(games).toHaveCount(7);
  const fewer = lately(page).getByRole('button', { name: 'Show fewer', expanded: true });
  await expect(fewer).toBeFocused();
  await fewer.click();
  await expect(games).toHaveCount(5);

  await lately(page).getByRole('link', { name: 'Undertale' }).click();
  await expect(page.locator('#panel-title')).toHaveText('Undertale');
  await expect(page).toHaveURL(/\/game\/391540\?u=alice$/);
});

test(
  'A6 edge: a library over a day old lacking a game I bought since is fetched again, and the mark goes',
  { tag: '@any-width' },
  async ({ page }) => {
    await asPlayer(page, ALICE);
    const refreshed = (req: Request) => req.url().endsWith('?refresh=1');
    await patchJson(page, '**/api/recently-played', (body) => {
      body.games = [
        { appid: 504230, name: 'Celeste', recentMinutes: 60, totalMinutes: 60 },
        { appid: 620, name: 'Portal 2', recentMinutes: 120, totalMinutes: 600 },
      ];
    });
    await patchJson(page, '**/api/common-games**', (body, req) => {
      if (refreshed(req)) body.games.push({ appid: 504230, name: 'Celeste' });
      else body.fetchedAt = Date.now() - 2 * 86400_000;
    });
    const held = await gate(page, '**/api/common-games**', refreshed);
    await page.goto('/');
    await held.requested;
    await expect(lately(page).getByText('Not owned', { exact: true })).toBeVisible();
    await expect(page.locator('.btn--text-updated')).toContainText('2 days ago');
    const celeste = lately(page).getByRole('link', { name: 'Celeste' });
    await celeste.focus();
    held.release();
    await expect(lately(page).getByText('Not owned', { exact: true })).toHaveCount(0);
    await expect(lately(page).getByRole('listitem')).toHaveText([/^Portal 2/, /^Celeste\s*1h$/]);
    await expect(celeste).toBeFocused(); // its row moved
    await expect(page.locator('.account-counts')).toContainText('Owned: 7');
    await expect(page.locator('.btn--text-updated')).toContainText('just now');
    expect(held.count).toBe(1);
  },
);

test(
  "A6 edge: when Steam doesn't answer, the section says so and Retry brings the games alone",
  { tag: '@any-width' },
  async ({ page }) => {
    await asPlayer(page, ALICE);
    let down = true;
    await page.route('**/api/recently-played', (route) =>
      down ? route.fulfill({ status: 502, json: { error: 'Steam API error 503' } }) : route.fallback(),
    );
    await page.goto('/');
    await expect(lately(page)).toContainText("Steam didn't answer.");
    await expect(page.locator('.account-counts')).toContainText('Owned: 6');
    down = false;
    const asked: string[] = [];
    page.on('request', (req) => void asked.push(new URL(req.url()).pathname));
    await lately(page).getByRole('button', { name: 'Retry' }).click();
    await expect(lately(page).getByRole('listitem')).toHaveCount(5);
    await expect(lately(page).getByRole('heading', { name: 'Playing lately' })).toBeFocused();
    expect(asked.filter((path) => path.startsWith('/api/'))).toEqual(['/api/recently-played']);
  },
);

test(
  'A6 edge: a library that fails to refetch is not asked for again on the next visit to Home',
  { tag: '@any-width' },
  async ({ page }) => {
    await asPlayer(page, ALICE);
    await patchJson(page, '**/api/common-games', (body) => void (body.fetchedAt = Date.now() - 2 * 86400_000));
    let asked = 0;
    await page.route('**/api/common-games?refresh=1', (route) => {
      asked++;
      return route.fulfill({ status: 502, json: { error: 'Steam API error 503' } });
    });
    const failed = page.waitForResponse('**/api/common-games?refresh=1');
    await page.goto('/');
    await failed;
    await page.getByRole('main').getByRole('link', { name: 'Owned', exact: true }).click();
    await expect(rows(page)).toHaveCount(6);
    await page.goBack();
    await expect(lately(page).getByText('Not owned', { exact: true })).toHaveCount(4);
    await expect(page.locator('.btn--text-updated')).toContainText('2 days ago');
    expect(asked).toBe(1);
  },
);

test('A6 edge: an account that played nothing lately has no section', { tag: '@any-width' }, async ({ page }) => {
  await asPlayer(page, BOB);
  const answered = page.waitForResponse('**/api/recently-played');
  await page.goto('/');
  await answered;
  await expect(page.locator('.account-counts')).toContainText('Owned: 4');
  await expect(page.getByText(/^Playing lately/)).toHaveCount(0);
});
