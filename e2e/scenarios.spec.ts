// docs/dev/journeys.md's journeys, end to end against mocked data (mockApi.ts).
import { test, expect, type Locator, type Page } from '@playwright/test';
import { DEMO_OF, HLTB_DOWN_APPIDS, LIMITED, mockApi, respond } from './mockApi.ts';
import { HEARTBEAT_MS, PRESENTATION_CHANNEL } from '../public/presentationProtocol.ts';
import { hookPresentation, type PresentationHooks, type PresTest } from './presentationHooks.ts';
import { asPlayer, cardButton, gate, openCard, shot, visibleBox } from './state.ts';
import { row, rows } from './rows.ts';
import {
  ALICE,
  BOB,
  BUNDLE,
  CAROL,
  CATALOG,
  DAVE,
  ERIN,
  PICK_BUNDLE,
  SIGNED_IN,
  SYNCED_LIST,
  signedInPrefs,
  type Player,
} from './fixtures.ts';

let pageErrors: string[];
test.beforeEach(async ({ page }) => {
  pageErrors = [];
  page.on('pageerror', (err) => pageErrors.push(err.message));
  await mockApi(page);
});
test.afterEach(() => {
  expect(pageErrors, 'uncaught page errors').toEqual([]);
});

const groupRows = (page: Page) => page.locator('.dt-group-row');
// A Home tree row's ⋯, which holds its Move, Rename and Delete.
const rowMenu = (page: Page, name: string) => page.getByRole('button', { name: `More actions for ${name}` });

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

const PRIVATE_LIBRARY =
  "Frank's games aren't public. In Steam: Edit Profile → Privacy Settings → My profile and Game details: Public.";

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

test('A1 edge: an Explore card opens its list from anywhere on the card', async ({ page }) => {
  await asPlayer(page, ALICE);
  await page.goto('/');
  const card = page.locator('.explore-card').filter({ has: page.getByRole('link', { name: 'Wishlist', exact: true }) });
  // At the description, which the link's stretched ::after covers.
  const box = await visibleBox(card.getByText("The current account's wishlist"));
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  await expect(page).toHaveURL(/\/lists\/wishlist$/);
});

test('A1 edge: the Explore cards fill even rows, three wide past phone width', async ({ page }, testInfo) => {
  await asPlayer(page, ALICE);
  await page.goto('/');
  const cards = page.locator('.explore-card');
  await expect(cards).toHaveCount(6);
  const tops = await cards.evaluateAll((els) => els.map((el) => Math.round(el.getBoundingClientRect().top)));
  const perRow = testInfo.project.name === 'phone' ? 1 : 3;
  const rowSizes = [...new Set(tops)].map((top) => tops.filter((t) => t === top).length);
  expect(rowSizes).toEqual(Array(6 / perRow).fill(perRow));
});

test('A1 edge: native controls render dark, like the page around them', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator(':root')).toHaveCSS('color-scheme', 'dark');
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

test("A1 edge: a pressed stat tile's label still meets AA contrast on the hero", async ({ page }) => {
  await asPlayer(page, ALICE);
  await page.goto('/bundles');
  const toggle = page.locator('.list-stat-btn[aria-pressed="false"]').first();
  await toggle.click();
  const pressed = page.locator('.list-stat-btn[aria-pressed="true"]').first();
  await expect(pressed).toBeVisible();
  const label = page.locator('.list-stat', { has: pressed }).locator('.list-stat-label');
  // Still hovered after the click: pressed must not look like plain hover, or the click shows no change.
  const hoveredPressed = await label.evaluate((el) => getComputedStyle(el).color);
  await page.mouse.move(0, 0);
  await pressed.evaluate((el) => (el as HTMLElement).blur());
  expect(await heroContrast(label)).toBeGreaterThanOrEqual(4.5);
  // The tile first, then its button: a `has` locator ending in .first() matches every tile holding one.
  const otherTile = page.locator('.list-stat', { has: page.locator('.list-stat-btn[aria-pressed="false"]') }).first();
  await otherTile.locator('.list-stat-btn').hover();
  const otherLabel = otherTile.locator('.list-stat-label');
  expect(await otherLabel.evaluate((el) => getComputedStyle(el).color)).not.toBe(hoveredPressed);
});

test("B1 edge: /bundles' filter tiles look like toggles, unlike the plain figures beside them", async ({ page }) => {
  await asPlayer(page, ALICE);
  await page.goto('/bundles');
  const chrome = (loc: Locator) =>
    loc.evaluate((el) => {
      const s = getComputedStyle(el);
      return { border: s.borderTopWidth, borderColor: s.borderTopColor, background: s.backgroundColor };
    });
  const toggle = page.locator('.list-stat-btn[aria-pressed="false"]').first();
  await expect(toggle).toBeVisible();
  const plain = await chrome(page.locator('.list-stat', { hasText: /^Updated/ }).locator('.list-stat-btn'));
  const off = await chrome(toggle);
  expect(plain.border).toBe('0px');
  expect(off.border).not.toBe('0px');
  await toggle.click();
  await page.mouse.move(0, 0);
  const pressed = page.locator('.list-stat-btn[aria-pressed="true"]').first();
  await expect(pressed).toHaveCSS('border-top-color', 'rgb(76, 194, 255)'); // --accent
  // Its edge doubles inside, so nothing moves.
  await expect(pressed).toHaveCSS('box-shadow', 'rgb(76, 194, 255) 0px 0px 0px 1px inset');
  expect((await chrome(pressed)).border).toBe(off.border);
  // A thicker edge where forced colors repaint colours and drop shadows.
  await page.emulateMedia({ forcedColors: 'active' });
  expect(Number.parseFloat((await chrome(pressed)).border)).toBeGreaterThan(Number.parseFloat(off.border));
  await page.emulateMedia({ forcedColors: 'none' });
  // Hover shows on a pressed chip too.
  const pressedRest = (await chrome(pressed)).background;
  await pressed.hover();
  await expect.poll(async () => (await chrome(pressed)).background).not.toBe(pressedRest);
});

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
  await expect(page).toHaveURL('/lists/owned');
  await expect(page.locator('#panel-title')).toBeHidden();
});

test('C1 edge: a switch from a comparison lands on Home as that account, not on an empty comparison', async ({
  page,
}) => {
  await asPlayer(page, ALICE, { otherAccounts: ['Dana'] });
  await page.goto('/lists/compare?u=alice&u=bob');
  await page.locator('.btn--avatar-account').click();
  await page.locator('#account-chip-panel').getByRole('link', { name: /Dana/ }).click();
  await expect(page.locator('.btn--avatar-account')).toHaveAccessibleName(/Dana/);
  await expect(page).toHaveURL('/');
});

test('F1 edge: Space presses a focused previous/next link, as it did the button', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name === 'phone', 'a keyboard path');
  await mockApi(page, { states: ['playable-trailers'] });
  await asPlayer(page, ALICE);
  await page.goto('/lists/owned?game=1145360');
  const title = page.locator('#panel-title');
  await expect(title).toHaveText('Hades');
  await page.locator('#panel-next').focus();
  await page.keyboard.press(' ');
  await expect(title).not.toHaveText('Hades');

  // Over a trailer, Space on the link steps instead of playing or pausing it.
  await page.goto('/lists/owned?game=1145360&shot=v1');
  const caption = page.locator('#screenshot-lightbox .lb-game-next');
  await expect(caption).toHaveAttribute('href', /game=\d+/);
  await caption.focus();
  await expect(caption).toBeFocused();
  await page.keyboard.press(' ');
  await expect(page).not.toHaveURL(/game=1145360/);

  await page.goto('/bundles');
  await page.getByRole('cell', { name: BUNDLE.title }).click();
  await page.getByRole('link', { name: 'Next bundle' }).focus();
  await page.keyboard.press(' ');
  await expect(page).toHaveURL(new RegExp(`/lists/bundle/${PICK_BUNDLE.id}(\\?|$)`));
});

test('A2 edge: the nav chip reads as an account, not as a second selected route', async ({ page }) => {
  await asPlayer(page, CAROL);
  await page.goto('/lists/owned');
  const chip = page.locator('.btn--avatar-account');
  await expect(chip.locator('.account-chip-initial')).toHaveText('C'); // Carol has no avatar
  await chip.hover();
  await expect(chip).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
  const route = page.locator('.site-nav-link.active');
  await expect(route).toHaveText('Owned');
  expect(await chip.evaluate((el) => getComputedStyle(el).borderColor)).not.toBe('rgba(0, 0, 0, 0)');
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

test(
  'A2 edge: an account picked mid-refresh does not read "Refreshing…" while it loads',
  { tag: '@any-width' },
  async ({ page }) => {
    await asPlayer(page, ALICE);
    await page.goto('/');
    await expect(page.locator('.account-counts')).toContainText('Owned: 6');
    // Holds Alice's refresh and Bob's wishlist (his library comes with his resolve), so both are in flight.
    let release!: () => void;
    const held = new Promise<void>((resolve) => (release = resolve));
    await page.route(/\/api\/(common-games\?refresh=1|wishlist)$/, async (route) => {
      const body = route.request().postData() ?? '';
      if (body.includes(ALICE.steamid) || body.includes(BOB.steamid)) await held;
      await route.fallback();
    });
    const updated = page.locator('.btn--text-updated');
    await updated.click();
    await expect(updated).toContainText('Refreshing');

    await page.getByPlaceholder('Steam name, profile URL, or 64-bit ID…').fill('bob');
    await page.getByRole('button', { name: 'Look up', exact: true }).click();
    await expect(page.getByRole('banner')).toContainText('Bob');
    await expect(updated).not.toContainText('Refreshing');
    release();
    await expect(page.locator('.account-counts')).toContainText('Owned: 4');
  },
);

test(
  "A2 edge: a picked account whose library fails doesn't show the previous one's age",
  { tag: '@any-width' },
  async ({ page }) => {
    await mockApi(page, { states: ['stale'] });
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

test('S3 edge: an unknown path says so and links Home', { tag: '@any-width' }, async ({ page }) => {
  await page.goto('/compare');
  await expect(page.getByRole('heading', { name: 'Page not found' })).toBeVisible();
  await page.getByRole('link', { name: 'Go to Home' }).click();
  await expect(page).toHaveURL('/');
});

test(
  'S3 edge: a malformed game or bundle id, or a fixed list as a user list, is Page not found',
  { tag: '@any-width' },
  async ({ page }) => {
    for (const path of ['/game/abc', '/lists/bundle/abc', '/lists/owned/rank', '/lists/Owned/rank', '/lists/BUNDLE']) {
      await page.goto(path);
      await expect(page.getByRole('heading', { name: 'Page not found' }), path).toBeVisible();
    }
  },
);

test(
  'S3 edge: the page carries its own icon, so the browser asks for no favicon.ico',
  { tag: '@any-width' },
  async ({ page }) => {
    await page.goto('/about');
    await expect(page.locator('link[rel="icon"]').first()).toHaveAttribute('href', '/favicon.svg');
    const icon = await page.request.get('/favicon.svg');
    expect(icon.status()).toBe(200);
    expect(icon.headers()['content-type']).toContain('image/svg+xml');
  },
);

test('S3 edge: About names every data source, ProtonDB included', { tag: '@any-width' }, async ({ page }) => {
  await page.goto('/about');
  const sources = page.locator('section', { hasText: 'Data sources' });
  for (const name of [
    'Steam Web API',
    'Steam Store',
    'Steam sign-in',
    'HowLongToBeat',
    'ProtonDB',
    'IsThereAnyDeal',
    'Fanatical',
    'Microsoft',
  ])
    await expect(sources.getByText(name, { exact: true })).toBeVisible();
  const stored = page.locator('#privacy');
  await expect(stored).toContainText('If you Sign in with Steam');
  await expect(stored).not.toContainText('no accounts');
});

test(
  'S3 edge: a first game link in a fresh browser lists that game under Recently Looked Up',
  { tag: '@any-width' },
  async ({ page }) => {
    await page.goto('/game/620');
    await expect(rows(page)).toHaveCount(1);
    await expect(row(page, 'Portal 2')).toBeVisible();
    await expect(page.getByText('No games in this list.')).toHaveCount(0);
  },
);

test('S3 edge: a fresh browser shows the deal link, the Price card open', { tag: '@any-width' }, async ({ page }) => {
  await page.goto('/game/1145360');
  const price = cardButton(page, 'Price');
  await expect(price).toHaveAccessibleName(/^Price, €\d+\.\d\d/);
  await expect(price).toHaveAttribute('aria-expanded', 'true');
  const deal = page.locator(`[id="${await price.getAttribute('aria-controls')}"] .panel-price-line--link`);
  await expect(deal).toHaveAttribute('href', /^https:/);
});

test('S3 edge: a shared layout with a wrongly typed field still applies the rest of it', async ({ page }) => {
  await asPlayer(page, ALICE);
  // An older or hand-edited link: `filters.name` should be a list of values.
  const tv = JSON.stringify({ sorts: [{ key: 'name', dir: 'desc' }], filters: { name: 5 } });
  await page.goto(`/lists/owned?tv=${encodeURIComponent(tv)}`);
  await expect(rows(page)).toHaveCount(6);
  await expect(rows(page).first()).toContainText('Valheim');
});

test("S3 edge: editing a shared layout warns it's lost on reload unless kept", async ({ page }) => {
  const tv = JSON.stringify({ sorts: [{ key: 'name', dir: 'desc' }] });
  await page.goto(`/lists/compare?u=alice&u=bob&tv=${encodeURIComponent(tv)}`);
  const banner = page.getByRole('status').filter({ hasText: 'shared' });
  await expect(banner).toContainText('for this visit only');
  await expect(rows(page).first()).toBeVisible();
  const toggle = page.locator('.dt-group-row').first().locator('.dt-group-colname');
  await toggle.click(); // collapse a group
  await expect(banner).toContainText("You've changed this shared layout — it's lost on reload unless you keep it");
  await expect(banner.getByRole('button', { name: 'Keep as my layout' })).toBeVisible();
  await expect(page.getByText('Unsaved changes to')).toHaveCount(0); // one banner at a time
  // Back to the link's own layout: nothing of the viewer's is left to lose.
  await toggle.click();
  await expect(banner).toContainText('for this visit only');
  await banner.getByRole('button', { name: 'Keep as my layout' }).focus();
  await page.keyboard.press('Enter');
  await expect(banner).toHaveCount(0);
  await expect(page.getByText('Unsaved changes to')).toHaveCount(0); // kept is saved
  await expect(page.getByRole('button', { name: 'Share layout' })).toBeFocused(); // not dropped to <body>
});

test(
  "S3 edge: another browser's list link explains lists are local, under its own heading, and links Home",
  {
    tag: '@any-width',
  },
  async ({ page }) => {
    await page.goto('/lists/not-in-this-browser');
    await expect(page.getByRole('heading', { level: 1, name: 'List not found' })).toBeVisible();
    await expect(page.getByText("This list isn't in this browser")).toBeVisible();
    await expect(page.getByText('Share list')).toBeVisible();
    await page.getByRole('link', { name: 'Go to Home' }).click();
    await expect(page).toHaveURL('/');
  },
);

test('A1 edge: an account stored without its name picks it up from Home', { tag: '@any-width' }, async ({ page }) => {
  await asPlayer(page, ALICE, { withLabel: false });
  await page.goto('/');
  await expect(page.getByRole('banner')).toContainText('Alice');
  await page.reload();
  await expect(page.getByRole('banner')).toContainText('Alice');
});

// Opens the table's Filter menu on one column, found by searching its label.
async function filterColumn(page: Page, label: string, key: string) {
  await page.getByRole('button', { name: 'Filter', exact: true }).click();
  await page.locator('.dt-filter-cols-search').fill(label);
  await page.locator(`[data-filter-col-key="${key}"]`).click();
}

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
  'C5 edge: the ProtonDB filter names games with no report apart from Borked ones',
  { tag: '@any-width' },
  async ({ page }) => {
    await asPlayer(page, ALICE);
    await page.goto('/lists/wishlist');
    await expect(rows(page)).toHaveCount(4);
    await filterColumn(page, 'ProtonDB', 'protondb');
    const values = page.locator('.dt-dd');
    await expect(values).toContainText('Borked');
    await expect(values).toContainText('No report');
  },
);

test(
  "C4 edge: on a comparison, the panel's Owned by lists every player who owns the game",
  { tag: '@any-width' },
  async ({ page }) => {
    await asPlayer(page, ALICE);
    await page.goto('/lists/compare?u=alice&u=bob&u=carol');
    await row(page, 'Portal 2').getByText('Portal 2').click();
    const owners = (await openCard(page, 'Owned by')).locator('.panel-owner-name');
    await expect(owners).toHaveCount(3);
    expect((await owners.allInnerTexts()).sort()).toEqual(['Alice', 'Bob', 'Carol']);
  },
);

test(
  'C1 edge: a tag filter ranks games by how strongly they carry the tag, until cleared',
  { tag: '@any-width' },
  async ({ page }) => {
    await asPlayer(page, ALICE, { openCards: ['tags'] });
    await page.goto('/lists/owned');
    await expect(rows(page)).toHaveCount(6);
    const names = () =>
      rows(page)
        .getByRole('checkbox')
        .evaluateAll((boxes) => boxes.map((b) => b.getAttribute('aria-label')!.replace('Select row ', '')));
    const byRating = await names();
    await row(page, 'Portal 2').getByText('Portal 2').click();
    const coop = page.locator('.panel-tags').getByRole('button', { name: 'Co-op, tag', exact: true });
    await coop.click();
    await expect(page.getByRole('columnheader', { name: /Tag Match/ })).toBeVisible();
    await expect.poll(names).toEqual(['Valheim', 'Terraria', 'Stardew Valley', 'Portal 2']);
    await coop.click();
    await expect(page.getByRole('columnheader', { name: /Tag Match/ })).toHaveCount(0);
    await expect.poll(names).toEqual(byRating);
  },
);

test("C1 edge: the panel's Steam tags show how strongly players tagged the game with each", async ({ page }) => {
  await asPlayer(page, ALICE, { openCards: ['tags'] });
  await page.goto('/lists/owned');
  await row(page, 'Portal 2').getByText('Portal 2').click();
  const coop = page.locator('.panel-tags').getByRole('button', { name: 'Co-op, tag', exact: true });
  await expect(coop).toHaveAttribute('title', "30% of the top tag's votes");
  const ratio = await coop.evaluate(
    (el) => el.querySelector('.tag-weight')!.getBoundingClientRect().width / el.getBoundingClientRect().width,
  );
  expect(ratio).toBeCloseTo(0.3, 1);
});

test(
  "B2 edge: the panel lists the account's owned games closest by Steam tags, each opening its own panel",
  { tag: '@any-width' },
  async ({ page }) => {
    await asPlayer(page, ALICE, { openCards: ['similar'] });
    await page.goto('/lists/wishlist');
    await row(page, 'It Takes Two').getByText('It Takes Two').click();
    const similar = page.locator('#panel-section-similar');
    await expect(cardButton(page, 'Similar games')).toHaveAccessibleName("Similar games, needs Alice's Owned list");
    await expect(similar.getByRole('link', { name: /More like this on Steam/ })).toHaveAttribute(
      'href',
      'https://store.steampowered.com/recommended/morelike/app/1426210/',
    );
    await similar.getByRole('link', { name: "Alice's Owned list" }).click();
    await expect(rows(page)).toHaveCount(6);
    // On Owned itself, a row's closest owned games are the list's own similarity sort.
    await row(page, 'Valheim').getByText('Valheim').click();
    await expect(similar.locator('.panel-similar-item')).toHaveCount(0);
    await expect(similar.getByRole('button', { name: 'Sort list by similarity' })).toBeVisible();

    await page.goto('/lists/wishlist');
    await row(page, 'It Takes Two').getByText('It Takes Two').click();
    await expect(similar.locator('.panel-similar-item').first()).toBeVisible();
    const first = (await similar.locator('.panel-similar-name').first().textContent())!;
    await similar.locator('.panel-similar-item').first().click();
    await expect(page.locator('#panel-title')).toHaveText(first);
  },
);

test('C1 edge: the panel sorts the list by similarity to its game, until stopped', async ({ page }) => {
  await asPlayer(page, ALICE, { openCards: ['similar'] });
  await page.goto('/lists/owned');
  await expect(rows(page)).toHaveCount(6);
  const names = () =>
    rows(page)
      .getByRole('checkbox')
      .evaluateAll((boxes) => boxes.map((b) => b.getAttribute('aria-label')!.replace('Select row ', '')));
  const byRating = await names();
  await row(page, 'Valheim').getByText('Valheim').click();
  await page.getByRole('button', { name: 'Sort list by similarity' }).click();
  await expect(page.getByRole('columnheader', { name: /Similarity/ })).toBeVisible();
  await expect(page.locator('.pref-unsaved-banner')).toHaveCount(0); // not a layout change
  // Terraria's tags match Valheim's as closely as Valheim's own, so the two 100% tie.
  await expect
    .poll(async () => (await names()).slice(0, 4))
    .toEqual([...byRating.filter((n) => n === 'Valheim' || n === 'Terraria'), 'Stardew Valley', 'Portal 2']);
  await page.getByRole('button', { name: 'Stop sorting by similarity' }).click();
  await expect(page.getByRole('columnheader', { name: /Similarity/ })).toHaveCount(0);
  await expect.poll(names).toEqual(byRating);
  // Not kept across a reload: its target game was only this visit's.
  await page.getByRole('button', { name: 'Sort list by similarity' }).click();
  await expect(page.getByRole('columnheader', { name: /Similarity/ })).toBeVisible();
  await page.reload();
  await expect(rows(page)).toHaveCount(6);
  await expect(page.getByRole('columnheader', { name: /Similarity/ })).toHaveCount(0);
  await expect.poll(names).toEqual(byRating);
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
  const listTop = (await list.boundingBox())!.y;
  await page.getByRole('checkbox', { name: 'Select Bob' }).check();
  expect((await list.boundingBox())!.y).toBe(listTop); // the Compare link takes the hint's place, no jump
  await page.getByRole('checkbox', { name: 'Select Carol' }).check();
  await page.getByRole('link', { name: 'Compare with Alice (2)' }).click();
  await expect(page).toHaveURL(/\/lists\/compare\?/);
  expect(new URL(page.url()).searchParams.getAll('u')).toHaveLength(3);
  await expect(groupRows(page).first()).toBeVisible();
  await expect(page.locator('.btn--avatar-account')).toContainText('Alice');

  await page.goBack();
  await expect(page).toHaveURL(/\/$/);
  await expect(page.locator('.btn--avatar-account')).toContainText('Alice');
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
  await page.route('**/api/common-games', (route) => {
    const req = route.request();
    const body = JSON.parse(respond(req.method(), new URL(req.url()), req.postData()).body);
    for (const perPlayer of Object.values(body.playtime) as Record<string, number>[])
      for (const id of Object.keys(perPlayer)) perPlayer[id] = 600;
    return route.fulfill({ json: body });
  });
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
    await page.route('**/api/common-games', (route) => {
      const req = route.request();
      const body = JSON.parse(respond(req.method(), new URL(req.url()), req.postData()).body);
      for (const perPlayer of Object.values(body.playtime) as Record<string, number>[])
        for (const id of Object.keys(perPlayer)) perPlayer[id] = 600;
      return route.fulfill({ json: body });
    });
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
    await page.route(/\/api\/common-games(\?refresh=1)?$/, (route) => {
      const req = route.request();
      const body = JSON.parse(respond(req.method(), new URL(req.url()), req.postData()).body);
      for (const perPlayer of Object.values(body.playtime) as Record<string, number>[])
        for (const id of Object.keys(perPlayer)) perPlayer[id] = 600;
      return route.fulfill({ json: body });
    });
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
    await page.route(/\/api\/common-games(\?refresh=1)?$/, (route) => {
      const req = route.request();
      const body = JSON.parse(respond(req.method(), new URL(req.url()), req.postData()).body);
      if (refreshed) {
        body.games.push({ appid: 322330, name: "Don't Starve Together" });
        body.playtime[322330] = { [ALICE.steamid]: 0 };
      }
      for (const perPlayer of Object.values(body.playtime) as Record<string, number>[])
        for (const id of Object.keys(perPlayer)) perPlayer[id] = 600;
      return route.fulfill({ json: body });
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
  "B2 edge: Taste Fit scores the wishlist by the account's taste, once Owned has been opened",
  { tag: '@any-width' },
  async ({ page }) => {
    await asPlayer(page, ALICE);
    // 10 h on every game, so Owned has enough played games to learn a taste from.
    await page.route('**/api/common-games', (route) => {
      const req = route.request();
      const body = JSON.parse(respond(req.method(), new URL(req.url()), req.postData()).body);
      for (const perPlayer of Object.values(body.playtime) as Record<string, number>[])
        for (const id of Object.keys(perPlayer)) perPlayer[id] = 600;
      return route.fulfill({ json: body });
    });
    const note = page.locator('.list-score-note');
    await page.goto('/lists/wishlist');
    await expect(rows(page).first()).toBeVisible();
    // No taste on this device yet: no column of "—", and no note about it.
    await expect(page.getByRole('columnheader', { name: /Taste Fit/ })).toHaveCount(0);
    await expect(note).toHaveCount(0);

    await page.goto('/lists/owned');
    await expect(page.locator('.profile')).toBeVisible();
    await page.goto('/lists/wishlist');
    await expect(page.getByRole('columnheader', { name: /Taste Fit/ })).toBeVisible();
    await expect(note).toHaveText(/^Taste Fit: Alice's taste as of \d{4}-\d{2}-\d{2}$/);
    await expect(
      rows(page)
        .first()
        .getByRole('cell', { name: /^\d+%$/ }),
    ).toBeVisible();
  },
);

test(
  'B2 edge: Taste Fit says an opened Owned has too few games played, and stays quiet on a link',
  { tag: '@any-width' },
  async ({ page }) => {
    // Alice's own fixture has too few played games for a profile.
    await asPlayer(page, ALICE);
    const note = page.locator('.list-score-note');
    await page.goto('/lists/owned');
    // Learned once every row's details are in.
    await expect
      .poll(() => page.evaluate(() => Object.keys(localStorage).some((k) => k.startsWith('steam.isonoe.net:taste:'))))
      .toBe(true);
    await page.goto('/lists/wishlist');
    await expect(page.getByRole('columnheader', { name: /Taste Fit/ })).toBeVisible();
    await expect(note).toHaveText('Taste Fit: Alice has too few games played');
    await page.goto('/lists/wishlist?u=alice');
    await expect(rows(page)).toHaveCount(ALICE.wishlist!.length);
    await expect(note).toHaveText('Taste Fit: Alice has too few games played');

    // Someone else's wishlist from a link: nothing for the viewer to open about the sender.
    await page.goto('/lists/wishlist?u=bob');
    await expect(rows(page)).toHaveCount(BOB.wishlist!.length);
    await expect(page.getByRole('columnheader', { name: /Taste Fit/ })).toHaveCount(0);
    await expect(note).toHaveCount(0);

    // Once the viewer has opened that account's Owned here, its taste is on this device.
    await page.goto('/lists/owned?u=bob');
    await expect(rows(page)).toHaveCount(BOB.owned.length);
    await expect
      .poll(() => page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('steam.isonoe.net:taste:'))))
      .toHaveLength(2);
    await page.goto('/lists/wishlist?u=bob');
    await expect(rows(page)).toHaveCount(BOB.wishlist!.length);
    await expect(note).toHaveText('Taste Fit: Bob has too few games played');
  },
);

test("B2 edge: a panel Refresh on Owned doesn't relearn its taste", { tag: '@any-width' }, async ({ page }) => {
  await asPlayer(page, ALICE);
  await page.goto('/lists/owned');
  const stored = () =>
    page.evaluate(() => {
      const key = Object.keys(localStorage).find((k) => k.startsWith('steam.isonoe.net:taste:'));
      return key ? localStorage.getItem(key) : null;
    });
  await expect.poll(stored).not.toBeNull();
  const learned = await stored();

  await row(page, 'Hades').getByText('Hades').click();
  const refetch = page.waitForResponse((res) => /\/api\/game-details\/\d+\?refresh=1$/.test(res.url()));
  await page.getByRole('button', { name: 'Refresh details' }).click();
  await refetch;
  await expect(page.getByRole('button', { name: 'Refresh details' })).toBeEnabled();
  expect(await stored()).toBe(learned);
});

test(
  "B2 edge: a link to my own ★ account still says to open its Owned, whoever's current",
  { tag: '@any-width' },
  async ({ page }) => {
    await asPlayer(page, ALICE);
    // No current account: only the ★ one says the link is the viewer's own.
    await page.addInitScript(() => {
      const prefs = JSON.parse(localStorage.getItem('steam.isonoe.net:prefs')!);
      delete prefs.currentAccount;
      localStorage.setItem('steam.isonoe.net:prefs', JSON.stringify(prefs));
    });
    await page.goto('/lists/wishlist?u=alice');
    await expect(rows(page)).toHaveCount(ALICE.wishlist!.length);
    // Hidden with no taste here; shown from Columns, it says what to open.
    await expect(page.getByRole('columnheader', { name: /Taste Fit/ })).toHaveCount(0);
    await page.getByRole('button', { name: 'Columns', exact: true }).click();
    await page
      .locator('.dt-dd')
      .getByRole('button', { name: /^Classification/ })
      .click();
    await page.locator('.dt-dd').getByRole('button', { name: 'Taste Fit' }).click();
    await page.keyboard.press('Escape');
    await expect(page.locator('.list-score-note')).toHaveText(
      "Taste Fit needs Alice's Owned list opened on this device",
    );
  },
);

test(
  'C1 edge: Tag Match averages the filtered tags, or with All takes the weakest',
  { tag: '@any-width' },
  async ({ page }) => {
    await asPlayer(page, ALICE);
    await page.goto('/lists/owned');
    await expect(rows(page)).toHaveCount(6);
    await filterColumn(page, 'Tags', 'tags');
    await page.getByRole('checkbox', { name: 'Action', exact: true }).click();
    await page.getByRole('checkbox', { name: 'Co-op', exact: true }).click();
    // Portal 2: Action 100%, Co-op 30%.
    await expect(row(page, 'Portal 2').getByRole('cell', { name: '65%' })).toBeVisible();
    const chip = page.locator('.dt-chip--filter', { hasText: 'Tags' });
    await expect(chip).toContainText('Action, Co-op');
    await page.getByRole('button', { name: 'All', exact: true }).click();
    await expect(row(page, 'Portal 2').getByRole('cell', { name: '30%' })).toBeVisible();
    // The chip tells All from Any.
    await expect(chip).toContainText('Action & Co-op');
  },
);

test(
  "C1 edge: a game looked up outside the list can't sort the list by similarity to it",
  { tag: '@any-width' },
  async ({ page }) => {
    await asPlayer(page, ALICE, { openCards: ['similar'] });
    await page.goto('/lists/owned');
    await expect(rows(page)).toHaveCount(6);
    await page.getByPlaceholder('Look up any game…').fill('apex');
    await page.getByRole('option', { name: /Apex Legends/ }).click();
    const similar = page.locator('#panel-section-similar');
    await expect(similar.locator('.panel-similar-item').first()).toBeVisible();
    await expect(similar.getByRole('button', { name: /Sort list by similarity/ })).toHaveCount(0);
  },
);

test(
  'C1 edge: a Tag Match range keeps the games strongly tagged, and goes with the tag filter',
  { tag: '@any-width' },
  async ({ page }) => {
    await asPlayer(page, ALICE, { openCards: ['tags'] });
    await page.goto('/lists/owned');
    await expect(rows(page)).toHaveCount(6);
    const coop = page.locator('.panel-tags').getByRole('button', { name: 'Co-op, tag', exact: true });
    await row(page, 'Portal 2').getByText('Portal 2').click();
    await coop.click();
    await expect(rows(page)).toHaveCount(4);
    await page.keyboard.press('Escape');
    await filterColumn(page, 'Tag Match', 'tagMatch');
    await page.getByRole('textbox', { name: 'Tag Match Min' }).fill('60');
    await expect(rows(page)).toHaveCount(3);
    await expect(row(page, 'Portal 2')).toHaveCount(0);
    await page.keyboard.press('Escape');
    await row(page, 'Valheim').getByText('Valheim').click();
    await coop.click();
    await expect(rows(page)).toHaveCount(6);
  },
);

test(
  "C1 edge: a comparison's Group Fit scores games for its least suited player",
  { tag: '@any-width' },
  async ({ page }) => {
    await asPlayer(page, ALICE);
    // 10 h on every game: Alice gets a profile; Bob's 4 games stay too few for one.
    await page.route('**/api/common-games', (route) => {
      const req = route.request();
      const body = JSON.parse(respond(req.method(), new URL(req.url()), req.postData()).body);
      for (const perPlayer of Object.values(body.playtime) as Record<string, number>[])
        for (const id of Object.keys(perPlayer)) perPlayer[id] = 600;
      return route.fulfill({ json: body });
    });
    await page.goto('/lists/compare?u=alice&u=bob');
    await expect(page.getByRole('columnheader', { name: /Group Fit/ })).toBeVisible();
    const fit = row(page, 'Valheim').locator('span[title^="Alice "]');
    await expect(fit).toHaveText(/^\d+% · Alice$/);
    await expect(fit).toHaveAttribute('title', /· Bob: too few games played to tell$/);
    await page.getByRole('button', { name: /^Group Fit options/ }).click();
    await expect(page.getByRole('dialog').getByRole('button', { name: 'Group by this column' })).toBeVisible();
    await page.keyboard.press('Escape');
    // Said once, by Players (the status line says it where Players doesn't show).
    const players = await openPlayers(page);
    await expect(playerLine(players, 'Bob')).toContainText('too few games played here for a profile');
  },
);

test('C6 edge: a comparison has a Played column per player', async ({ page }) => {
  await asPlayer(page, ALICE);
  await page.goto('/lists/compare?u=alice&u=bob');
  await expect(row(page, 'Portal 2')).toBeVisible();
  const headers = await page.locator('thead th').allInnerTexts();
  const col = (name: string) => headers.findIndex((h) => h.includes(name));
  expect(col('Played (h) · Alice')).toBeGreaterThan(-1);
  expect(col('Played (h) · Bob')).toBeGreaterThan(-1);
  const portal = row(page, 'Portal 2').locator('td');
  await expect(portal.nth(col('Played (h) · Alice'))).toHaveText('10.0');
  await expect(portal.nth(col('Played (h) · Bob'))).toHaveText('—');
});

// A comparison's Players section, opened: it starts folded on a phone.
async function openPlayers(page: Page): Promise<Locator> {
  const players = page.locator('.list-players');
  await expect(players.locator('summary')).toBeVisible();
  if (!(await players.evaluate((d: HTMLDetailsElement) => d.open))) await players.locator('summary').click();
  return players;
}

const playerLine = (players: Locator, name: string) =>
  players.getByRole('listitem').filter({ has: players.page().locator('.list-players-name', { hasText: name }) });

test("C7.2: Players shows each player's top tags and archetype, open on desktop, folded on a phone", async ({
  page,
}, testInfo) => {
  await page.goto('/lists/compare?u=dave&u=erin');
  const players = page.locator('.list-players');
  await expect(players.locator('summary')).toHaveText('Players · Dave & Erin share 2 of their top 10 tags');
  const phone = testInfo.project.name === 'phone';
  await expect(players).toHaveJSProperty('open', !phone);
  if (phone) await players.locator('summary').click();
  const dave = playerLine(players, 'Dave');
  const erin = playerLine(players, 'Erin');
  // Each card names the player's archetype.
  await expect(dave).toContainText('Story finisher');
  await expect(erin).toContainText('Co-op crew');
  const pvp = erin.getByRole('button', { name: 'PvP' });
  await pvp.click();
  await expect(pvp).toHaveAttribute('aria-pressed', 'true');
  await expect(row(page, 'Dead by Daylight')).toBeVisible();
  await expect(row(page, 'The Witcher 3: Wild Hunt')).toHaveCount(0);
});

test('C7 edge: at 768 px, the widest phone width, Players starts folded', { tag: '@any-width' }, async ({ page }) => {
  await page.setViewportSize({ width: 768, height: 900 });
  await page.goto('/lists/compare?u=dave&u=erin');
  const players = page.locator('.list-players');
  await expect(players.locator('summary')).toBeVisible();
  await expect(players).toHaveJSProperty('open', false);
});

test('C1 edge: Players says what each player has been playing lately, each game opening its panel', async ({
  page,
}) => {
  await page.goto('/lists/compare?u=dave&u=erin');
  const players = await openPlayers(page);
  const lately = playerLine(players, 'Erin').locator('.players-card-lately');
  await expect(lately.getByRole('button')).toHaveText(["Tom Clancy's Rainbow Six Siege 6h", 'Deep Rock Galactic 1.5h']);
  await expect(playerLine(players, 'Dave').locator('.players-card-lately')).toHaveCount(0); // nothing lately: no line
  await lately.getByRole('button', { name: /^Deep Rock Galactic/ }).click();
  await expect(page.locator('#panel-title')).toHaveText('Deep Rock Galactic');
  // The same hours, per player, as a column to sort by.
  await page.keyboard.press('Escape'); // the panel covers the page on a phone
  await page.getByRole('button', { name: 'Columns', exact: true }).click();
  await page
    .locator('.dt-dd')
    .getByRole('button', { name: /^Play Time & Dates/ })
    .click();
  await page.locator('.dt-dd').getByRole('button', { name: 'Last 2 weeks (h) · Erin' }).click();
  await page.keyboard.press('Escape');
  await expect(row(page, 'Deep Rock Galactic').getByRole('cell', { name: '1.5', exact: true })).toBeVisible();
});

test('C7.3-4: Players says how many top tags each pair shares, which, and the favourites they have in common', async ({
  page,
}) => {
  await page.goto('/lists/compare?u=dave&u=erin');
  const players = await openPlayers(page);
  await expect(players.locator('summary')).toHaveText('Players · Dave & Erin share 2 of their top 10 tags');
  await expect(playerLine(players, 'Dave').getByRole('button')).toHaveText(['Open World', 'Story Rich', 'RPG']);
  const common = players.locator('.players-ground-body').first().locator('.players-card-tags');
  await expect(common.getByRole('button')).toHaveText(['Action', 'FPS']);
  await players.getByRole('button', { name: 'Terraria' }).click();
  await expect(page.locator('#panel-title')).toHaveText('Terraria');
});

test('C7.5-6: Suggest to a player what another played a lot, closest to their taste, then open it', async ({
  page,
}) => {
  await asPlayer(page, DAVE);
  await page.goto('/lists/compare?u=dave&u=erin');
  const players = await openPlayers(page);
  // My account is Dave: the picker starts on Erin.
  const to = players.getByLabel('Suggest to');
  await expect(to).toHaveValue('1');
  const first = players.locator('.list-players-suggestions .players-game').first();
  await expect(first).toHaveText(/^Deep Rock Galactic\s*Dave 120h · owns it$/);
  await to.selectOption({ label: 'Dave' });
  await expect(players.locator('.list-players-suggestions .players-game').first()).toContainText(
    "Erin 90h · doesn't own it",
  );
  await players.getByRole('button', { name: 'Valheim' }).click();
  await expect(page.locator('#panel-title')).toHaveText('Valheim');
});

test("C7 edge: a player's tag filters a table that comes into view, even under an open Players on a phone", async ({
  page,
}) => {
  await page.goto('/lists/compare?u=dave&u=erin');
  const players = await openPlayers(page);
  const tag = playerLine(players, 'Erin').getByRole('button', { name: 'PvP' });
  await tag.click();
  await expect(row(page, 'Dead by Daylight')).toBeInViewport();
  // Pressed shows: the accent's edge and tint, as every filter chip.
  await expect(tag).toHaveAttribute('aria-pressed', 'true');
  await page.mouse.move(0, 0);
  await expect(tag).toHaveCSS('border-top-color', 'rgb(76, 194, 255)'); // --accent
  await expect(tag).toHaveCSS('background-color', 'color(srgb 0.298039 0.760784 1 / 0.12)');
});

test(
  "C7 edge: each player's line names their own tags once, those everyone shares under In common",
  { tag: '@any-width' },
  async ({ page }) => {
    await page.goto('/lists/compare?u=dave&u=erin');
    const players = await openPlayers(page);
    await expect(playerLine(players, 'Erin').locator('.players-card-tags').getByRole('button')).toHaveText([
      'PvP',
      'Horror',
      'Co-op',
    ]);
    await expect(players).not.toContainText('more than');
    const common = players.locator('.players-ground-body').first().locator('.players-card-tags');
    await expect(common.getByRole('button')).toHaveText(['Action', 'FPS']);
  },
);

test(
  'C7 edge: Suggest to starts on a player it can suggest to, not one without a profile',
  { tag: '@any-width' },
  async ({ page }) => {
    await page.goto('/lists/compare?u=alice&u=dave&u=erin');
    const players = await openPlayers(page);
    await expect(players.getByLabel('Suggest to')).toHaveValue('1'); // Dave: Alice has too few games played
    await expect(players.locator('.list-players-suggestions .players-game').first()).toBeVisible();
  },
);

test('C7 edge: a player without a profile is said once, in Players while it is open', async ({ page }) => {
  await page.goto('/lists/compare?u=alice&u=dave&u=erin');
  const players = await openPlayers(page);
  await expect(players).toContainText('too few games played here for a profile');
  await expect(page.locator('.list-score-note')).toHaveCount(0);
  // Folded (a phone's default), the status line says it again.
  await players.locator('summary').click();
  await expect(page.locator('.list-score-note')).toContainText('Group Fit leaves out Alice');
  // Intersect has no Players section: the status line says it.
  await page.goto('/lists/compare?u=alice&u=dave&u=erin&op=intersect');
  await expect(page.locator('.list-score-note')).toContainText('Group Fit leaves out Alice');
});

test(
  'C7 edge: a player whose top tags are all shared has none of their own, not In common again',
  { tag: '@any-width' },
  async ({ page }) => {
    // Bob, as a copy of Erin's library and hours.
    await page.route('**/api/common-games', async (route) => {
      const req = route.request();
      const post = req.postData() ?? '';
      if (!post.includes(BOB.steamid) && !post.includes('"bob"')) return route.fallback();
      const asErin = post.replaceAll(BOB.steamid, ERIN.steamid).replaceAll('"bob"', '"erin"');
      const body = JSON.parse(
        respond(req.method(), new URL(req.url()), asErin).body.replaceAll(ERIN.steamid, BOB.steamid),
      );
      body.players[0].personaname = 'Bob';
      return route.fulfill({ json: body });
    });
    await page.goto('/lists/compare?u=bob&u=erin');
    const players = await openPlayers(page);
    await expect(playerLine(players, 'Bob').locator('.players-card-tags').getByRole('button')).toHaveCount(0);
    await expect(playerLine(players, 'Bob')).toContainText('no tags of their own');
  },
);

test(
  'C7 edge: Intersect offers to switch back, since tastes need whole libraries',
  { tag: '@any-width' },
  async ({ page }) => {
    await page.goto('/lists/compare?u=dave&u=erin&op=intersect');
    await expect(rows(page)).toHaveCount(3);
    const switchBack = page.getByRole('link', { name: 'Switch to Grouped by membership' });
    await expect(switchBack).toHaveAttribute('href', /^\/lists\/compare\?u=[^&]+&u=[^&]+$/);
    await switchBack.click();
    await expect(page.locator('.list-players summary')).toHaveText(
      'Players · Dave & Erin share 2 of their top 10 tags',
    );
  },
);

test('C7 edge: a player with too few games played says so', { tag: '@any-width' }, async ({ page }) => {
  await page.goto('/lists/compare?u=alice&u=dave');
  const players = await openPlayers(page);
  await expect(playerLine(players, 'Alice')).toContainText('too few games played here for a profile');
});

// The presentation window, which P opens.
async function startPresenting(page: Page) {
  const popup = page.waitForEvent('popup');
  await page.keyboard.press('p');
  return popup;
}

// The remote's picture, in the nav or a preview: the live lightbox, which the TV follows.
async function goLive(page: Page) {
  const lightbox = page.locator('#screenshot-lightbox');
  const open = (await lightbox.getAttribute('open')) !== null;
  const picture = (open ? lightbox : page.getByRole('banner')).getByRole('button', { name: "Open what's on the TV" });
  await picture.click();
  await expect(lightbox.locator('.lb-live')).toContainText('Live on TV');
}

// Where the lightbox's own trailer is, not the TV's.
const localTrailer = (page: Page) =>
  page.locator('#screenshot-lightbox video').evaluate((v: HTMLVideoElement) => ({
    t: Math.round(v.currentTime),
    paused: v.paused,
    muted: v.muted,
  }));

// Says something to the TV as the main window would (for what no control sends yet).
async function tellTv(page: Page, body: Record<string, unknown>) {
  await page.evaluate(
    ([name, body]) => {
      const main = sessionStorage.getItem('playshelf-presentation-main');
      const channel = new BroadcastChannel(name as string);
      channel.postMessage({ main, ...(body as object) });
      channel.close();
    },
    [PRESENTATION_CHANNEL, body] as const,
  );
}

// Says something to the main window as the TV would (a message its page can't be made to send).
async function tellMain(shown: Page, body: Record<string, unknown>) {
  await shown.evaluate(
    ([name, body]) => {
      const channel = new BroadcastChannel(name as string);
      channel.postMessage({ main: new URLSearchParams(location.search).get('main'), ...(body as object) });
      channel.close();
    },
    [PRESENTATION_CHANNEL, body] as const,
  );
}

// The media main sent the TV, in order (the TV's own log: `hookPresentation`).
async function sentOnAir(shown: Page) {
  return shown.evaluate(() =>
    (window as unknown as { presTest: PresTest }).presTest.heard
      .filter((m) => m.type === 'onAir')
      .map((m) => m.onAir as { appid: number; item: { shotId: string } }),
  );
}
// The lightbox's still drawn among all its game's media: not loading alone holds before they arrive.
async function stillShown(page: Page, status: string) {
  const lb = page.locator('#screenshot-lightbox');
  await expect(lb.locator('.lb-status')).toContainText(status);
  await expect(lb).not.toHaveClass(/lb--loading/);
}

async function sentShots(shown: Page) {
  return (await sentOnAir(shown)).map((m) => m.item.shotId);
}

// Keys pressed in one task, quicker than any settle delay: on the lightbox's surface, as the keyboard would.
async function stepsAtOnce(page: Page, keys: string[]) {
  await page.evaluate((keys) => {
    const surface = document.querySelector('#screenshot-lightbox .lb-surface')!;
    for (const key of keys)
      surface.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
  }, keys);
}

// What the TV last reported of its trailer.
async function lastPlayback(shown: Page) {
  return shown.evaluate(
    () => (window as unknown as { presTest: PresTest }).presTest.heard.findLast((m) => m.type === 'playback')?.playback,
  );
}

test.describe(() => {
  test.beforeEach(({}, testInfo) => {
    test.skip(testInfo.project.name === 'phone', 'a second screen is a desktop setup');
  });

  test('C8.1-4,7-8: the presentation window shows only what is presented, stays fullscreen, and stops from the nav', async ({
    page,
  }) => {
    await page.goto('/game/1145360');
    await expect(page.locator('#panel-title')).toHaveText('Hades');
    const shown = await startPresenting(page);
    await expect(shown.locator('.pres-caption-name')).toHaveText('Hades');
    const chip = page.getByRole('banner').locator('.present-chip');
    await expect(chip).toContainText('Hades');
    // Chromium 159 grants fullscreen only to a focused window, and a headless popup opens unfocused. Remove once https://github.com/microsoft/playwright/issues/44288 is fixed
    await shown.bringToFront();
    await shown.keyboard.press('f');
    await expect.poll(() => shown.evaluate(() => !!document.fullscreenElement)).toBe(true);

    await page.getByPlaceholder('Look up any game…').fill('Portal 2');
    await page.locator('.game-search-result', { hasText: 'Portal 2' }).first().click();
    await expect(page.locator('#panel-title')).toHaveText('Portal 2');
    await expect(shown.locator('.pres-caption-name')).toHaveText('Hades');

    await page.getByRole('button', { name: 'More actions' }).click();
    await page.getByRole('button', { name: 'Present on second screen' }).click();
    await expect(shown.locator('.pres-caption-name')).toHaveText('Portal 2');
    await expect(chip).toContainText('Portal 2');
    expect(await shown.evaluate(() => !!document.fullscreenElement)).toBe(true);

    const closed = shown.waitForEvent('close');
    await chip.getByRole('button', { name: 'Stop presenting' }).click();
    await closed;
    await expect(chip).toBeHidden();
  });

  test('C8 edge: a desktop window narrowed while presenting keeps Present and the chip that stops it', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 700, height: 800 });
    await page.goto('/game/1145360');
    await expect(page.locator('#panel-title')).toHaveText('Hades');
    await page.getByRole('button', { name: 'More actions' }).click();
    await expect(page.getByRole('button', { name: 'Present on second screen' })).toBeVisible();
    await page.keyboard.press('Escape'); // the menu first
    const shown = await startPresenting(page);
    await page.keyboard.press('Escape'); // this narrow, the panel covers the nav, as everywhere in the app
    const chip = page.getByRole('banner').locator('.present-chip');
    await expect(chip).toBeVisible();
    // Compact: the item and the picture go first, Stop always stays.
    await expect(chip.locator('.present-chip-item')).toBeHidden();
    await expect(chip.locator('.present-chip-thumb')).toBeHidden();
    const closed = shown.waitForEvent('close');
    await chip.getByRole('button', { name: 'Stop presenting' }).click();
    await closed;
  });

  test('C8 edge: the TV survives a reload of the main window, and an occluded TV its throttled silence', async ({
    page,
  }) => {
    await page.clock.install(); // the main window's: its checks decide whether the TV is forgotten
    await hookPresentation(page, { occludable: true });
    await page.goto('/game/1145360');
    await expect(page.locator('#panel-title')).toHaveText('Hades');
    const shown = await startPresenting(page);
    const chip = page.getByRole('banner').locator('.present-chip');
    await expect(chip).toContainText('Hades');
    // The TV up first: one reloaded before it has what to show has nothing to tell the reloaded main window.
    await expect(shown.locator('.pres-caption-name')).toHaveText('Hades');
    // A reload says bye then main again: the TV stays.
    await page.reload();
    await expect(chip).toContainText('Hades');
    // Without the TV's handle (lost in the reload), main goes by its beats: an occluded TV beats about once a minute.
    await shown.evaluate(() => (window as unknown as { presTest: PresTest }).presTest.hide());
    await page.clock.runFor(60_000);
    await expect(chip).toContainText('Hades');
    await page.clock.runFor(120_000); // past 2.5 min of silence: gone after all
    await expect(chip).toBeHidden();
  });

  test('C8 edge: a blocked pop-up is announced', async ({ page }) => {
    await page.addInitScript(() => (window.open = () => null));
    await page.goto('/game/1145360');
    await expect(page.locator('#panel-title')).toHaveText('Hades');
    await page.keyboard.press('p');
    await expect(
      page.locator('[role="status"]', { hasText: 'Allow pop-ups for this site to present.' }),
    ).toBeAttached();
    await expect(page.getByRole('banner').locator('.present-chip')).toHaveCount(0);
  });

  test('C8.5: the nav chip plays, pauses, mutes and replays the TV, and shows how it goes', async ({ page }) => {
    await hookPresentation(page, { fakePlayback: true, neverActivated: true });
    await mockApi(page, { states: ['playable-trailers'] });
    await page.goto('/game/1145360');
    await page.getByRole('button', { name: 'Trailer 1 of 1' }).click();
    const shown = await startPresenting(page);
    const tv = shown.locator('video.pres-media');
    const chip = page.getByRole('group', { name: /^Presenting Hades, Trailer 1 of 1/ });
    await expect(chip).toContainText('Trailer 1 / 1');
    await expect(chip.locator('.present-chip-thumb')).toBeVisible();
    const status = page.locator('[role="status"]', { hasText: 'Presenting Hades, Trailer 1 of 1' });
    await expect(status).toBeAttached();

    await chip.getByRole('button', { name: 'Pause the TV' }).click();
    await expect(tv).toHaveJSProperty('paused', true);
    await chip.getByRole('button', { name: 'Play on the TV' }).click();
    await expect(tv).toHaveJSProperty('paused', false);

    await chip.getByRole('button', { name: 'Mute the TV' }).click();
    await expect(tv).toHaveJSProperty('muted', true);
    // Unmuted before a click there, Chrome would pause it: the TV waits, and the chip says why.
    await chip.getByRole('button', { name: 'Unmute the TV' }).click();
    const waiting = chip.getByRole('button', { name: 'Unmute the TV' });
    await expect(waiting).toHaveAttribute('aria-disabled', 'true');
    await expect(waiting).toHaveAttribute('title', 'Click the TV for sound');
    await waiting.dispatchEvent('click'); // says why, sends nothing (Playwright won't press an aria-disabled button)
    await expect(page.locator('[role="status"]', { hasText: 'Click the TV for sound' })).toBeAttached();
    expect(await tv.evaluate((v: HTMLVideoElement) => v.muted)).toBe(true);
    await shown.locator('.pres').click();
    await expect(chip.getByRole('button', { name: 'Mute the TV' })).toBeVisible();

    // Ended (pause, then ended, as browsers do): replay from the chip.
    await tv.evaluate(async (v: HTMLVideoElement) => {
      v.pause();
      await new Promise((resolve) => setTimeout(resolve));
      Object.defineProperty(v, 'ended', { configurable: true, get: () => true });
      v.dispatchEvent(new Event('ended'));
    });
    await chip.getByRole('button', { name: 'Replay on the TV' }).click();
    await expect.poll(() => tv.evaluate((v: HTMLVideoElement) => v.currentTime === 0 && !v.paused)).toBe(true);
  });

  test("C8 edge: the host's mute holds from one media to the next on the TV", async ({ page }) => {
    await hookPresentation(page, { fakePlayback: true });
    await mockApi(page, { states: ['playable-trailers'] });
    await page.goto('/game/1145360');
    await page.getByRole('button', { name: 'Trailer 1 of 1' }).click();
    const shown = await startPresenting(page);
    await shown.locator('.pres').click(); // sound and fullscreen
    const chip = page.getByRole('group', { name: /^Presenting Hades/ });
    await chip.getByRole('button', { name: 'Mute the TV' }).click();
    const tv = shown.locator('video.pres-media');
    await expect(tv).toHaveJSProperty('muted', true);
    // A screenshot, then the trailer again: still muted.
    await page.getByRole('button', { name: 'Screenshot 1 of 3' }).click();
    await page.keyboard.press('p');
    await expect(shown.locator('img.pres-media')).toHaveAttribute('src', /Screenshot%201/);
    await page.getByRole('button', { name: 'Trailer 1 of 1' }).click();
    await page.keyboard.press('p');
    await expect.poll(() => tv.evaluate((v: HTMLVideoElement) => !v.hidden && !v.paused)).toBe(true);
    expect(await tv.evaluate((v: HTMLVideoElement) => v.muted)).toBe(true);
    await expect(chip.getByRole('button', { name: 'Unmute the TV' })).toBeVisible();
    // A click in the room doesn't undo it either.
    await shown.locator('.pres').click();
    expect(await tv.evaluate((v: HTMLVideoElement) => v.muted)).toBe(true);
  });

  test('C8 edge: Space and M on the focused chip pause and mute the TV, without scrolling the page', async ({
    page,
  }) => {
    await hookPresentation(page, { fakePlayback: true });
    await mockApi(page, { states: ['playable-trailers'] });
    await page.goto('/game/1145360');
    await page.getByRole('button', { name: 'Trailer 1 of 1' }).click();
    const shown = await startPresenting(page);
    const tv = shown.locator('video.pres-media');
    await expect(tv).toHaveJSProperty('paused', false);
    const chip = page.getByRole('group', { name: /^Presenting Hades/ });
    await chip.focus();
    const scroll = () => page.evaluate(() => [scrollY, document.querySelector('.app-scroll')?.scrollTop ?? 0]);
    const before = await scroll();
    await page.keyboard.press(' ');
    await expect(tv).toHaveJSProperty('paused', true);
    expect(await scroll()).toEqual(before);
    await page.keyboard.press('m');
    await expect(tv).toHaveJSProperty('muted', true);
  });

  test("C8.5: the nav chip steps the TV through its game's media, the panel staying where it was", async ({ page }) => {
    await hookPresentation(page, { fakePlayback: true });
    await mockApi(page, { states: ['playable-trailers'] });
    await page.goto('/game/1145360');
    await page.getByRole('button', { name: 'Screenshot 1 of 3' }).click();
    const shown = await startPresenting(page);
    await expect(shown.locator('.pres-caption-name')).toHaveText('Hades');
    await page.getByPlaceholder('Look up any game…').fill('Portal 2');
    await page.locator('.game-search-result', { hasText: 'Portal 2' }).first().click();
    await expect(page.locator('#panel-title')).toHaveText('Portal 2');

    const chip = page.getByRole('group', { name: /^Presenting Hades/ });
    const next = chip.getByRole('button', { name: 'Next media on the TV' });
    await next.click();
    await expect(chip).toContainText('Screenshot 2 / 3');
    await expect(shown.locator('img.pres-media')).toHaveAttribute('src', /Screenshot%202/);
    // Onto a trailer, whose own buttons appear: ‹ stays under the pointer.
    const previous = chip.getByRole('button', { name: 'Previous media on the TV' });
    await previous.click();
    const before = await previous.boundingBox();
    await previous.click();
    await expect(chip).toContainText('Trailer 1 / 1');
    await expect(chip.getByRole('button', { name: 'Mute the TV' })).toBeVisible();
    expect(Math.abs((await previous.boundingBox())!.x - before!.x)).toBeLessThan(1);

    // The keys on the focused chip step the TV, not the panel's own media.
    const hero = page.locator('#panel-hero img').first();
    const heroSrc = await hero.getAttribute('src');
    await chip.focus();
    await page.keyboard.press('ArrowRight');
    await expect(chip).toContainText('Screenshot 1 / 3');
    expect(await hero.getAttribute('src')).toBe(heroSrc);
    await expect(page.locator('#panel-title')).toHaveText('Portal 2');
    await expect(page.locator('#screenshot-lightbox')).not.toHaveAttribute('open');

    // A reloaded main window steps them still, though it no longer has the game.
    await page.reload();
    await next.click();
    await expect(chip).toContainText('Screenshot 2 / 3');
  });

  // A trailer of Hades on the TV, playing at 0:30 of 1:30, presented from the panel.
  async function trailerOnTv(page: Page) {
    await page.setViewportSize({ width: 1700, height: 900 }); // room for the chip's seek bar beside the panel
    await hookPresentation(page, { fakePlayback: true });
    await mockApi(page, { states: ['playable-trailers'] });
    await page.goto('/game/1145360');
    await page.getByRole('button', { name: 'Trailer 1 of 1' }).click();
    const shown = await startPresenting(page);
    const tv = shown.locator('video.pres-media');
    await expect(tv).toHaveJSProperty('paused', false);
    await tv.evaluate((v: HTMLVideoElement) => (v.currentTime = 30));
    return { shown, tv };
  }

  // The TV's last report again, changed: a state its fake trailer can't get into.
  async function reportAs(shown: Page, change: Record<string, unknown>) {
    const last = await lastPlayback(shown);
    await tellMain(shown, { type: 'playback', playback: { ...(last as object), ...change } });
  }

  test("C8.5: the chip's seek bar moves the TV's trailer, the panel staying put", async ({ page }) => {
    const { tv } = await trailerOnTv(page);
    await page.getByRole('button', { name: 'Screenshot 1 of 3' }).click();
    const hero = page.locator('#panel-hero img').first();
    const heroSrc = await hero.getAttribute('src');
    const chip = page.getByRole('group', { name: /^Presenting Hades/ });
    const bar = chip.getByRole('slider', { name: 'Seek on the TV' });
    await expect(bar).toHaveAttribute('aria-valuetext', /^0:3\d of 1:30$/);
    const box = await visibleBox(bar);
    await page.mouse.move(box.x + box.width * 0.4, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width * 0.8, box.y + box.height / 2, { steps: 5 });
    // Dragged: its own time, the TV's untouched until let go.
    await expect(bar).toHaveAttribute('aria-valuetext', /^1:1\d of 1:30$/);
    expect(await tv.evaluate((v: HTMLVideoElement) => v.currentTime)).toBe(30);
    await page.mouse.up();
    await expect.poll(() => tv.evaluate((v: HTMLVideoElement) => Math.round(v.currentTime / 9))).toBe(8); // ≈ 72 s of 90
    await expect(chip.locator('.present-chip-time').first()).toHaveText(/^1:1\d$/);
    expect(await hero.getAttribute('src')).toBe(heroSrc);
    await expect(page.locator('#screenshot-lightbox')).not.toHaveAttribute('open');

    // On the chip itself, Shift+←/→ seek; ←/→ alone still step its media.
    await tv.evaluate((v: HTMLVideoElement) => (v.currentTime = 30));
    await chip.focus();
    await page.keyboard.press('Shift+ArrowRight');
    await expect(tv).toHaveJSProperty('currentTime', 35);
    await page.keyboard.press('Shift+ArrowLeft');
    await expect(tv).toHaveJSProperty('currentTime', 30);
    expect(await hero.getAttribute('src')).toBe(heroSrc);
    await expect(chip).toContainText('Trailer 1 / 1');
  });

  test("C8 edge: no seek bar before the trailer's length is known, once it failed, or in a narrow nav", async ({
    page,
  }) => {
    const { shown } = await trailerOnTv(page);
    const chip = page.getByRole('group', { name: /^Presenting Hades/ });
    const bar = chip.getByRole('slider', { name: 'Seek on the TV' });
    await expect(bar).toBeVisible();
    await reportAs(shown, { dur: 0 });
    await expect(bar).toBeHidden();
    await reportAs(shown, { dur: 90, failed: false });
    await expect(bar).toBeVisible();
    await reportAs(shown, { failed: true });
    await expect(chip.getByRole('button', { name: 'Retry' })).toBeVisible();
    await expect(bar).toBeHidden();
    await reportAs(shown, { dur: 90, failed: false });
    await expect(bar).toBeVisible();
    await page.setViewportSize({ width: 1440, height: 900 }); // narrow beside the open panel, wide once it's closed
    await expect(bar).toBeHidden();
    await page.getByRole('button', { name: 'Close', exact: true }).click();
    await expect(bar).toBeVisible();
    await page.setViewportSize({ width: 1250, height: 800 });
    await expect(bar).toBeHidden();
    await expect(chip.getByRole('button', { name: 'Pause the TV' })).toBeVisible();
  });

  test("C8 edge: a right press on a TV seek bar, the remote's or the live lightbox's, holds nothing", async ({
    page,
  }) => {
    const { tv } = await trailerOnTv(page);
    const rightPress = async (bar: Locator) => {
      const box = await visibleBox(bar);
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
      await page.mouse.down({ button: 'right' }); // let go in its menu: no pointerup comes
    };
    const bar = page.getByRole('slider', { name: 'Seek on the TV' });
    await expect(bar).toHaveAttribute('aria-valuetext', /^0:3/);
    await rightPress(bar);
    await tv.evaluate((v: HTMLVideoElement) => (v.currentTime = 60));
    await expect(bar).toHaveAttribute('aria-valuetext', /^1:0/);
    await page.mouse.up({ button: 'right' });

    await goLive(page);
    const live = page.locator('#screenshot-lightbox');
    const time = live.locator('.lb-vc-time');
    await expect(time).toHaveText(/^1:0/);
    await rightPress(live.locator('.lb-vc-scrub'));
    await tv.evaluate((v: HTMLVideoElement) => (v.currentTime = 30));
    await expect(time).toHaveText(/^0:3/);
  });

  test('C8 edge: every key of the seek bar stays on it', async ({ page }) => {
    await asPlayer(page, ALICE, { recentGames: [620, 1145360, 892970] }); // games ↑/↓ would step to
    const { tv } = await trailerOnTv(page);
    const chip = page.getByRole('group', { name: /^Presenting Hades/ });
    const bar = chip.getByRole('slider', { name: 'Seek on the TV' });
    const at = () => tv.evaluate((v: HTMLVideoElement) => v.currentTime);
    await bar.focus();
    await page.evaluate(() => {
      const w = window as unknown as { leaked: string[] };
      w.leaked = [];
      document.addEventListener('keydown', (e) => w.leaked.push(e.key));
    });
    for (const [key, time] of [
      ['ArrowRight', 35],
      ['ArrowLeft', 30],
      ['ArrowUp', 30],
      ['ArrowDown', 30],
      ['PageUp', 39],
      ['PageDown', 30],
      ['Home', 0],
      ['End', 90],
    ] as const) {
      await page.keyboard.press(key);
      await expect.poll(at, key).toBe(time);
    }
    expect(await page.evaluate(() => (window as unknown as { leaked: string[] }).leaked)).toEqual([]);
    await expect(page.locator('#panel-title')).toHaveText('Hades');
    await expect(chip).toContainText('Trailer 1 / 1');
    await expect(bar).toBeFocused();
  });

  // The lightbox previewing Hades' first screenshot, its trailer playing on the TV at 0:30 of 1:30.
  async function previewOverTrailer(page: Page) {
    await fakePlayback(page);
    await hookPresentation(page, { fakePlayback: true });
    await mockApi(page, { states: ['playable-trailers'] });
    await page.goto('/game/1145360?shot=v1');
    const lightbox = page.locator('#screenshot-lightbox');
    await expect(lightbox.locator('.lb-caption-text')).toHaveText('Hades'); // opened: P is now the lightbox's
    const shown = await startPresenting(page);
    const tv = shown.locator('video.pres-media');
    await expect(tv).toHaveJSProperty('paused', false);
    await tv.evaluate((v: HTMLVideoElement) => (v.currentTime = 30));
    await page.keyboard.press('ArrowRight');
    await expect(lightbox.locator('.lb-counter-n')).toHaveText('3 / 5');
    const remote = lightbox.getByRole('group', { name: /^Presenting Hades/ });
    await expect(remote.getByRole('slider', { name: 'Seek on the TV' })).toBeVisible();
    return { lightbox, remote, shown, tv, counter: lightbox.locator('.lb-counter-n') };
  }

  test("C8.5: the lightbox's remote pauses, seeks and steps the TV without moving the lightbox", async ({ page }) => {
    const { lightbox, remote, shown, tv, counter } = await previewOverTrailer(page);
    await expect(remote).toContainText('On TV · Trailer 1 / 1');
    // Docked: the picture ends above it.
    const dock = await visibleBox(remote);
    expect(dock.y + dock.height).toBe(page.viewportSize()!.height);
    const picture = await visibleBox(lightbox.locator('.lb-img'));
    expect(picture.y + picture.height).toBeLessThanOrEqual(dock.y);

    await remote.getByRole('button', { name: 'Pause the TV' }).click();
    await expect(tv).toHaveJSProperty('paused', true);
    const box = await visibleBox(remote.getByRole('slider', { name: 'Seek on the TV' }));
    await page.mouse.move(box.x + box.width * 0.4, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width * 0.8, box.y + box.height / 2, { steps: 5 });
    await page.mouse.up();
    await expect.poll(() => tv.evaluate((v: HTMLVideoElement) => Math.round(v.currentTime / 9))).toBe(8); // ≈ 72 s of 90
    await remote.getByRole('button', { name: 'Next media on the TV' }).click();
    await expect(remote).toContainText('On TV · Screenshot 1 / 3');
    await expect(shown.locator('img.pres-media')).toHaveAttribute('src', /Screenshot%201/);
    // Said by the lightbox: the shell's status line is inert under it.
    await expect(lightbox.locator('.lb-status')).toHaveText('Presenting Hades, Screenshot 1 of 3');
    // A sideways wheel or swipe on it steps nothing.
    await page.mouse.wheel(120, 0);
    await remote.evaluate((el) => {
      const at = (x: number) =>
        new Touch({ identifier: 1, target: el, clientX: x, clientY: el.getBoundingClientRect().top + 9 });
      const fire = (type: string, x: number, touches: Touch[]) =>
        el.dispatchEvent(
          new TouchEvent(type, {
            bubbles: true,
            cancelable: true,
            touches,
            changedTouches: [at(x)],
            targetTouches: [],
          }),
        );
      fire('touchstart', 700, [at(700)]);
      for (const x of [600, 400, 200]) fire('touchmove', x, [at(x)]);
      fire('touchend', 200, []);
    });
    await expect(counter).toHaveText('3 / 5');
    await expect(page).toHaveURL(/shot=s1/);

    await remote.getByRole('button', { name: 'Stop presenting' }).click();
    await expect(remote).toHaveCount(0);
    await expect(lightbox.locator('.lb-status')).toHaveText('Stopped presenting');
    await expect(lightbox).toHaveAttribute('open');
    await page.keyboard.press('ArrowRight');
    await expect(counter).toHaveText('4 / 5');
  });

  test("C8 edge: after a click on the remote's pause or its bar, an arrow steps the preview only", async ({ page }) => {
    const { remote, shown, tv, counter } = await previewOverTrailer(page);
    await remote.getByRole('button', { name: 'Pause the TV' }).click();
    await expect(tv).toHaveJSProperty('paused', true);
    await page.keyboard.press('ArrowRight');
    await expect(counter).toHaveText('4 / 5');
    const bar = remote.getByRole('slider', { name: 'Seek on the TV' });
    await bar.click(); // its middle
    await expect.poll(() => tv.evaluate((v: HTMLVideoElement) => Math.round(v.currentTime))).toBe(45);
    await expect(bar).not.toBeFocused();
    await page.keyboard.press('ArrowRight');
    await expect(counter).toHaveText('5 / 5');
    expect(await tv.evaluate((v: HTMLVideoElement) => Math.round(v.currentTime))).toBe(45);
    expect(await sentShots(shown)).toEqual(['v1']);
  });

  test('C8 edge: with keyboard focus on the remote, Space, M and arrows reach the TV only', async ({ page }) => {
    const { lightbox, remote, tv, counter } = await previewOverTrailer(page);
    await page.keyboard.press('ArrowLeft'); // the preview's own trailer: Space or M would pause or mute it
    await expect(counter).toHaveText('2 / 5');
    await expect(lightbox.locator('video')).toHaveJSProperty('paused', false);
    const local = await localTrailer(page);
    await remote.focus();
    await page.keyboard.press(' ');
    await expect(tv).toHaveJSProperty('paused', true);
    await page.keyboard.press('m');
    await expect(tv).toHaveJSProperty('muted', true);
    await page.keyboard.press('Shift+ArrowRight');
    await expect(tv).toHaveJSProperty('currentTime', 35);
    // From a button: K and the arrows still the TV's, Space the button's own press.
    const mute = remote.getByRole('button', { name: 'Unmute the TV' });
    await mute.focus();
    await page.keyboard.press('k');
    await expect(tv).toHaveJSProperty('paused', false);
    await page.keyboard.press('ArrowRight');
    await expect(remote).toContainText('On TV · Screenshot 1 / 3');
    // The mute button went with the trailer: the remote keeps the focus, and the keys.
    await expect(remote).toBeFocused();
    await page.keyboard.press(' '); // a picture: nothing to play, there or here
    await page.keyboard.press('ArrowRight');
    await expect(remote).toContainText('On TV · Screenshot 2 / 3');
    await expect(counter).toHaveText('2 / 5');
    expect(await localTrailer(page)).toEqual(local);
    // Stopped from the keyboard, the lightbox has the focus back.
    await remote.getByRole('button', { name: 'Stop presenting' }).press('Enter');
    await expect(remote).toHaveCount(0);
    await expect(lightbox.locator('.lb-surface')).toBeFocused();
  });

  test('C8 edge: Tab goes round the lightbox through the remote', async ({ page }) => {
    const { lightbox, remote } = await previewOverTrailer(page);
    const stop = remote.getByRole('button', { name: 'Stop presenting' });
    const first = lightbox.getByRole('button', { name: 'Previous screenshot' });
    await first.focus();
    await page.keyboard.press('Shift+Tab');
    await expect(stop).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(first).toBeFocused();
    const passed: string[] = [];
    while (!(await stop.evaluate((el) => el === document.activeElement)) && passed.length < 30) {
      await page.keyboard.press('Tab');
      passed.push(
        await page.evaluate(() => {
          const el = document.activeElement!;
          return el.closest('#screenshot-lightbox') ? (el.getAttribute('aria-label') ?? '') : 'outside';
        }),
      );
    }
    expect(passed).not.toContain('outside');
    expect(passed).toEqual(
      expect.arrayContaining([
        'Presenting Hades, Trailer 1 of 1',
        'Pause the TV',
        'Seek on the TV',
        'Next media on the TV',
      ]),
    );
  });

  test('C8 edge: nothing presented, no remote', async ({ page }) => {
    await page.goto('/game/1145360?shot=s1');
    const lightbox = page.locator('#screenshot-lightbox');
    await expect(lightbox.locator('.lb-caption-text')).toHaveText('Hades');
    await expect(lightbox.locator('.present-chip')).toHaveCount(0);
    const bottom = () =>
      lightbox.locator('.lb-stage').evaluate((el) => innerHeight - el.getBoundingClientRect().bottom);
    expect(await bottom()).toBe(0);
    const shown = await startPresenting(page);
    await expect(shown.locator('.pres-caption-name')).toHaveText('Hades');
    await expect(lightbox.locator('.present-chip')).toBeVisible();
    expect(await bottom()).toBe(56);
    await shown.close(); // the 2 s bye grace
    await expect(lightbox.locator('.present-chip')).toHaveCount(0);
    expect(await bottom()).toBe(0);
  });

  test('C8 edge: P on what failed on the TV tries it again', async ({ page }) => {
    await mockApi(page, { states: ['slow-media'] });
    let broken = true;
    await page
      .context()
      .route('**/api/mock-media/**?full', (route) => (broken ? route.fulfill({ status: 500 }) : route.fallback()));
    await page.goto('/game/1145360');
    await expect(page.locator('#panel-title')).toHaveText('Hades');
    await page.getByRole('button', { name: 'Screenshot 1 of 3' }).click();
    const shown = await startPresenting(page);
    await expect(shown.getByRole('alert')).toBeVisible();
    broken = false;
    await page.keyboard.press('p');
    await expect(shown.getByRole('alert')).toHaveCount(0);
  });

  test('C8 edge: a picture the TV failed to load shows on the chip, which retries it', async ({ page }) => {
    await mockApi(page, { states: ['slow-media'] }); // media from /api/mock-media, so one can fail
    let broken = true;
    await page
      .context()
      .route('**/api/mock-media/**?full', (route) => (broken ? route.fulfill({ status: 500 }) : route.fallback()));
    await page.goto('/game/1145360');
    await expect(page.locator('#panel-title')).toHaveText('Hades');
    await page.getByRole('button', { name: 'Screenshot 1 of 3' }).click();
    const shown = await startPresenting(page);
    const chip = page.getByRole('group', { name: /^Presenting Hades/ });
    await expect(chip.getByRole('img', { name: "Couldn't load on the TV" })).toBeVisible();
    broken = false;
    await chip.getByRole('button', { name: 'Retry' }).click();
    await expect(shown.getByRole('alert')).toHaveCount(0);
    await expect(chip.locator('.present-chip-thumb')).toBeVisible();
  });

  test('C8 edge: P again on a picture the TV failed to load loads it, the spinner going', async ({ page }) => {
    await mockApi(page, { states: ['slow-media'] }); // media from /api/mock-media, so one can fail
    let broken = true;
    await page
      .context()
      .route('**/api/mock-media/**?full', (route) => (broken ? route.fulfill({ status: 500 }) : route.fallback()));
    await page.goto('/game/1145360');
    await expect(page.locator('#panel-title')).toHaveText('Hades');
    await page.getByRole('button', { name: 'Screenshot 1 of 3' }).click();
    const shown = await startPresenting(page);
    await expect(shown.getByRole('alert')).toBeVisible();
    broken = false;
    await page.keyboard.press('p');
    await expect(shown.getByRole('alert')).toHaveCount(0);
    await expect(shown.locator('img.pres-media')).toHaveAttribute('src', /full/);
    await expect(shown.locator('.pres')).not.toHaveClass(/pres--loading/);
  });

  test('C8 edge: the panel says which of its media is on the TV', async ({ page }) => {
    await page.goto('/game/1145360');
    await expect(page.locator('#panel-title')).toHaveText('Hades');
    await startPresenting(page);
    const more = page.getByRole('button', { name: 'More actions' });
    await more.click();
    // Present turns into its stop while the hero's media is on the TV.
    const onTv = page.locator('#game-panel').getByRole('button', { name: 'Stop presenting', exact: true });
    await expect(onTv).toHaveClass(/panel-present-btn--on/);
    await expect(page.locator('.panel-hero-present')).toHaveText('On TV');
    await page.getByRole('button', { name: 'Screenshot 1 of 3' }).click(); // another item, not presented
    await more.click();
    await expect(page.getByRole('button', { name: 'Present on second screen' })).not.toHaveClass(
      /panel-present-btn--on/,
    );
    await expect(page.locator('.panel-hero-present')).toHaveText('Present');
  });

  test("C8: the hero's Present button does as P with the mouse, never opening the lightbox", async ({ page }) => {
    await hookPresentation(page, {});
    await page.goto('/game/1145360');
    await expect(page.locator('#panel-title')).toHaveText('Hades');
    const button = page.locator('.panel-hero-present');
    await expect(button).toHaveCSS('opacity', '0'); // nothing over the picture until it's hovered
    await page.locator('.panel-hero-main').hover();
    await expect(button).toHaveCSS('opacity', '1');
    const popup = page.waitForEvent('popup');
    await button.dblclick(); // the second click lands on "On TV"
    const shown = await popup;
    await expect(button).toHaveText('On TV');
    await page.getByRole('button', { name: 'Screenshot 1 of 3' }).click();
    await expect(button).toHaveText('Present');
    await button.click();
    await expect(button).toHaveText('On TV');
    await expect(shown.locator('img.pres-media')).toHaveAttribute('src', /Screenshot%201/);
    await expect(page.locator('#screenshot-lightbox')).not.toHaveAttribute('open');
  });

  test("C8 edge: the keyboard's play/pause key pauses the TV's trailer from anywhere, and resumes it", async ({
    page,
  }) => {
    await hookPresentation(page, { fakePlayback: true, mediaKeys: true });
    await mockApi(page, { states: ['playable-trailers'] });
    await page.goto('/game/1145360');
    await page.getByRole('button', { name: 'Trailer 1 of 1' }).click();
    const shown = await startPresenting(page);
    const tv = shown.locator('video.pres-media');
    await expect(tv).toHaveJSProperty('paused', false);
    expect(await shown.evaluate(() => navigator.mediaSession.metadata?.title)).toBe('Hades');
    type Keys = { mediaKeys: Record<string, (() => void) | null> };
    const press = (key: string) => shown.evaluate((k) => (window as unknown as Keys).mediaKeys[k]!(), key);
    await press('pause');
    await expect(tv).toHaveJSProperty('paused', true);
    await press('play'); // still the TV's through the pause
    await expect(tv).toHaveJSProperty('paused', false);
    // Ended: the keys go back to whatever else plays.
    await tv.evaluate((v: HTMLVideoElement) => v.dispatchEvent(new Event('ended')));
    await expect.poll(() => shown.evaluate(() => navigator.mediaSession.metadata)).toBeNull();
    expect(await shown.evaluate(() => (window as unknown as Keys).mediaKeys.play)).toBeNull();
    // Replayed: the TV's again.
    await tv.evaluate((v: HTMLVideoElement) => {
      v.currentTime = 90; // ended, for the chip too
      v.pause();
    });
    await page
      .getByRole('group', { name: /^Presenting Hades/ })
      .getByRole('button', { name: 'Replay on the TV' })
      .click();
    await expect.poll(() => shown.evaluate(() => navigator.mediaSession.metadata?.title)).toBe('Hades');
    await press('pause');
    await expect(tv).toHaveJSProperty('paused', true);
  });

  test("C8 edge: the TV's lower third says the game and media a while, not on a mouse move; its title and labels too", async ({
    page,
  }) => {
    await page.goto('/game/1145360');
    await expect(page.locator('#panel-title')).toHaveText('Hades');
    const shown = await startPresenting(page);
    await page.clock.install(); // after the TV opens: its windows below run on it too
    const caption = shown.locator('.pres-caption');
    await expect(caption).toHaveClass(/pres-caption--on/);
    await expect(caption).toContainText('Cover');
    expect(await shown.title()).toBe('Hades — Playshelf presentation');
    await expect(shown.locator('img.pres-media')).toHaveAttribute('alt', 'Hades, Cover');
    await expect(caption).not.toHaveClass(/pres-caption--on/, { timeout: 7000 }); // a new game: 5 s
    await shown.mouse.move(200, 200);
    await shown.mouse.move(220, 220);
    await expect(shown.locator('.pres')).toHaveClass(/pres--awake/); // the cursor, only
    await page.clock.runFor(600);
    await expect(caption).not.toHaveClass(/pres-caption--on/);
    // Another media of the same game: 2 s.
    await page.getByRole('button', { name: 'Screenshot 1 of 3' }).click();
    await page.keyboard.press('p');
    await expect(caption).toHaveClass(/pres-caption--on/);
    await expect(caption).toContainText('Screenshot 1 / 3');
    await expect(caption).not.toHaveClass(/pres-caption--on/, { timeout: 3500 });
  });

  test('C8 edge: on the TV, Space and M play and mute a trailer; a stall spins, and stopping fades out', async ({
    page,
  }) => {
    await hookPresentation(page, { fakePlayback: true });
    await mockApi(page, { states: ['playable-trailers'] });
    await page.goto('/game/1145360');
    await page.getByRole('button', { name: 'Trailer 1 of 1' }).click();
    const shown = await startPresenting(page);
    const tv = shown.locator('video.pres-media');
    await shown.locator('.pres').click(); // the first click: fullscreen and sound
    await expect(tv).toHaveJSProperty('paused', false);
    await shown.keyboard.press(' ');
    await expect(tv).toHaveJSProperty('paused', true);
    await shown.keyboard.press('m');
    await expect(tv).toHaveJSProperty('muted', true);
    await tv.evaluate((v: HTMLVideoElement) => v.dispatchEvent(new Event('waiting')));
    await expect(shown.locator('.pres')).toHaveClass(/pres--loading/);
    // Under reduced motion (the tests' default), the spinner stands still, still after a moment.
    expect(await shown.locator('.pres').evaluate((el) => getComputedStyle(el, '::after').animationName)).toBe(
      'pres-appear',
    );
    await shown.evaluate(() => {
      const w = window as unknown as { faded: boolean };
      new MutationObserver(
        () => (w.faded ||= document.querySelector('.pres')!.classList.contains('pres--closing')),
      ).observe(document.querySelector('.pres')!, { attributeFilter: ['class'] });
    });
    const closed = shown.waitForEvent('close');
    await page.getByRole('button', { name: 'Stop presenting Hades' }).click();
    // Read during its 400 ms fade, before it closes itself.
    expect(await shown.evaluate(() => (window as unknown as { faded: boolean }).faded)).toBe(true);
    await closed;
  });

  test('C8 edge: in forced colours, the TV keeps its black and its text takes the system colours', async ({ page }) => {
    await page.goto('/game/1145360');
    await expect(page.locator('#panel-title')).toHaveText('Hades');
    const shown = await startPresenting(page);
    await shown.emulateMedia({ forcedColors: 'active' });
    await expect(shown.locator('.pres')).toHaveCSS('background-color', 'rgb(0, 0, 0)');
    await expect(shown.locator('.pres-card')).not.toHaveCSS('background-color', 'rgba(0, 0, 0, 0.7)');
  });

  for (const [permission, clicks] of [
    ['granted', 1],
    ['prompt', 2],
  ] as const) {
    test(`C8 edge: with a second screen and the permission ${permission}, the TV goes fullscreen on it in ${clicks} click(s), remembered`, async ({
      page,
    }) => {
      await hookPresentation(page, { screens: { permission, count: 2 } });
      await page.goto('/game/1145360');
      await expect(page.locator('#panel-title')).toHaveText('Hades');
      const shown = await startPresenting(page);
      type Placed = { placed: { fullscreen: string[]; moves: number[][] } };
      const placed = () => shown.evaluate(() => (window as unknown as Placed).placed);
      const place = shown.locator('.pres-place');
      if (clicks === 2) {
        await place.click(); // asks the permission: that click's activation is spent on the prompt
        expect((await placed()).fullscreen).toEqual([]);
      }
      await expect(place).toHaveText('Fullscreen on “LG TV”');
      await place.click();
      expect(await placed()).toEqual({ fullscreen: ['LG TV'], moves: [[1920, 0]] });
      await expect(shown.locator('.pres-card')).toBeHidden();
      // Next time, the main window opens it there.
      await page.evaluate(() => {
        const w = window as unknown as { opens: string[] };
        w.opens = [];
        const open = window.open.bind(window);
        window.open = (url, name, features) => (w.opens.push(String(features)), open(url, name, features));
      });
      const closed = shown.waitForEvent('close');
      await page.getByRole('button', { name: 'Stop presenting Hades' }).click();
      await closed;
      await startPresenting(page);
      expect(await page.evaluate(() => (window as unknown as { opens: string[] }).opens)).toEqual([
        'popup,left=1920,top=0,width=1920,height=1080',
      ]);
    });
  }

  test("C8 edge: the TV's Place button is reached by Tab, which doesn't go fullscreen here; placing it gives sound", async ({
    page,
  }) => {
    await hookPresentation(page, {
      screens: { permission: 'granted', count: 2 },
      fakePlayback: true,
      neverActivated: true,
    });
    await mockApi(page, { states: ['playable-trailers'] });
    await page.goto('/game/1145360');
    await page.getByRole('button', { name: 'Trailer 1 of 1' }).click();
    const shown = await startPresenting(page);
    const chip = page.getByRole('group', { name: /^Presenting Hades/ });
    // Unmuted before any click there: the TV waits for one.
    await chip.getByRole('button', { name: 'Mute the TV' }).click();
    await chip.getByRole('button', { name: /Unmute the TV/ }).click();
    await expect(chip.locator('.icon-btn--ghost-present[title="Click the TV for sound"]')).toBeVisible();
    const place = shown.getByRole('button', { name: 'Fullscreen on “LG TV”' });
    await expect(place).toBeVisible();
    await shown.keyboard.press('Tab');
    await expect(place).toBeFocused();
    await shown.keyboard.press('Enter');
    expect(
      await shown.evaluate(() => (window as unknown as { placed: { fullscreen: string[] } }).placed.fullscreen),
    ).toEqual(['LG TV']);
    await expect(chip.getByRole('button', { name: 'Mute the TV' })).toBeVisible(); // sound: no click wanted any more
  });

  for (const [why, screens] of [
    ['the permission refused', { permission: 'denied', count: 2 }],
    ['one screen', { permission: 'granted', count: 1 }],
  ] as const) {
    test(`C8 edge: with ${why}, the TV offers no placing`, async ({ page }) => {
      await hookPresentation(page, { screens });
      await page.goto('/game/1145360');
      await expect(page.locator('#panel-title')).toHaveText('Hades');
      const shown = await startPresenting(page);
      const place = shown.locator('.pres-place');
      if (screens.count > 1) {
        await expect(place).toHaveText('Place on the other screen');
        await place.click();
      }
      await expect(place).toBeHidden();
      await expect(shown.locator('.pres-card')).toHaveText('Click for fullscreen'); // the drag, then
    });
  }

  test("C8 edge: Ctrl+P is the browser's print, not P", async ({ page }) => {
    await page.goto('/game/1145360');
    await expect(page.locator('#panel-title')).toHaveText('Hades');
    const chip = page.getByRole('banner').locator('.present-chip');
    await page.keyboard.press('Control+p');
    expect(await chip.count()).toBe(0); // a snapshot: P would have shown it while handling the key
    const shown = await startPresenting(page);
    await expect(shown.locator('.pres-caption-name')).toHaveText('Hades');
  });

  test('C8 edge: closing the presentation window drops the nav chip', async ({ page }) => {
    await page.goto('/game/1145360');
    await expect(page.locator('#panel-title')).toHaveText('Hades');
    const shown = await startPresenting(page);
    await expect(shown.locator('.pres-caption-name')).toHaveText('Hades'); // mounted: its pagehide says bye
    const chip = page.getByRole('banner').locator('.present-chip');
    await expect(chip).toContainText('Hades');
    await shown.close();
    await expect(chip).toBeHidden(); // the 2 s bye grace, within expect's 5 s; heartbeats alone take 20 s
  });

  test('C8.6: a media opened from the panel while presenting is a preview: opening and stepping send the TV nothing', async ({
    page,
  }) => {
    await hookPresentation(page, {});
    await page.goto('/game/1145360');
    await expect(page.locator('#panel-title')).toHaveText('Hades');
    const shown = await startPresenting(page);
    await page.clock.install(); // after the TV opens: its windows below run on it too
    await expect(shown.locator('.pres-caption-name')).toHaveText('Hades');
    await page.getByRole('button', { name: 'Screenshot 3 of 3' }).click();
    await page.getByRole('link', { name: 'Open in lightbox' }).click();
    const lightbox = page.locator('#screenshot-lightbox');
    await expect(lightbox).toHaveAttribute('open');
    await expect(lightbox.locator('.lb-status')).toHaveText('Preview. Hades, game 1 of 1, Screenshot 3 of 3');
    await expect(lightbox.getByRole('group', { name: /^Presenting Hades/ })).toBeVisible(); // the TV's remote
    await expect(lightbox.locator('.lb-live')).toHaveCount(0);
    await page.keyboard.press('ArrowLeft');
    await expect(lightbox.locator('.lb-status')).toHaveText('Screenshot 2 of 3');
    await page.keyboard.press('Home');
    await page.keyboard.press('End');
    await page.clock.runFor(500); // past any settle
    await page.keyboard.press('Escape');
    await expect(lightbox).not.toHaveAttribute('open');
    await page.clock.runFor(500);
    expect(await sentShots(shown)).toEqual(['banner']);
  });

  test('C8.6: P in a preview shows its item on the TV and stays a preview', async ({ page }) => {
    await hookPresentation(page, {});
    await page.goto('/game/1145360?shot=s1');
    const lightbox = page.locator('#screenshot-lightbox');
    await stillShown(page, 'Screenshot 1 of 3');
    // Nothing presented yet: an icon among the controls, hiding with them.
    await reachForControls(page);
    const present = lightbox.locator('.lb-present');
    await expect(present).toHaveAccessibleName('Present this media');
    await expect(present).toHaveText('');
    const shown = await startPresenting(page);
    await page.clock.install(); // after the TV opens: its windows below run on it too
    await expect.poll(() => sentShots(shown)).toEqual(['s1']);
    await expect(lightbox.locator('.lb-status')).toHaveText('Hades, Screenshot 1 of 3 sent to the TV');
    await expect(present).toHaveAccessibleName('On TV: present again');
    await page.keyboard.press('ArrowRight');
    await expect(present).toHaveAccessibleName('Present this media');
    await expect(present).toHaveText('Present');
    await page.clock.runFor(500);
    expect(await sentShots(shown)).toEqual(['s1']);
    // Held, it sends once.
    await page.keyboard.down('p');
    await page.keyboard.down('p');
    await page.keyboard.up('p');
    await expect(lightbox.locator('.lb-status')).toHaveText('Hades, Screenshot 2 of 3 sent to the TV');
    // The button does as P, and what it left on the TV isn't followed.
    await page.keyboard.press('ArrowRight');
    await reachForControls(page);
    await present.click();
    await expect.poll(() => sentShots(shown)).toEqual(['s1', 's2', 's3']);
    await page.keyboard.press('ArrowLeft');
    await page.clock.runFor(500);
    expect(await sentShots(shown)).toEqual(['s1', 's2', 's3']);
    await expect(lightbox.locator('.lb-live')).toHaveCount(0);
  });

  test("C8.7: the chip's picture opens the live lightbox, which the TV follows; closed, the next open is a preview", async ({
    page,
  }) => {
    await hookPresentation(page, {});
    await page.goto('/game/1145360');
    await expect(page.locator('#panel-title')).toHaveText('Hades');
    await page.getByRole('button', { name: 'Screenshot 3 of 3' }).click();
    const shown = await startPresenting(page);
    await page.clock.install(); // after the TV opens: its windows below run on it too
    await expect.poll(() => sentShots(shown)).toEqual(['s3']);
    await goLive(page);
    const lightbox = page.locator('#screenshot-lightbox');
    await expect(lightbox.locator('.lb-status')).toHaveText('Live on TV. On TV: Hades, game 1 of 1, Screenshot 3 of 3');
    await expect(lightbox.locator('.lb-live')).toContainText('The room sees every step');
    await page.keyboard.press('ArrowLeft');
    await expect.poll(() => sentShots(shown)).toEqual(['s3', 's2']);
    await expect(lightbox.locator('.lb-status')).toHaveText('On TV: Screenshot 2 of 3');
    // Said once, by the lightbox: the shell's own status line sits in the page the dialog makes inert.
    await expect(page.locator('[role="status"]', { hasText: 'Presenting Hades, Screenshot 2' })).toHaveCount(0);
    await page.keyboard.press('Escape');
    await expect(lightbox).not.toHaveAttribute('open');
    await expect(page.locator('.panel-hero-present')).toHaveText('On TV'); // the TV keeps it
    await page.getByRole('link', { name: 'Open in lightbox' }).click();
    await expect(lightbox).toHaveAttribute('open');
    await expect(lightbox.locator('.lb-live')).toHaveCount(0);
    await page.keyboard.press('ArrowLeft');
    await page.clock.runFor(500);
    expect(await sentShots(shown)).toEqual(['s3', 's2']);
  });

  test('C8 edge: a burst of steps sends the TV its first at once and then only where it stops; Esc sends that at once', async ({
    page,
  }) => {
    await hookPresentation(page, {});
    await page.goto('/game/1145360?shot=s3');
    await expect(page.locator('#screenshot-lightbox')).toHaveAttribute('open');
    const shown = await startPresenting(page);
    await expect(shown.locator('img.pres-media')).toHaveAttribute('src', /Screenshot%203/);
    await goLive(page);
    // Frozen, so a slow poll can't miss the burst's first before the settle sends its last.
    await page.clock.install();
    await page.clock.pauseAt(Date.now() + 60_000);
    await stepsAtOnce(page, ['ArrowLeft', 'ArrowLeft', 'ArrowLeft']);
    await expect.poll(() => sentShots(shown)).toEqual(['s3', 's2']); // the first, at once
    await page.clock.runFor(250); // past the settle
    await expect.poll(() => sentShots(shown)).toEqual(['s3', 's2', 'v1']);
    await page.clock.runFor(1000); // and nothing after
    expect(await sentShots(shown)).toEqual(['s3', 's2', 'v1']);
    await stepsAtOnce(page, ['ArrowRight', 'ArrowRight']);
    await page.keyboard.press('Escape'); // within the settle: the clock stands still
    await expect.poll(() => sentShots(shown)).toEqual(['s3', 's2', 'v1', 's1', 's2']);
  });

  test('C8 edge: game steps in the live lightbox put each game on the TV once its media is in', async ({ page }) => {
    await hookPresentation(page, {});
    await asPlayer(page, ALICE, { recentGames: [620, 1145360, 105600] });
    const terrariaMedia = await gate(page, '**/api/game-meta/105600');
    await page.goto('/game/1145360?shot=s1');
    const lightbox = page.locator('#screenshot-lightbox');
    await expect(lightbox.locator('.lb-caption-text')).toHaveText('Hades');
    const shown = await startPresenting(page);
    await page.clock.install(); // after the TV opens: its windows below run on it too
    await expect(shown.locator('.pres-caption-name')).toHaveText('Hades');
    await goLive(page);
    // Every line said, as the TV may say something after (its fixture media doesn't load).
    await lightbox.locator('.lb-status').evaluate((el) => {
      const w = window as unknown as { said: string[] };
      w.said = [];
      new MutationObserver(() => w.said.push(el.textContent ?? '')).observe(el, {
        childList: true,
        characterData: true,
      });
    });
    await terrariaMedia.requested; // Hades' neighbour's, held
    await page.keyboard.press('ArrowDown');
    await expect(lightbox.locator('.lb-caption-text')).toHaveText('Terraria');
    const terraria = async () => (await sentOnAir(shown)).filter((m) => m.appid === 105600);
    await page.clock.runFor(600); // past the settle
    expect(await terraria()).toEqual([]);
    terrariaMedia.release();
    await expect
      .poll(() => page.evaluate(() => (window as unknown as { said: string[] }).said.join('\n')))
      .toContain('On TV: Terraria, game 3 of 3');
    await page.clock.runFor(600); // and nothing after
    // One send, of what the lightbox landed on once the media came, not the Cover first.
    expect((await terraria()).map((m) => m.item.shotId)).toEqual([new URL(page.url()).searchParams.get('shot')]);
    expect(terrariaMedia.count).toBe(1);
    await page.keyboard.press('ArrowUp');
    await expect(shown.locator('.pres-caption-name')).toHaveText('Hades');
  });

  test('C8 edge: R in the live lightbox puts another game on the TV, still live', async ({ page }) => {
    await hookPresentation(page, {});
    await asPlayer(page, ALICE, { recentGames: [620, 1145360, 892970] });
    await page.goto('/game/1145360?shot=s1');
    const lightbox = page.locator('#screenshot-lightbox');
    await expect(lightbox.locator('.lb-caption-text')).toHaveText('Hades');
    const shown = await startPresenting(page);
    await expect.poll(() => sentShots(shown)).toEqual(['s1']);
    await goLive(page);
    await page.keyboard.press('r');
    await expect(lightbox.locator('.lb-caption-text')).toHaveText(/^(Portal 2|Valheim)$/);
    const game = (await lightbox.locator('.lb-caption-text').textContent())!;
    await expect(shown.locator('.pres-caption-name')).toHaveText(game);
    await expect(lightbox.locator('.lb-live')).toBeVisible();
  });

  test('C8 edge: P in the live lightbox only shows the caption again, its steps still followed', async ({ page }) => {
    await hookPresentation(page, { fakePlayback: true });
    await mockApi(page, { states: ['playable-trailers'] });
    await page.goto('/game/1145360?shot=v1');
    const lightbox = page.locator('#screenshot-lightbox');
    await expect(lightbox.locator('.lb-caption-text')).toHaveText('Hades'); // opened: P is now the lightbox's
    const shown = await startPresenting(page);
    await page.clock.install(); // after the TV opens: its windows below run on it too
    const tv = shown.locator('video.pres-media');
    await expect(tv).toHaveJSProperty('paused', false);
    await goLive(page);
    await tv.evaluate((v: HTMLVideoElement) => {
      v.currentTime = 30;
      v.pause();
    });
    await expect(shown.locator('.pres-caption')).not.toHaveClass(/pres-caption--on/, { timeout: 8000 });
    await page.keyboard.press('p');
    await expect(shown.locator('.pres-caption')).toHaveClass(/pres-caption--on/);
    expect(await tv.evaluate((v: HTMLVideoElement) => [v.currentTime, v.paused])).toEqual([30, true]);
    await expect(lightbox.locator('.lb-live')).toBeVisible();
    // A step still settling goes first: P is about what's on screen.
    await page.clock.pauseAt(Date.now() + 60_000);
    await stepsAtOnce(page, ['ArrowRight', 'ArrowRight', 'p']);
    await expect.poll(() => sentShots(shown)).toEqual(['v1', 'v1', 's1', 's2', 's2']);
  });

  test('C8 edge: a trailer sent stays paused and silent here through a refresh, muted once played', async ({
    page,
  }) => {
    await fakePlayback(page);
    await hookPresentation(page, { fakePlayback: true });
    await mockApi(page, { states: ['playable-trailers'] });
    await page.goto('/game/1145360?shot=v1');
    const lightbox = page.locator('#screenshot-lightbox');
    const local = lightbox.locator('video');
    await expect(local).toHaveJSProperty('paused', false);
    await page.keyboard.press(' '); // paused at a moment the host chose
    await local.evaluate((v: HTMLVideoElement) => (v.currentTime = 42));
    await page.keyboard.press(' ');
    await expect(local).toHaveJSProperty('paused', false);
    const shown = await startPresenting(page);
    await expect(shown.locator('video.pres-media')).toHaveJSProperty('paused', false);
    expect(await localTrailer(page)).toEqual({ t: 42, paused: true, muted: true });
    // The panel's ↻, behind it: the media come again, and the lightbox draws its item again.
    await local.evaluate((v: HTMLVideoElement) => (v.poster = 'about:blank'));
    await page.evaluate(() => document.querySelector<HTMLElement>('[aria-label="Refresh details"]')!.click());
    await expect(local).not.toHaveJSProperty('poster', 'about:blank');
    expect(await localTrailer(page)).toEqual({ t: 42, paused: true, muted: true });
    await page.keyboard.press(' ');
    await expect.poll(() => localTrailer(page)).toEqual({ t: 42, paused: false, muted: true });
    expect(await sentShots(shown)).toEqual(['v1']);
  });

  test("C8 edge: a trailer sent before it starts here doesn't start", async ({ page }) => {
    await fakePlayback(page);
    await hookPresentation(page, { fakePlayback: true });
    await mockApi(page, { states: ['playable-trailers'] });
    await page.goto('/game/1145360?shot=s1');
    const lightbox = page.locator('#screenshot-lightbox');
    await stillShown(page, 'Screenshot 1 of 3');
    await page.clock.install();
    await page.clock.pauseAt(Date.now() + 60_000);
    const popup = page.waitForEvent('popup');
    await stepsAtOnce(page, ['ArrowRight', 'ArrowLeft', 'ArrowLeft']); // a burst, whose trailer waits for its end
    await page.keyboard.press('p');
    const shown = await popup;
    await expect.poll(() => sentShots(shown)).toEqual(['v1']);
    await page.clock.runFor(1000);
    expect(await localTrailer(page)).toEqual({ t: 0, paused: true, muted: true });
    await expect(lightbox.getByRole('button', { name: 'Play trailer' })).toBeVisible();
  });

  // The lightbox previewing Hades' trailer, playing, over one of its screenshots on the TV.
  async function previewTrailer(page: Page, hooks: PresentationHooks = {}) {
    await fakePlayback(page);
    await hookPresentation(page, { fakePlayback: true, ...hooks });
    await mockApi(page, { states: ['playable-trailers'] });
    await page.goto('/game/1145360?shot=s1');
    const lightbox = page.locator('#screenshot-lightbox');
    await stillShown(page, 'Screenshot 1 of 3');
    const shown = await startPresenting(page);
    await expect.poll(() => sentShots(shown)).toEqual(['s1']);
    await page.keyboard.press('ArrowLeft');
    await expect(lightbox.locator('video')).toHaveJSProperty('paused', false); // no press to wait for: it's silent
    return { lightbox, shown };
  }

  test("C8 edge: a preview's trailer plays muted while presenting, its unmute lasting until it closes and leaving the saved choice", async ({
    page,
  }) => {
    const { lightbox, shown } = await previewTrailer(page);
    const muted = async () => (await localTrailer(page)).muted;
    const saved = () => page.evaluate(() => localStorage.getItem('steam.isonoe.net:lightbox-muted'));
    const pill = lightbox.locator('.lb-unmute');
    expect(await muted()).toBe(true);
    await expect(pill).toHaveText('Muted while presenting · Unmute');
    await pill.click();
    await expect(pill).toBeHidden();
    expect(await muted()).toBe(false);
    expect(await saved()).toBeNull();
    // Still unmuted on the next one, until the lightbox closes.
    await page.keyboard.press('ArrowRight');
    await expect(lightbox.locator('video')).toHaveCount(0);
    await page.keyboard.press('ArrowLeft');
    await expect(lightbox.locator('video')).toHaveJSProperty('paused', false);
    expect(await muted()).toBe(false);
    // Sent, it's silent again.
    await page.keyboard.press('p');
    await expect(shown.locator('video.pres-media')).toHaveJSProperty('paused', false);
    expect(await localTrailer(page)).toMatchObject({ paused: true, muted: true });
    await page.keyboard.press('Escape');
    await expect(lightbox).not.toHaveAttribute('open');
    await page.getByRole('link', { name: 'Open in lightbox' }).click();
    await expect(lightbox.locator('video')).toHaveJSProperty('paused', false);
    expect(await muted()).toBe(true);
    expect(await saved()).toBeNull();
  });

  test("C8 edge: stepping the TV leaves the preview's trailer running", async ({ page }) => {
    const { lightbox, shown } = await previewTrailer(page);
    await lightbox.locator('video').evaluate((v: HTMLVideoElement) => {
      const w = window as unknown as { restarts: number };
      w.restarts = 0;
      for (const type of ['play', 'pause']) v.addEventListener(type, () => w.restarts++);
      v.currentTime = 20;
    });
    await lightbox.getByRole('button', { name: 'Next media on the TV' }).click();
    await expect.poll(() => sentShots(shown)).toEqual(['s1', 's2']);
    await expect(lightbox.locator('.present-chip')).toContainText('Screenshot 2 / 3');
    expect(await localTrailer(page)).toEqual({ t: 20, paused: false, muted: true });
    expect(await page.evaluate(() => (window as unknown as { restarts: number }).restarts)).toBe(0);
  });

  test('C8 edge: presenting stopped under a preview starts no sound', async ({ page }) => {
    const { lightbox } = await previewTrailer(page);
    await lightbox.getByRole('button', { name: 'Stop presenting' }).click();
    await expect(lightbox.locator('.present-chip')).toHaveCount(0);
    expect(await localTrailer(page)).toMatchObject({ paused: false, muted: true });
    await expect(lightbox.locator('.lb-unmute')).toHaveText('Unmute');
    // Drawn again by a refresh, still silent; the next one is a plain lightbox's.
    await lightbox.locator('video').evaluate((v: HTMLVideoElement) => (v.poster = 'about:blank'));
    await page.evaluate(() => document.querySelector<HTMLElement>('[aria-label="Refresh details"]')!.click());
    await expect(lightbox.locator('video')).not.toHaveJSProperty('poster', 'about:blank');
    expect(await localTrailer(page)).toMatchObject({ paused: false, muted: true });
    await page.keyboard.press('ArrowRight');
    await expect(lightbox.locator('video')).toHaveCount(0);
    await page.keyboard.press('ArrowLeft');
    await expect(lightbox.locator('video')).toHaveJSProperty('paused', false);
    expect((await localTrailer(page)).muted).toBe(false);
  });

  test('C8 edge: the TV coming back by itself silences the trailer played aloud meanwhile', async ({ page }) => {
    const { lightbox, shown } = await previewTrailer(page, { occludable: true });
    await shown.evaluate(() => (window as unknown as { presTest: PresTest }).presTest.hide()); // its beats cancel the bye
    await tellMain(shown, { type: 'bye' });
    await expect(lightbox.locator('.present-chip')).toHaveCount(0);
    await lightbox.locator('.lb-unmute').click();
    expect(await localTrailer(page)).toMatchObject({ paused: false, muted: false });
    await tellMain(shown, { type: 'hello' });
    await expect(lightbox.locator('.present-chip')).toBeVisible();
    await expect(lightbox.locator('.lb-unmute')).toHaveText('Muted while presenting · Unmute');
    expect(await localTrailer(page)).toMatchObject({ paused: false, muted: true });
  });

  test('C8 edge: two P before the TV answers keep the playhead', async ({ page }) => {
    await fakePlayback(page);
    await hookPresentation(page, { fakePlayback: true });
    let answer!: () => void;
    const answered = new Promise<void>((resolve) => (answer = resolve));
    await page.context().route('**/present.html*', async (route) => {
      await answered;
      await route.fallback();
    });
    await mockApi(page, { states: ['playable-trailers'] });
    await page.goto('/game/1145360?shot=v1');
    const lightbox = page.locator('#screenshot-lightbox');
    await expect(lightbox.locator('video')).toHaveJSProperty('paused', false);
    await page.keyboard.press(' ');
    await lightbox.locator('video').evaluate((v: HTMLVideoElement) => (v.currentTime = 42));
    const popup = page.waitForEvent('popup'); // told of once its page answers
    await page.keyboard.press('p');
    await page.keyboard.press('p');
    answer();
    const shown = await popup;
    await expect(shown.locator('video.pres-media')).toHaveJSProperty('currentTime', 42);
  });

  test('C8 edge: a blocked pop-up is said in the lightbox, its trailer playing on', async ({ page }) => {
    await page.addInitScript(() => (window.open = () => null));
    await fakePlayback(page);
    await mockApi(page, { states: ['playable-trailers'] });
    await page.goto('/game/1145360?shot=v1');
    const lightbox = page.locator('#screenshot-lightbox');
    await expect(lightbox.locator('video')).toHaveJSProperty('paused', false);
    await expect(lightbox.locator('.lb-status')).toContainText('Trailer 1 of 1');
    await page.keyboard.press('p');
    await expect(lightbox.locator('.lb-status')).toHaveText('Allow pop-ups for this site to present.');
    expect(await localTrailer(page)).toMatchObject({ paused: false, muted: false });
    await expect(lightbox.locator('.present-chip')).toHaveCount(0);
  });

  test('C8 edge: Present keeps the focus', async ({ page }) => {
    await hookPresentation(page, {});
    await page.goto('/game/1145360?shot=s1');
    const lightbox = page.locator('#screenshot-lightbox');
    await expect(lightbox.locator('.lb-caption-text')).toHaveText('Hades');
    const present = lightbox.locator('.lb-present');
    await present.focus();
    const popup = page.waitForEvent('popup');
    await page.keyboard.press('Enter');
    const shown = await popup;
    await expect(present).toHaveAccessibleName('On TV: present again');
    await expect(present).toBeFocused();
    await page.keyboard.press('ArrowRight');
    await expect(present).toHaveAccessibleName('Present this media');
    await page.keyboard.press('Enter');
    await expect.poll(() => sentShots(shown)).toEqual(['s1', 's2']);
    await expect(present).toBeFocused();
    // Gone with going live, it leaves the focus in the lightbox.
    await lightbox.getByRole('button', { name: "Open what's on the TV" }).press('Enter');
    await expect(lightbox.locator('.lb-live')).toBeVisible();
    await expect(lightbox.locator('.lb-surface')).toBeFocused();
    await lightbox.getByRole('button', { name: 'Back to preview' }).press('Enter');
    await expect(lightbox.locator('.lb-live')).toHaveCount(0);
    await expect(lightbox.locator('.lb-surface')).toBeFocused();
  });

  test("C8 edge: from a preview of another game, the remote's picture goes live on the TV's, in the list or not, and Back leaves cleanly", async ({
    page,
  }) => {
    await hookPresentation(page, {});
    await asPlayer(page, ALICE);
    await page.goto('/lists/owned?game=1145360');
    await expect(page.locator('#panel-title')).toHaveText('Hades');
    await page.getByRole('button', { name: 'Screenshot 2 of 3' }).click();
    const shown = await startPresenting(page);
    await expect.poll(() => sentShots(shown)).toEqual(['s2']);
    const lightbox = page.locator('#screenshot-lightbox');
    // Terraria previewed: Hades is in Alice's library, not in Bob's.
    for (const list of ['/lists/owned?game=105600&shot=s1', '/lists/owned?u=bob&game=105600&shot=s1']) {
      await page.goto(list);
      await expect(lightbox.locator('.lb-caption-text')).toHaveText('Terraria');
      await goLive(page);
      await expect(lightbox.locator('.lb-caption-text')).toHaveText('Hades');
      await expect(lightbox.locator('.lb-status')).toContainText('Screenshot 2 of 3');
      await expect(page).toHaveURL(/game=1145360&shot=s2/);
      expect(await sentShots(shown)).toEqual(['s2']);
      await page.goBack();
      await expect(lightbox).not.toHaveAttribute('open');
      await expect(page).toHaveURL(/game=1145360$/);
      await expect(page.locator('#panel-title')).toHaveText('Hades');
      await page.goBack();
      await expect(page.locator('#game-panel')).not.toHaveClass(/open/);
    }
  });

  // A preview of Terraria in Bob's library, Hades (not in it) on the TV, its details held back.
  async function previewWhileTvGameLoads(page: Page) {
    await hookPresentation(page, {});
    await asPlayer(page, ALICE);
    await page.goto('/game/1145360?shot=s1');
    const lightbox = page.locator('#screenshot-lightbox');
    await expect(lightbox.locator('.lb-caption-text')).toHaveText('Hades');
    const shown = await startPresenting(page);
    await expect.poll(() => sentShots(shown)).toEqual(['s1']);
    const hades = await gate(page, '**/api/game-details/1145360');
    await page.goto('/lists/owned?u=bob&game=105600&shot=s1');
    await expect(lightbox.locator('.lb-caption-text')).toHaveText('Terraria');
    const remote = lightbox.getByRole('group', { name: /^Presenting Hades/ });
    await remote.getByRole('button', { name: "Open what's on the TV" }).click();
    await hades.requested;
    return { lightbox, remote, shown, hades };
  }

  test('C8 edge: a TV step while the live lightbox is loading is kept', async ({ page }) => {
    const { lightbox, remote, shown, hades } = await previewWhileTvGameLoads(page);
    await expect(lightbox.locator('.lb-caption-text')).toHaveText('Terraria'); // the preview, until it's ready
    await remote.getByRole('button', { name: 'Next media on the TV' }).click();
    await expect(remote).toContainText('Screenshot 2 / 3');
    hades.release();
    await expect(lightbox.locator('.lb-live')).toBeVisible();
    await expect(lightbox.locator('.lb-status')).toContainText('Hades, Screenshot 2 of 3');
    expect(await sentShots(shown)).toEqual(['s1', 's2']);
  });

  test("C8 edge: the TV's game not loading in 5 s leaves the preview, which says so; closed meanwhile, nothing opens", async ({
    page,
  }) => {
    const { lightbox, remote, shown, hades } = await previewWhileTvGameLoads(page);
    await expect(lightbox.locator('.lb-status')).toHaveText("Couldn't open what's on the TV", { timeout: 8000 });
    await expect(lightbox.locator('.lb-live')).toHaveCount(0);
    await expect(lightbox.locator('.lb-caption-text')).toHaveText('Terraria');
    await expect(page.locator('#panel-title')).toHaveText('Terraria'); // the panel behind, on it too
    await expect(page).toHaveURL(/game=105600&shot=s1/);
    await remote.getByRole('button', { name: "Open what's on the TV" }).click();
    await expect.poll(() => hades.count).toBe(2);
    await page.keyboard.press('Escape');
    const answer = page.waitForResponse('**/api/game-details/1145360');
    hades.release();
    await (await answer).finished();
    await expect(page.locator('#panel-title')).toHaveText('Terraria');
    await expect(lightbox).not.toHaveAttribute('open');
    expect(await sentShots(shown)).toEqual(['s1']);
  });

  test('C8 edge: presenting stopped while the live lightbox is loading leaves the preview and its panel', async ({
    page,
  }) => {
    const { lightbox, remote, hades } = await previewWhileTvGameLoads(page);
    await remote.getByRole('button', { name: /^Stop presenting/ }).click();
    await expect(remote).toHaveCount(0);
    hades.release();
    await expect(lightbox.locator('.lb-caption-text')).toHaveText('Terraria');
    await expect(page).toHaveURL(/game=105600&shot=s1/);
    await expect(page.locator('#panel-title')).toHaveText('Terraria');
  });

  // The TV on `shot`, its details and media then held back from a preview opened at `preview`.
  async function previewWithTvGameHeld(page: Page, tv: { appid: number; shot: string }, preview: string) {
    await hookPresentation(page, {});
    await asPlayer(page, ALICE);
    await page.goto(`/game/${tv.appid}?shot=${tv.shot}`);
    const lightbox = page.locator('#screenshot-lightbox');
    await expect(lightbox.locator('.lb-counter-n')).toHaveText(/\/ [2-9]/); // its media in
    const shown = await startPresenting(page);
    await expect.poll(() => sentShots(shown)).toEqual([tv.shot]);
    const held = await gate(page, new RegExp(`/api/game-(meta|details)/${tv.appid}$`));
    await page.goto(preview);
    await expect(lightbox.locator('.lb-counter-n')).toHaveText(/\/ [2-9]/);
    return { lightbox, shown, held, picture: lightbox.getByRole('button', { name: "Open what's on the TV" }) };
  }

  test('C8 edge: while the live lightbox is loading, the preview keeps its place in the list, and ↓ goes on from it', async ({
    page,
  }) => {
    const list = '/lists/owned?game=105600&shot=s1';
    const { lightbox, held, picture } = await previewWithTvGameHeld(page, { appid: 1145360, shot: 's1' }, list);
    const name = lightbox.locator('.lb-caption-text');
    const place = lightbox.locator('.lb-caption-pos');
    await expect(place).toHaveText(/^game \d/);
    const from = (await place.textContent())!;
    await page.keyboard.press('ArrowDown');
    await expect(name).not.toHaveText('Terraria');
    const next = (await name.textContent())!;
    await page.keyboard.press('ArrowUp');
    await expect(name).toHaveText('Terraria');
    await picture.click();
    await expect(place).toHaveText(from);
    await page.keyboard.press('ArrowDown');
    await expect(name).toHaveText(next);
    held.release();
    // Stepped, going live is no longer asked for.
    await expect(page.locator('#panel-title')).toHaveText(next);
    await expect(lightbox.locator('.lb-live')).toHaveCount(0);
  });

  test("C8 edge: the TV's game not loading leaves a preview of a game outside the list as it was", async ({ page }) => {
    const looked: string[] = [];
    page.on('request', (r) => r.url().endsWith('/api/game-details/1145360') && looked.push(r.url()));
    const outside = '/lists/owned?u=bob&game=1145360&shot=s2';
    const { lightbox, picture } = await previewWithTvGameHeld(page, { appid: 105600, shot: 's1' }, outside);
    await picture.click();
    await expect(lightbox.locator('.lb-status')).toHaveText("Couldn't open what's on the TV", { timeout: 8000 }); // drawn again, it'd say its item
    await expect(lightbox.locator('.lb-counter-n')).toHaveText('4 / 5');
    await expect(page).toHaveURL(/game=1145360&shot=s2/);
    expect(looked).toHaveLength(1); // not looked up again
  });

  test("C8 edge: from a ranking's preview, the remote's picture closes it, then goes live on the TV's game; Back leaves cleanly", async ({
    page,
  }) => {
    await hookPresentation(page, {});
    await asPlayer(page, ALICE);
    await page.goto('/game/1145360?shot=s2');
    const lightbox = page.locator('#screenshot-lightbox');
    await expect(lightbox.locator('.lb-caption-text')).toHaveText('Hades');
    const shown = await startPresenting(page);
    await expect.poll(() => sentShots(shown)).toEqual(['s2']);
    await page.goto('/lists/owned');
    await rankChosen(page, ['Portal 2', 'Terraria']);
    await page.getByRole('link', { name: 'Details', exact: true }).first().click();
    await expect(page).toHaveURL(/\/rank\?game=\d+$/);
    const ranking = page.url();
    const previewed = (await page.locator('#panel-title').textContent())!;
    const open = page.getByRole('link', { name: 'Open in lightbox' });
    await open.click();
    // Until the TV's game is in, the preview stays on its page: Back closes it.
    const hades = await gate(page, /\/api\/game-(meta|details)\/1145360$/);
    await lightbox.getByRole('button', { name: "Open what's on the TV" }).click();
    await hades.requested;
    await page.goBack();
    await expect(lightbox).not.toHaveAttribute('open');
    await expect(page).toHaveURL(ranking);
    hades.release();
    await open.click();
    await goLive(page);
    await expect(lightbox.locator('.lb-caption-text')).toHaveText('Hades');
    await expect(page).toHaveURL(/\/game\/1145360\?shot=s2$/);
    expect(await sentShots(shown)).toEqual(['s2']);
    await page.goBack();
    await expect(lightbox).not.toHaveAttribute('open');
    await expect(page).toHaveURL(/\/game\/1145360$/);
    await page.goBack();
    await expect(page).toHaveURL(ranking);
    await expect(page.locator('#panel-title')).toHaveText(previewed);
    await page.goBack();
    await expect(page).toHaveURL(/\/rank$/);
  });

  test("C8 edge: from a preview in Recently Looked Up, the remote's picture goes live, the address naming both", async ({
    page,
  }) => {
    await hookPresentation(page, {});
    await asPlayer(page, ALICE, { recentGames: [105600, 1145360] });
    await page.goto('/game/1145360?shot=s2');
    const lightbox = page.locator('#screenshot-lightbox');
    await expect(lightbox.locator('.lb-caption-text')).toHaveText('Hades');
    const shown = await startPresenting(page);
    await expect.poll(() => sentShots(shown)).toEqual(['s2']);
    const terraria = async () => {
      await expect(lightbox.locator('.lb-caption-text')).toHaveText('Terraria');
      await goLive(page);
      await expect(lightbox.locator('.lb-caption-text')).toHaveText('Hades');
      await expect(page).toHaveURL(/\/game\/1145360\?shot=s2$/);
      await expect(page.locator('#panel-title')).toHaveText('Hades');
    };
    await lightbox.locator('.lb-surface').press('ArrowUp'); // the TV's game still at hand here
    await terraria();
    await page.goto('/game/105600?shot=s1'); // gone with a reload
    await terraria();
    expect(await sentShots(shown)).toEqual(['s2']);
  });

  test('C8 edge: a live lightbox says so with its controls hidden', async ({ page }) => {
    await hookPresentation(page, {});
    await page.goto('/game/1145360?shot=s1');
    const lightbox = page.locator('#screenshot-lightbox');
    await stillShown(page, 'Screenshot 1 of 3');
    await startPresenting(page);
    const frame = () =>
      lightbox.locator('.lb-surface').evaluate((el) => {
        const { content, borderTopWidth, borderLeftWidth } = getComputedStyle(el, '::after');
        return content === 'none' ? null : [borderTopWidth, borderLeftWidth];
      });
    await expect(lightbox.locator('.present-chip')).toBeVisible();
    expect(await frame()).toBeNull();
    const strip = () => lightbox.locator('.lb-stage').evaluate((el) => innerHeight - el.getBoundingClientRect().bottom);
    const docked = await strip();
    await goLive(page);
    await page.clock.install();
    await reachForControls(page);
    await page.mouse.move(720, 300); // over the picture, no control
    await page.clock.runFor(3500);
    await expect(lightbox).toHaveClass(/lb-idle/);
    await expect(lightbox.locator('.lb-toolbar-right')).toHaveCSS('opacity', '0');
    await expect(lightbox.getByRole('group', { name: 'Live on TV' })).toBeVisible();
    await expect(lightbox.getByRole('button', { name: 'Back to preview' })).toBeVisible();
    expect(await frame()).toEqual(['3px', '3px']);
    expect(await strip()).toBe(docked); // the same height: the media doesn't move
    await lightbox.getByRole('button', { name: 'Back to preview' }).click();
    await expect(lightbox.locator('.lb-live')).toHaveCount(0);
    expect(await frame()).toBeNull();
  });

  test("C8 edge: the first preview while presenting says the room doesn't see it, once", async ({ page }) => {
    await hookPresentation(page, {});
    await page.addInitScript(() => localStorage.setItem('steam.isonoe.net:lightbox-hint-seen', '1')); // an old hand
    await page.goto('/game/1145360');
    await expect(page.locator('#panel-title')).toHaveText('Hades');
    await startPresenting(page);
    const lightbox = page.locator('#screenshot-lightbox');
    const hint = lightbox.locator('.lb-hint');
    await goLive(page);
    await expect(hint).not.toHaveClass(/lb-hint--show/); // the room does see that one
    await page.keyboard.press('Escape');
    await expect(lightbox).not.toHaveAttribute('open');
    await page.getByRole('link', { name: 'Open in lightbox' }).click();
    await expect(hint).toHaveClass(/lb-hint--show/);
    await expect(hint).toHaveText("The room doesn't see this preview · P presents it");
    await page.keyboard.press('ArrowRight');
    await expect(hint).not.toHaveClass(/lb-hint--show/);
    await page.keyboard.press('Escape');
    await expect(lightbox).not.toHaveAttribute('open');
    await page.getByRole('link', { name: 'Open in lightbox' }).click();
    await expect(lightbox.locator('.lb-status')).toContainText('Preview');
    await expect(hint).not.toHaveClass(/lb-hint--show/);
  });

  test('C8 edge: a main window reloaded on a live lightbox comes back as a preview', async ({ page }) => {
    await hookPresentation(page, {});
    await page.goto('/game/1145360?shot=s1');
    const lightbox = page.locator('#screenshot-lightbox');
    await expect(lightbox.locator('.lb-caption-text')).toHaveText('Hades');
    const shown = await startPresenting(page);
    await expect.poll(() => sentShots(shown)).toEqual(['s1']);
    await goLive(page);
    await page.reload();
    await expect(lightbox.getByRole('group', { name: /^Presenting Hades/ })).toBeVisible();
    await expect(lightbox.locator('.lb-caption-text')).toHaveText('Hades');
    await expect(lightbox.locator('.lb-live')).toHaveCount(0);
    await page.clock.install();
    await page.keyboard.press('ArrowRight');
    await expect(lightbox.locator('.lb-status')).toContainText('Screenshot 2 of 3');
    await page.clock.runFor(500);
    expect(await sentShots(shown)).toEqual(['s1']);
  });

  test('C8 edge: the TV closed or slowly reloaded under a live lightbox leaves a preview, P included', async ({
    page,
  }) => {
    await hookPresentation(page, { occludable: true });
    await page.goto('/game/1145360?shot=s3');
    const lightbox = page.locator('#screenshot-lightbox');
    await expect(lightbox.locator('.lb-caption-text')).toHaveText('Hades'); // opened: P is now the lightbox's
    let shown = await startPresenting(page);
    await expect.poll(() => sentShots(shown)).toEqual(['s3']);
    await goLive(page);
    // A reload slower than the 2 s bye grace, its heartbeats silenced: they'd cancel the bye.
    await shown.evaluate(() => (window as unknown as { presTest: PresTest }).presTest.hide());
    await tellMain(shown, { type: 'bye' });
    await expect(lightbox.locator('.lb-live')).toHaveCount(0);
    await expect(lightbox.locator('.lb-status')).toHaveText('Presentation window closed');
    await expect(lightbox.locator('.present-chip')).toHaveCount(0);
    await tellMain(shown, { type: 'hello' });
    await expect(lightbox.locator('.present-chip')).toBeVisible();
    await expect(lightbox.locator('.lb-live')).toHaveCount(0);

    // Lost for good, then presented again: still a preview.
    await goLive(page);
    await shown.close();
    await expect(lightbox.locator('.lb-live')).toHaveCount(0);
    await expect(lightbox.locator('.present-chip')).toHaveCount(0);
    shown = await startPresenting(page);
    await expect(lightbox.locator('.present-chip')).toBeVisible();
    await expect(lightbox.locator('.lb-live')).toHaveCount(0);

    // Stopped from the live strip: a plain lightbox.
    await expect.poll(() => sentShots(shown)).toEqual(['s3']);
    await goLive(page);
    const closed = shown.waitForEvent('close');
    await lightbox.locator('.lb-live').getByRole('button', { name: 'Stop presenting' }).click();
    await closed;
    await expect(lightbox).toHaveAttribute('open');
    await expect(lightbox.locator('.lb-live, .present-chip')).toHaveCount(0);
    await expect(lightbox.locator('.lb-status')).toHaveText('Stopped presenting');
  });

  test('C8 edge: a trailer in the live lightbox plays on the TV only', async ({ page }) => {
    await fakePlayback(page);
    await hookPresentation(page, { fakePlayback: true });
    await mockApi(page, { states: ['playable-trailers'] });
    await page.goto('/game/1145360?shot=s1');
    const lightbox = page.locator('#screenshot-lightbox');
    await expect(lightbox.locator('.lb-caption-text')).toHaveText('Hades'); // opened: P is now the lightbox's
    const shown = await startPresenting(page);
    await expect(shown.locator('.pres-caption-name')).toHaveText('Hades');
    await goLive(page);
    await page.keyboard.press('ArrowLeft'); // the trailer
    await expect(shown.locator('video.pres-media')).toHaveJSProperty('paused', false);
    await expect(lightbox.locator('video')).toHaveCount(0); // no second decoder, no second sound
    await expect(lightbox.locator('.lb-img')).toBeVisible();
  });

  test("C8 edge: a trailer on the TV preloads its neighbours' thumbnails in the live lightbox", async ({ page }) => {
    await fakePlayback(page);
    await hookPresentation(page, { fakePlayback: true });
    await mockApi(page, { states: ['playable-trailers', 'slow-media'] }); // a screenshot's thumbnail apart
    await page.goto('/game/1145360?shot=s1');
    const lightbox = page.locator('#screenshot-lightbox');
    await expect(lightbox.locator('.lb-caption-text')).toHaveText('Hades');
    const shown = await startPresenting(page);
    await page.clock.install();
    await expect(shown.locator('.pres-caption-name')).toHaveText('Hades');
    await goLive(page);
    await page.keyboard.press('ArrowLeft'); // the trailer: its poster here
    await expect(lightbox.locator('.lb-img')).toHaveAttribute('src', /Trailer/);
    await page.clock.runFor(200);
    await expect(lightbox.locator('.lb-preload[data-src*="Screenshot%201.svg?thumb"]')).toHaveCount(1);
  });

  test('C8 edge: closing the main window closes the presentation', async ({ page }) => {
    await page.goto('/game/1145360');
    await expect(page.locator('#panel-title')).toHaveText('Hades');
    const shown = await startPresenting(page);
    await expect(shown.locator('.pres-caption-name')).toHaveText('Hades');
    const closed = shown.waitForEvent('close', { timeout: HEARTBEAT_MS + 3000 });
    await page.close();
    await closed;
  });

  test("C8 edge: a live trailer's controls drive the TV, showing one state at a time", async ({ page }) => {
    await fakePlayback(page);
    await hookPresentation(page, { fakePlayback: true, neverActivated: true });
    await mockApi(page, { states: ['playable-trailers'] });
    await page.goto('/game/1145360?shot=v1');
    const lightbox = page.locator('#screenshot-lightbox');
    await expect(lightbox.locator('.lb-caption-text')).toHaveText('Hades'); // opened: P is now the lightbox's
    const shown = await startPresenting(page);
    const tv = shown.locator('video.pres-media');
    await expect(tv).toHaveJSProperty('paused', false);
    await goLive(page);
    // One overlay at a time: failed > buffering > paused or ended > playing.
    const overlays = () =>
      lightbox.evaluate((lb) =>
        ['.lb-error', '.lb-bigplay', '.lb-tvplaying'].filter((sel) => {
          const el = lb.querySelector<HTMLElement>(sel)!;
          return el.checkVisibility({ opacityProperty: true, visibilityProperty: true });
        }),
      );
    await expect.poll(overlays).toEqual(['.lb-tvplaying']);
    await expect(lightbox.locator('.lb-tvplaying')).toHaveText('Playing on TV');

    await reachForControls(page);
    await lightbox.getByRole('button', { name: 'Pause the TV' }).click();
    await expect(tv).toHaveJSProperty('paused', true);
    await expect.poll(overlays).toEqual(['.lb-bigplay']);
    await lightbox.getByRole('button', { name: 'Play trailer on the TV' }).click();
    await expect(tv).toHaveJSProperty('paused', false);

    await reachForControls(page);
    await lightbox.getByRole('button', { name: 'Mute the TV' }).click();
    await expect(tv).toHaveJSProperty('muted', true);
    // Unmuted before a click there, the TV waits for one, and the lightbox says so.
    await lightbox.getByRole('button', { name: 'Unmute the TV' }).click();
    await expect(lightbox.locator('.lb-vc-mute')).toHaveAttribute('aria-disabled', 'true');
    await expect(lightbox.locator('.lb-unmute')).toHaveText('Click the TV for sound');
    await expect(lightbox.locator('.lb-status')).toContainText('Click the TV for sound');

    // Seeking: Shift+→ and L add up on the TV's own position.
    await tv.evaluate((v: HTMLVideoElement) => (v.currentTime = 30));
    await lightbox.locator('.lb-surface').focus();
    await page.keyboard.press('Shift+ArrowRight');
    await page.keyboard.press('l');
    await expect(tv).toHaveJSProperty('currentTime', 45);
    const scrub = lightbox.getByRole('slider', { name: 'Seek on the TV' });
    // Focused by a click, the scrubber takes no key of its own: the same shortcuts as anywhere.
    await scrub.focus();
    await page.keyboard.press('Shift+ArrowLeft');
    await expect(tv).toHaveJSProperty('currentTime', 40);

    await shown.evaluate(() => (window as unknown as { presTest: PresTest }).presTest.stall());
    await expect(lightbox).toHaveClass(/lb--buffering/);
    await expect.poll(overlays).toEqual([]);
    await shown.evaluate(() => (window as unknown as { presTest: PresTest }).presTest.resume());
    await expect(lightbox).not.toHaveClass(/lb--buffering/);

    await tv.evaluate((v: HTMLVideoElement) => {
      v.currentTime = 90;
      v.pause();
      v.dispatchEvent(new Event('ended'));
    });
    await expect.poll(overlays).toEqual(['.lb-bigplay']);
    await lightbox.getByRole('button', { name: 'Replay on the TV' }).click();
    await expect.poll(() => tv.evaluate((v: HTMLVideoElement) => [v.currentTime, v.paused])).toEqual([0, false]);
  });

  test('C8 edge: what the TV fails to load the live lightbox says, and retries', async ({ page }) => {
    await mockApi(page, { states: ['broken-trailer'] });
    await page.goto('/game/1145360?shot=s1');
    const lightbox = page.locator('#screenshot-lightbox');
    await expect(lightbox.locator('.lb-caption-text')).toHaveText('Hades'); // opened: P is now the lightbox's
    const shown = await startPresenting(page);
    await expect(shown.locator('.pres-caption-name')).toHaveText('Hades');
    await goLive(page);
    await page.keyboard.press('ArrowLeft'); // the trailer, broken
    await expect(shown.getByRole('alert')).toHaveText("Couldn't load this video.");
    await expect(lightbox.getByRole('alert')).toContainText("Couldn't load on the TV");
    const retried = shown.evaluate(
      (name) =>
        new Promise((resolve) => {
          new BroadcastChannel(name).onmessage = (e) => e.data?.control === 'retry' && resolve(true);
        }),
      PRESENTATION_CHANNEL,
    );
    await lightbox.getByRole('button', { name: 'Retry' }).click();
    expect(await retried).toBe(true);
    // A step away: no failure that isn't this item's.
    await page.keyboard.press('ArrowRight');
    await expect(lightbox.getByRole('alert')).toBeHidden();
  });

  test('C8 edge: Back to preview leaves the TV as it is', async ({ page }) => {
    await fakePlayback(page);
    await hookPresentation(page, { fakePlayback: true });
    await mockApi(page, { states: ['playable-trailers'] });
    await page.goto('/game/1145360?shot=v1');
    const lightbox = page.locator('#screenshot-lightbox');
    await expect(lightbox.locator('.lb-caption-text')).toHaveText('Hades'); // opened: P is now the lightbox's
    const shown = await startPresenting(page);
    const tv = shown.locator('video.pres-media');
    await expect(tv).toHaveJSProperty('paused', false);
    await goLive(page);
    await expect(lightbox.locator('.lb-status')).toContainText('Live on TV'); // its timer done before the clock's
    await page.clock.install(); // after the TV opens: its windows below run on it too
    await tv.evaluate((v: HTMLVideoElement) => (v.currentTime = 30));
    await expect(lightbox.locator('.lb-vc-time')).toHaveText(/^0:3\d/);
    await lightbox.getByRole('button', { name: 'Back to preview' }).click();
    await expect(lightbox.locator('.lb-live')).toHaveCount(0);
    await expect(lightbox.locator('.present-chip')).toBeVisible();
    await expect(lightbox.locator('.lb-status')).toContainText('Preview');
    // The local trailer waits for a press, from where the TV was.
    const local = lightbox.locator('video');
    await expect(local).toHaveCount(1);
    await page.clock.runFor(500);
    expect((await localTrailer(page)).paused).toBe(true);
    await page.keyboard.press(' ');
    await expect.poll(async () => (await localTrailer(page)).paused).toBe(false);
    expect((await localTrailer(page)).t).toBeGreaterThanOrEqual(30);
    expect((await localTrailer(page)).t).toBeLessThan(40);
    await page.keyboard.press('ArrowRight');
    await page.clock.runFor(500);
    expect(await sentShots(shown)).toEqual(['v1']);
    expect(await tv.evaluate((v: HTMLVideoElement) => [v.currentTime, v.paused])).toEqual([30, false]);
    // Live on it again, the TV gone: no sound starting here by itself.
    await goLive(page);
    await expect(local).toHaveCount(0);
    await shown.close();
    await expect(lightbox.locator('.lb-live')).toHaveCount(0);
    await expect(local).toHaveCount(1);
    await page.clock.runFor(300);
    expect((await localTrailer(page)).paused).toBe(true);
  });

  test("C8 edge: the chip opens what's on the TV in the lightbox, steering it from that game, without sending it again", async ({
    page,
  }) => {
    await hookPresentation(page, {});
    await asPlayer(page, ALICE, { recentGames: [620, 1145360, 892970] });
    await page.goto('/game/1145360?shot=s1');
    const lightbox = page.locator('#screenshot-lightbox');
    await expect(lightbox.locator('.lb-caption-text')).toHaveText('Hades'); // opened: P is now the lightbox's
    const shown = await startPresenting(page);
    await page.clock.install(); // after the TV opens: its windows below run on it too
    await expect.poll(() => sentShots(shown)).toEqual(['s1']);
    await page.keyboard.press('Escape');
    await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Home' }).click();
    await expect(page).toHaveURL(/\/$/);
    await page.getByRole('button', { name: "Open what's on the TV" }).click();
    await expect(lightbox.locator('.lb-caption-text')).toHaveText('Hades');
    await expect(lightbox.locator('.lb-live')).toBeVisible();
    await page.clock.runFor(500);
    expect(await sentShots(shown)).toEqual(['s1']);
    await page.keyboard.press('ArrowDown');
    await expect(shown.locator('.pres-caption-name')).toHaveText('Valheim');
  });

  test("C8 edge: after a reload, the chip opens what's on the TV once its game's media are in", async ({ page }) => {
    await hookPresentation(page, {});
    await page.goto('/game/1145360?shot=s2');
    const lightbox = page.locator('#screenshot-lightbox');
    await expect(lightbox.locator('.lb-caption-text')).toHaveText('Hades'); // opened: P is now the lightbox's
    const shown = await startPresenting(page);
    await page.clock.install(); // after the TV opens: its windows below run on it too
    await expect.poll(() => sentShots(shown)).toEqual(['s2']);
    await page.keyboard.press('Escape');
    await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Home' }).click();
    await expect(page).toHaveURL(/\/$/);
    const hadesMedia = await gate(page, '**/api/game-meta/1145360');
    await page.reload();
    await expect(page.getByRole('banner').locator('.present-chip')).toContainText('Hades');
    await page.getByRole('button', { name: "Open what's on the TV" }).click();
    await hadesMedia.requested;
    await expect(page.locator('#panel-title')).toHaveText('Hades');
    await expect(lightbox).not.toHaveAttribute('open');
    hadesMedia.release();
    await expect(lightbox.locator('.lb-status')).toContainText('Screenshot 2 of 3');
    await expect(lightbox.locator('.lb-live')).toBeVisible();
    await page.clock.runFor(500);
    expect(await sentShots(shown)).toEqual(['s2']);
  });

  test("C8 edge: a game step onto media that don't load puts its Cover on the TV", async ({ page }) => {
    await hookPresentation(page, {});
    await asPlayer(page, ALICE, { recentGames: [620, 1145360, 105600] });
    await page.route('**/api/game-meta/105600', (route) =>
      route.fulfill({ status: 502, json: { error: "Steam store didn't answer" } }),
    );
    await page.goto('/game/1145360?shot=s1');
    const lightbox = page.locator('#screenshot-lightbox');
    await expect(lightbox.locator('.lb-caption-text')).toHaveText('Hades');
    const shown = await startPresenting(page);
    await expect.poll(() => sentShots(shown)).toEqual(['s1']);
    await goLive(page);
    await page.keyboard.press('ArrowDown');
    await expect(lightbox.locator('.lb-caption-text')).toHaveText('Terraria');
    await expect(shown.locator('.pres-caption-name')).toHaveText('Terraria');
    expect(await sentShots(shown)).toEqual(['s1', 'banner']);
  });

  test("C8 edge: keys pressed on the TV step it through the main window's lightbox, opening it live if need be", async ({
    page,
  }) => {
    await hookPresentation(page, {});
    await page.goto('/game/1145360');
    await expect(page.locator('#panel-title')).toHaveText('Hades');
    await page.getByRole('button', { name: 'Screenshot 1 of 3' }).click();
    const shown = await startPresenting(page); // from the panel: no lightbox
    await expect.poll(() => sentShots(shown)).toEqual(['s1']);
    await shown.locator('.pres').click(); // its first click; then keys go on to the main window
    await shown.keyboard.press('ArrowRight');
    await expect(page.locator('#screenshot-lightbox .lb-live')).toBeVisible();
    await expect.poll(() => sentShots(shown)).toEqual(['s1', 's2']);
    await shown.keyboard.press('ArrowRight');
    await expect.poll(() => sentShots(shown)).toEqual(['s1', 's2', 's3']);
  });

  test('C8 edge: arrows pressed on the TV during a preview step the TV, not the preview', async ({ page }) => {
    await hookPresentation(page, {});
    await page.goto('/game/1145360?shot=s1');
    const lightbox = page.locator('#screenshot-lightbox');
    await stillShown(page, 'Screenshot 1 of 3');
    const shown = await startPresenting(page);
    await expect.poll(() => sentShots(shown)).toEqual(['s1']);
    await page.keyboard.press('End');
    const counter = lightbox.locator('.lb-counter-n');
    await expect(counter).toHaveText('5 / 5');
    await shown.locator('.pres').click(); // its first click; then keys go on to the main window
    await shown.keyboard.press('ArrowRight');
    await expect.poll(() => sentShots(shown)).toEqual(['s1', 's2']);
    // Held, it steps once: the TV would flash through them.
    await shown.keyboard.down('ArrowLeft');
    await shown.keyboard.down('ArrowLeft');
    await shown.keyboard.up('ArrowLeft');
    await expect.poll(() => sentShots(shown)).toEqual(['s1', 's2', 's1']);
    // The others only have it say what it shows.
    const captions = () =>
      shown.evaluate(
        () => (window as unknown as { presTest: PresTest }).presTest.heard.filter((m) => m.type === 'caption').length,
      );
    expect(await captions()).toBe(0);
    await shown.keyboard.press('ArrowDown');
    await expect.poll(captions).toBe(1);
    await expect(shown.locator('.pres-caption')).toHaveClass(/pres-caption--on/);
    expect(await sentShots(shown)).toEqual(['s1', 's2', 's1']);
    await expect(counter).toHaveText('5 / 5');
    await expect(lightbox.locator('.lb-live')).toHaveCount(0);
  });

  test('C8 edge: hidden behind a fullscreen TV, the main window sends a key held there once, on its release', async ({
    page,
  }) => {
    await hookPresentation(page, {});
    await page.goto('/game/1145360?shot=s3');
    const lightbox = page.locator('#screenshot-lightbox');
    await expect(lightbox.locator('.lb-caption-text')).toHaveText('Hades'); // opened: P is now the lightbox's
    const shown = await startPresenting(page);
    await expect.poll(() => sentShots(shown)).toEqual(['s3']);
    await goLive(page);
    await shown.locator('.pres').click();
    // Hidden, its timers throttled: frozen here, so only the release can send it.
    await page.clock.install();
    await page.clock.pauseAt(Date.now() + 60_000);
    await page.evaluate(() =>
      Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' }),
    );
    for (let i = 0; i < 3; i++) await shown.keyboard.down('ArrowLeft');
    await shown.keyboard.up('ArrowLeft');
    await expect.poll(() => sentShots(shown)).toEqual(['s3', 's2', 'v1']); // the first at once, then on release
    await page.clock.runFor(300);
    expect(await sentShots(shown)).toEqual(['s3', 's2', 'v1']);
  });

  test("C8 edge: a live trailer's scrubber seeks the TV once when let go; a cancelled drag sends nothing and lets the TV's time back", async ({
    page,
  }) => {
    await fakePlayback(page);
    await hookPresentation(page, { fakePlayback: true });
    await mockApi(page, { states: ['playable-trailers'] });
    await page.goto('/game/1145360?shot=v1');
    const lightbox = page.locator('#screenshot-lightbox');
    await expect(lightbox.locator('.lb-caption-text')).toHaveText('Hades'); // opened: P is now the lightbox's
    const shown = await startPresenting(page);
    const tv = shown.locator('video.pres-media');
    await expect(tv).toHaveJSProperty('paused', false);
    await goLive(page);
    await reachForControls(page);
    const scrub = lightbox.getByRole('slider', { name: 'Seek on the TV' });
    const box = await visibleBox(scrub);
    const seeks = () =>
      shown.evaluate(
        () =>
          (window as unknown as { presTest: PresTest }).presTest.heard.filter(
            (m) => (m.control as { seekTo?: number })?.seekTo != null,
          ).length,
      );
    await page.mouse.move(box.x + box.width * 0.2, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width * 0.5, box.y + box.height / 2, { steps: 5 });
    await page.mouse.up();
    await expect.poll(() => tv.evaluate((v: HTMLVideoElement) => Math.round(v.currentTime / 9))).toBe(5); // ≈ 45 s of 90
    expect(await seeks()).toBe(1);
    await scrub.dispatchEvent('pointerdown');
    await scrub.dispatchEvent('pointercancel');
    await tv.evaluate((v: HTMLVideoElement) => (v.currentTime = 72)); // reported at once (seeked)
    await expect.poll(() => scrub.evaluate((el: HTMLInputElement) => Math.round(Number(el.value) * 10))).toBe(8);
    expect(await seeks()).toBe(1);
  });

  test('C8 edge: P in a lightbox with nothing presented opens the TV on its media, once', async ({ page }) => {
    // A second present() in the same keydown (the panel's own P, once the lightbox closed) would send it the media.
    await page.addInitScript(() => {
      const w = window as unknown as { posts: number; postsAtKey: number[] };
      w.posts = 0;
      w.postsAtKey = [];
      const post = BroadcastChannel.prototype.postMessage;
      BroadcastChannel.prototype.postMessage = function (this: BroadcastChannel, msg: { type?: string }) {
        if (msg?.type === 'onAir') w.posts++;
        return post.call(this, msg);
      };
      addEventListener('keydown', () => setTimeout(() => w.postsAtKey.push(w.posts)), true); // once dispatched
    });
    await page.goto('/game/1145360');
    await expect(page.locator('#panel-title')).toHaveText('Hades');
    await page.getByRole('button', { name: 'Screenshot 3 of 3' }).click();
    await page.getByRole('link', { name: 'Open in lightbox' }).click();
    const lightbox = page.locator('#screenshot-lightbox');
    await expect(lightbox).toHaveAttribute('open');
    let popups = 0;
    page.on('popup', () => popups++);
    const popup = page.waitForEvent('popup', { timeout: 3000 });
    await page.keyboard.press('p');
    const shown = await popup;
    await expect(shown.locator('img.pres-media')).toHaveAttribute('src', /Screenshot%203/);
    await expect(lightbox).toHaveAttribute('open');
    await expect(lightbox.locator('.lb-present')).toHaveAccessibleName('On TV: present again');
    await expect(page.getByRole('banner').locator('.present-chip')).toContainText('Hades');
    expect(popups).toBe(1);
    expect(await page.evaluate(() => (window as unknown as { postsAtKey: number[] }).postsAtKey)).toEqual([0]);
  });

  test("C8 edge: a trailer the browser won't play with sound there says a click gives it; the next media cross-fades in", async ({
    page,
  }) => {
    await hookPresentation(page, { fakePlayback: true, refusedSound: true });
    await mockApi(page, { states: ['playable-trailers'] });
    await page.goto('/game/1145360');
    await expect(page.locator('#panel-title')).toHaveText('Hades');
    await page.getByRole('button', { name: 'Trailer 1 of 1' }).click();
    const shown = await startPresenting(page);
    const card = shown.locator('.pres-card');
    await expect(card).toHaveText('Click for fullscreen and sound');
    await expect(card).toHaveCSS('background-color', 'rgba(0, 0, 0, 0.7)'); // the TV's glass, darker than the lightbox's
    await shown.locator('.pres').click();
    await expect(card).toBeHidden();
    await expect(shown.getByText('Click for sound')).toBeHidden();
    expect(await shown.locator('video.pres-media').evaluate((v: HTMLVideoElement) => v.muted)).toBe(false);
    // The trailer fades out over the screenshot presented next (1 ms here, under reduced motion).
    await shown.evaluate(() => {
      const w = window as unknown as { ghosts: number };
      w.ghosts = 0;
      new MutationObserver((records) => {
        for (const r of records)
          for (const n of r.addedNodes) if ((n as Element).classList?.contains('pres-ghost')) w.ghosts++;
      }).observe(document.querySelector('.pres')!, { childList: true });
    });
    await page.getByRole('button', { name: 'Screenshot 1 of 3' }).click();
    await page.keyboard.press('p');
    await expect.poll(() => shown.evaluate(() => (window as unknown as { ghosts: number }).ghosts)).toBe(1);
    await expect(shown.locator('.pres-ghost')).toHaveCount(0);
    await expect(shown.locator('img.pres-media')).toHaveAttribute('src', /Screenshot%201/);
  });

  test('C8 edge: before its first click, the TV says what a click does; then never again', async ({ page }) => {
    await page.goto('/game/1145360');
    await expect(page.locator('#panel-title')).toHaveText('Hades');
    const shown = await startPresenting(page);
    const card = shown.locator('.pres-card');
    await expect(card).toHaveText('Click for fullscreen'); // a screenshot: no sound to give
    await shown.locator('.pres').click();
    await expect(card).toBeHidden();
    await page.getByRole('button', { name: 'Screenshot 1 of 3' }).click();
    await page.keyboard.press('p');
    await expect(shown.locator('img.pres-media')).toHaveAttribute('src', /Screenshot%201/);
    await expect(card).toBeHidden();
  });

  test('C8 edge: a trailer the browser lets play with sound starts with it, no pill', async ({ page }) => {
    await hookPresentation(page, { fakePlayback: true });
    await mockApi(page, { states: ['playable-trailers'] });
    await page.goto('/game/1145360');
    await page.getByRole('button', { name: 'Trailer 1 of 1' }).click();
    const shown = await startPresenting(page);
    const video = shown.locator('video.pres-media');
    await expect(video).toHaveJSProperty('paused', false);
    expect(await video.evaluate((v: HTMLVideoElement) => v.muted)).toBe(false);
    await expect(shown.getByText('Click for sound')).toBeHidden();
  });

  test('C8 edge: a click on the TV enters fullscreen, and no later click leaves it; F and double-click do', async ({
    page,
  }) => {
    await page.goto('/game/1145360');
    await expect(page.locator('#panel-title')).toHaveText('Hades');
    const shown = await startPresenting(page);
    await page.clock.install(); // after the TV opens: its windows below run on it too
    await expect(shown.locator('.pres-caption-name')).toHaveText('Hades');
    const fullscreen = () => shown.evaluate(() => !!document.fullscreenElement);
    // Chromium 159 grants fullscreen only to a focused window, and a headless popup opens unfocused. Remove once https://github.com/microsoft/playwright/issues/44288 is fixed
    await shown.bringToFront();
    // A double-click as the first: its second half doesn't undo the first's fullscreen.
    await shown.locator('.pres').dblclick();
    await expect.poll(fullscreen).toBe(true);
    await page.clock.runFor(600);
    await shown.locator('.pres').click(); // someone in the room
    await page.clock.runFor(200);
    expect(await fullscreen()).toBe(true);
    await shown.keyboard.press('Control+f'); // the browser's find
    await page.clock.runFor(200);
    expect(await fullscreen()).toBe(true);
    await shown.keyboard.press('f');
    await expect.poll(fullscreen).toBe(false);
    await shown.locator('.pres').dblclick();
    await expect.poll(fullscreen).toBe(true);
  });

  test("C8 edge: P on what's already up doesn't restart it; on an ended trailer, it does", async ({ page }) => {
    await hookPresentation(page, { fakePlayback: true });
    await mockApi(page, { states: ['playable-trailers'] });
    await page.goto('/game/1145360');
    await page.getByRole('button', { name: 'Trailer 1 of 1' }).click();
    const shown = await startPresenting(page);
    await page.clock.install(); // after the TV opens: its windows below run on it too
    const video = shown.locator('video.pres-media');
    await expect(video).toHaveJSProperty('paused', false);
    await video.evaluate((v: HTMLVideoElement) => {
      const w = window as unknown as { plays: number; ghosts: number };
      w.plays = w.ghosts = 0;
      v.addEventListener('play', () => w.plays++);
      new MutationObserver(() => w.ghosts++).observe(document.querySelector('.pres')!, { childList: true });
      v.currentTime = 30;
    });
    const seen = () =>
      shown.evaluate(() => {
        const { plays, ghosts } = window as unknown as { plays: number; ghosts: number };
        return { plays, ghosts };
      });
    await page.keyboard.press('p');
    await page.clock.runFor(300);
    expect(await seen()).toEqual({ plays: 0, ghosts: 0 });
    expect(await video.evaluate((v: HTMLVideoElement) => v.currentTime)).toBe(30);
    await video.evaluate((v: HTMLVideoElement) => {
      v.pause();
      Object.defineProperty(v, 'ended', { get: () => true });
    });
    await page.keyboard.press('p');
    await expect.poll(async () => (await seen()).plays).toBe(1);
  });

  test('C8 edge: P on a trailer paused at a chosen moment plays it on the TV from there', async ({ page }) => {
    await fakePlayback(page);
    await hookPresentation(page, { fakePlayback: true });
    await mockApi(page, { states: ['playable-trailers'] });
    await page.goto('/game/1145360?shot=v1');
    const local = page.locator('#screenshot-lightbox video');
    await expect(local).toHaveJSProperty('paused', false);
    await page.keyboard.press(' ');
    await local.evaluate((v: HTMLVideoElement) => (v.currentTime = 42)); // where the pause landed
    const shown = await startPresenting(page);
    const tv = shown.locator('video.pres-media');
    await expect(tv).toHaveJSProperty('currentTime', 42);
    await expect(tv).toHaveJSProperty('paused', false);
  });

  test("C8 edge: P sends a trailer not up yet from where a seek, a pressed play or an unmute chose, over what's on the TV", async ({
    page,
  }) => {
    const { lightbox, shown } = await previewTrailer(page);
    const local = lightbox.locator('video');
    const at = (t: number) => local.evaluate((v: HTMLVideoElement, t) => (v.currentTime = t), t);
    const starts = async () => ((await sentOnAir(shown)) as { startAt?: number }[]).map((m) => m.startAt);
    // Afresh each time: the TV on a picture, the trailer autoplaying here.
    const again = async () => {
      await page.keyboard.press('ArrowRight');
      await expect(local).toHaveCount(0);
      await page.keyboard.press('p');
      await expect(lightbox.locator('.present-chip')).toContainText('Screenshot 1 / 3');
      await page.keyboard.press('ArrowLeft');
      await expect(local).toHaveJSProperty('paused', false);
    };
    await at(20);
    await page.keyboard.press('Shift+ArrowRight');
    await page.keyboard.press('p');
    await expect.poll(starts).toEqual([undefined, 25]);

    await again();
    await local.evaluate((v: HTMLVideoElement) => v.pause()); // not the host's: the browser's, on a hidden tab
    await page.keyboard.press(' ');
    await expect(local).toHaveJSProperty('paused', false);
    await at(33);
    await page.keyboard.press('p');
    await expect.poll(starts).toEqual([undefined, 25, undefined, 33]);

    await again();
    await lightbox.locator('.lb-unmute').click();
    await at(41);
    await page.keyboard.press('p');
    await expect.poll(starts).toEqual([undefined, 25, undefined, 33, undefined, 41]);
  });

  test("C8 edge: P on an autoplayed preview starts the TV at 0; on the item already up, it doesn't seek", async ({
    page,
  }) => {
    await fakePlayback(page);
    await hookPresentation(page, { fakePlayback: true });
    await mockApi(page, { states: ['playable-trailers'] });
    await page.goto('/game/1145360?shot=v1');
    const local = page.locator('#screenshot-lightbox video');
    await expect(local).toHaveJSProperty('paused', false);
    await local.evaluate((v: HTMLVideoElement) => (v.currentTime = 20)); // played on by itself
    const shown = await startPresenting(page);
    const tv = shown.locator('video.pres-media');
    await expect(tv).toHaveJSProperty('paused', false);
    const sent = async () => (await sentOnAir(shown)) as { startAt?: number }[];
    expect((await sent()).map((m) => m.startAt)).toEqual([undefined]);
    // Paused on the TV, then sought here: P again moves nothing there.
    await tv.evaluate((v: HTMLVideoElement) => {
      v.currentTime = 50;
      v.pause();
    });
    await page.keyboard.press('Shift+ArrowRight');
    await page.keyboard.press('p');
    await expect.poll(async () => (await sent()).length).toBe(2);
    expect(await tv.evaluate((v: HTMLVideoElement) => [v.currentTime, v.paused])).toEqual([50, true]);
    // Once ended, it plays again.
    await tv.evaluate((v: HTMLVideoElement) => (v.currentTime = 90));
    await page.keyboard.press('p');
    await expect(tv).toHaveJSProperty('paused', false);
  });

  test('C8 edge: the TV seeks where it is told and reports seeks and stalls at once', async ({ page }) => {
    await hookPresentation(page, { fakePlayback: true });
    await mockApi(page, { states: ['playable-trailers'] });
    await page.goto('/game/1145360');
    await page.getByRole('button', { name: 'Trailer 1 of 1' }).click();
    const shown = await startPresenting(page);
    const video = shown.locator('video.pres-media');
    await expect(video).toHaveJSProperty('paused', false);
    await video.evaluate((v: HTMLVideoElement) => (v.currentTime = 30));
    // Presses add up on the TV's own position, not on a report main may not have yet.
    await tellTv(page, { type: 'control', control: { seekBy: 10 } });
    await tellTv(page, { type: 'control', control: { seekBy: 10 } });
    await expect(video).toHaveJSProperty('currentTime', 50);
    await tellTv(page, { type: 'control', control: { seekTo: 5 } });
    await expect(video).toHaveJSProperty('currentTime', 5);
    // Within the 1 s the time reports wait: the seek's own report.
    await expect.poll(() => lastPlayback(shown)).toMatchObject({ t: 5 });
    await shown.evaluate(() => (window as unknown as { presTest: PresTest }).presTest.stall());
    await expect.poll(() => lastPlayback(shown)).toMatchObject({ buffering: true });
    await shown.evaluate(() => (window as unknown as { presTest: PresTest }).presTest.resume());
    await expect.poll(() => lastPlayback(shown)).toMatchObject({ buffering: false });
  });

  test("C8 edge: a screenshot whose thumbnail is broken but picture loads isn't called broken", async ({ page }) => {
    await mockApi(page, { states: ['slow-media'] }); // media served from /api/mock-media, so a thumbnail can fail alone
    await page.context().route('**/api/mock-media/**?thumb', (route) => route.fulfill({ status: 404 }));
    await page.goto('/game/1145360');
    await expect(page.locator('#panel-title')).toHaveText('Hades');
    await page.getByRole('button', { name: 'Screenshot 1 of 3' }).click();
    const shown = await startPresenting(page);
    await expect(shown.locator('img.pres-media')).toHaveAttribute('src', /full/);
    await expect(shown.getByRole('alert')).toHaveCount(0);
  });

  test('C8 edge: a trailer that fails to load says so on the presentation', async ({ page }) => {
    await mockApi(page, { states: ['broken-trailer'] });
    await page.goto('/game/1145360');
    await expect(page.locator('#panel-title')).toHaveText('Hades');
    await page.getByRole('button', { name: 'Trailer 1 of 1' }).click();
    const shown = await startPresenting(page);
    const error = shown.getByRole('alert');
    await expect(error).toHaveText("Couldn't load this video.");
    await page.getByRole('button', { name: 'Screenshot 1 of 3' }).click();
    await page.keyboard.press('p');
    await expect(shown.locator('img.pres-media')).toHaveAttribute('src', /Screenshot%201/);
    await expect(error).toBeHidden();
  });
});

test("C8 edge: the lightbox offers Present on a computer only, a touch screen's having no second window", async ({
  page,
}, testInfo) => {
  await page.goto('/game/1145360?shot=s1');
  const lightbox = page.locator('#screenshot-lightbox');
  await expect(lightbox.locator('.lb-caption-text')).toHaveText('Hades');
  await expect(lightbox.locator('.lb-close')).toBeVisible();
  await expect(lightbox.locator('.lb-present')).toBeVisible({ visible: testInfo.project.name !== 'phone' });
});

test('C8 edge: the tokens shared with the TV leave the app as it was', async ({ page }) => {
  await page.goto('/game/1145360?shot=s1');
  await expect(page.locator('#screenshot-lightbox')).toHaveAttribute('open');
  await expect(page.locator('body')).toHaveCSS('background-color', 'rgb(15, 20, 32)'); // --bg
  await expect(page.locator('.lb-close')).toHaveCSS('background-color', 'rgba(0, 0, 0, 0.55)'); // --glass-bg
  await expect(page.locator('.lb-close')).toHaveCSS('backdrop-filter', 'blur(12px) saturate(1.4)');
});

test('C1.4: compare three players — one table grouped from "all" to "only one"', async ({ page }) => {
  await page.goto('/lists/compare?u=alice&u=bob&u=carol');
  await expect(groupRows(page)).toHaveCount(6);
  const labels = await groupRows(page).allInnerTexts();
  expect(labels.map((l) => l.replace(/\s+/g, ' '))).toEqual([
    expect.stringContaining('All 3'),
    expect.stringContaining('Alice + Bob — not Carol'),
    expect.stringContaining('Bob + Carol — not Alice'),
    expect.stringContaining('Only Alice'),
    expect.stringContaining('Only Bob'),
    expect.stringContaining('Only Carol'),
  ]);
  // One toolbar, and the comparison lives in the URL alone (nothing stored as "my" account).
  await expect(page.getByRole('button', { name: 'Columns' })).toHaveCount(1);
  expect(await page.evaluate(() => localStorage.getItem('steam.isonoe.net:prefs') ?? '')).not.toContain(
    'currentAccount',
  );
});

test("C1 edge: an unsaved change stays with its comparison, not the next group's", async ({ page }) => {
  await asPlayer(page, ALICE);
  await page.goto('/lists/compare?u=alice&u=bob&u=carol');
  await expect(groupRows(page).first()).toBeVisible();
  await page.locator('.dt-th[data-col-key="name"] .dt-th-sort').click();
  const banner = page.locator('.pref-unsaved-banner');
  await expect(banner).toContainText('Unsaved changes to your comparison layout (Sort)');

  await page.goto('/lists/compare?u=alice&u=bob&u=dave');
  await expect(groupRows(page).first()).toBeVisible();
  await expect(banner).toHaveCount(0);

  await page.goto('/lists/compare?u=alice&u=bob&u=carol');
  await expect(banner).toContainText('Unsaved changes to your comparison layout (Sort)');
});

test("C1 edge: the account's ungrouped comparison layout keeps the comparison grouped, unchanged", async ({ page }) => {
  await mockApi(page, { states: ['signed-in'] });
  // The account's saved comparison layout, with the grouping removed: adopted, then reloaded.
  const now = Date.now();
  const compareListView = { value: { groupBy: [], sorts: [{ key: 'name', dir: 'asc' }] }, updatedAt: now };
  const prefs = { ...signedInPrefs(now), compareListView };
  await page.route('**/api/me', (route) => route.fulfill({ json: { steamid: SIGNED_IN.steamid, prefs } }));
  await page.goto('/lists/compare?u=alice&u=bob');
  // The saved name sort applies (the default sorts by rating)…
  await expect(page.getByRole('columnheader', { name: /^Name/ })).toHaveAttribute('aria-sort', 'ascending');
  await expect(groupRows(page)).toHaveCount(3); // …but the comparison stays grouped
  await expect(page.locator('.pref-unsaved-banner')).toHaveCount(0); // and nobody changed anything
});

test('L3 edge: a table change waits for Save, survives a reload in the tab, and Discard drops it', async ({ page }) => {
  await asPlayer(page, ALICE);
  await page.goto('/lists/owned');
  await expect(rows(page)).toHaveCount(6);
  const header = page.locator('.dt-th[data-col-key="releaseDate"]');
  await header.locator('.dt-th-sort').click();
  const banner = page.locator('.pref-unsaved-banner');
  await expect(banner).toContainText('Unsaved changes to your Owned layout (Sort)');
  const stored = () => page.evaluate(() => localStorage.getItem('steam.isonoe.net:prefs') ?? '');
  expect(await stored()).not.toContain('releaseDate');
  await page.reload();
  await expect(header).toHaveAttribute('aria-sort', /ascending|descending/);
  await expect(banner).toContainText('Unsaved changes to your Owned layout (Sort)');
  await banner.getByRole('button', { name: 'Discard' }).click();
  await expect(header).not.toHaveAttribute('aria-sort', /ascending|descending/);
  await expect(banner).toHaveCount(0);

  await header.locator('.dt-th-sort').click();
  await banner.getByRole('button', { name: 'Save' }).click();
  await expect(banner).toHaveCount(0);
  expect(await stored()).toContain('releaseDate');
});

test("L3 edge: Save and Discard hand focus to Share layout as the banner goes, not the page's top", async ({
  page,
}) => {
  await asPlayer(page, ALICE);
  await page.goto('/lists/owned');
  const sort = page.locator('.dt-th[data-col-key="releaseDate"] .dt-th-sort');
  const banner = page.locator('.pref-unsaved-banner');
  const share = page.getByRole('button', { name: 'Share layout' });
  await sort.click();
  await banner.getByRole('button', { name: 'Discard' }).focus();
  await page.keyboard.press('Enter');
  await expect(banner).toHaveCount(0);
  await expect(share).toBeFocused();
  await sort.click();
  await banner.getByRole('button', { name: 'Save' }).click();
  await expect(banner).toHaveCount(0);
  await expect(share).toBeFocused();
});

test('Y1 edge: signed in, a saved table layout syncs, without page or search, and only on Save', async ({ page }) => {
  await mockApi(page, { states: ['signed-in'] });
  // An account with no prefs: nothing to adopt, so no reload under the typing.
  await page.route('**/api/me', (route) => route.fulfill({ json: { steamid: SIGNED_IN.steamid, prefs: {} } }));
  const pushed: unknown[] = [];
  await page.route('**/api/me/prefs/bundlesBrowseView', async (route) => {
    pushed.push(route.request().postDataJSON().value);
    await route.fulfill({ json: { ok: true } });
  });
  await page.goto('/bundles');
  await page.locator('.dt-search-input').fill('humble');
  await page.locator('.list-stat-btn[aria-pressed="false"]').first().click();
  const banner = page.locator('.pref-unsaved-banner');
  await expect(banner).toContainText('Unsaved changes to your bundles layout');
  expect(pushed).toEqual([]);
  await banner.getByRole('button', { name: 'Save' }).click();
  await expect.poll(() => pushed.length).toBe(1);
  expect(pushed[0]).not.toHaveProperty('searchQuery');
  expect(pushed[0]).not.toHaveProperty('page');
});

test('C1 edge: a private player is named in the title and the warning, not as typed', async ({ page }) => {
  await asPlayer(page, ALICE);
  await page.goto('/lists/compare?u=alice&u=frank');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Alice vs. Frank');
  const warning = page.locator('.compare-failures');
  await expect(warning.locator('strong')).toHaveText('Frank');
  await expect(warning).toContainText(PRIVATE_LIBRARY);
  await expect(warning.getByRole('link', { name: /Steam privacy settings/ })).toBeVisible();
});

test('C1 edge: my account comes first, is prefilled, and only once', async ({ page }) => {
  await asPlayer(page, BOB); // Bob's steamid sorts after Alice's
  await page.goto('/lists/compare?u=alice&u=bob');
  await expect(page.getByRole('heading', { name: 'Bob vs. Alice' })).toBeVisible();

  await page.goto('/lists/compare?u=bob&u=bob');
  await expect(page.getByRole('main')).toContainText('Bob is in two player boxes');

  await page.goto('/lists/compare');
  await expect(page.locator('.compare-form')).toContainText('Bob');
});

test('C1 edge: the comparison states its mode once, in its select', { tag: '@any-width' }, async ({ page }) => {
  await asPlayer(page, ALICE);
  await page.goto('/lists/compare?u=alice&u=bob');
  await expect(page.getByRole('heading', { name: 'Alice vs. Bob' })).toBeVisible();
  await expect(page.getByLabel("How to combine these players' libraries")).toHaveValue('group-by-membership');
  await expect(page.locator('.chip--label-kind', { hasText: 'Grouped by membership' })).toHaveCount(0);
});

// A phone folds the hero's secondary actions behind More actions; a wider screen shows them.
async function unfoldHeroActions(page: Page) {
  const more = page.getByRole('button', { name: 'More actions' });
  if (await more.isVisible()) await more.click();
}

test('C3 edge: a saved comparison keeps the name its page had', async ({ page }) => {
  await asPlayer(page, ALICE);
  await page.goto('/lists/compare?u=alice&u=bob');
  await expect(page.getByRole('heading', { name: 'Alice vs. Bob' })).toBeVisible();
  await unfoldHeroActions(page);
  await page.getByRole('button', { name: 'Save as a list' }).click();
  await expect(page).toHaveURL(/\/lists\/[0-9a-f-]{36}$/);
  await expect(page.getByRole('heading', { name: 'Alice vs. Bob' })).toBeVisible();
});

test('C3 edge: a saved comparison names its players, not their Steam IDs, without adding them to recents', async ({
  page,
}) => {
  await asPlayer(page, ALICE);
  await page.goto('/lists/compare?u=alice&u=bob');
  await expect(groupRows(page)).toHaveCount(3);
  await unfoldHeroActions(page);
  await page.getByRole('button', { name: 'Save as a list' }).click();
  await expect(page).toHaveURL(/\/lists\/[0-9a-f-]{36}$/);
  await page.reload();
  await expect(page.locator('.list-formula')).toContainText('Bob — Owned');
  await expect(groupRows(page).filter({ hasText: 'Bob' }).first()).toBeVisible();
  await expect(page.getByText(new RegExp(BOB.steamid))).toHaveCount(0);
  await page.goto('/');
  await expect(page.locator('.account-tiles')).toBeVisible();
  await expect(page.locator('.account-tiles li').filter({ hasText: 'Bob' })).toHaveCount(0);
});

test(
  'L2 edge: a saved list over an account stored nowhere names it once opened',
  { tag: '@any-width' },
  async ({ page }) => {
    const sources = [ALICE, BOB].map((p) => ({ kind: 'account-owned', accountId: p.steamid }));
    const lists = [
      { id: 'both', parentId: null, order: 0, createdAt: 0, updatedAt: 0, kind: 'dynamic', op: 'union', sources },
    ];
    await asPlayer(page, ALICE, { lists });
    await page.goto('/lists/both');
    const formula = 'Alice — Owned ∪ Bob — Owned';
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(formula);
    await expect(page).toHaveTitle(new RegExp(formula));
    await page.goto('/');
    await expect(page.locator('.list-tree').getByRole('link', { name: formula })).toBeVisible();
  },
);

test('C3 edge: a saved comparison offers Share list only, not a Share layout that only opens here', async ({
  page,
}) => {
  await asPlayer(page, ALICE);
  await page.goto('/lists/compare?u=alice&u=bob');
  await expect(groupRows(page)).toHaveCount(3);
  await expect(page.getByRole('button', { name: 'Share layout' })).toHaveCount(1);
  await unfoldHeroActions(page);
  await page.getByRole('button', { name: 'Save as a list' }).click();
  await expect(page).toHaveURL(/\/lists\/[0-9a-f-]{36}$/);
  await expect(page.getByRole('button', { name: /Share list/ })).toHaveCount(1);
  await expect(page.getByRole('button', { name: 'Reset layout' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Share layout' })).toHaveCount(0);
});

test('C3 edge: Save as a list moves focus into the saved list, not to the page', async ({ page }) => {
  await asPlayer(page, ALICE);
  await page.goto('/lists/compare?u=alice&u=bob');
  await expect(groupRows(page)).toHaveCount(3);
  await unfoldHeroActions(page);
  await page.getByRole('button', { name: 'Save as a list' }).click();
  await expect(page).toHaveURL(/\/lists\/[0-9a-f-]{36}$/);
  await expect(page.getByRole('main')).toBeFocused();
});

// A saved list over these players' Owned, as asPlayer's `lists` seeds it.
const savedOver = (id: string, op: string, ...players: Player[]) => ({
  id,
  parentId: null,
  order: 0,
  createdAt: 0,
  updatedAt: 0,
  kind: 'dynamic',
  op,
  sources: players.map((p) => ({ kind: 'account-owned', accountId: p.steamid })),
});
// The table's headers that are a Played column: the current account's has no "· <player>".
const playedHeaders = async (page: Page) =>
  (await page.locator('thead th').allInnerTexts())
    .filter((h) => h.includes('Played (h)'))
    .map((h) => h.split('\n')[0].trim());

test(
  "C3 edge: a saved comparison keeps each player's Played, Group Fit, Players and Owned by",
  { tag: '@any-width' },
  async ({ page }) => {
    await asPlayer(page, ALICE);
    await page.goto('/lists/compare?u=alice&u=bob');
    await expect(groupRows(page)).toHaveCount(3);
    await unfoldHeroActions(page);
    await page.getByRole('button', { name: 'Save as a list' }).click();
    await expect(page).toHaveURL(/\/lists\/[0-9a-f-]{36}$/);
    await page.reload();
    // Grouped by player, as the comparison was: "Only Bob", not "Only Bob — Owned".
    await expect(groupRows(page).filter({ hasText: 'Only Bob' })).toHaveCount(1);
    await expect(groupRows(page).filter({ hasText: '— Owned' })).toHaveCount(0);
    expect(await playedHeaders(page)).toEqual(['Played (h) · Alice', 'Played (h) · Bob']);
    await expect(page.getByRole('columnheader', { name: /Group Fit/ })).toBeVisible();
    await expect(page.locator('.list-players summary')).toBeVisible();
    await row(page, 'Portal 2').getByText('Portal 2').click();
    const owners = (await openCard(page, 'Owned by')).locator('.panel-owner');
    await expect(owners).toHaveCount(2);
    await expect(owners.filter({ hasText: 'Alice' })).toContainText('10h played');
    await expect(owners.filter({ hasText: 'Bob' })).toContainText('not played');
  },
);

test('C3 edge: a saved Intersect of players has no Players, and says why with no link to switch', async ({ page }) => {
  await asPlayer(page, DAVE, {
    lists: [savedOver('all', 'union', DAVE, ERIN), savedOver('both', 'intersect', DAVE, ERIN)],
  });
  await page.goto('/lists/all');
  await expect(page.locator('.list-players summary')).toHaveText('Players · Dave & Erin share 2 of their top 10 tags');
  await page.goto('/lists/both');
  await expect(rows(page)).toHaveCount(3);
  const why = page.locator('.list-players-switch');
  await expect(why).toHaveText("Comparing the players' tastes needs their whole libraries.");
  await expect(why.getByRole('link')).toHaveCount(0);
});

test("C3 edge: a shared link to a comparison keeps each player's Played and Players", async ({ page }) => {
  await page.goto(`/lists/shared?f=${encodeURIComponent(`union:(o:${DAVE.steamid};o:${ERIN.steamid})`)}`);
  await expect(page.locator('.list-players summary')).toHaveText('Players · Dave & Erin share 2 of their top 10 tags');
  expect(await playedHeaders(page)).toEqual(['Played (h) · Dave', 'Played (h) · Erin']);
});

test(
  'C3 edge: a saved list over one player has no per-player columns, and the panel its owners after a comparison',
  { tag: '@any-width' },
  async ({ page }) => {
    await asPlayer(page, ALICE, {
      lists: [savedOver('pair', 'union', ALICE, BOB), savedOver('solo', 'union', ALICE)],
    });
    await page.goto('/lists/pair?game=620');
    await expect(cardButton(page, 'Owned by')).toHaveAccessibleName(/^Owned by, 2 \/ 2/);
    // In the same page, as Home's tree would open it.
    await page.evaluate(() => {
      history.pushState(null, '', '/lists/solo?game=620');
      dispatchEvent(new PopStateEvent('popstate'));
    });
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Alice — Owned');
    await expect(rows(page)).toHaveCount(6);
    await row(page, 'Portal 2').getByText('Portal 2').click();
    await expect(cardButton(page, 'Owned by')).toHaveAccessibleName(/^Owned by, Alice, /);
    expect(await playedHeaders(page)).toEqual([]); // the account's own Played is there, hidden by default
    await expect(page.getByRole('columnheader', { name: /Group Fit/ })).toHaveCount(0);
  },
);

test("C3 edge: a saved comparison names a player with no playtime in Group Fit's note", async ({ page }) => {
  await asPlayer(page, DAVE, { lists: [savedOver('both', 'intersect', DAVE, CAROL)] });
  await page.goto('/lists/both');
  await expect(rows(page)).toHaveCount(2);
  await expect(page.locator('.list-score-note')).toContainText(/Group Fit leaves out .*Carol/);
  const headers = await page.locator('thead th').allInnerTexts();
  await expect(
    row(page, 'Portal 2')
      .locator('td')
      .nth(headers.findIndex((h) => h.includes('· Carol'))),
  ).toHaveText('—');
});

// The appids each /api/prices request asks for, in order.
function pricesAsked(page: Page): number[][] {
  const asked: number[][] = [];
  page.on('request', (req) => {
    if (req.url().includes('/api/prices')) asked.push(req.postDataJSON().appids);
  });
  return asked;
}
const nameCells = (page: Page) => page.locator('.dt-td[data-col-key="name"]');
// Alice and Bob both own Portal 2 and Terraria; each lacks the other's four.
const LACKED_BY_ALICE_OR_BOB = [322330, 367520, 413150, 728880, 892970, 1145360];

test('C2 edge: a saved comparison prices only what a player lacks, again in a new region', async ({ page }) => {
  await asPlayer(page, ALICE, { lists: [savedOver('pair', 'union', ALICE, BOB)] });
  const asked = pricesAsked(page);
  await page.goto('/lists/pair');
  await expect(rows(page)).toHaveCount(8);
  await expect(row(page, 'Hades').locator('[data-col-key="bestDealPrice"]')).toContainText('€');
  expect(asked.map((appids) => [...appids].sort((a, b) => a - b))).toEqual([LACKED_BY_ALICE_OR_BOB]);
  const everyone = row(page, 'Portal 2').locator('[data-col-key="bestDealPrice"]');
  await expect(everyone).toHaveText('—');
  await expect(everyone.getByTitle('Everyone here owns it')).toHaveCount(1);
  await expect(
    page.getByTitle("Re-fetch current prices and historical lows for the games a player here doesn't own"),
  ).toHaveCount(1);

  await page.getByTitle('Preferences').click();
  const repriced = page.waitForResponse(/\/api\/prices\?country=US/);
  await page.locator('#nav-region-select').selectOption({ label: 'United States (USD)' });
  await repriced;
  expect([...asked[1]].sort((a, b) => a - b)).toEqual(LACKED_BY_ALICE_OR_BOB);
});

test("C2 edge: Price Status says why a game everyone owns has no price, as Best Deal's does", async ({ page }) => {
  const visibleCols = ['name', 'bestDealPrice', 'priceStatus'];
  await asPlayer(page, ALICE, { lists: [{ ...savedOver('pair', 'union', ALICE, BOB), tableView: { visibleCols } }] });
  await page.goto('/lists/pair');
  await expect(row(page, 'Hades').locator('[data-col-key="bestDealPrice"]')).toContainText('€');
  const status = row(page, 'Portal 2').locator('[data-col-key="priceStatus"]');
  await expect(status).toHaveText('—');
  await expect(status.getByTitle('Everyone here owns it')).toHaveCount(1);
});

test('C2 edge: what everyone owns sorts after the priced games both ways, and its panel finds its own price', async ({
  page,
}) => {
  await asPlayer(page, ALICE, { lists: [savedOver('pair', 'union', ALICE, BOB)] });
  await page.goto('/lists/pair');
  await expect(row(page, 'Hades').locator('[data-col-key="bestDealPrice"]')).toContainText('€');
  const sortBy = page.locator('.dt-th[data-col-key="bestDealPrice"] .dt-th-sort');
  const lastTwo = async () => (await nameCells(page).allInnerTexts()).slice(-2).join(' ');
  await sortBy.click();
  await expect(page.locator('.dt-th[data-col-key="bestDealPrice"]')).toHaveAttribute('aria-sort', 'ascending');
  expect(await lastTwo()).toMatch(/(Portal 2.*Terraria|Terraria.*Portal 2)/s);
  await sortBy.click();
  await expect(page.locator('.dt-th[data-col-key="bestDealPrice"]')).toHaveAttribute('aria-sort', 'descending');
  expect(await lastTwo()).toMatch(/(Portal 2.*Terraria|Terraria.*Portal 2)/s);

  await row(page, 'Portal 2').getByText('Portal 2').click();
  await expect(await openCard(page, 'Price')).toContainText('€');
});

test('C2 edge: a comparison grouped by player prices what Bob is missing, not what both own', async ({ page }) => {
  await asPlayer(page, ALICE, { lists: [savedOver('groups', 'group-by-membership', ALICE, BOB)] });
  await page.goto('/lists/groups');
  await expect(groupRows(page)).toHaveCount(3);
  await expect(row(page, 'Hades').locator('[data-col-key="bestDealPrice"]')).toContainText('€');
  await expect(
    row(page, 'Terraria').locator('[data-col-key="bestDealPrice"]').getByTitle('Everyone here owns it'),
  ).toHaveCount(1);
});

test('C2 edge: an Intersect asks no price and has no price columns; a Subtract prices every row', async ({ page }) => {
  await asPlayer(page, ALICE, {
    lists: [savedOver('both', 'intersect', ALICE, BOB), savedOver('only', 'subtract', ALICE, BOB)],
  });
  const asked = pricesAsked(page);
  await page.goto('/lists/both');
  await expect(rows(page)).toHaveCount(2);
  await expect(page.locator('.dt-th[data-col-key="bestDealPrice"]')).toHaveCount(0);
  await expect(page.locator('.price-status')).toHaveCount(0);
  await page.goto('/lists/only');
  await expect(rows(page)).toHaveCount(4);
  await expect(row(page, 'Valheim').locator('[data-col-key="bestDealPrice"]')).toContainText('€');
  expect(asked.map((appids) => [...appids].sort((a, b) => a - b))).toEqual([[367520, 413150, 892970, 1145360]]);
});

for (const state of ['client-limited', 'upstream-down'])
  test(`C2 edge: a saved comparison whose prices fail (${state}) says so and keeps its table`, async ({ page }) => {
    await mockApi(page, { states: [state] });
    await asPlayer(page, ALICE, { lists: [savedOver('pair', 'union', ALICE, BOB)] });
    await page.goto('/lists/pair');
    await expect(rows(page)).toHaveCount(8);
    await expect(page.locator('.price-status')).toContainText(state === 'client-limited' ? LIMITED : "didn't answer");
    await expect(row(page, 'Portal 2').getByTitle('Everyone here owns it')).toHaveCount(1);
  });

test('C2 edge: a refused price request asks no further one; Refresh prices asks them all', async ({ page }) => {
  await mockApi(page, { states: ['big-library'] });
  await asPlayer(page, ALICE);
  const asked = pricesAsked(page);
  let answered = 0;
  await page.route('**/api/prices**', (route) =>
    answered++ === 1 ? route.fulfill({ status: 429, json: { error: LIMITED } }) : route.fallback(),
  );
  // Alice's library and Wishlist: 1,210 games, 3 requests' worth.
  await page.goto(`/lists/shared?f=${encodeURIComponent(`union:(o:${ALICE.steamid};w:${ALICE.steamid})`)}`);
  const line = page.locator('.price-status');
  await expect(line).toContainText(LIMITED);
  expect(asked.map((appids) => appids.length)).toEqual([500, 500]);
  await page.unroute('**/api/prices**');
  await page.getByTitle(/^Re-fetch current prices/).click();
  await expect(line).not.toContainText(LIMITED);
  expect(asked.slice(2).map((appids) => appids.length)).toEqual([500, 500, 210]);
});

test("C2 edge: on a comparison, a refused price request asks no further one; Refresh prices asks what's lacked", async ({
  page,
}) => {
  await mockApi(page, { states: ['big-library'] });
  await asPlayer(page, ALICE, { lists: [savedOver('pair', 'union', ALICE, BOB)] });
  // Only Alice owns the 1,200 synthetic games, so of 1,208 games 1,206 are lacked (both own 2): 3 requests' worth.
  await page.route('**/api/common-games', async (route) => {
    const req = route.request();
    const reply = respond(req.method(), new URL(req.url()), req.postData(), new Set(['big-library']));
    const body = JSON.parse(reply.body);
    if (req.postDataJSON().members?.join() === BOB.steamid)
      body.games = body.games.filter((g: { appid: number }) => BOB.owned.includes(g.appid));
    await route.fulfill({ status: reply.status, contentType: reply.contentType, json: body });
  });
  const asked = pricesAsked(page);
  let answered = 0;
  await page.route('**/api/prices**', (route) =>
    answered++ === 1 ? route.fulfill({ status: 429, json: { error: LIMITED } }) : route.fallback(),
  );
  await page.goto('/lists/pair');
  const line = page.locator('.price-status');
  await expect(line).toContainText(LIMITED);
  expect(asked.map((appids) => appids.length)).toEqual([500, 500]);
  await page.unroute('**/api/prices**');
  await page.getByTitle(/^Re-fetch current prices/).click();
  await expect(line).not.toContainText(LIMITED);
  expect(asked.slice(2).map((appids) => appids.length)).toEqual([500, 500, 206]);
});

test('C2 edge: with no IsThereAnyDeal, a saved comparison has no price columns', async ({ page }) => {
  await mockApi(page, { states: ['no-itad'] });
  await asPlayer(page, ALICE, { lists: [savedOver('pair', 'union', ALICE, BOB)] });
  await page.goto('/lists/pair');
  await expect(rows(page)).toHaveCount(8);
  await expect(page.getByRole('columnheader', { name: /Group Fit/ })).toBeVisible();
  await expect(page.locator('.dt-th[data-col-key="bestDealPrice"]')).toHaveCount(0);
});

test('C2 edge: a saved comparison whose columns were changed by hand keeps them, its new ones in Columns', async ({
  page,
}) => {
  const visibleCols = ['capsule', 'name', 'steamdbRating', 'releaseDate', 'genres'];
  await asPlayer(page, ALICE, {
    lists: [{ ...savedOver('pair', 'union', ALICE, BOB), tableView: { visibleCols } }],
  });
  await page.goto('/lists/pair');
  await expect(rows(page)).toHaveCount(8);
  for (const key of ['bestDealPrice', 'playtime:0', 'groupFit', 'hltbAll'])
    await expect(page.locator(`.dt-th[data-col-key="${key}"]`)).toHaveCount(0);
  await expect(page.locator('.price-status')).toHaveCount(1);
  await expect(page.locator('.list-hero').getByText('Prices', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Columns', exact: true }).click();
  const picker = page.locator('.dt-dd');
  await picker.getByRole('button', { name: /^Pricing/ }).click();
  await expect(picker.getByRole('button', { name: 'Best Deal', exact: true })).toBeVisible();
  await picker.getByRole('button', { name: /^Classification/ }).click();
  await expect(picker.getByRole('button', { name: 'Group Fit', exact: true })).toBeVisible();
});

for (const saved of [true, false])
  test(`C3 edge: a saved comparison's ${saved ? 'saved' : 'unsaved'} filter on a player stays on them when another is removed`, async ({
    page,
  }) => {
    await asPlayer(page, ALICE, { lists: [savedOver('trio', 'union', ALICE, DAVE, CAROL)] });
    await page.goto('/lists/trio');
    await expect(rows(page)).toHaveCount(26);
    // The menu's column list runs past the fold under the Players: from the top, clicking in it scrolls it shut.
    await page.locator('.dt-toolbar').evaluate((el) => el.scrollIntoView());
    await filterColumn(page, 'Played (h) · Dave', 'playtime:1');
    await page.getByRole('button', { name: 'never played' }).click();
    await page.keyboard.press('Escape');
    const chip = page.getByRole('button', { name: /Played \(h\) · Dave: never played/ });
    await expect(chip).toBeVisible();
    if (saved) await page.locator('.pref-unsaved-banner').getByRole('button', { name: 'Save' }).click();
    await page.getByRole('button', { name: 'Edit sources' }).click();
    await page
      .locator('.combine-sources label', { hasText: /Alice.*Owned/ })
      .getByRole('checkbox')
      .uncheck();
    await page.getByRole('button', { name: 'Save sources' }).click();
    expect(await playedHeaders(page)).toEqual(['Played (h) · Dave', 'Played (h) · Carol']);
    await expect(chip).toBeVisible();
    // Dave's 4 unplayed games; on Carol, who never played any, it would be her 5.
    await expect(rows(page)).toHaveCount(4);
  });

test("C3 edge: a saved comparison sorted by a removed player's Played falls back to its default sort", async ({
  page,
}) => {
  const tableView = { sorts: [{ key: 'playtime:0', dir: 'desc' }] };
  await asPlayer(page, ALICE, { lists: [{ ...savedOver('trio', 'union', ALICE, DAVE, CAROL), tableView }] });
  await page.goto('/lists/trio');
  await expect(page.locator('.dt-th[data-col-key="playtime:0"]')).toHaveAttribute('aria-sort', 'descending');
  await page.getByRole('button', { name: 'Edit sources' }).click();
  await page
    .locator('.combine-sources label', { hasText: /Alice.*Owned/ })
    .getByRole('checkbox')
    .uncheck();
  await page.getByRole('button', { name: 'Save sources' }).click();
  expect(await playedHeaders(page)).toEqual(['Played (h) · Dave', 'Played (h) · Carol']);
  await expect(page.locator('.dt-th[data-col-key="steamdbRating"]')).toHaveAttribute('aria-sort', 'descending');
});

test('C1 edge: Add player focuses the player box it adds', { tag: '@any-width' }, async ({ page }) => {
  await asPlayer(page, ALICE);
  await page.goto('/lists/compare');
  await page.getByRole('button', { name: 'Add player' }).click();
  const boxes = page.locator('.compare-form').getByRole('combobox');
  await expect(boxes).toHaveCount(3);
  await expect(boxes.nth(2)).toBeFocused();
});

test(
  'C1 edge: Enter in an empty player box compares, once two players are in',
  { tag: '@any-width' },
  async ({ page }) => {
    await asPlayer(page, ALICE);
    await page.goto('/lists/compare');
    const box = page.locator('.compare-form').getByRole('combobox').nth(1);
    await box.fill('bob');
    await box.press('Enter'); // commits Bob's chip
    await expect(page.locator('.compare-form')).toContainText('bob');
    await box.press('Enter');
    await expect(page.getByRole('heading', { name: 'Alice vs. Bob' })).toBeVisible();
  },
);

test('C1 edge: Enter in an empty player box adds the suggestion pointed at, not compares', async ({ page }) => {
  await asPlayer(page, ALICE);
  await page.goto('/');
  await page.getByPlaceholder('Steam name, profile URL, or 64-bit ID…').fill('bob');
  await page.getByRole('button', { name: 'Look up', exact: true }).click();
  await expect(page.locator('.account-tiles li')).toHaveCount(2); // Bob is now a known account
  await page.goto('/lists/compare');
  const boxes = page.locator('.compare-form').getByRole('combobox');
  await boxes.nth(1).fill('carol');
  await boxes.nth(1).press('Enter');
  await page.getByRole('button', { name: 'Add player' }).click();
  await page.getByRole('option', { name: /Bob/ }).hover();
  await boxes.nth(2).press('Enter');
  await expect(page.locator('.compare-form')).toContainText('Bob');
  await expect(page).toHaveURL(/\/lists\/compare$/);
});

test(
  'C1 edge: an empty player box highlights no suggestion until one is pointed at, and Enter follows that',
  { tag: '@any-width' },
  async ({ page }) => {
    await asPlayer(page, ALICE);
    await page.goto('/');
    await page.getByPlaceholder('Steam name, profile URL, or 64-bit ID…').fill('bob');
    await page.getByRole('button', { name: 'Look up', exact: true }).click();
    await expect(page.locator('.account-tiles li')).toHaveCount(2); // Bob is now a known account
    await page.goto('/lists/compare');
    const box = page.locator('.compare-form').getByRole('combobox').nth(1);
    await box.focus();
    const bob = page.getByRole('option', { name: /Bob/ });
    await expect(bob).toHaveAttribute('aria-selected', 'false');
    await expect(box).not.toHaveAttribute('aria-activedescendant');
    const chips = page.locator('.compare-token');
    await box.press('Enter');
    await expect(chips).toHaveCount(1); // Alice only
    await box.press('ArrowDown');
    await expect(bob).toHaveAttribute('aria-selected', 'true');
    await expect(box).toHaveAttribute('aria-activedescendant', (await bob.getAttribute('id'))!);
    await box.press('Enter');
    await expect(chips.filter({ hasText: 'Bob' })).toHaveCount(1);
  },
);

test('C1 edge: ArrowDown steps through every player suggestion', async ({ page }) => {
  await asPlayer(page, ALICE);
  await page.goto('/');
  for (const [i, name] of ['bob', 'carol'].entries()) {
    await page.getByPlaceholder('Steam name, profile URL, or 64-bit ID…').fill(name);
    await page.getByRole('button', { name: 'Look up', exact: true }).click();
    // A Look up while the previous one resolves is ignored, and its end clears the field.
    await expect(page.locator('.account-tiles li')).toHaveCount(i + 2);
  }
  await page.goto('/lists/compare');
  const box = page.locator('.compare-form').getByRole('combobox').nth(1);
  await box.focus();
  const options = page.getByRole('option');
  await expect(options).toHaveCount(2);
  await box.press('ArrowDown');
  await expect(options.nth(0)).toHaveAttribute('aria-selected', 'true');
  await box.press('ArrowDown');
  await expect(options.nth(1)).toHaveAttribute('aria-selected', 'true');
  await box.press('ArrowDown');
  await expect(options.nth(0)).toHaveAttribute('aria-selected', 'true'); // wraps
});

// Alice's friends listed on Home, Erin a stored account who isn't one; then Compare, in-app.
async function compareAfterHomeFriends(page: Page): Promise<() => number> {
  let friendRequests = 0;
  page.on('request', (req) => {
    if (new URL(req.url()).pathname === '/api/friends') friendRequests++;
  });
  await asPlayer(page, ALICE);
  await page.goto('/');
  await page.getByPlaceholder('Steam name, profile URL, or 64-bit ID…').fill('erin');
  await page.getByRole('button', { name: 'Look up', exact: true }).click();
  await expect(page.locator('.account-tiles li')).toHaveCount(2);
  await page.locator('.account-tiles li').filter({ hasText: 'Alice' }).getByRole('link').click();
  await expect(page.getByText('Friends (3)')).toBeVisible();
  const homeRequests = friendRequests;
  await page.getByRole('navigation', { name: 'Main', exact: true }).getByRole('link', { name: 'Compare' }).click();
  return () => friendRequests - homeRequests;
}

test('C1 edge: friends Home is still fetching show in the player boxes once they arrive', async ({ page }) => {
  await asPlayer(page, ALICE);
  const friends = await gate(page, '**/api/friends');
  await page.goto('/');
  await friends.requested;
  await page.getByRole('navigation', { name: 'Main', exact: true }).getByRole('link', { name: 'Compare' }).click();
  const box = page.locator('.compare-form').getByRole('combobox').nth(1);
  await box.focus();
  await expect(page.getByRole('option', { name: /Friend/ })).toHaveCount(0);
  friends.release();
  await expect(page.getByRole('option')).toHaveText([/Bob.*Friend/, /Carol.*Friend/, /Dave.*Friend/]);
  expect(friends.count).toBe(1);
});

test('C1 edge: the player boxes suggest the friends Home fetched, below the stored accounts, without fetching them again', async ({
  page,
}) => {
  const extraRequests = await compareAfterHomeFriends(page);
  const box = page.locator('.compare-form').getByRole('combobox').nth(1);
  await box.focus();
  await expect(page.getByRole('option')).toHaveText([/Erin/, /Bob.*Friend/, /Carol.*Friend/, /Dave.*Friend/]);
  await page.getByRole('option', { name: /Carol/ }).click();
  await expect(page.locator('.compare-token').filter({ hasText: 'Carol' })).toHaveCount(1);
  await box.press('Escape');
  await page.getByRole('button', { name: 'Compare libraries' }).click();
  await expect(page.getByRole('heading', { name: 'Alice vs. Carol' })).toBeVisible();
  await unfoldHeroActions(page);
  // Read in the click's own task: named from the first render, never by Steam ID.
  const chips = await page.getByRole('button', { name: 'Edit players' }).evaluate((button: HTMLElement) => {
    button.click();
    return [...document.querySelectorAll('.compare-token')].map((chip) => chip.textContent);
  });
  expect(chips).toEqual(['Alice', 'Carol']);
  expect(extraRequests()).toBe(0);

  await page.goto('/lists/compare'); // a fresh load has fetched no friends: none suggested, none fetched
  await page.locator('.compare-form').getByRole('combobox').nth(1).focus();
  await expect(page.getByRole('option')).toHaveText([/Erin/]);
  expect(extraRequests()).toBe(0);
});

test('C1 edge: a friend typed by profile URL is in, so not suggested again', async ({ page }) => {
  await compareAfterHomeFriends(page);
  const boxes = page.locator('.compare-form').getByRole('combobox');
  await boxes.nth(1).fill('https://steamcommunity.com/id/carol/');
  await boxes.nth(1).press('Enter');
  await boxes.nth(1).press('Escape');
  await page.getByRole('button', { name: 'Add player' }).click();
  await expect(page.getByRole('option')).toHaveText([/Erin/, /Bob/, /Dave/]);
});

test('C1 edge: the players form offers no More actions with nothing to fold', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'phone', 'phone layout only');
  await asPlayer(page, ALICE);
  await page.goto('/lists/compare');
  await expect(page.locator('.compare-form')).toBeVisible();
  await expect(page.getByRole('button', { name: 'More actions' })).toHaveCount(0);
});

test('C1 edge: a disabled Compare libraries says why', async ({ page }) => {
  await asPlayer(page, ALICE);
  await page.goto('/lists/compare');
  const submit = page.getByRole('button', { name: 'Compare libraries' });
  // aria-disabled, not disabled: a disabled button is skipped by Tab, so its reason was never announced.
  await expect(submit).toHaveAttribute('aria-disabled', 'true');
  await submit.focus();
  await expect(submit).toBeFocused();
  await expect(submit).toHaveAccessibleDescription('Add a second player');
  await expect(page.locator('.compare-form-actions').getByText('Add a second player')).toBeVisible();
  const box = await visibleBox(submit);
  await page.locator('.compare-form').getByRole('combobox').nth(1).fill('bob');
  await expect(submit).not.toHaveAttribute('aria-disabled');
  await expect(page.locator('.compare-form-actions').getByText('Add a second player')).toBeHidden();
  expect(await visibleBox(submit)).toEqual(box);
});

test(
  'C1 edge: with my account listed first, each group still names the right players',
  { tag: '@any-width' },
  async ({ page }) => {
    await asPlayer(page, BOB); // Bob sorts after Alice in the URL, but reads first
    await page.goto('/lists/compare?u=alice&u=bob');
    const onlyBob = groupRows(page).filter({ hasText: 'Only Bob' });
    await expect(onlyBob).toContainText('2 rows'); // Bob owns 2 games Alice doesn't
    await expect(groupRows(page).filter({ hasText: 'Only Alice' })).toContainText('4 rows');
  },
);

test('C1 edge: an unknown player is named, and the others still compare', { tag: '@any-width' }, async ({ page }) => {
  await page.goto('/lists/compare?u=alice&u=bob&u=nobody-here');
  const alert = page.getByRole('alert');
  await expect(alert).toContainText('nobody-here');
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Alice vs. Bob vs. nobody-here');

  await alert.getByRole('button', { name: 'Edit players' }).click();
  await expect(page.locator('.compare-token.is-invalid')).toHaveText(/nobody-here/);
  await page.getByRole('button', { name: 'Cancel' }).first().click();

  const others = page.getByRole('link', { name: 'Compare the other 2' });
  await expect(others).toHaveAttribute('href', /^\/lists\/compare\?u=[^&]+&u=[^&]+$/);
  await others.click();
  // Checked by what's gone: the route also rewrites players to canonical steam64 ids.
  await expect(page).not.toHaveURL(/nobody-here/);
  await expect(groupRows(page)).toHaveCount(3);
});

test('C1 edge: the bare Compare link after an unknown player starts clean', { tag: '@any-width' }, async ({ page }) => {
  await page.goto('/lists/compare?u=alice&u=nobody-here');
  await expect(page.getByRole('alert')).toContainText('nobody-here');
  await page.getByRole('navigation', { name: 'Main', exact: true }).getByRole('link', { name: 'Compare' }).click();
  await expect(page.locator('.compare-form')).toBeVisible();
  await expect(page.getByRole('alert')).toHaveCount(0);
  await expect(page.locator('.compare-token.is-invalid')).toHaveCount(0);
});

test(
  'L1 edge: following a formula link from Edit sources opens the source closed',
  { tag: '@any-width' },
  async ({ page }) => {
    const list = (id: string, fields: object) => ({
      id,
      parentId: null,
      order: 0,
      createdAt: 0,
      updatedAt: 0,
      ...fields,
    });
    const lists = [
      list('picks', { name: 'Picks', kind: 'manual', appids: [620, 105600] }),
      list('inner', { name: 'Inner', kind: 'dynamic', op: 'union', sources: [{ kind: 'user', listId: 'picks' }] }),
      list('outer', { name: 'Outer', kind: 'dynamic', op: 'union', sources: [{ kind: 'user', listId: 'inner' }] }),
    ];
    await page.addInitScript(
      (blob) => {
        if (!sessionStorage.getItem('e2e-seeded')) localStorage.setItem('steam.isonoe.net:prefs', blob);
        sessionStorage.setItem('e2e-seeded', '1');
      },
      JSON.stringify({ schemaVersion: 2, lists: { value: lists, updatedAt: 0 } }),
    );
    await page.goto('/lists/outer');
    await page.getByRole('button', { name: 'Edit sources' }).click();
    await page.locator('.list-formula').getByRole('link', { name: 'Inner' }).click();
    await expect(page.getByRole('heading', { name: 'Inner' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Edit sources' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Cancel' })).toHaveCount(0);
  },
);

test('L1.1-3: select games, add them to a new list, open it', async ({ page }) => {
  await asPlayer(page, ALICE);
  await page.goto('/lists/owned');
  await row(page, 'Portal 2').getByRole('checkbox').check();
  await row(page, 'Terraria').getByRole('checkbox').check();

  const toolbar = page.locator('.selection-toolbar');
  await toolbar.getByRole('combobox').selectOption({ label: 'Create new list…' });
  await page.getByRole('textbox', { name: 'New list name' }).fill('To play with Bob');
  await page.keyboard.press('Enter');

  const toast = page.getByRole('status').filter({ hasText: 'Added 2 games to new list "To play with Bob"' });
  await expect(toast).toBeVisible();
  await toast.getByRole('link', { name: 'Open list' }).click();
  await expect(page.getByRole('heading', { name: 'To play with Bob' })).toBeVisible();
  await expect(rows(page)).toHaveCount(2);
});

const picksList = (appids: number[]) => ({
  id: 'picks',
  name: 'Picks',
  kind: 'manual',
  appids,
  parentId: null,
  order: 0,
  createdAt: 0,
  updatedAt: 0,
});

test("L1.5: from a game's panel, tick a list to add it, or make a new list with it", async ({ page }) => {
  await asPlayer(page, ALICE, { lists: [picksList([620])] });
  await page.goto('/game/1145360');
  const panel = page.locator('#game-panel');
  await panel.getByRole('button', { name: 'Add to list' }).click();
  const menu = await panel.locator('.panel-lists-menu').boundingBox();
  expect(menu!.x).toBeGreaterThanOrEqual(0); // on screen at both widths
  expect(menu!.x + menu!.width).toBeLessThanOrEqual(page.viewportSize()!.width);
  await panel.getByRole('checkbox', { name: 'Picks' }).check();
  await expect(panel.getByRole('button', { name: 'In 1 list: add or remove' })).toBeVisible();

  await panel.getByRole('textbox', { name: 'New list name' }).fill('Roguelikes');
  await page.keyboard.press('Enter');
  await expect(panel.getByRole('checkbox', { name: 'Roguelikes' })).toBeChecked();
  await expect(panel.getByRole('button', { name: 'In 2 lists: add or remove' })).toBeVisible();

  await page.goto('/lists/picks');
  await expect(rows(page)).toHaveCount(2);
});

test("L1 edge: Esc in a game panel's Add to list menu closes it and hands focus back to Add to list", async ({
  page,
}) => {
  await asPlayer(page, ALICE, { lists: [picksList([620])] });
  await page.goto('/game/1145360');
  const panel = page.locator('#game-panel');
  const button = panel.getByRole('button', { name: 'Add to list' });
  await button.focus();
  await page.keyboard.press('Enter');
  await page.keyboard.press('Tab');
  await expect(panel.getByRole('checkbox', { name: 'Picks' })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(panel.locator('.panel-lists-menu')).toBeHidden();
  await expect(button).toBeFocused();
  await expect(page.locator('#panel-title')).toBeVisible();
});

test("L1 edge: a list made in a game's panel is offered at once by the selection bar", async ({ page }) => {
  await asPlayer(page, ALICE);
  await page.goto('/lists/owned?game=620');
  const panel = page.locator('#game-panel');
  await panel.getByRole('button', { name: 'Add to list' }).click();
  await panel.getByRole('textbox', { name: 'New list name' }).fill('Game night');
  await page.keyboard.press('Enter');
  await expect(panel.getByRole('checkbox', { name: 'Game night' })).toBeChecked();
  await page.getByRole('button', { name: 'Close', exact: true }).click(); // a phone's panel covers the table
  await row(page, 'Terraria').getByRole('checkbox').check();
  await expect(page.locator('.selection-toolbar').getByRole('option', { name: 'Game night' })).toHaveCount(1);
});

test("L1 edge: unticking the list being viewed in a game's panel drops its row", async ({ page }) => {
  await asPlayer(page, ALICE, { lists: [picksList([620, 105600])] });
  await page.goto('/lists/picks?game=620');
  await expect(rows(page)).toHaveCount(2);
  const panel = page.locator('#game-panel');
  await panel.getByRole('button', { name: 'In 1 list: add or remove' }).click();
  // The list reloads without the game, closing the menu: the row going is what's checked.
  await panel.getByRole('checkbox', { name: 'Picks' }).click();
  await expect(rows(page)).toHaveCount(1);
});

test('L1 edge: Add hands focus to the row it added as the selection bar goes', async ({ page }) => {
  await asPlayer(page, ALICE);
  await page.goto('/lists/owned');
  const added = rows(page).last();
  await added.getByRole('checkbox').check();
  const toolbar = page.locator('.selection-toolbar');
  await toolbar.getByRole('combobox').selectOption({ label: 'Create new list…' });
  await page.getByRole('textbox', { name: 'New list name' }).fill('Later');
  await toolbar.getByRole('button', { name: 'Add', exact: true }).click();
  await expect(page.getByRole('status').getByRole('link', { name: 'Open list' })).toBeVisible();
  await expect(added).toBeFocused();
});

test('L1 edge: Add hands focus to an added row still on screen, not back to the first', async ({ page }) => {
  await asPlayer(page, ALICE);
  await page.setViewportSize({ width: page.viewportSize()!.width, height: 360 });
  await page.goto('/lists/owned');
  await rows(page).first().getByRole('checkbox').check();
  const onScreen = rows(page).last();
  await onScreen.scrollIntoViewIfNeeded();
  await onScreen.getByRole('checkbox').check();
  await expect(rows(page).first()).not.toBeInViewport();
  const toolbar = page.locator('.selection-toolbar');
  await toolbar.getByRole('combobox').selectOption({ label: 'Create new list…' });
  await page.getByRole('textbox', { name: 'New list name' }).fill('Later');
  await toolbar.getByRole('button', { name: 'Add', exact: true }).click();
  await expect(onScreen).toBeFocused();
});

test('L1 edge: Clear selection hands focus to a selected row as the selection bar goes', async ({ page }) => {
  await asPlayer(page, ALICE);
  await page.goto('/lists/owned');
  const picked = rows(page).nth(1);
  await picked.getByRole('checkbox').check();
  await page.locator('.selection-toolbar').getByRole('button', { name: 'Clear selection' }).focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('.selection-toolbar')).toHaveCount(0);
  await expect(picked).toBeFocused();
});

test('L1 edge: Remove from this list hands focus to the next row left', async ({ page }) => {
  await asPlayer(page, ALICE, { lists: [picksList([620, 105600])] });
  await page.goto('/lists/picks');
  await expect(rows(page)).toHaveCount(2);
  await rows(page).first().getByRole('checkbox').check();
  await page.locator('.selection-toolbar').getByRole('button', { name: 'Remove from this list' }).focus();
  await page.keyboard.press('Enter');
  await expect(rows(page)).toHaveCount(1);
  await expect(rows(page).first()).toBeFocused();
});

test("L1 edge: the new list's toast stays while pointed at", async ({ page }) => {
  await page.clock.install();
  await asPlayer(page, ALICE);
  await page.goto('/lists/owned');
  await row(page, 'Portal 2').getByRole('checkbox').check();
  await page.locator('.selection-toolbar').getByRole('combobox').selectOption({ label: 'Create new list…' });
  await page.getByRole('textbox', { name: 'New list name' }).fill('Later');
  await page.keyboard.press('Enter');

  const toast = page.getByRole('status').filter({ hasText: 'new list "Later"' });
  await toast.hover();
  await page.clock.runFor(10_000);
  await expect(toast).toBeVisible();
  await page.mouse.move(0, 0);
  await page.clock.runFor(7_000);
  await expect(toast).toBeHidden();
});

test('L1.4: a list moves into the only folder', async ({ page }) => {
  await asPlayer(page, ALICE);
  await page.goto('/');
  await page.getByRole('button', { name: 'New list' }).click();
  await page.getByRole('textbox', { name: 'List name' }).fill('Shortlist');
  await page.keyboard.press('Enter');
  await page.getByRole('button', { name: 'New folder' }).click();
  await page.getByRole('textbox', { name: 'Folder name' }).fill('Weekend');
  await page.keyboard.press('Enter');

  await rowMenu(page, 'Shortlist').click();
  const move = page.getByRole('combobox', { name: 'Move Shortlist to…' });
  await expect(move).toHaveValue(''); // showing "Move to…", so picking the folder is a change
  await move.selectOption({ label: 'Weekend' });
  await rowMenu(page, 'Shortlist').click();
  await expect(move.locator('option')).toContainText(['Move to…', 'Top level']); // now inside Weekend
  await expect(move).toHaveValue('');
});

test('L1 edge: folders and lists are named in place, not in a dialog', async ({ page }) => {
  page.on('dialog', (d) => {
    throw new Error(`unexpected ${d.type()} dialog`);
  });
  await asPlayer(page, ALICE);
  await page.goto('/');
  const tree = page.locator('.home-tree');
  const newFolder = page.getByRole('button', { name: 'New folder' });
  await newFolder.click();
  const field = page.getByRole('textbox', { name: 'Folder name' });
  await expect(field).toBeFocused();
  await field.fill('Weekend');
  await page.keyboard.press('Enter');
  await expect(tree.getByText('Weekend', { exact: true })).toBeVisible();
  await expect(newFolder).toBeFocused();

  // Esc cancels, and focus goes back to the row's ⋯.
  const menu = rowMenu(page, 'Weekend');
  await menu.click();
  await page.getByRole('button', { name: 'Rename Weekend' }).click();
  await expect(field).toBeFocused();
  await expect(field).toHaveValue('Weekend');
  await field.fill('Later');
  await page.keyboard.press('Escape');
  await expect(tree.getByText('Weekend', { exact: true })).toBeVisible();
  await expect(menu).toBeFocused();

  // Leaving the field saves it; an empty name cancels.
  await menu.click();
  await page.getByRole('button', { name: 'Rename Weekend' }).click();
  await field.fill('Co-op');
  await page.getByRole('heading', { name: 'Your lists' }).click();
  await expect(tree.getByText('Co-op', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'New list' }).click();
  await page.getByRole('textbox', { name: 'List name' }).fill('  ');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('textbox', { name: 'List name' })).toHaveCount(0);
  await expect(tree.locator('.list-tree li')).toHaveCount(1);
});

test("L1 edge: a row's ⋯ menu works from the keyboard and hands focus back", async ({ page }) => {
  await asPlayer(page, ALICE);
  await page.goto('/');
  for (const [button, label, name] of [
    ['New folder', 'Folder name', 'Weekend'],
    ['New list', 'List name', 'Shortlist'],
    ['New list', 'List name', 'Later'],
  ]) {
    await page.getByRole('button', { name: button }).click();
    await page.getByRole('textbox', { name: label }).fill(name);
    await page.keyboard.press('Enter');
  }
  const menu = rowMenu(page, 'Shortlist');

  // Enter opens it, Tab goes into it, Esc closes it back onto ⋯.
  await menu.focus();
  await page.keyboard.press('Enter');
  const move = page.getByRole('combobox', { name: 'Move Shortlist to…' });
  await expect(move).toBeVisible();
  await page.keyboard.press('Tab');
  await expect(move).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(move).toBeHidden();
  await expect(menu).toBeFocused();

  // Rename closes the menu, then the field takes focus; Enter saves and returns to ⋯.
  await page.keyboard.press('Enter');
  await page.getByRole('button', { name: 'Rename Shortlist' }).press('Enter');
  const field = page.getByRole('textbox', { name: 'List name' });
  await expect(field).toBeFocused();
  await expect(page.locator('.tree-menu-panel:popover-open')).toHaveCount(0);
  await field.fill('Picks');
  await page.keyboard.press('Enter');
  await expect(rowMenu(page, 'Picks')).toBeFocused();

  // Move lands on the moved row's ⋯.
  await page.keyboard.press('Enter');
  await page.getByRole('combobox', { name: 'Move Picks to…' }).selectOption({ label: 'Weekend' });
  await expect(rowMenu(page, 'Picks')).toBeFocused();

  // Delete: a cancelled confirm leaves focus on ⋯, an accepted one moves it to the next row's.
  page.once('dialog', (d) => d.dismiss());
  await page.keyboard.press('Enter');
  await page.getByRole('button', { name: 'Delete Picks' }).press('Enter');
  await expect(rowMenu(page, 'Picks')).toBeFocused();
  page.once('dialog', (d) => d.accept());
  await page.keyboard.press('Enter');
  await page.getByRole('button', { name: 'Delete Picks' }).press('Enter');
  await expect(rowMenu(page, 'Picks')).toHaveCount(0);
  await expect(rowMenu(page, 'Later')).toBeFocused();

  // The last row deleted: focus goes to the section's heading.
  page.once('dialog', (d) => d.accept());
  await page.keyboard.press('Enter');
  await page.getByRole('button', { name: 'Delete Later' }).press('Enter');
  await expect(rowMenu(page, 'Weekend')).toBeFocused();
  await page.keyboard.press('Enter');
  await page.getByRole('button', { name: 'Delete Weekend' }).press('Enter');
  await expect(page.getByRole('heading', { name: 'Your lists' })).toBeFocused();
});

test("L1 edge: a list edit the browser can't store says so", { tag: '@any-width' }, async ({ page }) => {
  await asPlayer(page, ALICE);
  // Refuses the prefs blob once the test sets the flag, as a full storage would.
  await page.addInitScript(() => {
    const setItem = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key: string, value: string) {
      if ((window as { storageFull?: boolean }).storageFull && key === 'steam.isonoe.net:prefs')
        throw new DOMException('full', 'QuotaExceededError');
      setItem.call(this, key, value);
    };
  });
  await page.goto('/');
  await page.getByRole('button', { name: 'New list' }).click();
  await page.getByRole('textbox', { name: 'List name' }).fill('Shortlist');
  await page.keyboard.press('Enter');
  const alert = page.getByRole('alert').filter({ hasText: "didn't save" });
  await expect(alert).toHaveCount(0);

  await page.evaluate(() => ((window as { storageFull?: boolean }).storageFull = true));
  await rowMenu(page, 'Shortlist').click();
  await page.getByRole('button', { name: 'Rename Shortlist' }).click();
  await page.getByRole('textbox', { name: 'List name' }).fill('Picks');
  await page.keyboard.press('Enter');
  await expect(alert).toHaveText("This browser didn't save your last change on this device.Dismiss");

  // Dismiss hands focus back to where it was.
  const focused = await page.evaluateHandle(() => document.activeElement);
  expect(await focused.evaluate((el) => el !== document.body)).toBe(true);
  await alert.getByRole('button', { name: 'Dismiss' }).click();
  await expect(alert).toHaveCount(0);
  expect(await focused.evaluate((el) => el === document.activeElement)).toBe(true);
});

test("L1 edge: clearing a ranking's name hands it back its default label", { tag: '@any-width' }, async ({ page }) => {
  await asPlayer(page, ALICE);
  await page.goto('/lists/wishlist');
  await page.getByRole('button', { name: /Rank this list/ }).click();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('heading', { name: 'Ranking of Alice — Wishlist' })).toBeVisible();
  await page.goto('/');
  await rowMenu(page, 'Ranking of Alice — Wishlist').click();
  await page.getByRole('button', { name: 'Rename Ranking of Alice — Wishlist' }).click();
  await page.getByRole('textbox', { name: 'List name' }).fill('Top picks');
  await page.keyboard.press('Enter');
  await rowMenu(page, 'Top picks').click();
  await page.getByRole('button', { name: 'Rename Top picks' }).click();
  await page.getByRole('textbox', { name: 'List name' }).fill('');
  await page.keyboard.press('Enter');
  await expect(page.locator('.list-tree').getByRole('link', { name: /Ranking of Alice — Wishlist/ })).toBeVisible();
});

test(
  'L1 edge: confirming an IME candidate with Enter keeps the name field open',
  { tag: '@any-width' },
  async ({ page }) => {
    await asPlayer(page, ALICE);
    await page.goto('/');
    await page.getByRole('button', { name: 'New list' }).click();
    const field = page.getByRole('textbox', { name: 'List name' });
    await field.fill('にほ');
    await field.dispatchEvent('keydown', { key: 'Enter', isComposing: true });
    await expect(field).toBeVisible();
    await expect(page.locator('.list-tree').getByRole('link', { name: /にほ/ })).toHaveCount(0);
  },
);

test("L1 edge: the name field looks like the app's other text fields", async ({ page }) => {
  await asPlayer(page, ALICE);
  await page.goto('/');
  await page.getByRole('button', { name: 'New folder' }).click();
  const look = (el: Element) => {
    const s = getComputedStyle(el);
    return [s.backgroundColor, s.borderTopStyle, s.borderTopWidth, s.borderRadius, s.color, s.fontSize];
  };
  const search = await page.locator('.app-search-wrap > input').evaluate(look);
  expect(await page.getByRole('textbox', { name: 'Folder name' }).evaluate(look)).toEqual(search);
});

test('L2 edge: creating a combined list opens it', { tag: '@any-width' }, async ({ page }) => {
  await asPlayer(page, ALICE);
  await page.goto('/');
  await page.getByRole('button', { name: 'New combined list' }).click();
  const form = page.locator('.combine-form');
  const sources = form.locator('.combine-sources input[type="checkbox"]');
  await sources.nth(0).check();
  await sources.nth(1).check();
  await form.getByRole('button', { name: 'Create combined list' }).click();
  await expect(page).toHaveURL(/\/lists\/[^/?]+$/);
  await expect(page.getByRole('button', { name: 'Edit sources' })).toBeVisible();
});

test(
  "L2 edge: a combined list created under a link's account opens under it",
  { tag: '@any-width' },
  async ({ page }) => {
    await asPlayer(page, ALICE);
    await page.goto('/?u=bob');
    await page.getByRole('button', { name: 'New combined list' }).click();
    const sources = page.locator('.combine-form .combine-sources input[type="checkbox"]');
    await sources.nth(0).check();
    await sources.nth(1).check();
    await page.getByRole('button', { name: 'Create combined list' }).click();
    await expect(page).toHaveURL(/\/lists\/[^/?]+\?u=bob$/);
  },
);

test('L2 edge: Edit sources has one Cancel, which hands focus back', { tag: '@any-width' }, async ({ page }) => {
  await asPlayer(page, ALICE);
  await page.goto('/');
  await page.getByRole('button', { name: 'New combined list' }).click();
  const sources = page.locator('.combine-form .combine-sources input[type="checkbox"]');
  await sources.nth(0).check();
  await sources.nth(1).check();
  await page.getByRole('button', { name: 'Create combined list' }).click();
  const edit = page.getByRole('button', { name: 'Edit sources' });
  await edit.click();
  await expect(page.getByRole('button', { name: 'Cancel' })).toHaveCount(1);
  await page.getByRole('button', { name: 'Cancel' }).click();
  await expect(page.locator('.combine-form')).toHaveCount(0);
  await expect(edit).toBeFocused();
});

test('L2 edge: on a phone, the combine form fits the page width', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'phone', 'phone layout');
  await asPlayer(page, ALICE);
  await page.goto('/');
  const pageWidth = () => page.evaluate(() => document.documentElement.scrollWidth);
  const viewport = page.viewportSize()!;
  await page.getByRole('button', { name: 'New combined list' }).click();
  const sources = page.locator('.combine-form .combine-sources input[type="checkbox"]');
  await expect(sources.first()).toBeVisible();
  expect(await pageWidth()).toBeLessThanOrEqual(viewport.width);
  await sources.nth(0).check();
  await sources.nth(1).check();
  await page.getByRole('button', { name: 'Create combined list' }).click();
  await page.getByRole('button', { name: 'Edit sources' }).click();
  await expect(page.locator('.combine-form')).toBeVisible();
  expect(await pageWidth()).toBeLessThanOrEqual(viewport.width);
});

test('L1 edge: a list under 2 games says ranking needs 2', async ({ page }) => {
  await asPlayer(page, ALICE);
  await page.goto('/');
  await page.getByRole('button', { name: 'New list' }).click();
  await page.getByRole('textbox', { name: 'List name' }).fill('Empty');
  await page.keyboard.press('Enter');
  await page.locator('.list-tree').getByRole('link', { name: /Empty/ }).click();
  const rank = page.getByRole('button', { name: /Rank this list/ });
  await expect(rank).toHaveAttribute('aria-disabled', 'true');
  await expect(rank).toHaveAccessibleDescription('Ranking needs at least 2 games');
  await expect(page.getByText('Ranking needs at least 2 games')).toBeVisible();
  await rank.click({ force: true }); // aria-disabled reads as disabled to Playwright
  await expect(page).toHaveURL(/\/lists\/[^/]+$/); // stayed: no ranking made
});

test('L1 edge: one selected game is too few to rank, and says so', async ({ page }) => {
  await asPlayer(page, ALICE);
  await page.goto('/lists/wishlist');
  await row(page, 'It Takes Two').getByRole('checkbox').check();
  const rank = page.getByRole('button', { name: 'Rank 1 game', exact: true });
  await expect(rank).toHaveAttribute('aria-disabled', 'true');
  await expect(rank).toHaveAccessibleDescription('Ranking needs at least 2 games');
  await rank.click({ force: true });
  await expect(page).toHaveURL(/\/lists\/wishlist/);

  // A list already ranked once gates "New ranking" the same way.
  await row(page, 'It Takes Two').getByRole('checkbox').uncheck();
  await page.getByRole('button', { name: /Rank this list/ }).click();
  await page.keyboard.press('Escape');
  await page.goto('/lists/wishlist');
  await row(page, 'It Takes Two').getByRole('checkbox').check();
  await page.getByRole('button', { name: /Rank 1 game/ }).click();
  const create = page.locator('.rank-menu-panel').getByRole('button', { name: 'New ranking' });
  await expect(create).toHaveAttribute('aria-disabled', 'true');
  await expect(create).toHaveAccessibleDescription('Ranking needs at least 2 games');
  await create.click({ force: true });
  await expect(page).toHaveURL(/\/lists\/wishlist/);
});

test("L3 edge: the toolbar's two resets say what they do", { tag: '@any-width' }, async ({ page }) => {
  await asPlayer(page, ALICE);
  for (const route of ['/lists/owned', '/bundles']) {
    await page.goto(route);
    // The library's "× Clear all" (back to the default sort, filters, grouping, search) shows once one changed.
    await expect(page.getByRole('button', { name: '× Clear all' })).toHaveCount(0);
    await page.locator('.dt-th-sort').first().click();
    await expect(page.getByRole('button', { name: '× Clear all' })).toBeVisible();
    // Ours, beside it, restores the whole layout.
    await expect(page.getByRole('button', { name: 'Reset layout' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Reset view' })).toHaveCount(0);
  }
});

test("L3 edge: the toolbar's buttons share one font and one height, the library's and ours", async ({ page }) => {
  await asPlayer(page, ALICE);
  await page.goto('/lists/owned');
  await page.locator('.dt-th-sort').first().click(); // Clear all shows only once the view changed
  const style = (name: string) =>
    page.getByRole('button', { name }).evaluate((el) => ({
      font: getComputedStyle(el).fontFamily,
      height: el.getBoundingClientRect().height,
    }));
  expect(await style('Reset layout')).toEqual(await style('× Clear all'));
});

test('L3 edge: the column menu undoes the group and filter it set', async ({ page }, testInfo) => {
  await asPlayer(page, ALICE);
  await page.goto('/lists/owned');
  const menu = page.getByRole('button', { name: /^Weighted Rating options/ });
  const dialog = page.getByRole('dialog', { name: /^Weighted Rating options/ });

  await menu.click();
  await dialog.getByRole('button', { name: 'Group by this column' }).click();
  await menu.click();
  await dialog.getByRole('button', { name: 'Remove group' }).click();
  await menu.click();
  await expect(dialog.getByRole('button', { name: 'Group by this column' })).toBeVisible();

  await dialog.getByRole('button', { name: 'Filter ▸' }).click();
  await dialog.getByRole('textbox', { name: 'Weighted Rating Min' }).fill('95');
  await expect(menu).toHaveAccessibleName('Weighted Rating options, filtered');
  // A phone opens the filter as its own page of the menu.
  if (testInfo.project.name === 'phone') await dialog.getByRole('button', { name: '‹ Weighted Rating' }).click();
  await dialog.getByRole('button', { name: 'Clear filter' }).click();
  await expect(menu).toHaveAccessibleName('Weighted Rating options');
});

const SHORT_VIEW = { id: 'short', name: 'Short', tableView: { rangeFilters: { playtime: { min: '', max: '2' } } } };

test('L5.4: a view keeps its edits until Save or Discard', async ({ page }) => {
  await asPlayer(page, ALICE, { listViews: { owned: [SHORT_VIEW] } });
  await page.goto('/lists/owned?view=short');
  await expect(rows(page)).toHaveCount(4); // played 2 h or less
  await expect(page.getByRole('button', { name: 'Reset layout' })).toHaveCount(0); // Discard does it

  await page.getByRole('button', { name: /Clear all/ }).click();
  await expect(rows(page)).toHaveCount(6);
  const banner = page.locator('.pref-unsaved-banner');
  await expect(banner).toContainText('Unsaved changes to Short (Filters)'); // Clear all keeps the default sort
  await banner.getByRole('button', { name: 'Discard' }).click();
  await expect(rows(page)).toHaveCount(4);
  await expect(banner).toHaveCount(0);

  await page.getByRole('button', { name: /Clear all/ }).click();
  await banner.getByRole('button', { name: 'Save' }).click();
  await expect(banner).toHaveCount(0);
  await page.reload();
  await expect(rows(page)).toHaveCount(6);
});

test('L5 edge: view tabs reached through the nav link to this list, not to the page left', async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name === 'phone', "a phone's panel covers the nav");
  await asPlayer(page, ALICE, { listViews: { owned: [SHORT_VIEW] } });
  await page.goto('/search?q=dead&game=550');
  // Once the list page's code is loaded, its tabs render before the router writes the new address.
  await page.getByRole('link', { name: 'Wishlist', exact: true }).click();
  await expect(page).toHaveURL('/lists/wishlist');
  await page.getByRole('link', { name: 'Owned', exact: true }).click();
  await expect(page).toHaveURL('/lists/owned');
  const tabs = page.getByRole('navigation', { name: 'Views' });
  await expect(tabs.getByRole('link', { name: 'Short' })).toHaveAttribute('href', '/lists/owned?view=short');
  await expect(tabs.getByRole('link', { name: 'All games' })).toHaveAttribute('href', '/lists/owned');
});

test('L5 edge: a game closed with Back leaves the view tabs, as the router never saw it open', async ({ page }) => {
  await asPlayer(page, ALICE, { listViews: { owned: [SHORT_VIEW] } });
  await page.goto('/lists/owned');
  await rows(page).first().click();
  await expect(page).toHaveURL(/[?&]game=\d+/);
  await page.goBack();
  await expect(page).toHaveURL('/lists/owned');
  const tabs = page.getByRole('navigation', { name: 'Views' });
  await expect(tabs.getByRole('link', { name: 'Short' })).toHaveAttribute('href', '/lists/owned?view=short');
});

const LONG_VIEW = { id: 'long', name: 'Long', tableView: { rangeFilters: { playtime: { min: '5', max: '' } } } };

// The hero's New view menu.
async function newView(page: Page): Promise<Locator> {
  await page.getByRole('button', { name: 'New view' }).click();
  return page.locator('#new-view-panel');
}

test('L5.1-3: a suggested view opens as its own tab, and is suggested once', async ({ page }) => {
  await asPlayer(page, ALICE);
  await page.goto('/lists/owned');
  await expect(rows(page)).toHaveCount(6);
  let menu = await newView(page);
  await expect(menu.getByRole('button')).toHaveText([
    'Recently played',
    'Play next',
    'Short games',
    'Runs on Linux (ProtonDB)',
    'Save as view',
  ]);
  await menu.getByRole('button', { name: 'Play next' }).click();

  await expect(page).toHaveURL(/view=/);
  const tabs = page.getByRole('navigation', { name: 'Views' });
  await expect(tabs.getByRole('link', { name: 'Play next' })).toHaveAttribute('aria-current', 'page');
  await expect(rows(page)).toHaveCount(4); // played 2 h or less
  await expect(page.getByRole('columnheader', { name: /Taste Fit/ })).toBeVisible();
  await expect(page.getByRole('status').filter({ hasText: 'Saved view Play next' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'New view' })).toBeFocused();

  menu = await newView(page);
  await expect(menu.getByRole('button')).toHaveText([
    'Recently played',
    'Short games',
    'Runs on Linux (ProtonDB)',
    'Save as view',
  ]);
  await page.reload();
  await expect(rows(page)).toHaveCount(4);
});

test('L5 edge: with too few games played for Taste Fit, Play next lists best rated first and says so', async ({
  page,
}) => {
  await asPlayer(page, ALICE); // 3 played: no taste profile
  await page.goto('/lists/owned');
  await expect(rows(page)).toHaveCount(6);
  const menu = await newView(page);
  await menu.getByRole('button', { name: 'Play next' }).click();
  await expect(page).toHaveURL(/view=/);
  await expect(rows(page)).toHaveCount(4);
  const names = () =>
    rows(page)
      .getByRole('checkbox')
      .evaluateAll((boxes) => boxes.map((b) => b.getAttribute('aria-label')!.replace('Select row ', '')));
  await expect.poll(names).toEqual(['Stardew Valley', 'Hades', 'Hollow Knight', 'Valheim']);
  await expect(page.getByText('Taste Fit: Alice has too few games played, so best rated first')).toBeVisible();
});

test(
  'L5 edge: Short games keeps barely played games with a short main story, known',
  { tag: '@any-width' },
  async ({ page }) => {
    await asPlayer(page, CAROL);
    await page.goto('/lists/owned');
    const menu = await newView(page);
    await expect(menu.getByRole('button')).toHaveText([
      'Recently played',
      'Play next',
      'Short games',
      'Runs on Linux (ProtonDB)',
      'Save as view',
    ]);
    await menu.getByRole('button', { name: 'Short games' }).click();
    await expect(page).toHaveURL(/view=/);
    await expect(rows(page)).toHaveCount(1); // not Portal 2 (6.3 h main), nor Counter-Strike 2 (no HLTB entry)
    await expect(rows(page).first()).toContainText('Quiet Little Game');
    await expect(page.locator('.pref-unsaved-banner')).toBeHidden(); // a fresh view has nothing to save
  },
);

test('L5 edge: Runs on Linux keeps ProtonDB Gold or better', { tag: '@any-width' }, async ({ page }) => {
  await asPlayer(page, CAROL);
  await page.goto('/lists/owned');
  await expect(rows(page)).toHaveCount(CAROL.owned.length);
  const menu = await newView(page);
  await menu.getByRole('button', { name: 'Runs on Linux (ProtonDB)' }).click();
  await expect(page).toHaveURL(/view=/);
  await expect(rows(page)).toHaveCount(3);
  await expect(row(page, 'It Takes Two')).toHaveCount(0); // Silver
  await expect(row(page, 'Quiet Little Game')).toHaveCount(0); // no ProtonDB report
  await expect(page.getByRole('columnheader', { name: /ProtonDB/ })).toBeVisible();
});

test('L5 edge: Runs on Linux is suggested on Wishlist too, before buying', async ({ page }) => {
  await asPlayer(page, ALICE);
  await page.goto('/lists/wishlist');
  await expect(rows(page)).toHaveCount(4);
  const menu = await newView(page);
  await menu.getByRole('button', { name: 'Runs on Linux (ProtonDB)' }).click();
  await expect(
    page.getByRole('navigation', { name: 'Views' }).getByRole('link', { name: /Runs on Linux/ }),
  ).toHaveAttribute('aria-current', 'page');
  await expect(rows(page)).toHaveCount(1); // not It Takes Two (Silver), Apex Legends (Borked), Quiet Little Game (no report)
  await expect(rows(page).first()).toContainText('Overcooked! 2');
  await expect(page.getByRole('columnheader', { name: /ProtonDB/ })).toBeVisible();
  await expect(page.locator('.pref-unsaved-banner')).toBeHidden(); // a fresh view has nothing to save
});

test('L5.2: the table as it is saves as a named view', async ({ page }) => {
  await asPlayer(page, ALICE);
  await page.goto('/lists/owned');
  const menu = await newView(page);
  await menu.getByRole('button', { name: 'Save as view' }).click();
  await expect(menu.getByRole('textbox', { name: 'Save the table as it is now' })).toBeFocused(); // a name first
  await menu.getByRole('textbox', { name: 'Save the table as it is now' }).fill('Everything');
  await menu.getByRole('textbox', { name: 'Save the table as it is now' }).press('Enter');
  await expect(page.getByRole('navigation', { name: 'Views' }).getByRole('link')).toHaveText([
    'All games',
    'Everything',
  ]);
});

test('L5 edge: Bargains is suggested on Wishlist, and only with prices', { tag: '@any-width' }, async ({ page }) => {
  await asPlayer(page, ALICE);
  await page.goto('/lists/wishlist');
  let menu = await newView(page);
  await menu.getByRole('button', { name: 'Bargains' }).click();
  await expect(page.getByRole('navigation', { name: 'Views' }).getByRole('link', { name: 'Bargains' })).toHaveAttribute(
    'aria-current',
    'page',
  );
  await expect(rows(page).first()).toContainText('1-Year Low');

  // Until prices arrive the view matches nothing, and says why.
  const held = await gate(page, '**/api/prices**');
  await page.reload();
  await expect(page.getByText('Prices are still loading: this view filters on them.')).toBeVisible();
  held.release();
  await expect(rows(page).first()).toContainText('1-Year Low');
  await expect(page.getByText('Prices are still loading')).toHaveCount(0);
  await page.unroute('**/api/prices**');

  await mockApi(page, { states: ['no-itad'] });
  await page.goto('/lists/wishlist');
  await expect(rows(page)).toHaveCount(4);
  menu = await newView(page);
  await expect(menu.getByRole('button')).toHaveText(['Runs on Linux (ProtonDB)', 'Save as view']);
});

test('L5.3: the tabs switch views in place, each keeping its unsaved edits', async ({ page }) => {
  await asPlayer(page, ALICE, { listViews: { owned: [SHORT_VIEW, LONG_VIEW] } });
  await page.goto('/lists/owned');
  const tabs = page.getByRole('navigation', { name: 'Views' });
  await expect(tabs.getByRole('link', { name: 'All games' })).toHaveAttribute('aria-current', 'page');
  await expect(rows(page)).toHaveCount(6);

  await tabs.getByRole('link', { name: 'Short' }).click();
  await expect(tabs.getByRole('link', { name: 'Short' })).toHaveAttribute('aria-current', 'page');
  await expect(rows(page)).toHaveCount(4);
  await page.getByRole('button', { name: /Clear all/ }).click();
  await expect(page.locator('.pref-unsaved-banner')).toContainText('Unsaved changes to Short');

  await tabs.getByRole('link', { name: 'Long' }).click();
  await expect(rows(page)).toHaveCount(2); // 10 h and 20 h
  await expect(page.locator('.pref-unsaved-banner')).toHaveCount(0);
  await tabs.getByRole('link', { name: 'Short' }).click();
  await expect(rows(page)).toHaveCount(6); // its draft is still there…
  await expect(page.locator('.pref-unsaved-banner')).toContainText('Unsaved changes to Short');
  await tabs.getByRole('link', { name: 'All games' }).click();
  await expect(rows(page)).toHaveCount(6);
  await expect(page.locator('.pref-unsaved-banner')).toHaveCount(0); // …and stayed with its view
});

test('L5 edge: the active view is renamed and deleted from its ⋯', async ({ page }) => {
  await asPlayer(page, ALICE, { listViews: { owned: [SHORT_VIEW, LONG_VIEW] } });
  await page.goto('/lists/owned?view=short');
  const tabs = page.getByRole('navigation', { name: 'Views' });
  await expect(tabs.getByRole('button', { name: /^Manage/ })).toHaveCount(1); // the active view's only

  await tabs.getByRole('button', { name: 'Manage Short' }).click();
  await page.getByRole('textbox', { name: 'View name' }).fill('Quick ones');
  await page.getByRole('textbox', { name: 'View name' }).press('Enter');
  await expect(tabs.getByRole('link', { name: 'Quick ones' })).toHaveAttribute('aria-current', 'page');
  await expect(tabs.getByRole('button', { name: 'Manage Quick ones' })).toBeFocused();

  page.once('dialog', (dialog) => dialog.accept());
  await tabs.getByRole('button', { name: 'Manage Quick ones' }).click();
  await page.getByRole('button', { name: 'Delete view' }).click();
  await expect(page).not.toHaveURL(/view=/);
  await expect(tabs.getByRole('link')).toHaveText(['All games', 'Long']);
  await expect(tabs.getByRole('link', { name: 'All games' })).toBeFocused();
  await expect(rows(page)).toHaveCount(6);
});

test('L5 edge: no tabs until the list has a view', { tag: '@any-width' }, async ({ page }) => {
  await asPlayer(page, ALICE);
  await page.goto('/lists/owned');
  await expect(rows(page)).toHaveCount(6);
  await expect(page.getByRole('navigation', { name: 'Views' })).toHaveCount(0);
});

test('L5.5: Home opens a view from its list card, for the account being explored', async ({ page }) => {
  await asPlayer(page, ALICE, { listViews: { owned: [SHORT_VIEW] } });
  await page.goto('/?u=bob');
  await expect(page.getByRole('list', { name: 'Owned views' })).toBeVisible();
  await expect(page.getByRole('list', { name: 'Wishlist views' })).toHaveCount(0); // no views, no links
  await page.getByRole('list', { name: 'Owned views' }).getByRole('link', { name: 'Short' }).click();
  await expect(page).toHaveURL(/\/lists\/owned\?.*view=short/);
  await expect(page).toHaveURL(/u=bob/);
  await expect(page.getByRole('heading', { name: "Bob's Library" })).toBeVisible();
  await expect(page.getByRole('navigation', { name: 'Views' }).getByRole('link', { name: 'Short' })).toHaveAttribute(
    'aria-current',
    'page',
  );
  await expect(rows(page)).toHaveCount(4); // Bob never played his: every game is under 2 h
});

test('L5 edge: a link to a deleted view shows the whole list, and says so', { tag: '@any-width' }, async ({ page }) => {
  await asPlayer(page, ALICE);
  await page.goto('/lists/owned?view=gone');
  await expect(rows(page)).toHaveCount(6);
  await expect(page.getByText('This view no longer exists')).toBeVisible();
});

test('L4 edge: Recently Looked Up lists the latest lookup first, and says it keeps 500', async ({ page }) => {
  await asPlayer(page, ALICE);
  await page.goto('/lists/owned');
  await expect(rows(page)).toHaveCount(6);
  // Portal 2 rates higher than Valheim, so a rating sort would put it first.
  for (const name of ['Portal 2', 'Valheim']) {
    await page.getByPlaceholder('Look up any game…').fill(name);
    await page.locator('.game-search-result', { hasText: name }).first().click();
    await expect(page.locator('#panel-title')).toHaveText(name);
    // A phone's panel covers the search. Closing steps history back over the panel's own entry,
    // asynchronously: a goto issued before that lands is aborted (net::ERR_ABORTED).
    const steppedBack = page.evaluate(() => new Promise((r) => addEventListener('popstate', r, { once: true })));
    await page.getByRole('button', { name: 'Close', exact: true }).click();
    await steppedBack;
  }
  await page.goto('/game');
  await expect(rows(page)).toHaveCount(2);
  await expect(rows(page).first()).toContainText('Valheim');
  await expect(page.locator('.list-hero')).toContainText('last 500');
});

test('L4 edge: a game clicked in the search box, already in the list, keeps its thumbnail in the recents', async ({
  page,
}) => {
  await asPlayer(page, ALICE);
  await page.goto('/lists/owned');
  await expect(rows(page)).toHaveCount(6);
  const search = page.getByPlaceholder('Look up any game…');
  await search.fill('Portal 2');
  await page.locator('.game-search-result', { hasText: 'Portal 2' }).first().click();
  await expect(page.locator('#panel-title')).toHaveText('Portal 2');
  await page.getByRole('button', { name: 'Close', exact: true }).click(); // a phone's panel covers the search
  await search.click();
  await expect(
    page.locator('.game-search-result', { hasText: 'Portal 2' }).locator('img.game-search-thumb'),
  ).toBeVisible();
});

test(
  'L4 edge: Recently Looked Up shows when each game was looked up, undated ones last',
  { tag: '@any-width' },
  async ({ page }) => {
    // Stored out of order (a device that dropped stamps wrote last): the dates decide.
    await asPlayer(page, ALICE, {
      recentGames: [
        620,
        { appid: 105600, lookedUpAt: Date.UTC(2026, 9, 1, 8, 5) },
        { appid: 1145360, lookedUpAt: Date.UTC(2026, 10, 3, 23, 30) }, // already Nov 4 in Paris
      ],
    });
    await page.goto('/game');
    await expect(rows(page)).toHaveCount(3);
    const cells = page.locator('.dt-td[data-col-key="lookedUp"]');
    await expect(cells).toHaveText(['2026-11-0400:30', '2026-10-0110:05', '—']);
    await page.locator('.dt-th[data-col-key="lookedUp"] .dt-th-sort').click();
    await expect(cells).toHaveText(['2026-10-0110:05', '2026-11-0400:30', '—']);
  },
);

test(
  'L4 edge: the search box lists the latest 10 lookups, and links the rest',
  { tag: '@any-width' },
  async ({ page }) => {
    const recents = CATALOG.slice(0, 11).map((g) => g.appid);
    await asPlayer(page, ALICE, { recentGames: recents });
    await page.goto('/game');
    await expect(rows(page)).toHaveCount(11);
    await page.getByPlaceholder('Look up any game…').click();
    await expect(page.locator('.game-search-result')).toHaveCount(10);
    await expect(page.locator('.game-search-result').first()).toContainText(CATALOG[0].name);
  },
);

// Checks these rows, then ranks them: the button counts what's checked.
async function rankChosen(page: Page, names: string[]) {
  for (const name of names) await row(page, name).getByRole('checkbox').check();
  await page.getByRole('button', { name: `Rank ${names.length} games` }).click();
}

test(
  "R1 edge: a ranking card's HLTB time is the table's, rounded and labelled",
  { tag: '@any-width' },
  async ({ page }) => {
    await asPlayer(page, ALICE);
    await page.goto('/lists/owned');
    await expect(page.locator('thead th').filter({ hasText: /^HLTB \(h\)/ })).toHaveCount(1);
    await expect(row(page, 'Hades')).toContainText('44.5');
    await rankChosen(page, ['Portal 2', 'Hades']);
    await expect(page.locator('.rank-route')).toContainText('44.5 h to beat');
  },
);

test("R1 edge: the ranking's keyboard hints show only with a mouse", async ({ page }, testInfo) => {
  await asPlayer(page, ALICE);
  await page.goto('/lists/owned');
  await rankChosen(page, ['Portal 2', 'Hades']);
  await expect(page.locator('.rank-question')).toBeVisible();
  await expect(page.locator('.rank-hint')).toBeVisible({ visible: testInfo.project.name !== 'phone' });
});

test(
  "R1 edge: the ranking's side panel offers similar owned games, with no list to sort",
  { tag: '@any-width' },
  async ({ page }) => {
    await asPlayer(page, ALICE, { openCards: ['similar'] });
    await page.goto('/lists/owned');
    await rankChosen(page, ['Portal 2', 'Hades']);
    await page.getByRole('link', { name: 'Details', exact: true }).first().click();
    const similar = page.locator('#panel-section-similar');
    await expect(similar.locator('.panel-similar-item').first()).toBeVisible();
    // Its line names the closest owned games.
    const closest = await similar.locator('.panel-similar-name').first().textContent();
    await expect(cardButton(page, 'Similar games')).toHaveAccessibleName(new RegExp(`^Similar games, ${closest}`));
    await expect(similar.getByRole('button', { name: /Sort list by similarity/ })).toHaveCount(0);
  },
);

test("R1 edge: the ranking's side panel shows tags as plain pills and its Refresh re-fetches", async ({ page }) => {
  await asPlayer(page, ALICE, { openCards: ['tags'] });
  await page.goto('/lists/owned');
  await rankChosen(page, ['Portal 2', 'Hades']);
  await page.getByRole('link', { name: 'Details', exact: true }).first().click();

  const panel = page.locator('.panel-tags');
  await expect(panel.locator(':is(.chip--label-tag, .chip--filter-tag)').first()).toBeVisible();
  await expect(panel.getByRole('button')).toHaveCount(0);
  // A label, not a filter that does nothing: no edge, the default cursor.
  const pill = panel.locator('.chip--label-tag').first();
  await expect(pill).toHaveCSS('border-top-width', '0px');
  await expect(pill).toHaveCSS('cursor', 'default');

  // The refreshed game updates in place: no reopen, so no jump to the top or focus move to the hero.
  const body = page.locator('#panel-body');
  await body.evaluate((el) => (el.scrollTop = 120));
  const scrollTop = await body.evaluate((el) => el.scrollTop);
  expect(scrollTop).toBeGreaterThan(0);
  const refetch = page.waitForResponse((res) => /\/api\/game-details\/\d+\?refresh=1$/.test(res.url()));
  await page.getByRole('button', { name: 'Refresh details' }).click();
  await refetch;
  await expect(page.getByRole('button', { name: 'Refresh details' })).toBeEnabled();
  expect(await body.evaluate((el) => el.scrollTop)).toBe(scrollTop);
  expect(await page.evaluate(() => document.activeElement?.closest('#panel-hero') == null)).toBe(true);
});

test("R1 edge: a failed Refresh on the ranking's side panel says so", { tag: '@any-width' }, async ({ page }) => {
  await asPlayer(page, ALICE);
  await page.goto('/lists/owned');
  await rankChosen(page, ['Portal 2', 'Hades']);
  await page.getByRole('link', { name: 'Details', exact: true }).first().click();
  await page.route(/\/api\/game-details\/\d+\?refresh=1$/, (route) =>
    route.fulfill({ status: 502, json: { error: 'Steam did not answer' } }),
  );
  await page.getByRole('button', { name: 'Refresh details' }).click();
  await expect(page.locator('.rank-route .list-status')).toHaveText('Refresh failed: Steam did not answer');
});

test('I1 edge: on desktop the nav starts on the content edge, close above it', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'desktop', 'desktop app bar');
  await asPlayer(page, ALICE);
  for (const width of [1440, 1920]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/lists/owned');
    const nav = await visibleBox(page.locator('.site-nav'));
    const first = await visibleBox(page.locator('.site-brand'));
    const hero = await visibleBox(page.locator('.list-hero'));
    expect(Math.round(first.x), `at ${width}px`).toBe(Math.round(hero.x));
    expect(hero.y - (nav.y + nav.height), `at ${width}px`).toBeLessThanOrEqual(28);
  }
  // The search fills the middle on a wide screen, and gives way so the bar stays one row on a narrow one.
  await page.setViewportSize({ width: 1440, height: 900 });
  const search = page.locator('.app-search-wrap');
  expect((await visibleBox(search)).width).toBe(
    await search.evaluate((el) => parseFloat(getComputedStyle(el).maxWidth)),
  );
  await page.setViewportSize({ width: 800, height: 900 });
  expect((await visibleBox(page.locator('.site-nav'))).height).toBeLessThan(60);
});

test('I1 edge: on a phone, the ranking shows both cards and its Tie/Skip/Undo without scrolling, inside a gutter, down to 320px wide', async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== 'phone', 'phone layout');
  await asPlayer(page, ALICE);
  await page.goto('/lists/owned');
  await rankChosen(page, ['Portal 2', 'Hades']);
  await expect(page.locator('.rank-card-name').nth(1)).not.toHaveText(/^App /);

  const viewport = page.viewportSize()!;
  const actions = await visibleBox(page.locator('.rank-actions'));
  expect(actions.y + actions.height).toBeLessThanOrEqual(viewport.height);
  for (const box of [await visibleBox(page.locator('.rank-pair')), await visibleBox(page.locator('.rank-header'))]) {
    expect(box!.x).toBeGreaterThanOrEqual(12);
    expect(box!.x + box!.width).toBeLessThanOrEqual(viewport.width - 12);
  }

  // The narrowest phones: the cards' action buttons wrap rather than push the page sideways.
  await page.setViewportSize({ width: 320, height: viewport.height });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
});

test("I1 edge: on a phone, Home keeps the list pages' 16px gutter and the account tiles inside the card", async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== 'phone', 'phone layout');
  await asPlayer(page, ALICE);
  await page.goto('/');
  await page.getByPlaceholder('Steam name, profile URL, or 64-bit ID…').fill('bob');
  await page.getByRole('button', { name: 'Look up', exact: true }).click();
  await expect(page.locator('.account-tiles li')).toHaveCount(2);

  const viewport = page.viewportSize()!;
  expect((await visibleBox(page.locator('.app-search-wrap'))).x).toBe(16);
  const card = await visibleBox(page.locator('.home-account'));
  expect(card.x).toBe(16);
  expect(card.x + card.width).toBe(viewport.width - 16);
  expect((await visibleBox(page.locator('.home-account h3'))).x).toBeLessThanOrEqual(29);

  for (const li of await page.locator('.account-tiles li').all()) {
    const box = await visibleBox(li);
    expect(box.x).toBeGreaterThanOrEqual(card.x);
    expect(box.x + box.width).toBeLessThanOrEqual(card.x + card.width);
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(viewport.width);
  await expect(page.getByRole('button', { name: 'Star Bob as mine' })).toBeVisible();
  await page.getByRole('button', { name: 'Edit', exact: true }).click();
  await page.getByRole('button', { name: 'Remove Bob' }).click();
  await expect(page.locator('.account-tiles li')).toHaveCount(1);
});

test("I1 edge: on a phone with no account yet, the nav's search, account and preferences share one row", async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== 'phone', 'phone layout');
  await page.goto('/about');
  await expect(page.locator('.site-nav-account')).toContainText('No account');
  const search = await visibleBox(page.locator('.app-search-wrap'));
  const prefs = await visibleBox(page.locator('.site-nav-prefs'));
  expect(prefs.y).toBeLessThan(search.y + search.height);
});

test('R1.1,3-6: rank chosen games, stop, resume on the same ones', async ({ page }) => {
  await asPlayer(page, ALICE);
  await page.goto('/lists/owned');
  await rankChosen(page, ['Portal 2', 'Terraria', 'Hades']);

  await expect(page.getByText('Comparing 3 chosen games.')).toBeVisible();
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('Escape');

  const resume = page.getByRole('link', { name: /^Continue: \d+ chosen left$/ });
  await expect(resume).toBeVisible();
  await resume.click();
  await expect(page.getByText('Comparing 3 chosen games.')).toBeVisible();
});

test(
  "R1 edge: closing the ranking's side panel returns focus to its Details button",
  { tag: '@any-width' },
  async ({ page }) => {
    await asPlayer(page, ALICE);
    await page.goto('/lists/owned');
    await rankChosen(page, ['Portal 2', 'Hades']);
    const details = page.getByRole('link', { name: 'Details', exact: true }).first();
    await details.click();
    await expect(page.locator('.game-panel')).toBeVisible();
    await page.getByRole('button', { name: 'Close', exact: true }).click();
    await expect(page.locator('.game-panel')).toBeHidden();
    await expect(details).toBeFocused();

    // Opened from the keyboard, with nothing focused: focus lands on the shown game's Details button.
    await page.evaluate(() => (document.activeElement as HTMLElement).blur());
    await page.keyboard.press('i');
    await page.keyboard.press('ArrowRight');
    await expect(page.locator('.game-panel')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.locator('.game-panel')).toBeHidden();
    await expect(page.getByRole('link', { name: 'Details', exact: true }).nth(1)).toBeFocused();
  },
);

test("R1 edge: the ranking's Details opens the game's own page in a new tab, and its address names only an open panel", async ({
  page,
}) => {
  await asPlayer(page, ALICE);
  await page.goto('/lists/owned');
  await rankChosen(page, ['Portal 2', 'Hades']);
  const details = page.getByRole('link', { name: 'Details', exact: true }).first();
  // Not the rank screen again: a second live one would answer the same ranking.
  await expect(details).toHaveAttribute('href', /^\/game\/\d+$/);
  await details.click();
  await expect(page).toHaveURL(/\/rank\?game=\d+$/);
  await page.getByRole('button', { name: 'Close', exact: true }).click();
  await expect(page.locator('.game-panel')).toBeHidden();
  // The closed panel's entry lost its `game=` on close: Forward shows no game, nor claims one.
  await page.goForward();
  await expect(page).toHaveURL(/\/rank$/);
  await expect(page.locator('.game-panel')).toBeHidden();
});

test('R2 edge: a ranking narrowed to the chosen games stays a button: a new tab would rank them all', async ({
  page,
}) => {
  await asPlayer(page, ALICE);
  await page.goto('/lists/wishlist');
  await page.getByRole('button', { name: /Rank this list/ }).click();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('heading', { name: 'Ranking of Alice — Wishlist' })).toBeVisible();

  await page.goto('/lists/wishlist');
  await expect(rows(page)).toHaveCount(4);
  for (const i of [0, 1]) await rows(page).nth(i).getByRole('checkbox').check();
  await page.getByRole('button', { name: /^Rank 2 games/ }).click();
  const menu = page.locator('.rank-menu-panel');
  await expect(menu.getByRole('button', { name: /Ranking of Alice — Wishlist/ })).toBeVisible();
  await expect(menu.getByRole('link')).toHaveCount(0);
});

test(
  "R1 edge: the answer keys wait while the ranking's side panel is open",
  { tag: '@any-width' },
  async ({ page }) => {
    await asPlayer(page, ALICE);
    await page.goto('/lists/owned');
    await rankChosen(page, ['Portal 2', 'Hades']);
    const tie = page.getByRole('button', { name: /^Tie/ });
    await expect(tie).toContainText('↓');
    await page.getByRole('link', { name: 'Details', exact: true }).first().click();
    await expect(page.locator('.game-panel')).toBeVisible();
    // Its key hints go too: the keys don't answer now.
    await expect(tie).not.toContainText('↓');
    for (const key of ['ArrowDown', 's', 'z']) await page.keyboard.press(key);
    await expect(page.locator('.game-panel')).toBeVisible();
    await expect(page.getByRole('button', { name: /^Undo/ })).toBeDisabled();
    // Like any other key, a held one cancels an armed X.
    await page.keyboard.press('x');
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('ArrowRight');
    await expect(page.locator('.game-panel')).toBeVisible();
    await expect(page.getByRole('button', { name: /^Undo/ })).toBeDisabled();
    await page.keyboard.press('Escape');
    await page.keyboard.press('ArrowDown');
    await expect(page.getByRole('button', { name: /^Undo/ })).toBeEnabled();
  },
);

test('R1 edge: Esc closing a nav popover stays on the ranking', async ({ page }) => {
  await asPlayer(page, ALICE);
  await page.goto('/lists/owned');
  await rankChosen(page, ['Portal 2', 'Terraria', 'Hades']);
  await expect(page.getByText('Comparing 3 chosen games.')).toBeVisible();

  await page.getByLabel('Preferences').click();
  await expect(page.locator('.site-nav-prefs-panel')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('.site-nav-prefs-panel')).toBeHidden();
  await expect(page.getByText('Comparing 3 chosen games.')).toBeVisible();
});

test("R3 edge: a ranked list's Share layout says why it can't be shared", async ({ page }) => {
  await asPlayer(page, ALICE);
  await page.goto('/lists/wishlist');
  await page.getByRole('button', { name: /Rank this list/ }).click();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('heading', { name: /^Ranking of/ })).toBeVisible();
  // Its /lists/<id> link only opens in this browser.
  const share = page.getByRole('button', { name: 'Share layout' });
  await expect(share).toHaveAttribute('aria-disabled', 'true');
  await expect(share).toHaveCSS('opacity', '0.5');
  await expect(share).toHaveCSS('cursor', 'not-allowed');
  await expect(share).toHaveAccessibleDescription(/can't be shared/);
  // Said on press rather than beside it: an always-on note made the toolbar wrap on every saved list.
  const toolbarHeight = (await visibleBox(page.locator('.dt-toolbar'))).height;
  await expect(page.getByRole('status').filter({ hasText: "can't be shared" })).toHaveCount(0);
  // Playwright won't click an aria-disabled button; a key press is what a keyboard user does anyway.
  await share.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('status').filter({ hasText: "can't be shared" })).toBeVisible();
  expect((await visibleBox(page.locator('.dt-toolbar'))).height).toBe(toolbarHeight);
});

test(
  "R2 edge: ranking games you don't own offers 'Not interested', not 'Haven't played'",
  { tag: '@any-width' },
  async ({ page }) => {
    await asPlayer(page, ALICE);
    await page.goto('/lists/wishlist');
    await page.getByRole('button', { name: /Rank this list/ }).click();
    await expect(page.getByRole('button', { name: 'Not interested — exclude' }).first()).toBeVisible();
    await expect(page.getByRole('button', { name: "Haven't played — exclude" })).toHaveCount(0);
  },
);

test(
  'R2 edge: ranking a list again offers its rankings, or a new one by a criterion',
  { tag: '@any-width' },
  async ({ page }) => {
    await asPlayer(page, ALICE);
    await page.goto('/lists/wishlist');
    await page.getByRole('button', { name: /Rank this list/ }).click();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('heading', { name: 'Ranking of Alice — Wishlist' })).toBeVisible();

    await page.goto('/lists/wishlist');
    await page.getByRole('button', { name: /Rank this list/ }).click();
    const menu = page.locator('.rank-menu-panel');
    await expect(menu.getByRole('link', { name: /Ranking of Alice — Wishlist/ })).toBeVisible();
    await menu.getByRole('textbox', { name: 'What are you ranking by?' }).fill('co-op');
    await menu.getByRole('button', { name: 'New ranking' }).click();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('heading', { name: 'Ranking of Alice — Wishlist (co-op)' })).toBeVisible();
  },
);

test(
  'R1 edge: a ranked list resumes with "Continue ranking", not the nav\'s Compare',
  { tag: '@any-width' },
  async ({ page }) => {
    await asPlayer(page, ALICE);
    await page.goto('/lists/wishlist');
    await page.getByRole('button', { name: /Rank this list/ }).click();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('heading', { name: 'Ranking of Alice — Wishlist' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Continue ranking' })).toBeVisible();
    await expect(page.getByRole('main').getByRole('button', { name: /^Compare/ })).toHaveCount(0);
  },
);

test(
  "R1 edge: Continue ranking and the rank menu's rankings are links that open on their own",
  { tag: '@any-width' },
  async ({ page }) => {
    await asPlayer(page, ALICE);
    await page.goto('/lists/wishlist');
    await page.getByRole('button', { name: /Rank this list/ }).click();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('heading', { name: 'Ranking of Alice — Wishlist' })).toBeVisible();
    const href = await page.getByRole('link', { name: 'Continue ranking' }).getAttribute('href');
    expect(href).toMatch(/^\/lists\/[^/?]+\/rank$/);

    await page.goto('/lists/wishlist');
    await page.getByRole('button', { name: /Rank this list/ }).click();
    await expect(
      page.locator('.rank-menu-panel').getByRole('link', { name: /Ranking of Alice — Wishlist/ }),
    ).toHaveAttribute('href', href!);
    // As in a new tab: no history state from the list page.
    await page.goto(href!);
    await expect(page.locator('.rank-question')).toBeVisible();
  },
);

test('R1 edge: Exclude keeps focus on a selected row as the selection bar goes', async ({ page }) => {
  await asPlayer(page, ALICE);
  await page.goto('/lists/wishlist');
  await page.getByRole('button', { name: /Rank this list/ }).click();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('heading', { name: /^Ranking of/ })).toBeVisible();
  const toolbar = page.locator('.selection-toolbar');
  const picked = rows(page).first();
  await picked.getByRole('checkbox').check();
  await toolbar.getByRole('button', { name: 'Exclude' }).focus();
  await page.keyboard.press('Enter');
  await expect(toolbar).toHaveCount(0);
  await expect(picked).toBeFocused();
});

test("R1 edge: ranking selected games lands on the first pick, not the page's top", async ({ page }) => {
  await asPlayer(page, ALICE);
  await page.goto('/lists/owned');
  for (const name of ['Portal 2', 'Terraria', 'Hades']) await row(page, name).getByRole('checkbox').check();
  await page.getByRole('button', { name: 'Rank 3 games' }).focus();
  await page.keyboard.press('Enter');
  await expect(page.getByText('Comparing 3 chosen games.')).toBeVisible();
  await expect(page.locator('.rank-card-pick').first()).toBeFocused();
});

test('R2 edge: a Wishlist ranking keeps its price columns', { tag: '@any-width' }, async ({ page }) => {
  await asPlayer(page, ALICE);
  await page.goto('/lists/wishlist');
  await page.getByRole('button', { name: /Rank this list/ }).click();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('heading', { name: /^Ranking of/ })).toBeVisible();
  await expect(page.locator('thead th').filter({ hasText: /^Best Deal/ })).toHaveCount(1);
  await expect(page.locator('.list-hero')).toContainText(/Prices/i);
});

test('B1.1,3-4: a bundle, then what it adds to my library', async ({ page }) => {
  await asPlayer(page, ALICE);
  await page.goto('/bundles');
  await page.getByRole('cell', { name: 'Test Co-op Pack' }).click();
  await expect(page.getByRole('heading', { name: 'Test Co-op Pack' })).toBeVisible();
  await expect(rows(page)).toHaveCount(4);
  // Alice owns two of the four: what the bundle adds, and at what price.
  await expect(page.locator('.list-hero')).toContainText(/New to you\s*2 of 4\s*≈ .+ at best deals/i);
  // A game with no Steam listing is listed apart, not dropped.
  await page.getByRole('button', { name: /1 more in this bundle, not on Steam/ }).click();
  await expect(page.getByText('Test Soundtrack')).toBeVisible();

  // The answer opens right away, unsaved; keeping it is one more click.
  await page.getByRole('link', { name: 'What does this add?' }).click();
  await expect(page).toHaveURL(/\/lists\/shared\?f=/);
  await expect(rows(page)).toHaveCount(2);
  await expect(row(page, 'Overcooked! 2')).toHaveCount(1);
  await expect(row(page, 'It Takes Two')).toHaveCount(1);
  await page.getByRole('button', { name: 'Save as a list' }).click();
  await expect(page.getByRole('heading', { name: 'Test Co-op Pack − Alice — Owned' })).toBeVisible();
  await expect(rows(page)).toHaveCount(2);
});

test("B1 edge: a bundle's title on /bundles is a link to it: a plain click stays in the app, a modified one opens a tab", async ({
  page,
}) => {
  await asPlayer(page, ALICE);
  await page.goto('/bundles?u=bob');
  const link = row(page, BUNDLE.title).getByRole('link', { name: BUNDLE.title });
  await expect(link).toHaveAttribute('href', `/lists/bundle/${BUNDLE.id}?u=bob`);
  const opened = page.context().waitForEvent('page');
  await link.click({ modifiers: ['ControlOrMeta'] });
  expect((await opened).url()).toContain(`/lists/bundle/${BUNDLE.id}?u=bob`);
  await expect(page).toHaveURL(/\/bundles\?u=bob$/);
  await page.evaluate(() => ((window as unknown as { e2eSamePage: boolean }).e2eSamePage = true));
  await link.click();
  await expect(page.getByRole('heading', { name: BUNDLE.title })).toBeVisible();
  await expect(page).toHaveURL(new RegExp(`/lists/bundle/${BUNDLE.id}\\?u=bob$`));
  expect(await page.evaluate(() => (window as unknown as { e2eSamePage?: boolean }).e2eSamePage)).toBe(true);
});

test(
  "B1 edge: a bundle's title link follows the account explored as the URL changes",
  { tag: '@any-width' },
  async ({ page }) => {
    await asPlayer(page, ALICE);
    await page.goto('/bundles');
    const link = row(page, BUNDLE.title).getByRole('link', { name: BUNDLE.title });
    await expect(link).toHaveAttribute('href', `/lists/bundle/${BUNDLE.id}`);
    // An in-app move to the same route: the rows stay, the URL's account changes.
    await page.evaluate(() => {
      history.pushState(null, '', '/bundles?u=bob');
      dispatchEvent(new PopStateEvent('popstate'));
    });
    await expect(link).toHaveAttribute('href', `/lists/bundle/${BUNDLE.id}?u=bob`);
  },
);

test('B1.4: a tier shows what paying it gets, and what of that is new to me', async ({ page }) => {
  await asPlayer(page, ALICE);
  await page.goto('/bundles');
  await page.getByRole('cell', { name: BUNDLE.title }).click();
  await expect(rows(page)).toHaveCount(4);
  const hero = page.locator('.list-hero');
  // The tile names the pricing model and its rule, readable without hovering.
  await expect(hero).toContainText('each includes the cheaper ones');
  // Grouped by tier, each header saying what its step over the one below buys Alice: she owns the €5 games.
  await expect(groupRows(page)).toHaveText([
    /€5\.00 tier · nothing new/,
    /€12\.00 tier · saves €10\.00 · \+€7\.00 for 2 new worth €17\.00/,
  ]);
  // Alice's two new games (€7 + €10 at best deals) are both in the €12 tier.
  await expect(hero.locator('.bundle-tier-saving')).toHaveText('saves €5.00 at €12.00');
  const five = hero.getByRole('button', { name: /5\.00.* tier$/ });
  await five.focus();
  await five.press('Enter');
  // Its own games only: a pricier tier's would include these too. Alice owns both.
  await expect(rows(page)).toHaveCount(2);
  await expect(five).toHaveAttribute('aria-pressed', 'true');
  await expect(five).toBeFocused();
  await expect(hero).toContainText(/New at .*5\.00.*0 of 2/i);
  await expect(hero.locator('.bundle-tier-saving')).toHaveCount(0); // nothing new to save on
  const twelve = hero.getByRole('button', { name: /12\.00.* tier$/ });
  await twelve.click();
  await expect(rows(page)).toHaveCount(4);
  await expect(five).toHaveAttribute('aria-pressed', 'false');
  await expect(hero).toContainText(/New at .*12\.00.*2 of 4\s*≈ .+ at best deals/i);
  await expect(hero.locator('.bundle-tier-saving')).toHaveText('saves €5.00');
  await twelve.click();
  await expect(twelve).toHaveAttribute('aria-pressed', 'false');
  await expect(hero).toContainText(/New to you\s*2 of 4/i);

  // The table's own Clear filters unpresses it.
  await five.click();
  await expect(rows(page)).toHaveCount(2);
  await page.getByRole('button', { name: 'Clear filters' }).click();
  await expect(rows(page)).toHaveCount(4);
  await expect(five).toHaveAttribute('aria-pressed', 'false');

  // A tier filter stays with its bundle; a pick-and-mix's tiers aren't filters.
  await five.click();
  await page.getByRole('link', { name: 'Next bundle' }).click();
  await expect(page.getByRole('heading', { name: PICK_BUNDLE.title })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Clear filters' })).toHaveCount(0);
  await expect(hero.locator(':is(.chip--label-tier, .chip--filter-tier)')).toHaveCount(2);
  await expect(hero.locator('button.chip--filter-tier')).toHaveCount(0);
  await expect(hero).toContainText('Pick & mix');
  await expect(hero).toContainText('the more you pick, the less each');
});

test(
  'B1 edge: an add-on tier is bought apart: grouped after the tiers, never in what a tier gets',
  { tag: '@any-width' },
  async ({ page }) => {
    await asPlayer(page, ALICE);
    await page.route(`**/api/bundles/${BUNDLE.id}*`, (route) => {
      const req = route.request();
      const body = JSON.parse(respond(req.method(), new URL(req.url()), req.postData()).body);
      // Terraria (a game the mock resolves) as a €2 add-on, cheaper than every tier.
      body.bundle.tiers.push({
        price: { amount: 2, amountInt: 200, currency: 'EUR' },
        addon: true,
        games: [{ id: 'pnm-terraria', slug: 'pnm-terraria', title: 'Terraria', type: 'game', assets: {} }],
      });
      return route.fulfill({ json: body });
    });
    await page.goto(`/lists/bundle/${BUNDLE.id}`);
    await expect(rows(page)).toHaveCount(5);
    await expect(groupRows(page)).toHaveText([/€5\.00 tier\b/, /€12\.00 tier/, /€2\.00 add-on/]);
    await page
      .locator('.list-hero')
      .getByRole('button', { name: /5\.00.* tier$/ })
      .click();
    await expect(rows(page)).toHaveCount(2);
    await expect(row(page, 'Terraria')).toHaveCount(0);
  },
);

// The Co-op Pack with Overcooked! 2 at €5 and Apex Legends at €12, both wishlisted by Alice; Carol owns
// It Takes Two, so as their Family it isn't wanted. Their 1-year lows (€9, €4) differ from their best deals.
async function wishlistLowsBundle(page: Page, lows: Record<string, number | null> = {}): Promise<void> {
  const low = { 'gid-overcooked-2': 9, 'gid-apex': 4, ...lows };
  await page.route(`**/api/bundles/${BUNDLE.id}*`, (route) => {
    const req = route.request();
    const body = JSON.parse(respond(req.method(), new URL(req.url()), req.postData()).body);
    const [five, twelve] = body.bundle.tiers;
    const overcooked = twelve.games.find((g: { id: string }) => g.id === 'gid-overcooked-2');
    five.games.push(overcooked);
    twelve.games = twelve.games.filter((g: { id: string }) => g !== overcooked);
    twelve.games.push({ id: 'gid-apex', slug: 'gid-apex', title: 'Apex Legends', type: 'game', assets: {} });
    return route.fulfill({ json: body });
  });
  await page.route('**/api/bundles/resolve', (route) => {
    const req = route.request();
    const body = JSON.parse(respond(req.method(), new URL(req.url()), req.postData()).body);
    body.appids['gid-apex'] = 1172470;
    return route.fulfill({ json: body });
  });
  await page.route('**/api/prices*', (route) => {
    const req = route.request();
    const body = JSON.parse(respond(req.method(), new URL(req.url()), req.postData()).body);
    for (const gid of JSON.parse(req.postData() ?? '{}').gids ?? []) {
      if (!(gid in low)) continue;
      const amount = low[gid as keyof typeof low];
      body.prices[gid] = {
        ...(body.prices[gid] ?? priceOf(10)),
        lowY1: amount == null ? null : { amount, amountInt: amount * 100, currency: 'EUR' },
      };
    }
    return route.fulfill({ json: body });
  });
}
const priceOf = (amount: number) => ({
  steamRegular: { amount: 20, amountInt: 2000, currency: 'EUR' },
  bestDeal: { price: { amount, amountInt: amount * 100, currency: 'EUR' }, shop: 'Test Shop', url: null },
});

test("B1 edge: Wishlist tile compares the best tier with the wishlisted games' 1-year lows", async ({ page }) => {
  await asPlayer(page, ALICE);
  await wishlistLowsBundle(page);
  await page.goto(`/lists/bundle/${BUNDLE.id}?u=alice,carol`);
  await expect(rows(page)).toHaveCount(5);
  const tile = page.locator('.list-hero .list-stat').filter({ hasText: /^Wishlist/i });
  // €5 tier: €9 − €5 = €4 under; €12 tier: €13 − €12 = €1 under. The €5 one wins, holding 1 of the 2.
  await expect(tile).toHaveText(/^Wishlist\s*1 of 2\s*€5\.00 tier vs €9\.00 at 1-year lows\s*€4\.00 under$/i);
  await expect(tile.locator('.tone-good')).toHaveText('€4.00 under');

  // A pressed tier doesn't scope it.
  await page
    .locator('.list-hero')
    .getByRole('button', { name: /12\.00.* tier$/ })
    .click();
  await expect(tile).toContainText(/whole bundle/i);
  await expect(tile).toContainText('€5.00 tier vs €9.00 at 1-year lows');
});

test('B1 edge: the Wishlist tile says which game has no 1-year low', async ({ page }) => {
  await asPlayer(page, ALICE);
  await wishlistLowsBundle(page, { 'gid-apex': null });
  await page.goto(`/lists/bundle/${BUNDLE.id}?u=alice,carol`);
  const tile = page.locator('.list-hero .list-stat').filter({ hasText: /^Wishlist/i });
  // Still what the best tier holds of the wanted games, without a verdict.
  await expect(tile).toHaveText(/^Wishlist\s*1 of 2\s*1 without a 1-year low$/i);
});

test('B1 edge: no Wishlist tile without an account or with nothing wishlisted', async ({ page }) => {
  const tile = page.locator('.list-hero .list-stat').filter({ hasText: /^Wishlist/i });
  await page.goto(`/lists/bundle/${BUNDLE.id}`);
  await expect(rows(page)).toHaveCount(4);
  await expect(tile).toHaveCount(0);
  // Carol wishlists nothing.
  await asPlayer(page, CAROL);
  await page.goto(`/lists/bundle/${BUNDLE.id}`);
  await expect(page.locator('.list-hero .list-stat').filter({ hasText: /^New to you/i })).toHaveCount(1);
  await expect(tile).toHaveCount(0);
});

test('B1 edge: the Wishlist tile waits for the wishlist, and says when a game failed to resolve', async ({ page }) => {
  await asPlayer(page, ALICE);
  const tile = page.locator('.list-hero .list-stat').filter({ hasText: /^Wishlist/i });
  const wishlist = await gate(page, '**/api/wishlist*');
  await page.goto(`/lists/bundle/${BUNDLE.id}`);
  await wishlist.requested;
  await expect(tile).toHaveText(/^Wishlist\s*…\s*loading the wishlist$/i);
  wishlist.release();
  await expect(tile).toContainText('at 1-year lows');

  await mockApi(page, { states: ['resolve-failed'] }); // registered last, so it answers first
  await page.goto(`/lists/bundle/${BUNDLE.id}`);
  await expect(tile).toHaveText(/^Wishlist\s*—\s*Steam didn't answer for some of this bundle's games$/i);
});

test('B1 edge: past its share, the Wishlist tile says the 1-year lows were not looked up', async ({ page }) => {
  await asPlayer(page, ALICE);
  await wishlistLowsBundle(page);
  await page.route('**/api/prices*', (route) => route.fulfill({ status: 429, json: { error: LIMITED } }));
  await page.goto(`/lists/bundle/${BUNDLE.id}?u=alice,carol`);
  const tile = page.locator('.list-hero .list-stat').filter({ hasText: /^Wishlist/i });
  await expect(tile).toHaveText(/^Wishlist\s*—\s*1-year lows not looked up$/i);
  await expect(tile.getByRole('button')).toHaveCount(0);
});

test("B1 edge: the Wishlist tile says when IsThereAnyDeal didn't answer, and retries", async ({ page }) => {
  await asPlayer(page, ALICE);
  await wishlistLowsBundle(page);
  let down = true;
  await page.route('**/api/prices*', (route) =>
    down ? route.fulfill({ status: 502, json: { error: 'mock: down' } }) : route.fallback(),
  );
  await page.goto(`/lists/bundle/${BUNDLE.id}?u=alice,carol`);
  const tile = page.locator('.list-hero .list-stat').filter({ hasText: /^Wishlist/i });
  await expect(tile).toContainText("⚠IsThereAnyDeal didn't answer");
  down = false;
  await tile.getByRole('button').click();
  await expect(tile).toContainText('€4.00 under');
});

test('B1 edge: a Pick & mix Wishlist tile costs the best number of picks', async ({ page }) => {
  // Bob wishlists Hades and doesn't own it.
  await asPlayer(page, BOB);
  await page.goto(`/lists/bundle/${PICK_BUNDLE.id}`);
  const tile = page.locator('.list-hero .list-stat').filter({ hasText: /^Wishlist/i });
  await expect(tile).toHaveText(
    /^Wishlist\s*1 of 1\s*≈ €1\.71 for 1 pick vs ≈ €11\.00 at 1-year lows\s*≈ €9\.29 under$/i,
  );
});

test("B1 edge: a pressed tier is this bundle's view, not the layout every bundle shares", async ({ page }) => {
  await asPlayer(page, ALICE);
  await page.goto(`/lists/bundle/${BUNDLE.id}`);
  await expect(rows(page)).toHaveCount(4);
  await page
    .locator('.list-hero')
    .getByRole('button', { name: /5\.00.* tier$/ })
    .click();
  await expect(rows(page)).toHaveCount(2);
  await expect(page.getByText(/Unsaved changes/)).toHaveCount(0);
  // Not kept as a draft either: the next bundle, or this one again, opens whole.
  await page.reload();
  await expect(rows(page)).toHaveCount(4);
  await expect(page.locator('.list-hero button.chip--filter-tier[aria-pressed="true"]')).toHaveCount(0);
});

test("B1 edge: a pressed tier's filter chip names its price in the bundle's currency", async ({ page }) => {
  await asPlayer(page, ALICE);
  await page.goto(`/lists/bundle/${BUNDLE.id}`);
  await page
    .locator('.list-hero')
    .getByRole('button', { name: /5\.00.* tier$/ })
    .click();
  await expect(page.locator('.dt-chip--filter .dt-chip-body')).toHaveText(/^Tier Price: ≤ €5\.00$/);
});

test(
  'B1 edge: a dead bundle link says so under its own heading, without an error, and leads to All bundles',
  {
    tag: '@any-width',
  },
  async ({ page }) => {
    await page.goto('/lists/bundle/999999');
    await expect(page.getByRole('heading', { level: 1, name: 'Bundle not found' })).toBeVisible();
    await expect(page.getByText('already fully expired')).toBeVisible();
    await expect(page.getByText('Error:')).toHaveCount(0);
    await page.getByRole('link', { name: 'All bundles' }).click();
    await expect(page).toHaveURL('/bundles');
  },
);

test("B1 edge: a bundle's hero keeps All bundles by its previous/next buttons, and one primary action among ghost ones", async ({
  page,
}) => {
  await asPlayer(page, ALICE);
  await page.goto(`/lists/bundle/${BUNDLE.id}`);
  await expect(rows(page)).toHaveCount(4);
  const titlebar = page.locator('.list-hero-titlebar');
  await expect(titlebar.getByRole('link', { name: 'Previous bundle' })).toBeVisible();
  await expect(titlebar.getByRole('link', { name: 'All bundles' })).toBeVisible();
  await unfoldHeroActions(page);
  const classes = await page
    .locator('.list-hero-actions')
    .locator(':is(a, button, summary):visible')
    .evaluateAll((els) => els.map((el) => el.className));
  expect(classes.filter((c) => /\bbtn-primary\b/.test(c))).toHaveLength(1);
  expect(classes.filter((c) => !/\bbtn\b/.test(c))).toEqual([]);
});

test(
  "B1 edge: a bundle's All bundles link keeps the account being explored, without reloading",
  { tag: '@any-width' },
  async ({ page }) => {
    await asPlayer(page, ALICE);
    await page.goto(`/lists/bundle/${BUNDLE.id}?u=bob`);
    await expect(rows(page)).toHaveCount(4);
    await page.evaluate(() => ((window as unknown as { e2eSamePage: boolean }).e2eSamePage = true));
    await page.locator('.list-hero-titlebar').getByRole('link', { name: 'All bundles' }).click();
    await expect(page).toHaveURL(/\/bundles\?u=bob$/);
    expect(await page.evaluate(() => (window as unknown as { e2eSamePage?: boolean }).e2eSamePage)).toBe(true);
  },
);

test("B3 edge: a list built from a bundle says how many of its games aren't on Steam", async ({ page }) => {
  await asPlayer(page, ALICE);
  await page.goto(`/lists/bundle/${BUNDLE.id}`);
  await expect(rows(page)).toHaveCount(4);
  await unfoldHeroActions(page);
  await page.getByRole('link', { name: 'What does this add?' }).click();
  await expect(page.locator('.list-formula')).toContainText('1 not on Steam');
});

test("B3 edge: what a bundle adds keeps the bundle's prices and links back to it", async ({ page }) => {
  await asPlayer(page, ALICE);
  await page.goto(`/lists/bundle/${BUNDLE.id}`);
  await expect(rows(page)).toHaveCount(4);
  await unfoldHeroActions(page);
  await page.getByRole('link', { name: 'What does this add?' }).click();
  await expect(rows(page)).toHaveCount(2);
  await expect(page.locator('thead th').filter({ hasText: /^Tier Price/ })).toHaveCount(1);
  await expect(page.locator('thead th').filter({ hasText: /^Best Deal/ })).toHaveCount(1);
  await expect(row(page, 'Overcooked! 2')).toContainText('12.00');
  await page.locator('.list-hero-actions').getByRole('link', { name: BUNDLE.title }).click();
  await expect(page).toHaveURL(new RegExp(`/lists/bundle/${BUNDLE.id}`));
  await expect(page.getByRole('heading', { name: BUNDLE.title })).toBeVisible();
});

const sharedUrl = (formula: string) => `/lists/shared?f=${encodeURIComponent(formula)}`;

const saveWhatBundleAdds = async (page: Page) => {
  // The mock only prices in EUR; answer a US request in USD, as ITAD does.
  await page.route(/\/api\/bundles\/\d+\?/, (route) => {
    const req = route.request();
    const url = new URL(req.url());
    const { body } = respond(req.method(), url, req.postData());
    return route.fulfill({
      json: JSON.parse(url.searchParams.get('country') === 'US' ? body.replaceAll('"EUR"', '"USD"') : body),
    });
  });
  await page.goto(sharedUrl(`subtract:(b:${BUNDLE.id};o:${ALICE.steamid})`));
  await expect(rows(page)).toHaveCount(2);
  await unfoldHeroActions(page);
  await page.getByRole('button', { name: 'Save as a list' }).click();
  await expect(page).toHaveURL(/\/lists\/(?!shared)/);
  await expect(row(page, 'Overcooked! 2')).toContainText('€12.00');
};

test(
  "B3 edge: what a bundle adds, once saved, keeps the bundle's Tier Price, in a newly picked region too",
  { tag: '@any-width' },
  async ({ page }) => {
    await asPlayer(page, ALICE);
    await saveWhatBundleAdds(page);
    await expect(page.locator('thead th').filter({ hasText: /^Tier Price/ })).toHaveCount(1);
    await page.getByTitle('Preferences').click();
    await page.locator('#nav-region-select').selectOption({ label: 'United States (USD)' });
    await expect(row(page, 'Overcooked! 2')).toContainText('$12.00');
  },
);

test(
  "B3 edge: a region picked while a saved list's bundle is still loading prices its Tier Price there",
  { tag: '@any-width' },
  async ({ page }) => {
    await asPlayer(page, ALICE);
    await saveWhatBundleAdds(page);
    const held = await gate(page, /\/api\/bundles\/\d+\?(?!.*country=US)/);
    const asked = page.waitForRequest(/\/api\/bundles\/\d+\?/);
    await page.reload();
    await asked;
    await page.getByTitle('Preferences').click();
    await page.locator('#nav-region-select').selectOption({ label: 'United States (USD)' });
    held.release();
    await expect(row(page, 'Overcooked! 2')).toContainText('$12.00');
  },
);

test(
  "B3 edge: a ranking of a list with a bundle source only re-prices on a new region, it doesn't reload",
  { tag: '@any-width' },
  async ({ page }) => {
    await asPlayer(page, ALICE);
    await saveWhatBundleAdds(page);
    await page.getByRole('button', { name: /Rank this list/ }).click();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('heading', { name: /^Ranking of/ })).toBeVisible();
    await expect(rows(page)).toHaveCount(2);
    const bundleAsks: string[] = [];
    page.on('request', (req) => {
      if (/\/api\/bundles\/\d+/.test(req.url())) bundleAsks.push(req.url());
    });
    await page.getByTitle('Preferences').click();
    const repriced = page.waitForResponse(/\/api\/prices\?country=US/);
    await page.locator('#nav-region-select').selectOption({ label: 'United States (USD)' });
    await repriced;
    expect(bundleAsks).toEqual([]);
  },
);

test(
  "B3 edge: a saved list whose bundle didn't answer only re-prices on a new region, it doesn't reload",
  { tag: '@any-width' },
  async ({ page }) => {
    await asPlayer(page, ALICE);
    await saveWhatBundleAdds(page);
    await page.route(/\/api\/bundles\/\d+\?/, (route) =>
      route.fulfill({ status: 502, json: { error: 'Bad gateway' } }),
    );
    await page.reload();
    await expect(rows(page)).toHaveCount(2); // from the bundle's last good load, with no Tier Price
    await expect(page.locator('thead th').filter({ hasText: /^Tier Price/ })).toHaveCount(0);
    const bundleAsks: string[] = [];
    page.on('request', (req) => {
      if (/\/api\/bundles\/\d+/.test(req.url())) bundleAsks.push(req.url());
    });
    await page.getByTitle('Preferences').click();
    const repriced = page.waitForResponse(/\/api\/prices\?country=US/);
    await page.locator('#nav-region-select').selectOption({ label: 'United States (USD)' });
    await repriced;
    expect(bundleAsks).toEqual([]);
  },
);

test("B3 edge: a saved list from a pick-and-mix bundle claims no per-game rate it can't know", async ({ page }) => {
  await asPlayer(page, ALICE);
  await page.goto(sharedUrl(`subtract:(b:90002;o:${BOB.steamid})`));
  await expect(row(page, 'Hades')).toContainText('Varies');
  await unfoldHeroActions(page);
  await page.getByRole('button', { name: 'Save as a list' }).click();
  await expect(page).toHaveURL(/\/lists\/(?!shared)/);
  await expect(row(page, 'Hades')).toContainText('Varies');
  await expect(rows(page).filter({ hasText: '/game' })).toHaveCount(0);
});

test(
  "B3 edge: what a bundle adds shows the bundle's prices in a newly picked region",
  { tag: '@any-width' },
  async ({ page }) => {
    await asPlayer(page, ALICE);
    // The mock only prices in EUR; answer a US request in USD, as ITAD does.
    await page.route(/\/api\/bundles\/\d+\?/, (route) => {
      const req = route.request();
      const url = new URL(req.url());
      const { body } = respond(req.method(), url, req.postData());
      return route.fulfill({
        json: JSON.parse(url.searchParams.get('country') === 'US' ? body.replaceAll('"EUR"', '"USD"') : body),
      });
    });
    await page.goto(sharedUrl(`subtract:(b:${BUNDLE.id};o:${ALICE.steamid})`));
    await expect(row(page, 'Overcooked! 2')).toContainText('€12.00');
    await page.getByTitle('Preferences').click();
    await page.locator('#nav-region-select').selectOption({ label: 'United States (USD)' });
    await expect(row(page, 'Overcooked! 2')).toContainText('$12.00');
  },
);

test(
  "B3 edge: a shared list left before its bundle answers doesn't link the next one to it",
  { tag: '@any-width' },
  async ({ page }) => {
    await asPlayer(page, ALICE);
    const held = await gate(page, /\/api\/bundles\/\d+/);
    await page.clock.install();
    await page.goto(sharedUrl(`subtract:(o:${ALICE.steamid};w:${ALICE.steamid})`));
    await expect(rows(page)).toHaveCount(6);
    const bundleAsked = page.waitForRequest(/\/api\/bundles\/\d+/);
    await page.evaluate(
      (url) => {
        history.pushState(null, '', url);
        dispatchEvent(new PopStateEvent('popstate'));
      },
      sharedUrl(`subtract:(b:${BUNDLE.id};o:${ALICE.steamid})`),
    );
    await bundleAsked;
    await page.goBack();
    await expect(rows(page)).toHaveCount(6);
    held.release();
    await page.waitForResponse(/\/api\/bundles\/\d+/);
    await page.clock.runFor(200); // let the late answer land, if it would
    await expect(page.locator('.list-hero-actions').getByRole('link', { name: BUNDLE.title })).toHaveCount(0);
  },
);

test(
  'B3 edge: a list left with none of its bundle source has no Tier Price, but still links back',
  { tag: '@any-width' },
  async ({ page }) => {
    await asPlayer(page, ALICE);
    await page.goto(sharedUrl(`subtract:(o:${ALICE.steamid};b:${BUNDLE.id})`));
    await expect(rows(page)).toHaveCount(4);
    await expect(page.locator('thead th').filter({ hasText: /^Best Deal/ })).toHaveCount(1);
    await expect(page.locator('thead th').filter({ hasText: /^Tier Price/ })).toHaveCount(0);
    await expect(page.locator('.list-hero-actions').getByRole('link', { name: BUNDLE.title })).toBeVisible();
  },
);

test(
  "B3 edge: what a pick-and-mix bundle adds claims no per-game rate it can't know",
  { tag: '@any-width' },
  async ({ page }) => {
    await asPlayer(page, ALICE);
    // Alice owns the package's lead game (Hollow Knight), so its mate is left on its own.
    await page.goto(sharedUrl(`subtract:(b:90002;o:${ALICE.steamid})`));
    await expect(rows(page)).toHaveCount(1);
    await expect(row(page, "Don't Starve Together")).not.toContainText('included');
    await expect(row(page, "Don't Starve Together")).toContainText('Varies');
    // Bob owns neither Hades nor Hollow Knight: no entry rate passed off as theirs.
    await page.goto(sharedUrl(`subtract:(b:90002;o:${BOB.steamid})`));
    await expect(row(page, 'Hades')).toContainText('Varies');
    await expect(rows(page).filter({ hasText: '/game' })).toHaveCount(0);
  },
);

test("B3 edge: the link back to a bundle keeps the link's account", { tag: '@any-width' }, async ({ page }) => {
  await asPlayer(page, ALICE);
  await page.goto(`${sharedUrl(`subtract:(b:${BUNDLE.id};o:${BOB.steamid})`)}&u=bob`);
  await expect(page.locator('.list-hero-actions').getByRole('link', { name: BUNDLE.title })).toHaveAttribute(
    'href',
    /[?&]u=bob/,
  );
});

test("B1: /bundles counts each bundle's wishlisted and new games, and filters to the wishlisted ones", async ({
  page,
}) => {
  await asPlayer(page, ALICE);
  const lookup = await gate(page, '**/api/bundles/resolve');
  await page.goto('/bundles');
  await expect(row(page, BUNDLE.title)).toContainText('…');
  lookup.release();
  // Co-op Pack: 4 Steam games, Portal 2 and Hades owned, Overcooked! 2 and It Takes Two wishlisted.
  await expect(row(page, BUNDLE.title).getByTitle('2 of 4 Steam games on the wishlist')).toHaveText('2');
  await expect(
    row(page, BUNDLE.title).getByTitle('2 of 4 Steam games on the wishlist').locator('.wishlist-heart'),
  ).toBeVisible();
  // A shop is a neutral label: no hue of its own to land on amber.
  await expect(row(page, BUNDLE.title).locator('.chip--label-shop')).toHaveCSS('background-color', 'rgb(34, 44, 61)'); // --line
  await expect(row(page, BUNDLE.title).getByTitle('2 of 4 Steam games not owned')).toHaveText('2');
  // The pick-and-mix's Steam package counts per game in it, as the bundle's own New to you does.
  await expect(row(page, PICK_BUNDLE.title).getByTitle('1 of 5 Steam games not owned')).toBeVisible();
  await page.locator('.list-stat', { hasText: 'Wishlist' }).locator('.list-stat-btn').click();
  await expect(rows(page)).toHaveCount(1);
  await expect(rows(page)).toContainText(BUNDLE.title);
});

// Bob wishlists Hades, in the Co-op Pack's €5 tier and the Pick & mix bundle; its 1-year low is €11.
const lowsCell = (page: Page, title: string) => row(page, title).locator('[data-col-key="wishlistLows"]');
const pricedGids = (page: Page) => {
  const asked: string[][] = [];
  page.on('request', (req) => {
    if (req.url().includes('/api/prices')) asked.push([...(JSON.parse(req.postData() ?? '{}').gids ?? [])].sort());
  });
  return asked;
};

test('B1 edge: /bundles ranks bundles by their wishlisted games against 1-year lows', async ({ page }) => {
  await asPlayer(page, BOB);
  const asked = pricedGids(page);
  await page.goto('/bundles');
  // €11 − €5 = €6 under; one pick at $2 against €11 (≈ $12.87) is $10.87 under, ≈ €9.29.
  await expect(lowsCell(page, BUNDLE.title)).toHaveText('€6.00 under 1-year lows');
  await expect(lowsCell(page, BUNDLE.title).getByTitle(/€5\.00 tier vs €11\.00 at 1-year lows/)).toHaveCount(1);
  await expect(lowsCell(page, PICK_BUNDLE.title)).toHaveText('≈ €9.29 under 1-year lows');
  await page.locator('.dt-th[data-col-key="wishlistLows"] .dt-th-sort').click();
  await expect(rows(page)).toHaveText([new RegExp(PICK_BUNDLE.title), new RegExp(BUNDLE.title)]);
  // One request, for the wanted games only.
  expect(asked).toEqual([['gid-hades', 'pnm-hades']]);
  // Grouped by verdict, not by amount: two different savings are one group.
  await page.getByRole('button', { name: /^Wishlist vs Lows options/ }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Group by this column' }).click();
  await expect(groupRows(page)).toHaveCount(1);
  await expect(groupRows(page)).toContainText('Under 1-year lows');
});

test('B1 edge: on /bundles, a bundle with a wishlisted game without a 1-year low says so and sorts last', async ({
  page,
}) => {
  await asPlayer(page, BOB);
  await page.route('**/api/prices*', async (route) => {
    const req = route.request();
    const body = JSON.parse(respond(req.method(), new URL(req.url()), req.postData()).body);
    if (body.prices['gid-hades']) body.prices['gid-hades'].lowY1 = null;
    await route.fulfill({ json: body });
  });
  await page.goto('/bundles');
  await expect(lowsCell(page, BUNDLE.title)).toHaveText('1 without a 1-year low');
  for (const dir of ['descending', 'ascending']) {
    await page.locator('.dt-th[data-col-key="wishlistLows"] .dt-th-sort').click();
    await expect(page.locator('.dt-th[data-col-key="wishlistLows"]')).toHaveAttribute('aria-sort', dir);
    await expect(rows(page)).toHaveText([new RegExp(PICK_BUNDLE.title), new RegExp(BUNDLE.title)]);
  }
});

test('B1 edge: /bundles asks for no prices without an account, an answered ownership or a wanted game', async ({
  page,
}) => {
  const asked = pricedGids(page);
  await page.goto('/bundles');
  await expect(rows(page)).toHaveCount(2);
  await expect(lowsCell(page, BUNDLE.title)).toHaveText('—');
  // Carol has no wishlist: nothing to price.
  await asPlayer(page, CAROL);
  await page.goto('/bundles');
  await expect(row(page, BUNDLE.title).getByTitle(/Steam games not owned/)).toHaveCount(1);
  await expect(lowsCell(page, BUNDLE.title)).toHaveText('');
  expect(asked).toEqual([]);
});

test('B1 edge: /bundles waits for the wishlist before asking for 1-year lows', async ({ page }) => {
  await asPlayer(page, BOB);
  const asked = pricedGids(page);
  const wishlist = await gate(page, '**/api/wishlist*');
  await page.goto('/bundles');
  await wishlist.requested;
  await expect(lowsCell(page, BUNDLE.title)).toHaveText('…');
  expect(asked).toEqual([]);
  wishlist.release();
  await expect(lowsCell(page, BUNDLE.title)).toHaveText('€6.00 under 1-year lows');
  expect(asked).toHaveLength(1);
});

test("B1 edge: an expired bundle's Wishlist vs Lows reads —", async ({ page }) => {
  // Bob wishlists Hades, so an active Co-op Pack would have a verdict.
  await asPlayer(page, BOB);
  await page.route('**/api/bundles?*', (route) => {
    const req = route.request();
    const body = JSON.parse(respond(req.method(), new URL(req.url()), req.postData()).body);
    const bundle = body.bundles.find((b: { id: number }) => b.id === BUNDLE.id);
    bundle.expiry = new Date(Date.now() - 86400_000).toISOString();
    return route.fulfill({ json: body });
  });
  await page.goto('/bundles');
  await page.getByLabel('Include expired').check();
  await expect(row(page, BUNDLE.title)).toHaveClass(/bundle-row--expired/);
  await expect(lowsCell(page, BUNDLE.title)).toHaveText('—');
});

test("B1 edge: /bundles says when IsThereAnyDeal didn't answer for 1-year lows, and retries", async ({ page }) => {
  await asPlayer(page, BOB);
  let down = true;
  await page.route('**/api/prices*', (route) =>
    down ? route.fulfill({ status: 502, json: { error: 'mock: down' } }) : route.fallback(),
  );
  await page.goto('/bundles');
  await expect(lowsCell(page, BUNDLE.title)).toHaveText('⚠');
  await expect(lowsCell(page, BUNDLE.title).getByTitle(/IsThereAnyDeal didn't answer/)).toHaveCount(1);
  down = false;
  await page.getByRole('button', { name: 'Retry 1-year lows' }).click();
  await expect(lowsCell(page, BUNDLE.title)).toHaveText('€6.00 under 1-year lows');
  await expect(page.getByRole('button', { name: 'Retry 1-year lows' })).toHaveCount(0);
});

test("B1 edge: a region picked while /bundles' 1-year lows load drops the old region's answer", async ({ page }) => {
  await asPlayer(page, BOB);
  let release!: () => void;
  const released = new Promise<void>((resolve) => (release = resolve));
  await page.route('**/api/prices*', async (route) => {
    const req = route.request();
    if (new URL(req.url()).searchParams.get('country') === 'US') return route.fallback();
    await released;
    const body = JSON.parse(respond(req.method(), new URL(req.url()), req.postData()).body);
    for (const info of Object.values(body.prices) as { lowY1: { amount: number } }[]) info.lowY1.amount = 99;
    await route.fulfill({ json: body }).catch(() => {});
  });
  await page.goto('/bundles');
  await expect(lowsCell(page, BUNDLE.title)).toHaveText('…');
  await page.getByLabel('Preferences').click();
  await page.locator('#nav-region-select').selectOption({ label: 'United States (USD)' });
  // €6 under, in dollars.
  await expect(lowsCell(page, BUNDLE.title)).toHaveText('≈ $7.02 under 1-year lows');
  const stale = page.waitForEvent('requestfinished', (req) => /\/api\/prices\?country=(?!US)/.test(req.url()));
  release();
  await stale;
  // A page-side round trip after the old answer arrived, so it has been handled.
  await page.evaluate(() => new Promise((resolve) => setTimeout(resolve)));
  await expect(lowsCell(page, BUNDLE.title)).toHaveText('≈ $7.02 under 1-year lows');
});

test(
  'B1 edge: /bundles without an account says what the counts need instead of showing zeros',
  { tag: '@any-width' },
  async ({ page }) => {
    await page.goto('/bundles');
    await expect(page.getByText('Pick an account on Home to see which bundles hold')).toBeVisible();
    await expect(row(page, BUNDLE.title).getByTitle(/Steam games/)).toHaveCount(0);
    await expect(page.locator('.list-stat', { hasText: 'Wishlist' })).toHaveCount(0);
  },
);

test(
  'B1 edge: on /bundles, a bundle whose game failed to resolve reads — rather than a partial count',
  { tag: '@any-width' },
  async ({ page }) => {
    await asPlayer(page, ALICE);
    await mockApi(page, { states: ['resolve-failed'] }); // registered last, so it answers first
    await page.goto('/bundles');
    await expect(page.getByText("Steam didn't answer for some bundles' games")).toBeVisible();
    await expect(row(page, PICK_BUNDLE.title).getByTitle('1 of 5 Steam games not owned')).toBeVisible();
    await expect(row(page, BUNDLE.title).getByTitle(/Steam games/)).toHaveCount(0);
  },
);

test(
  'B1 edge: a bundle game whose Steam lookup failed says so, rather than reading as not on Steam',
  { tag: '@any-width' },
  async ({ page }) => {
    await asPlayer(page, ALICE);
    await mockApi(page, { states: ['resolve-failed'] }); // registered last, so it answers first
    await page.goto(`/lists/bundle/${BUNDLE.id}`);
    await expect(rows(page)).toHaveCount(3);
    await expect(page.getByText("Steam didn't answer for 1 of this bundle's games")).toBeVisible();
    await expect(page.getByRole('button', { name: /1 more in this bundle, not on Steam/ })).toBeVisible();
  },
);

test("B1 edge: on a phone, a bundle's Best Deal is in view beside the game's name and image", async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== 'phone', 'phone layout only');
  await asPlayer(page, ALICE);
  for (const id of [BUNDLE.id, PICK_BUNDLE.id]) {
    await page.goto(`/lists/bundle/${id}`);
    await expect(rows(page).first()).toBeVisible();
    const head = page.locator('thead th').filter({ hasText: /^Best Deal/ });
    const box = await visibleBox(head);
    expect(box.x + box.width, String(id)).toBeLessThanOrEqual(page.viewportSize()!.width);
    await expect(page.locator('thead th').filter({ hasText: /^Image/ })).toBeVisible(); // kept, only smaller
  }
});

test("B1 edge: on a phone, every game's name stays in view while the table scrolls sideways", async ({
  page,
}, testInfo) => {
  await asPlayer(page, ALICE);
  await page.goto('/lists/bundle/90002'); // owned, wishlisted and unowned games
  await expect(rows(page)).toHaveCount(5);
  if (testInfo.project.name !== 'phone') {
    // A desktop table has room for the figures: the name scrolls with them.
    await expect(row(page, 'Hades').locator('td', { hasText: 'Hades' }).first()).toHaveCSS('position', 'static');
    // Pinned or not, the name cell is unstriped like the rest of its row.
    const backgrounds = await page
      .locator('.dt-td.dt-pinned')
      .evaluateAll((cells) => cells.map((c) => getComputedStyle(c).backgroundColor));
    expect(new Set(backgrounds).size).toBe(1);
    return;
  }
  const wrap = page.locator('.dt-table-wrap');
  await wrap.evaluate((el) => (el.scrollLeft = 400));
  const wrapLeft = (await visibleBox(wrap)).x;
  for (const name of ['Hades', "Don't Starve Together"]) {
    const cell = row(page, name).locator('td', { hasText: name }).first();
    expect(Math.round((await visibleBox(cell)).x), name).toBe(Math.round(wrapLeft));
  }
});

test('B1 edge: figures line up: number columns align to the end, text to the start', async ({ page }) => {
  await asPlayer(page, ALICE);
  await page.goto(`/lists/bundle/${BUNDLE.id}`);
  await expect(rows(page)).toHaveCount(4);
  for (const key of ['bestDealPrice', 'bestDealCut', 'steamdbRating'])
    await expect(page.locator(`.dt-td[data-col-key="${key}"]`).first()).toHaveCSS('text-align', 'end');
  await expect(page.locator('.dt-td[data-col-key="name"]').first()).not.toHaveCSS('text-align', 'end');
});

test('B1 edge: an expired bundle is dimmed as a whole row', async ({ page }) => {
  await asPlayer(page, ALICE);
  await page.route('**/api/bundles?*', (route) => {
    const req = route.request();
    const body = JSON.parse(respond(req.method(), new URL(req.url()), req.postData()).body);
    body.bundles[0].expiry = new Date(Date.now() - 86400_000).toISOString();
    return route.fulfill({ json: body });
  });
  await page.goto('/bundles');
  await expect(page.locator('.dt-tr.bundle-row--expired')).toHaveCount(1);
  await expect(page.locator('.dt-tr.bundle-row--expired')).toHaveCSS('opacity', '0.45');
});

test('B1 edge: a pick-and-mix bundle prices the selected games', { tag: '@any-width' }, async ({ page }) => {
  await asPlayer(page, ALICE);
  await page.goto('/bundles');
  await expect(page.getByRole('cell', { name: '1 for $2.00' })).toBeVisible();
  await page.getByRole('cell', { name: 'Test Build Your Own Bundle' }).click();
  await expect(rows(page)).toHaveCount(5);
  // USD-only on a EUR region, so each price carries its estimate, as in the bundle list.
  await expect(page.locator(':is(.chip--label-tier, .chip--filter-tier)')).toHaveText([
    /^1 for \$2\.00 \(≈ €[\d.]+\)$/,
    /^3 for \$3\.50 \(≈ €/,
  ]);
  // Grouped by what to pick first, the rate (the same on every row) left to the hero and the selection.
  await expect(page.locator('thead th').filter({ hasText: /^Per pick/ })).toHaveCount(0);
  // Alice owns all but Don't Starve Together (Hades, owned and wishlisted, goes with the owned).
  await expect(groupRows(page)).toHaveText([/Not Owned/, /Owned/]);
  await expect(rows(page).first()).toContainText("Don't Starve Together");

  await row(page, 'Portal 2').getByRole('checkbox').check();
  await expect(page.locator('.selection-pick-total')).toHaveText(/^\$2\.00 \(≈ €[\d.]+\)$/);
  await expect(page.locator('.selection-pick-detail')).toHaveText('1 pick · 1-game tier');
  // Alice owns Portal 2: a pick that saves nothing.
  await expect(page.locator('.selection-pick-savings')).toHaveText(/^.+ more$/);
  await expect(page.locator('.selection-pick-owned')).toHaveText('1 you own · not in the saving');
  // Two picks cost what Fanatical charges for two; the 3-game tier, cheaper in all, is only a hint.
  await row(page, 'Hades').getByRole('checkbox').check();
  await expect(page.locator('.selection-pick-total')).toHaveText(/^\$4\.00 \(≈ €/);
  await expect(page.locator('.selection-pick-detail')).toHaveText('2 picks · $2.00/game · 1 more: $3.50 in all');
  await expect(page.locator('.chip--status-tier')).toHaveText(/^1 for \$2\.00/);
  // The saving, in USD like the rate, carries its estimate too.
  await expect(page.locator('.selection-pick-savings')).toHaveText(/\$[\d.]+ \(≈ €[\d.]+\)/);

  // A package's two rows are one pick, ticked and unticked together.
  const pack = rows(page).filter({ hasText: 'package · 2 games' });
  await expect(pack).toHaveText([/Don't Starve Together/, /Hollow Knight/]);
  await pack.nth(0).getByRole('checkbox').check();
  await expect(pack.nth(1).getByRole('checkbox')).toBeChecked();
  await expect(page.locator('.selection-pick-detail')).toHaveText('3 picks · 3-game tier');
  await shot(page, 'pick-and-mix-package-selected');

  // Buying carries the picks, by Fanatical's names, on ITAD's link.
  const buy = page.getByRole('link', { name: 'Buy 3 on Fanatical ↗' });
  const href = new URL((await buy.getAttribute('href')) ?? '');
  expect(href.origin + href.pathname).toBe('https://example.invalid/bundle');
  expect(JSON.parse(href.searchParams.get('scg') ?? '')).toEqual(['Test Survival Pack', 'Portal 2', 'Hades']); // in table order
  await expect(page.getByRole('link', { name: 'Add to Fanatical' })).toHaveAttribute('href', /^javascript:/);
  await row(page, 'Terraria').getByRole('checkbox').check();
  await expect(page.locator('.selection-fanatical-by-hand')).toHaveText('1 to pick by hand');
  await expect(page.getByRole('link', { name: 'Buy 4 on Fanatical ↗' })).toBeVisible();
  await row(page, 'Terraria').getByRole('checkbox').uncheck();

  await pack.nth(1).getByRole('checkbox').uncheck();
  await expect(pack.nth(0).getByRole('checkbox')).not.toBeChecked();

  // A game's panel gives the bundle's best rate rather than "Varies".
  await page.goto('/lists/owned?game=620');
  await expect(page.locator('.panel-bundle').filter({ hasText: 'Test Build Your Own Bundle' })).toContainText(
    /from \$1\.17\/game \(≈ €[\d.]+\)/,
  );
});

test('B1 edge: picking a region reloads Bundles in it', { tag: '@any-width' }, async ({ page }) => {
  await page.goto('/bundles');
  await expect(rows(page).first()).toBeVisible();
  const asked = page.waitForRequest(/\/api\/bundles\?.*country=US/);
  await page.getByLabel('Preferences').click();
  await page.locator('#nav-region-select').selectOption({ label: 'United States (USD)' });
  await asked;
});

for (const close of ['×', 'Esc', 'Back'] as const)
  test(
    `F1 edge: a game looked up from a page without a list closes back to that page (${close})`,
    { tag: '@any-width' },
    async ({ page }) => {
      await asPlayer(page, ALICE);
      await page.goto('/about');
      await page.goto('/');
      await page.getByPlaceholder('Look up any game…').fill('Hades');
      await page.locator('.game-search-result', { hasText: 'Hades' }).first().click();
      await expect(page).toHaveURL(/\/game\/1145360$/);
      await expect(page.locator('#panel-title')).toHaveText('Hades');
      if (close === '×') await page.getByRole('button', { name: 'Close', exact: true }).click();
      else if (close === 'Esc') await page.keyboard.press('Escape');
      else await page.goBack();
      await expect(page).toHaveURL(/\/$/);
      await expect(page.locator('.game-panel')).toBeHidden();
      // One step: the next Back leaves Home.
      await page.goBack();
      await expect(page).toHaveURL(/\/about$/);
    },
  );

test(
  "F1 edge: a looked-up game's lightbox closes back to its panel, then to the page",
  { tag: '@any-width' },
  async ({ page }) => {
    await asPlayer(page, ALICE);
    await page.goto('/');
    await page.getByPlaceholder('Look up any game…').fill('Hades');
    await page.locator('.game-search-result', { hasText: 'Hades' }).first().click();
    await expect(page.locator('#panel-title')).toHaveText('Hades');
    await page.getByRole('link', { name: 'Open in lightbox' }).first().click();
    await expect(page.locator('#screenshot-lightbox')).toHaveAttribute('open');
    await page.goBack();
    await expect(page.locator('#screenshot-lightbox')).not.toHaveAttribute('open');
    await expect(page.locator('#panel-title')).toHaveText('Hades');
    await expect(page).toHaveURL(/\/game\/1145360$/);
    await page.goBack();
    await expect(page).toHaveURL(/\/$/);
  },
);

test(
  'F1 edge: the panel prices a game, and its bundles, in a newly picked region',
  { tag: '@any-width' },
  async ({ page }) => {
    await asPlayer(page, ALICE);
    await page.route('**/api/prices?country=US', async (route) => {
      const req = route.request();
      const json = JSON.parse(respond(req.method(), new URL(req.url()), req.postData()).body);
      for (const info of Object.values<Record<string, { currency: string }>>(json.prices))
        for (const field of Object.values(info)) if (field && typeof field === 'object') field.currency = 'USD';
      await route.fulfill({ json });
    });
    await page.goto('/lists/owned?game=892970');
    const amount = page.locator('#game-panel .panel-price-amount');
    await expect(amount).toContainText('€');
    await page.keyboard.press('Escape');
    await expect(page.locator('#game-panel')).toBeHidden();

    await page.getByLabel('Preferences').click();
    await page.locator('#nav-region-select').selectOption({ label: 'United States (USD)' });
    await page.keyboard.press('Escape');
    const bundlesAsked = page.waitForRequest(/\/api\/game-offers\/892970\?.*country=US/);
    await row(page, 'Valheim').getByText('Valheim').click();
    await expect(amount).toContainText('$');
    await bundlesAsked;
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

test(
  "B3 edge: a link's account, resolving after the bundle loaded, re-marks what it owns",
  { tag: '@any-width' },
  async ({ page }) => {
    await asPlayer(page, ALICE);
    // Bob's resolve lands after the bundle has been marked with Alice's library.
    await page.route('**/api/common-games', async (route) => {
      if (route.request().postData()?.includes('bob')) await new Promise((resolve) => setTimeout(resolve, 800));
      await route.fallback();
    });
    await page.goto(`/lists/bundle/${BUNDLE.id}?u=bob&game=728880`);
    await expect(row(page, 'Overcooked! 2').locator('.status-mark.owned')).toBeVisible();
    await expect(row(page, 'Hades').locator('.status-mark.owned')).toHaveCount(0);
    await expect(page.locator('#game-panel .chip--status-owner.owned')).toBeVisible();
    await expect(page.getByRole('link', { name: 'What does this add?' })).toHaveAttribute(
      'href',
      new RegExp(BOB.steamid),
    );
  },
);

test('B1 edge: with no ITAD key, Bundles says why it is empty', { tag: '@any-width' }, async ({ page }) => {
  await mockApi(page, { states: ['no-itad'] }); // registered last, so it answers first
  await asPlayer(page, ALICE);
  await page.goto('/bundles');
  await expect(page.getByRole('main')).toContainText("Bundles and prices aren't available on this instance");
  await expect(page.getByRole('main')).not.toContainText(/ITAD_API_KEY|Error:/);
});

test(
  'O1 edge: with no ITAD key, Bundles is one card saying how to turn it on, not an empty table',
  { tag: '@any-width' },
  async ({ page }) => {
    await mockApi(page, { states: ['no-itad'] }); // registered last, so it answers first
    await asPlayer(page, ALICE);
    await page.goto('/bundles');
    const card = page.locator('.list-hero');
    await expect(card).toContainText('IsThereAnyDeal API key');
    await expect(card.locator('.list-stat')).toHaveCount(0);
    await expect(page.getByLabel('Include expired')).toHaveCount(0);
    await expect(page.locator('.table-container')).toHaveCount(0);
  },
);

test(
  'O1 edge: once the instance is known to have no ITAD key, Bundles opens on its card without asking ITAD',
  { tag: '@any-width' },
  async ({ page }) => {
    await mockApi(page, { states: ['no-itad'] }); // registered last, so it answers first
    await asPlayer(page, ALICE);
    await page.goto('/lists/wishlist');
    await expect(page.getByRole('main')).toContainText("Prices aren't available on this instance");
    await page.route('**/api/bundles?*', () => {}); // never answers: the card can't wait on its 503
    await page.getByRole('navigation', { name: 'Main', exact: true }).getByRole('link', { name: 'Bundles' }).click();
    await expect(page.locator('.list-hero')).toContainText('IsThereAnyDeal API key');
    await expect(page.getByLabel('Include expired')).toHaveCount(0);
    await expect(page.locator('.table-container')).toHaveCount(0);
  },
);

test(
  'B1 edge: stepping onto the last bundle keeps focus on › Next bundle, marked unavailable',
  { tag: '@any-width' },
  async ({ page }) => {
    await asPlayer(page, ALICE);
    await page.goto('/bundles');
    await page.getByRole('cell', { name: BUNDLE.title }).click();
    const next = page.getByRole('link', { name: 'Next bundle' });
    await expect(next).toHaveAttribute('href', `/lists/bundle/${PICK_BUNDLE.id}`);
    await next.focus();
    await next.press('Enter');
    await expect(page).toHaveURL(new RegExp(`/lists/bundle/${PICK_BUNDLE.id}(\\?|$)`));
    await expect(next).toHaveAttribute('aria-disabled', 'true');
    await expect(next).not.toHaveAttribute('href');
    await expect(next).toBeFocused();
    await next.press('Enter');
    await expect(page).toHaveURL(new RegExp(`/lists/bundle/${PICK_BUNDLE.id}(\\?|$)`));
  },
);

test(
  'B1 edge: a deep-linked bundle with no browsed list around it disables ‹/› outright',
  { tag: '@any-width' },
  async ({ page }) => {
    await asPlayer(page, ALICE);
    await page.goto(`/lists/bundle/${BUNDLE.id}`);
    await expect(page.getByRole('heading', { level: 1, name: BUNDLE.title })).toBeVisible();
    // Out of the Tab order too: no dead Tab stops.
    for (const name of ['Previous bundle', 'Next bundle']) {
      const link = page.getByRole('link', { name });
      await expect(link).toHaveAttribute('aria-disabled', 'true');
      await expect(link).not.toHaveAttribute('href');
      await expect(link).not.toHaveAttribute('tabindex');
    }
  },
);

test(
  "B1 edge: a failed ‹/› step doesn't pull focus back to it on a later load",
  { tag: '@any-width' },
  async ({ page }) => {
    await asPlayer(page, ALICE);
    await page.route(`**/api/bundles/${PICK_BUNDLE.id}*`, (route) =>
      route.fulfill({ status: 502, json: { error: 'ITAD is down' } }),
    );
    await page.goto('/bundles');
    await page.getByRole('cell', { name: BUNDLE.title }).click();
    const hero = page.getByRole('heading', { level: 1, name: BUNDLE.title });
    await expect(hero).toBeVisible();
    const next = page.getByRole('link', { name: 'Next bundle' });
    await next.focus();
    await next.press('Enter');
    await expect(page.getByRole('main')).toContainText('ITAD is down');
    await page.goBack();
    await expect(hero).toBeVisible();
    await expect(next).not.toBeFocused();
  },
);

test(
  'B1 edge: games ITAD lists under the first tier only show the tier range',
  { tag: '@any-width' },
  async ({ page }) => {
    await mockApi(page, { states: ['untiered'] });
    await asPlayer(page, ALICE);
    await page.goto(`/lists/bundle/${BUNDLE.id}`);
    await expect(rows(page)).toHaveCount(4);
    // The pricier tier lists no games, so any of them may sit in it.
    await expect(groupRows(page)).toHaveText([/€5\.00–€12\.00 · which tier isn't listed/]);
    // The side panel's Price card says the same.
    await row(page, 'Overcooked! 2').getByText('Overcooked! 2').click();
    await expect(page.locator('#panel-body').getByTitle(/doesn't say which tier/)).toHaveText('€5.00–€12.00 tier');
  },
);

test(
  "B2 edge: another region's prices state their own age, not the previous region's",
  { tag: '@any-width' },
  async ({ page }) => {
    await asPlayer(page, ALICE);
    const threeDaysAgo = Date.now() - 3 * 86400_000;
    await page.route(/\/api\/prices\?/, (route) => {
      const req = route.request();
      const { body } = respond(req.method(), new URL(req.url()), req.postData());
      return route.fulfill({ json: { ...JSON.parse(body), fetchedAt: threeDaysAgo } });
    });
    await page.goto('/lists/wishlist');
    const prices = page.locator('.list-stat', { hasText: 'Prices' });
    await expect(prices).toContainText('3 days ago');

    await page.unroute(/\/api\/prices\?/);
    await page.getByTitle('Preferences').click();
    await page.locator('#nav-region-select').selectOption({ label: 'United States (USD)' });
    await expect(prices).toContainText('United States');
    await expect(prices).toContainText('just now');
  },
);

test(
  "B2 edge: a long wishlist's Prices age is its stalest chunk's, whatever the order",
  { tag: '@any-width' },
  async ({ page }) => {
    await asPlayer(page, ALICE);
    // 501 games: two price calls of up to 500, the first served from a 3-day-old cache, the second fresh.
    const items = Array.from({ length: 501 }, (_, i) => ({ appid: 900000 + i, priority: 0, dateAdded: '2026-01-01' }));
    await page.route(/\/api\/wishlist/, (route) => route.fulfill({ json: { items, players: [], fetchedAt: null } }));
    await page.route(/\/api\/game-details\/stream/, (route) =>
      route.fulfill({ contentType: 'text/event-stream', body: 'data: {"done":true}\n\n' }),
    );
    const ages = [Date.now() - 3 * 86400_000, null];
    await page.route(/\/api\/prices/, (route) =>
      route.fulfill({ json: { prices: {}, fetchedAt: ages.shift() ?? null } }),
    );
    let priceCalls = 0;
    const secondChunk = page.waitForResponse((res) => /\/api\/prices/.test(res.url()) && ++priceCalls === 2);
    await page.goto('/lists/wishlist');
    // Only the second chunk can get it wrong, so read the readout once it has landed, not before.
    await secondChunk;
    await page.evaluate(() => new Promise(requestAnimationFrame));
    expect(await page.locator('.list-stat', { hasText: 'Prices' }).textContent()).toContain('3 days ago');
  },
);

test(
  "B4 edge: a friend's empty wishlist says it may be private, where the table would be",
  { tag: '@any-width' },
  async ({ page }) => {
    await asPlayer(page, ALICE);
    await page.goto('/lists/wishlist?u=carol'); // Carol has no wishlist in the fixtures
    const empty = page.getByText("Carol's wishlist is empty, or private on Steam.");
    await expect(empty).toBeVisible();
    await expect(page.locator('.dt-toolbar')).toBeHidden();
  },
);

test('B2 edge: with no ITAD key, the Wishlist hides prices and says why', { tag: '@any-width' }, async ({ page }) => {
  await mockApi(page, { states: ['no-itad'] }); // registered last, so it answers first
  await asPlayer(page, ALICE);
  await page.goto('/lists/wishlist');
  await expect(rows(page)).toHaveCount(4);
  const unavailable = "Prices aren't available on this instance: it isn't connected to IsThereAnyDeal.";
  await expect(page.getByRole('main')).toContainText(unavailable);
  await expect(page.locator('thead th').filter({ hasText: /^Best Deal/ })).toHaveCount(0);
  await expect(page.locator('.list-stat-label').filter({ hasText: 'Prices' })).toHaveCount(0);
  await row(page, 'It Takes Two').getByText('It Takes Two').click();
  await expect(page.locator('#panel-section-price')).toContainText(unavailable);
  await expect(page.locator('.panel-bundles')).toHaveCount(0); // the line above already says why
});

test(
  "B2 edge: a health check that didn't answer doesn't hide the Wishlist's prices",
  { tag: '@any-width' },
  async ({ page }) => {
    await page.route('**/api/health', (route) => route.fulfill({ status: 502, json: { error: 'Bad gateway' } }));
    await asPlayer(page, ALICE);
    await page.goto('/lists/wishlist');
    await expect(rows(page)).toHaveCount(4);
    await expect(page.locator('thead th').filter({ hasText: /^Best Deal/ })).toHaveCount(1);
    await expect(page.getByRole('main')).not.toContainText("Prices aren't available on this instance");
  },
);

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
  await page.route(/\/api\/common-games\?refresh=1$/, (route) => {
    const req = route.request();
    const body = JSON.parse(respond(req.method(), new URL(req.url()), req.postData()).body);
    body.games.push({ appid: 728880, name: 'Overcooked! 2' });
    body.playtime[728880] = { [ALICE.steamid]: 0 };
    return route.fulfill({ json: body });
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
  await page.route(/\/api\/common-games\?refresh=1$/, (route) => {
    const req = route.request();
    const body = JSON.parse(respond(req.method(), new URL(req.url()), req.postData()).body);
    if (req.postData()?.includes(ALICE.steamid)) {
      body.games.push({ appid: 728880, name: 'Overcooked! 2' });
      body.playtime[728880] = { [ALICE.steamid]: 0 };
    }
    return route.fulfill({ json: body });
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
  "D2 edge: with ITAD down, the Wishlist's price cells and Price card say it didn't answer",
  { tag: '@any-width' },
  async ({ page }) => {
    await mockApi(page, { states: ['upstream-down'] });
    await asPlayer(page, ALICE);
    await page.goto('/lists/wishlist');
    await expect(rows(page)).toHaveCount(4);
    await expect(row(page, 'Overcooked! 2').getByTitle(/IsThereAnyDeal didn't answer/)).not.toHaveCount(0);
    await row(page, 'Overcooked! 2').getByText('Overcooked! 2').click();
    const card = page.locator('#panel-section-price');
    await expect(card).toContainText("IsThereAnyDeal didn't answer");
    await expect(card).not.toContainText('No pricing data available');
  },
);

test('D2 edge: failed prices warn like the other sources, in plain words', async ({ page }) => {
  await mockApi(page, { states: ['upstream-down'] });
  await asPlayer(page, ALICE);
  await page.goto('/lists/wishlist');
  await expect(rows(page)).toHaveCount(4);
  const status = page.locator('.price-status');
  await expect(status).toContainText("IsThereAnyDeal didn't answer for prices of 4 games");
  const warnColor = await page.locator('.list-status .list-failed').evaluate((el) => getComputedStyle(el).color);
  await expect(status).toHaveCSS('color', warnColor);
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

test("D2 edge: a Refresh details answered past its share after stepping to another bundle doesn't mark the new one", async ({
  page,
}) => {
  await asPlayer(page, ALICE);
  await page.goto('/bundles');
  await page.getByRole('cell', { name: BUNDLE.title }).click();
  await row(page, 'Hades').getByText('Hades').click();
  let release!: () => void;
  const released = new Promise<void>((resolve) => (release = resolve));
  let hit!: () => void;
  const requested = new Promise<void>((resolve) => (hit = resolve));
  await page.route('**/api/game-details/1145360**', async (route) => {
    hit();
    await released;
    const req = route.request();
    const reply = respond(req.method(), new URL(req.url()), null, new Set(['client-limited']));
    await route.fulfill({ status: reply.status, contentType: reply.contentType, body: reply.body });
  });
  await page.locator('.btn--sm-refresh').click();
  await requested;
  await page.keyboard.press('Escape');
  await page.getByRole('link', { name: 'Next bundle' }).click();
  await expect(page.getByRole('heading', { level: 1, name: PICK_BUNDLE.title })).toBeVisible();
  await expect(rows(page)).not.toHaveCount(0);
  release();
  // The late reply still lands on the Hades row both bundles share.
  await expect(row(page, 'Hades').getByTitle(`Not looked up: ${LIMITED}`)).not.toHaveCount(0);
  await expect(page.locator('.list-status')).not.toContainText(LIMITED);
});

test("D2 edge: a Refresh details that fails after stepping to another bundle doesn't say so on the new one", async ({
  page,
}) => {
  await asPlayer(page, ALICE);
  await page.goto('/bundles');
  await page.getByRole('cell', { name: BUNDLE.title }).click();
  await row(page, 'Hades').getByText('Hades').click();
  await page.route('**/api/game-details/1145360?refresh=1', (route) =>
    route.fulfill({ status: 502, json: { error: 'Steam is down' } }),
  );
  const refresh = await gate(page, '**/api/game-details/1145360?refresh=1'); // registered last: runs first
  await page.locator('.btn--sm-refresh').click();
  await refresh.requested;
  await page.keyboard.press('Escape');
  await page.getByRole('link', { name: 'Next bundle' }).click();
  await expect(page.getByRole('heading', { level: 1, name: PICK_BUNDLE.title })).toBeVisible();
  await expect(rows(page)).not.toHaveCount(0);
  refresh.release();
  // The button is disabled until the refresh has settled.
  await row(page, 'Hades').getByText('Hades').click();
  await expect(page.locator('.btn--sm-refresh')).toBeEnabled();
  await expect(page.locator('.list-status')).not.toContainText('Refresh failed');
});

test("D2 edge: a lookup answered past its share after stepping to another bundle doesn't mark the new one", async ({
  page,
}) => {
  await asPlayer(page, ALICE);
  await page.route('**/api/game-details/9000*', (route) =>
    route.fulfill({ json: { appid: 900001, name: 'Test DLC', meta: null, failed: ['meta'], limited: LIMITED } }),
  );
  const lookup = await gate(page, '**/api/game-details/9000*'); // registered last: runs first
  await page.goto('/bundles');
  await page.getByRole('cell', { name: BUNDLE.title }).click();
  await row(page, 'Hades').getByText('Hades').click();
  const card = await openCard(page, 'DLC');
  await card.locator('.panel-dlc-item').first().click();
  await lookup.requested;
  await page.keyboard.press('Escape');
  await page.getByRole('link', { name: 'Next bundle' }).click();
  await expect(page.getByRole('heading', { level: 1, name: PICK_BUNDLE.title })).toBeVisible();
  await expect(rows(page)).not.toHaveCount(0);
  lookup.release();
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
  await page.route('**/api/common-games*', (route) => {
    const req = route.request();
    const body = JSON.parse(respond(req.method(), new URL(req.url()), req.postData()).body);
    body.games.push({ appid: 1426210, name: 'It Takes Two' });
    return route.fulfill({ json: body });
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
  await page.route('**/api/game-details/stream', (route) => {
    const req = route.request();
    const reply = respond(req.method(), new URL(req.url()), req.postData(), new Set(['hltb-two-down']));
    return route.fulfill({ ...reply, body: `data: ${JSON.stringify({ limited: LIMITED })}\n\n${reply.body}` });
  });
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

// The /api/game-meta paths the page asks for from now on.
function gameMetaRequests(page: Page): string[] {
  const paths: string[] = [];
  page.on('request', (req) => {
    const { pathname } = new URL(req.url());
    if (pathname.startsWith('/api/game-meta/')) paths.push(pathname);
  });
  return paths;
}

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
  await page.route('**/api/game-details/stream', (route) => {
    const req = route.request();
    const full = respond(req.method(), new URL(req.url()), req.postData());
    // Hades' store page answers with nothing: no metadata, and no failure to retry.
    const body = full.body
      .split('\n\n')
      .map((line: string) => {
        if (!line.startsWith('data: ')) return line;
        const event = JSON.parse(line.slice(6));
        return event.appid === 1145360 ? `data: ${JSON.stringify({ ...event, meta: null })}` : line;
      })
      .join('\n\n');
    return route.fulfill({ ...full, body });
  });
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
  await page.route('**/api/game-details/stream', (route) => {
    const req = route.request();
    const full = respond(req.method(), new URL(req.url()), req.postData());
    const body = full.body
      .split('\n\n')
      .map((line: string) => {
        if (!line.startsWith('data: ')) return line;
        const event = JSON.parse(line.slice(6));
        return event.appid === 1145360 ? `data: ${JSON.stringify({ ...event, meta: null })}` : line;
      })
      .join('\n\n');
    return route.fulfill({ ...full, body });
  });
  // Served, else its load error swaps in the smaller capsule before the check.
  await page.route('**/1145360/capsule_231x87.jpg', (route) =>
    route.fulfill({
      contentType: 'image/svg+xml',
      body: '<svg xmlns="http://www.w3.org/2000/svg" width="231" height="87"/>',
    }),
  );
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
    await page.route('**/api/game-details/stream', (route) => {
      const req = route.request();
      const full = respond(req.method(), new URL(req.url()), req.postData());
      const body = full.body
        .split('\n\n')
        .map((line: string) => {
          if (!line.startsWith('data: ')) return line;
          const event = JSON.parse(line.slice(6));
          return event.appid === 1145360
            ? `data: ${JSON.stringify({ ...event, meta: null, name: 'Hades Schema Name' })}`
            : line;
        })
        .join('\n\n');
      return route.fulfill({ ...full, body });
    });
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
    await expect(cardButton(page, 'Rating')).toContainText("didn't answer");
    // Nothing was fetched, so nothing is "just now".
    await expect(page.locator('.panel-refresh-age')).toHaveCount(0);
    const lightbox = page.locator('#screenshot-lightbox');
    await expect(lightbox).not.toHaveAttribute('open');
    // With no age to show, ↻ still says it's working.
    let land = () => {};
    const landed = new Promise<void>((resolve) => (land = resolve));
    await page.route(/\/api\/game-details\/1145360\?refresh=1$/, async (route) => {
      await landed;
      await route.fallback();
    });
    await page.getByRole('button', { name: 'Refresh details' }).click();
    await expect(page.locator('.panel-refresh-age')).toHaveText('Refreshing…');
    land();
    await expect(lightbox).toHaveAttribute('open');
    await expect(page).toHaveURL(/[?&]shot=s1\b/);
    expect(metaAsked).not.toContain('/api/game-meta/1145360'); // ↻'s details carry the media
  },
);

test(
  'D2 edge: a details stream cut short marks the games it never sent failed',
  { tag: '@any-width' },
  async ({ page }) => {
    await page.route('**/api/game-details/stream', (route) => {
      const req = route.request();
      const full = respond(req.method(), new URL(req.url()), req.postData());
      // The first two games' events only, and no `done`: the connection dropped.
      return route.fulfill({ ...full, body: full.body.split('\n\n').slice(0, 2).join('\n\n') + '\n\n' });
    });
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
    await page.route('**/api/game-details/stream', (route) => {
      const req = route.request();
      const full = respond(req.method(), new URL(req.url()), req.postData());
      const lines = full.body.split('\n\n').flatMap((line: string) => {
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
      return route.fulfill({
        ...full,
        body: lines.filter((line: string) => !line.includes('"done"')).join('\n\n') + '\n\n',
      });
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

test(
  "F1 edge: the Price card shows no bundles while the next game's are loading",
  { tag: '@any-width' },
  async ({ page }) => {
    await asPlayer(page, ALICE);
    await page.goto('/lists/owned?game=620');
    await expect(page.locator('.panel-bundle').first()).toBeVisible();
    const held = await gate(page, '**/api/game-offers/**');
    const asked = page.waitForRequest(/\/api\/game-offers\//);
    await page.getByRole('link', { name: 'Next game' }).click();
    await asked;
    await expect(page.locator('#panel-section-price')).toBeVisible();
    await expect(page.locator('.panel-bundles')).toHaveCount(0);
    held.release();
    await expect(page.locator('.panel-bundles')).toBeVisible();
  },
);

test(
  "F1 edge: the Price card lists the game's subscriptions above its bundles",
  { tag: '@any-width' },
  async ({ page }) => {
    await asPlayer(page, ALICE);
    await page.goto('/lists/owned?game=620');
    const lines = page.locator('.panel-bundles li');
    await expect(lines.nth(0)).toHaveText(/^\s*In Game Pass\s*leaves .+ \(in 5d\)$/);
    await expect(lines.nth(1)).toHaveText('In Ubisoft+ Classics');
    await expect(lines.nth(2)).toContainText('Test Co-op Pack');
    await expect(lines.nth(0).getByRole('link')).toHaveCount(0); // ITAD's Game Pass isn't our PC Game Pass list

    await page.route('**/api/game-offers/**', (route) => route.fulfill({ json: { bundles: [], subscriptions: null } }));
    await page.goto('/lists/owned?game=1145360');
    await expect(page.locator('.panel-bundles')).toHaveText(
      "Subscriptions: IsThereAnyDeal didn't answer.Not in any current bundle.",
    );
  },
);

test(
  "F1 edge: the Price card says when a game is in no bundle, and when ITAD didn't answer",
  { tag: '@any-width' },
  async ({ page }) => {
    await asPlayer(page, ALICE);
    await page.goto('/lists/owned?game=892970');
    await expect(page.locator('.panel-bundles')).toHaveText('Not in any current bundle.');

    await mockApi(page, { states: ['upstream-down'] }); // registered last, so it answers first
    await page.goto('/lists/owned?game=1145360');
    await expect(page.locator('.panel-bundles')).toHaveText("Bundles and subscriptions: IsThereAnyDeal didn't answer.");
  },
);

test(
  'F1 edge: the Price card lists the bundles a game was in, folded to one line, folded again on the next game',
  { tag: '@any-width' },
  async ({ page }) => {
    await asPlayer(page, ALICE);
    await page.goto('/lists/owned?game=620');
    const past = page.locator('.panel-past-bundles');
    await expect(past.locator('summary')).toHaveText(
      'In 12 past bundles, latest ended 2025-11-15 — you may hold a key',
    );
    await expect(past.locator('li').first()).toBeHidden();
    await past.locator('summary').click();
    const lines = past.locator('li');
    await expect(lines).toHaveCount(12);
    // By shop, the shop of the latest bundle first: Past Bundle 1, 4, 7, 10 are Humble's.
    await expect(past.locator('.panel-past-shop-name')).toHaveText(['Humble Bundle·Search your keys ↗', 'Fanatical']);
    await expect(lines.first()).toHaveText('Past Bundle 1·2025-11↗');
    await expect(lines.last()).toHaveText('Past Bundle 12·2024-12↗');
    await expect(lines.first().getByRole('link', { name: 'Past Bundle 1 on Humble Bundle' })).toHaveAttribute(
      'href',
      'https://shop.example/past-1',
    );
    const humble = past.getByRole('link', { name: 'Search your keys ↗' });
    await expect(humble).toHaveAttribute('href', 'https://www.humblebundle.com/home/keys');
    await expect(humble).toHaveAttribute('target', '_blank');

    await page.getByRole('link', { name: 'Next game' }).click();
    await expect(past.locator('summary')).toHaveText(/^In 1 past bundle,/); // Hades
    await expect(past).not.toHaveAttribute('open');
  },
);

test('F1 edge: a past bundle opens its games, found through the game it was opened from', async ({ page }) => {
  await asPlayer(page, ALICE);
  await page.goto('/lists/owned?game=620');
  const past = page.locator('.panel-past-bundles');
  await past.locator('summary').click();
  await past.getByRole('link', { name: 'Past Bundle 1', exact: true }).click();
  await expect(page).toHaveURL(/\/lists\/bundle\/9000\?from=620$/);
  await expect(page.getByRole('heading', { name: 'Past Bundle 1' })).toBeVisible();
});

test(
  'F1 edge: one past bundle reads in the singular, and only a Humble one offers the Humble keys link',
  { tag: '@any-width' },
  async ({ page }) => {
    await asPlayer(page, ALICE);
    await page.goto('/lists/owned?game=1145360');
    const past = page.locator('.panel-past-bundles');
    await expect(past.locator('summary')).toHaveText('In 1 past bundle, ended 2025-07-15 — you may hold a key');
    await past.locator('summary').click();
    await expect(past.locator('.panel-past-shop-name')).toHaveText('Unknown shop');
    await expect(past.locator('li')).toHaveText('Old Mystery Bundle·2025-07');
    await expect(past.getByRole('link', { name: /keys/ })).toHaveCount(0);

    await page.goto('/lists/owned?game=105600');
    await past.locator('summary').click();
    await expect(past.locator('li')).toHaveCount(2);
    await expect(past.getByRole('link', { name: /keys/ })).toHaveCount(0);
  },
);

test("B1 edge: a bundle's Add-on and Base are label chips alike, a fact rather than a state", async ({ page }) => {
  await page.route(new RegExp(`/api/bundles/${BUNDLE.id}(\\?|$)`), (route) => {
    const req = route.request();
    const body = JSON.parse(respond(req.method(), new URL(req.url()), req.postData()).body);
    body.bundle.tiers.at(-1).addon = true;
    return route.fulfill({ json: body });
  });
  await asPlayer(page, ALICE);
  await page.goto(`/lists/bundle/${BUNDLE.id}`);
  await expect(rows(page)).toHaveCount(4);
  await page.getByRole('button', { name: 'Columns', exact: true }).click();
  await page
    .locator('.dt-dd')
    .getByRole('button', { name: /^Classification/ })
    .click();
  await page.locator('.dt-dd').getByRole('button', { name: 'Add-on' }).click();
  await page.keyboard.press('Escape');
  const pill = (name: string) => row(page, name).locator('.chip--label-neutral');
  await expect(pill('Overcooked! 2')).toHaveText('Add-on');
  await expect(pill('Portal 2')).toHaveText('Base');
  for (const name of ['Overcooked! 2', 'Portal 2']) {
    await expect(pill(name)).toHaveCSS('background-color', 'rgb(34, 44, 61)'); // --line
    await expect(pill(name)).toHaveCSS('color', 'rgb(195, 204, 217)'); // --text-body
    await expect(pill(name)).toHaveCSS('border-top-width', '0px');
  }
});

test('F1 edge: a free demo shows as a neutral Demo label and a Try the Free Demo button', async ({ page }) => {
  await asPlayer(page, ALICE);
  await page.goto('/lists/wishlist');
  const pill = row(page, 'It Takes Two').locator('.chip--label-neutral');
  await expect(pill).toHaveText('Demo');
  await expect(pill).toHaveCSS('background-color', 'rgb(34, 44, 61)'); // a label's --line, not the accent
  await expect(row(page, 'Overcooked! 2').locator('.chip--label-neutral')).toHaveCount(0);
  await row(page, 'It Takes Two').getByText('It Takes Two').click();
  const demo = page.getByRole('link', { name: 'Try the Free Demo' });
  await expect(demo).toHaveAttribute('href', `https://store.steampowered.com/app/${DEMO_OF[1426210]}`);
  await expect(demo).not.toHaveClass(/btn-primary/);
});

test(
  'F1 edge: the Price card names its ★ and 🔥 records in visible text, not only in a tooltip',
  { tag: '@any-width' },
  async ({ page }) => {
    await asPlayer(page, ALICE);
    await page.goto('/lists/owned?game=892970');
    await expect(page.locator('.panel-price-line')).toContainText(/★\s*1-year low/);
    await expect(page.locator('.panel-price-low')).toHaveText(/^all-time low €\d+\.\d\d 🔥$/);
  },
);

test(
  "F1 edge: the Achievements card says when Steam didn't answer for rarity",
  { tag: '@any-width' },
  async ({ page }) => {
    await asPlayer(page, ALICE, { openCards: ['achievements'] });
    await page.goto('/lists/owned?game=1145360');
    const card = await openCard(page, 'Achievements');
    await expect(card).toContainText('71.5%');
    await expect(card).not.toContainText("Rarity: Steam didn't answer.");

    await mockApi(page, { states: ['upstream-down'] }); // registered last, so it answers first
    await page.reload();
    await expect(card).toContainText("Rarity: Steam didn't answer.");
  },
);

test("F1 edge: the panel doesn't link an upstream URL that isn't http(s)", { tag: '@any-width' }, async ({ page }) => {
  await asPlayer(page, ALICE);
  await page.goto('/lists/owned?game=892970');
  const metacritic = (await openCard(page, 'Rating')).locator('.panel-fig', { hasText: 'Metacritic' });
  await expect(metacritic).toContainText('85');
  await expect(metacritic.getByRole('link')).toHaveCount(0);
});

test(
  "F1 edge: with Steam's reviews down, the Rating tile answers with the Metacritic score and its body says both",
  { tag: '@any-width' },
  async ({ page }) => {
    await mockApi(page, { states: ['upstream-down'] });
    await asPlayer(page, ALICE);
    await page.goto('/lists/owned?game=892970');
    await expect(cardButton(page, 'Rating')).toHaveAccessibleName('Rating, 85, Metacritic');
    const body = await openCard(page, 'Rating');
    await expect(body).toContainText("Steam reviews didn't answer");
    await expect(body.locator('.panel-fig', { hasText: 'Metacritic' })).toContainText('85');
    await expect(body.locator('.panel-fig', { hasText: 'Weighted' })).toHaveCount(0);
  },
);

test("I1 edge: on a phone, no panel card's title or figure is cut, and the meta line's controls are 24 px tall", async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== 'phone', 'phone layout');
  await asPlayer(page, ALICE);
  for (const path of ['/lists/owned?game=1145360', '/lists/owned?game=620', '/lists/wishlist?game=3999990']) {
    await page.goto(path);
    await expect(cardButton(page, 'Price')).not.toHaveAccessibleName(/loading/);
    await expect(cardButton(page, 'Achievements')).not.toHaveAccessibleName(/loading/);
    // Text rows are cut with "…" by design; a figure card's lines never are.
    const cut = await page
      .locator('.panel-card-title, .panel-card-fig, .panel-card--tile .panel-card-qualifier')
      .evaluateAll((els) => els.filter((el) => el.scrollWidth > el.clientWidth).map((el) => el.textContent));
    expect(cut, path).toEqual([]);
    const small = await page
      .locator('.panel-meta')
      .locator('a, button, select')
      .evaluateAll((els) => els.filter((el) => el.getBoundingClientRect().height < 24).map((el) => el.outerHTML));
    expect(small, path).toEqual([]);
  }
});

const TILES = ['Rating', 'Linux/Deck', 'To beat', 'Achievements'];

test("F1 edge: opening a tile, then its neighbour, or a tile's data arriving moves no tile", async ({ page }) => {
  await asPlayer(page, ALICE);
  const achievements = await gate(page, '**/api/achievements/**');
  await page.goto('/lists/owned?game=1145360');
  const boxes = () => Promise.all(TILES.map((title) => visibleBox(cardButton(page, title))));
  await expect(cardButton(page, 'Achievements')).toHaveAccessibleName('Achievements, loading');
  const loading = await boxes();
  achievements.release();
  await expect(cardButton(page, 'Achievements')).toHaveAccessibleName(/^Achievements, 1 \/ 2/);
  expect(await boxes()).toEqual(loading);

  const toBeat = await openCard(page, 'To beat');
  expect(await boxes()).toEqual(loading);
  const achievementsBody = await openCard(page, 'Achievements');
  expect(await boxes()).toEqual(loading);
  // Both in one drawer under the row, in tile order.
  const drawer = page.locator('.panel-drawer').first();
  await expect(drawer.locator('section')).toHaveCount(2);
  expect(await toBeat.evaluate((el) => el.nextElementSibling?.id)).toBe(await achievementsBody.getAttribute('id'));
  await expect(drawer.locator('section').first()).toHaveAccessibleName(/^To beat, /);
});

test('I2 edge: a panel tile opens and folds from the keyboard, focus staying on it', async ({ page }) => {
  await asPlayer(page, ALICE);
  await page.goto('/lists/owned?game=1145360');
  const rating = cardButton(page, 'Rating');
  await expect(rating).toHaveAttribute('aria-expanded', 'false');
  await rating.focus();
  await page.keyboard.press('Enter');
  await expect(rating).toHaveAttribute('aria-expanded', 'true');
  await expect(rating).toBeFocused();
  // Reading order: both tiles, then their drawer.
  await page.keyboard.press('Tab');
  await expect(cardButton(page, 'Linux/Deck')).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(page.locator(`[id="${await rating.getAttribute('aria-controls')}"] a`).first()).toBeFocused();
  await rating.focus();
  await page.keyboard.press(' ');
  await expect(rating).toHaveAttribute('aria-expanded', 'false');
  await expect(rating).toBeFocused();
  await expect(page.locator('.panel-drawer')).toHaveCount(0);
});

test("F1 edge: a tile with nothing to show says why, and doesn't open", { tag: '@any-width' }, async ({ page }) => {
  await asPlayer(page, ALICE);
  await page.goto('/lists/wishlist?game=3999990');
  const dlc = cardButton(page, 'DLC');
  await expect(dlc).toHaveAccessibleName('DLC, no DLC');
  await expect(dlc).toHaveAttribute('aria-disabled', 'true');
  await expect(dlc).not.toHaveAttribute('aria-expanded', /.*/);
  await expect(dlc).not.toHaveAttribute('aria-controls', /.*/);
  // Bundles are asked PANEL_SETTLE_MS after the panel opens and push the tile down ~90px as they land.
  await expect(page.locator('#game-panel .panel-bundles')).toBeVisible();
  // aria-disabled reads as not enabled to Playwright, not to a user, and force would also skip
  // the stable-and-hit check: the tile moves as data lands and can sit under the panel's foot nav.
  await dlc.evaluate((el) => el.scrollIntoView({ block: 'center' }));
  await expect
    .poll(() =>
      dlc.evaluate(
        (el) =>
          new Promise((done) => {
            const before = el.getBoundingClientRect();
            requestAnimationFrame(() => {
              const r = el.getBoundingClientRect();
              const hit = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
              done(r.x === before.x && r.y === before.y && !!hit && el.contains(hit));
            });
          }),
      ),
    )
    .toBe(true);
  await dlc.click({ force: true });
  await expect(dlc).toBeFocused();
  await expect(page.locator('.panel-drawer')).toHaveCount(0);
});

test("F1 edge: a card whose line says it all doesn't open, even stored open", async ({ page }) => {
  await asPlayer(page, ALICE, { openCards: ['linux-deck', 'owned-by', 'about'] });
  await page.goto('/lists/wishlist?game=3999990');
  // Linux/Deck is ProtonDB's page, reports or not.
  const linux = cardButton(page, 'Linux/Deck');
  await expect(linux).toHaveAccessibleName('Linux/Deck, no reports');
  await expect(linux).toHaveAttribute('href', 'https://www.protondb.com/app/3999990');
  await page.goto('/lists/owned?game=1145360');
  await expect(cardButton(page, 'Owned by')).toHaveAccessibleName(/^Owned by, Alice, /);
  for (const title of ['Owned by', 'About']) {
    await expect(cardButton(page, title)).toHaveAttribute('aria-disabled', 'true');
    await expect(cardButton(page, title)).not.toHaveAttribute('aria-expanded', /.*/);
  }
  await expect(page.locator('.panel-drawer, #panel-card-about-body')).toHaveCount(0);
});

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

test('F1 edge: an opened card stays open on the next game, on its own page and after a reload', async ({ page }) => {
  await asPlayer(page, ALICE);
  await page.goto('/lists/owned?game=1145360');
  await openCard(page, 'To beat');
  await page.getByRole('link', { name: 'Next game' }).click();
  await expect(page.locator('#panel-title')).not.toHaveText('Hades');
  await expect(cardButton(page, 'To beat')).toHaveAttribute('aria-expanded', 'true');
  await expect(cardButton(page, 'Rating')).toHaveAttribute('aria-expanded', 'false');
  await page.goto('/game/1145360');
  await expect(cardButton(page, 'To beat')).toHaveAttribute('aria-expanded', 'true');
  await page.reload();
  await expect(cardButton(page, 'To beat')).toHaveAttribute('aria-expanded', 'true');
});

test('C4 edge: a comparison link in a fresh browser shows the Owned by tile', async ({ page }) => {
  await page.goto('/lists/compare?u=alice&u=bob&u=carol&game=620');
  await expect(cardButton(page, 'Owned by')).toHaveAccessibleName(/^Owned by, 3 \/ 3/);
  await expect(page.locator('.panel-tile-row')).toHaveCount(3);
});

test("C4 edge: a comparison's Owned by counts a Family as one player, owning the game when a member does", async ({
  page,
}) => {
  await page.goto('/lists/compare?u=alice,bob&u=carol&game=105600');
  await expect(cardButton(page, 'Owned by')).toHaveAccessibleName('Owned by, 1 / 2, not Carol');
});

test("C4 edge: a game looked up while a comparison loads shows Owned by loading, never the account's owners", async ({
  page,
}) => {
  await asPlayer(page, ALICE);
  // Carol's held: the comparison's players can't resolve meanwhile.
  let release!: () => void;
  const released = new Promise<void>((resolve) => (release = resolve));
  await page.route('**/api/common-games', async (route) => {
    if (route.request().postData()?.includes(CAROL.vanity)) await released;
    await route.fallback();
  });
  const alicesLibrary = page.waitForResponse(
    (res) => res.url().endsWith('/api/common-games') && !!res.request().postData()?.includes(ALICE.steamid),
  );
  await page.goto('/lists/compare?u=bob&u=carol');
  await page.keyboard.press('/');
  await page.keyboard.type('hollow');
  await page.getByRole('option', { name: /Hollow Knight/ }).click();
  await expect(page.locator('#panel-title')).toHaveText('Hollow Knight');
  await alicesLibrary; // what the account's owners would come from
  await expect(cardButton(page, 'Owned by')).toHaveAccessibleName('Owned by, loading');
  release();
  await expect(cardButton(page, 'Owned by')).toHaveAccessibleName('Owned by, 0 / 2, not owned');
});

test("F1 edge: when the account's library doesn't answer, Owned by says so rather than not owned", async ({ page }) => {
  await asPlayer(page, ALICE);
  await page.route('**/api/common-games', (route) => route.fulfill({ status: 502, json: { error: 'mock: down' } }));
  await page.goto('/game/620');
  await expect(cardButton(page, 'Owned by')).toHaveAccessibleName("Owned by, didn't answer");
  await expect(await openCard(page, 'Owned by')).toContainText("Steam didn't answer.");
});

test('F2 edge: a search shows the Owned by tile with an account, and DLC alone as a row without one', async ({
  page,
}) => {
  await page.goto('/search?q=dead');
  await expect(page.locator('#panel-title')).not.toBeEmpty();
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

test('F1 edge: a folded DLC card asks for none of its DLC until opened', async ({ page }) => {
  await asPlayer(page, ALICE);
  const metaAsked: string[] = [];
  page.on('request', (req) => {
    if (/\/api\/game-meta\/9000\d\d$/.test(req.url())) metaAsked.push(req.url());
  });
  await page.clock.install();
  await page.goto('/lists/owned?game=1145360');
  await expect(cardButton(page, 'DLC')).toHaveAccessibleName(/^DLC, 25/);
  await page.clock.runFor(1000); // past the settle pause
  expect(metaAsked).toEqual([]);
  const body = await openCard(page, 'DLC');
  await page.clock.runFor(1000);
  await expect(body.locator('.panel-dlc-item').first()).toBeVisible();
  expect(metaAsked.length).toBeGreaterThan(0);
  // The coming-soon one sorts first once listed: it's past the first 20.
  await body.getByRole('button', { name: 'Show 5 more' }).click();
  await page.clock.runFor(1000);
  await expect(body.locator('.panel-dlc-name').first()).toHaveText('Expansion 25');
});

test('F1 edge: News answers with its latest post on its line, and a game without posts has no News card', async ({
  page,
}) => {
  await asPlayer(page, ALICE);
  await page.goto('/lists/owned?game=620');
  await expect(cardButton(page, 'News')).toHaveAccessibleName(/^News, \d{4}-\d\d-\d\d · Patch 1\.38 notes$/);
  await expect(await openCard(page, 'News')).toContainText('Anniversary update');
  await page.goto('/lists/owned?game=1145360');
  await expect(cardButton(page, 'About')).toBeVisible();
  await expect(cardButton(page, 'News')).toHaveCount(0);
});

test('F1 edge: News has no loading row: it shows once the news answers with posts', async ({ page }) => {
  await asPlayer(page, ALICE);
  const held = await gate(page, '**/api/game-news/620');
  await page.goto('/lists/owned?game=620');
  await held.requested;
  await expect(cardButton(page, 'About')).toBeVisible();
  await expect(cardButton(page, 'News')).toHaveCount(0);
  held.release();
  await expect(cardButton(page, 'News')).toHaveAccessibleName(/^News, \d{4}-\d\d-\d\d · Patch 1\.38 notes$/);
});

test('F1 edge: To beat says when HLTB has only the all-playstyles time', { tag: '@any-width' }, async ({ page }) => {
  await asPlayer(page, ALICE);
  await page.goto('/lists/wishlist?game=1172470');
  await expect(cardButton(page, 'To beat')).toHaveAccessibleName('To beat, 120 h, all playstyles');
});

test("F1 edge: Tags & details names each chip's kind, grouped under its kind's label", async ({ page }) => {
  await asPlayer(page, ALICE, { openCards: ['tags'] });
  await page.goto('/lists/owned?game=620');
  const chips = page.locator('.panel-tags').getByRole('button');
  await expect(chips.first()).toBeVisible();
  for (const name of ['Co-op, tag', 'Co-op, category'])
    await expect(page.locator('.panel-tags').getByRole('button', { name, exact: true })).toBeVisible();
  const names = await chips.evaluateAll((els) => els.map((el) => el.getAttribute('aria-label')));
  expect(new Set(names).size).toBe(names.length);
  await expect(page.locator('.panel-tag-group dt')).toHaveText(['Genres', 'Tags', 'Features']);
});

// A failed health check stops the panel before its price lookup, so each failure gets its own run.
for (const failing of ['health', 'prices']) {
  test(`F1 edge: the Price card says when ITAD didn't answer its ${failing} call, and the panel's Refresh details retries it`, async ({
    page,
  }) => {
    let down = true;
    await page.route(new RegExp(`/api/${failing}(\\?|$)`), (route) =>
      down ? route.fulfill({ status: 502, json: { error: 'IsThereAnyDeal request failed' } }) : route.fallback(),
    );
    await asPlayer(page, ALICE);
    await page.goto('/lists/owned?game=1145360');
    const card = page.locator('#panel-section-price');
    await expect(card).toContainText("IsThereAnyDeal didn't answer");
    await expect(card).not.toContainText('No pricing data available');

    down = false;
    await page.getByRole('button', { name: 'Refresh details' }).click();
    await expect(card).toContainText('Buy at Test Shop');
  });
}

test("F1 edge: a DLC's capsule that fails to load draws its initial, keeping its box", async ({ page }) => {
  await page.route('**/900001/capsule_231x87.jpg', (route) =>
    route.fulfill({
      contentType: 'image/svg+xml',
      body: '<svg xmlns="http://www.w3.org/2000/svg" width="231" height="87"/>',
    }),
  );
  await asPlayer(page, ALICE);
  await page.goto('/lists/owned?game=1145360');
  const card = await openCard(page, 'DLC');
  const capsule = (name: string) =>
    card.locator('.panel-dlc-item', { hasText: new RegExp(`^${name}$`) }).locator('.panel-dlc-capsule');
  await expect(capsule('Expansion 1')).toHaveJSProperty('tagName', 'IMG');
  await expect(capsule('Expansion 2')).toHaveAttribute('data-initial', 'E');
  expect(await visibleBox(capsule('Expansion 2'))).toMatchObject({ width: 80, height: 30 });
});

test("F1 edge: a loading video's ▶ stays put while the hero shimmers", async ({ page }) => {
  await asPlayer(page, ALICE);
  await page.goto('/lists/owned?game=1145360');
  await expect(page.locator('#panel-title')).toHaveText('Hades');
  // The hero as it stands while a trailer's poster loads.
  const pseudo = await page.locator('#panel-hero .panel-hero-main').evaluate((el) => {
    el.classList.add('is-video', 'panel-hero-main--loading');
    const style = (which: string) => {
      const s = getComputedStyle(el, which);
      return { content: s.content, animation: s.animationName };
    };
    return { before: style('::before'), after: style('::after') };
  });
  expect(pseudo.before).toEqual({ content: '"▶"', animation: 'none' });
  expect(pseudo.after.animation).toBe('shimmer');
});

test(
  'F1 edge: DLC entries streamed in stay put, not redrawn, once the rest arrive',
  { tag: '@any-width' },
  async ({ page }) => {
    const held = await gate(page, '**/api/game-meta/900020');
    await asPlayer(page, ALICE);
    await page.goto('/lists/owned?game=1145360');
    const card = await openCard(page, 'DLC');
    await expect(card.getByText('Loading 1 more…')).toBeVisible();
    const order = () => card.locator('.panel-dlc-name').allTextContents();
    const before = await order();
    await card
      .locator('.panel-dlc-item')
      .evaluateAll((items) => items.forEach((el) => el.setAttribute('data-seen', '')));
    held.release();
    await expect(card.getByText('Loading 1 more…')).toHaveCount(0);
    await expect(card.locator('.panel-dlc-item')).toHaveCount(20);
    // Every entry already on screen is the same element, in the same order: no remount, no reload of its capsule.
    await expect(card.locator('.panel-dlc-item[data-seen]')).toHaveCount(19);
    expect((await order()).filter((name) => before.includes(name))).toEqual(before);
  },
);

test(
  'F1 edge: the DLC card lists 20 entries from store metadata, then more on request',
  { tag: '@any-width' },
  async ({ page }) => {
    const requested: string[] = [];
    page.on('request', (req) => {
      if (/\/api\/game-(details|meta)\/9000\d\d/.test(req.url())) requested.push(new URL(req.url()).pathname);
    });
    await asPlayer(page, ALICE);
    await page.goto('/lists/owned?game=1145360');
    const card = await openCard(page, 'DLC');
    await expect(card.locator('.panel-dlc-item')).toHaveCount(20);
    expect(requested.every((p) => p.startsWith('/api/game-meta/'))).toBe(true);
    expect(requested).toHaveLength(20);

    await card.getByRole('button', { name: 'Show 5 more' }).click();
    await expect(card.locator('.panel-dlc-item')).toHaveCount(25);
    await expect(card.getByRole('button', { name: /Show \d+ more/ })).toHaveCount(0);
    expect(requested).toHaveLength(25);
  },
);

test('F1 edge: the panel closes from its Close button after scrolling it', async ({ page }) => {
  await asPlayer(page, ALICE);
  await page.goto('/lists/owned');
  await row(page, 'Hades').getByText('Hades').click();
  await expect(page.locator('#panel-title')).toHaveText('Hades');
  await page.locator('#panel-body').evaluate((el) => el.scrollTo(0, 400));
  await page.getByRole('button', { name: 'Close', exact: true }).click();
  await expect(page.locator('#game-panel')).toBeHidden();
});

test('M3 edge: fullscreen media turns a phone to landscape, and keeps it there', async ({ page }) => {
  // Desktop browsers reject the lock, so record the calls instead.
  await page.addInitScript(() => {
    const w = window as Window & { locks?: string[] };
    w.locks = [];
    screen.orientation.lock = async (type: string) => void w.locks!.push(type);
    screen.orientation.unlock = () => void w.locks!.push('unlock');
  });
  await asPlayer(page, ALICE);
  await page.goto('/lists/owned');
  await row(page, 'Hades').getByText('Hades').click();
  await page.getByRole('link', { name: 'Open in lightbox' }).click();
  await page.getByRole('button', { name: 'Enter fullscreen' }).click();
  const locks = () => page.evaluate(() => (window as Window & { locks?: string[] }).locks);
  await expect.poll(locks).toEqual(['landscape']);

  // Firefox for Android drops the lock when a trailer stops; the orientation change re-locks it.
  await page.evaluate(() => screen.orientation.dispatchEvent(new Event('change')));
  await expect.poll(locks).toEqual(['landscape', 'landscape']);
  // Leaving fullscreen hands the rotation back.
  await page.evaluate(() => document.exitFullscreen());
  await expect.poll(locks).toEqual(['landscape', 'landscape', 'unlock']);
});

test(
  'M2 edge: a burst of steps over a trailer starts it only once they stop on it',
  { tag: '@any-width' },
  async ({ page }) => {
    // Native HLS, so a start sets the trailer's `src` at once: each set is a stream loading.
    await page.addInitScript(() => {
      const w = window as Window & { starts?: number };
      w.starts = 0;
      HTMLMediaElement.prototype.canPlayType = () => 'maybe';
      const src = Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, 'src')!;
      Object.defineProperty(HTMLMediaElement.prototype, 'src', {
        get: src.get,
        set(v: string) {
          if (v.includes('.m3u8')) w.starts!++;
          src.set!.call(this, v);
        },
      });
    });
    await fakePlayback(page);
    await page.clock.install();
    await mockApi(page, { states: ['playable-trailers'] });
    await page.goto('/game/1145360?shot=s2');
    await expect(page.locator('#screenshot-lightbox .lb-img')).toBeVisible();
    await page.clock.pauseAt(Date.now() + 60_000); // the steps below are all at one instant
    const starts = () => page.evaluate(() => (window as Window & { starts?: number }).starts);
    const at = (shot: string) => expect(page).toHaveURL(new RegExp(`shot=${shot}`));

    // Held ←: Screenshot 1 on its own, then the trailer and the Cover within the settle.
    await page.keyboard.press('ArrowLeft');
    await page.keyboard.press('ArrowLeft');
    await at('v1');
    await page.keyboard.press('ArrowLeft');
    await at('banner');
    await page.clock.runFor(1000);
    expect(await starts()).toBe(0); // passed over: never loaded

    // A lone step onto it starts it at once, as before; a burst stopping on it, once it has settled.
    await page.keyboard.press('ArrowRight');
    await at('v1');
    expect(await starts()).toBe(1);
    await page.keyboard.press('ArrowLeft');
    await page.keyboard.press('ArrowRight');
    await at('v1');
    expect(await starts()).toBe(1);
    await page.clock.runFor(250);
    expect(await starts()).toBe(2);

    // Closed while it waits: nothing starts behind the closed lightbox.
    await page.keyboard.press('ArrowLeft');
    await page.keyboard.press('ArrowRight');
    await at('v1');
    await page.keyboard.press('Escape');
    await expect(page.locator('#screenshot-lightbox')).toBeHidden();
    await page.clock.runFor(1000);
    expect(await starts()).toBe(2);
  },
);

test(
  'M3 edge: on Firefox for Android, a trailer enters fullscreen unloaded, then plays on as it was',
  { tag: '@any-width' },
  async ({ page }) => {
    // Its media session, loaded before fullscreen, would put the system orientation back over the lock.
    await page.addInitScript(() => {
      Object.defineProperty(navigator, 'userAgent', { get: () => 'Mozilla/5.0 (Android 12; Mobile) Firefox/159.0' });
      const w = window as Window & { steps?: string[] };
      w.steps = [];
      HTMLMediaElement.prototype.load = function () {
        w.steps!.push('unload');
        this.removeAttribute('src');
      };
      document.addEventListener(
        'play',
        () => w.steps!.push(document.fullscreenElement ? 'play fullscreen' : 'play'),
        true,
      );
    });
    await fakePlayback(page);
    await mockApi(page, { states: ['playable-trailers'] });
    await page.goto('/game/1145360?shot=v1');
    const steps = () => page.evaluate(() => (window as Window & { steps?: string[] }).steps);
    const video = page.locator('#screenshot-lightbox .lb-video');
    await expect.poll(() => video.evaluate((v: HTMLVideoElement) => !!v.currentSrc && !v.paused)).toBe(true);
    await page.evaluate(() => ((window as Window & { steps?: string[] }).steps = []));
    await page.getByRole('button', { name: 'Enter fullscreen' }).click();
    await expect.poll(steps).toEqual(['unload', 'play fullscreen']);

    // Paused, it stays paused, and plays from there.
    await page.evaluate(() => document.exitFullscreen());
    await video.evaluate((v: HTMLVideoElement) => v.pause());
    await page.evaluate(() => ((window as Window & { steps?: string[] }).steps = []));
    await page.getByRole('button', { name: 'Enter fullscreen' }).click();
    await expect.poll(() => page.evaluate(() => !!document.fullscreenElement)).toBe(true);
    expect(await steps()).toEqual(['unload']);
    expect(await video.evaluate((v: HTMLVideoElement) => v.paused)).toBe(true);
    await page.getByRole('button', { name: 'Play', exact: true }).click();
    await expect.poll(steps).toEqual(['unload', 'play fullscreen']);
  },
);

test('M3 edge: on Firefox for Android, a trailer’s glass controls have no blur, a screenshot’s keep it', async ({
  page,
}) => {
  // Blur over the video moves it a few pixels each time the controls show or hide.
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'userAgent', { get: () => 'Mozilla/5.0 (Android 12; Mobile) Firefox/159.0' });
  });
  await fakePlayback(page);
  await mockApi(page, { states: ['playable-trailers'] });
  await page.goto('/game/1145360?shot=v1');
  const blur = () =>
    page.locator('#screenshot-lightbox .lb-next').evaluate((el) => getComputedStyle(el).backdropFilter);
  await expect(page.locator('#screenshot-lightbox .lb-video')).toBeAttached();
  expect(await blur()).toBe('none');
  await page.goto('/game/1145360?shot=s1');
  await expect(page.locator('#screenshot-lightbox .lb-img')).toBeVisible();
  expect(await blur()).not.toBe('none');
});

test('M3 edge: without element fullscreen (an iPhone), only a trailer offers it, in the native player', async ({
  page,
}) => {
  await page.addInitScript(() => {
    for (const name of ['fullscreenEnabled', 'webkitFullscreenEnabled'])
      Object.defineProperty(Document.prototype, name, { get: () => false });
    (HTMLVideoElement.prototype as HTMLVideoElement & { webkitEnterFullscreen: () => void }).webkitEnterFullscreen =
      function () {
        (window as unknown as { native: boolean }).native = true;
      };
  });
  await fakePlayback(page);
  await asPlayer(page, ALICE);
  await page.goto('/lists/owned?game=1145360&shot=s1');
  const fullscreen = page.locator('.lb-fullscreen');
  await expect(page.locator('#screenshot-lightbox')).toHaveAttribute('open');
  await expect(fullscreen).toBeHidden();
  await page.goto('/lists/owned?game=1145360&shot=v1');
  await page.getByRole('button', { name: 'Play trailer' }).click();
  await reachForControls(page);
  await fullscreen.click();
  expect(await page.evaluate(() => (window as unknown as { native: boolean }).native)).toBe(true);
});

test('M1 edge: on a phone, a double-tap zoom leaves the controls as they were', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'phone', 'touch only');
  await page.clock.install();
  // Paused from the start: running, the fake clock follows real time, and load let the 3 s idle hide the controls.
  await page.clock.pauseAt(Date.now() + 1000);
  await asPlayer(page, ALICE);
  await page.goto('/lists/owned?game=1145360&shot=s1');
  const lb = page.locator('#screenshot-lightbox');
  await expect(lb).not.toHaveClass(/lb-idle/);
  const box = await visibleBox(page.locator('#screenshot-lightbox .lb-img'));
  const point = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  const cdp = await page.context().newCDPSession(page);
  for (let i = 0; i < 2; i++) {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [point] });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  }
  await expect(page.locator('#screenshot-lightbox .lb-img')).toHaveAttribute('style', /scale\(2\)/);
  await page.clock.runFor(500); // past the single tap's wait
  await expect(lb).not.toHaveClass(/lb-idle/);
});

test('I2 edge: a key on a control reached with Tab leaves the controls shown', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'desktop', 'keyboard');
  await asPlayer(page, ALICE);
  await page.goto('/lists/owned?game=1145360&shot=s1');
  await expect(page.locator('.lb-surface')).toBeFocused(); // opened: its own focus is placed
  await page.locator('.lb-next').focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('.lb-status')).toContainText('Screenshot 2 of 3');
  await expect(page.locator('#screenshot-lightbox')).not.toHaveClass(/lb-idle/);
  await expect(page.locator('.lb-next')).toHaveCSS('opacity', '1');
});

test('F1 edge: on a phone, a double-tap zooms a screenshot and another zooms back out', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'phone', 'touch only');
  await page.clock.install();
  await page.clock.pauseAt(Date.now() + 1000); // load would otherwise outlast the lightbox's timers (testing.md)
  await asPlayer(page, ALICE);
  await page.goto('/lists/owned?game=1145360&shot=s1');
  const img = page.locator('#screenshot-lightbox .lb-img');
  await expect(img).toBeVisible();
  const box = await visibleBox(img);
  const cdp = await page.context().newCDPSession(page);
  const doubleTap = async () => {
    for (let i = 0; i < 2; i++) {
      const point = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [point] });
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    }
  };
  await doubleTap();
  await expect(img).toHaveAttribute('style', /scale\(2\)/);
  await doubleTap();
  await expect(img).not.toHaveAttribute('style', /scale/);
});

// A key hides the lightbox's controls; moving the mouse, as one reaching for them does (a tap on a phone), brings them back.
async function reachForControls(page: Page) {
  if (await page.evaluate(() => matchMedia('(pointer: coarse)').matches)) {
    // Forced: whatever covers the media (a loading banner's error card) takes the tap the same way.
    await page.locator('#screenshot-lightbox').locator('.lb-img:visible, .lb-video').first().tap({ force: true });
    return;
  }
  await page.mouse.move(700, 440);
  await page.mouse.move(720, 450);
}

// The fixture trailer has no stream: play()/pause() only flip `paused` and fire their events.
async function fakePlayback(page: Page) {
  await page.addInitScript(() => {
    const playing = new WeakSet<HTMLMediaElement>();
    Object.defineProperty(HTMLMediaElement.prototype, 'paused', {
      get(this: HTMLMediaElement) {
        return !playing.has(this);
      },
    });
    HTMLMediaElement.prototype.play = async function (this: HTMLMediaElement) {
      playing.add(this);
      this.dispatchEvent(new Event('play'));
    };
    HTMLMediaElement.prototype.pause = function (this: HTMLMediaElement) {
      if (!playing.delete(this)) return;
      queueMicrotask(() => this.dispatchEvent(new Event('pause'))); // queued, as a real pause event is
    };
  });
}

// Steam's CDN under the `cdn-media` state: each image an SVG of the size its URL names (a 600×338 thumbnail, a
// 1920×1080 screenshot), as Steam's are; `hold(pattern)` keeps the matching ones back until released.
async function steamCdn(page: Page) {
  const held: { pattern: RegExp; released: Promise<void> }[] = [];
  await page.context().route(/^https:\/\/(cdn|shared)\.akamai\.steamstatic\.com\//, async (route) => {
    const url = route.request().url();
    await held.find((h) => h.pattern.test(url))?.released;
    const [, w, h] = /\.(\d+)x(\d+)\.jpg/.exec(url) ?? [, '460', '215'];
    const body = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><rect width="100%" height="100%" fill="#456"/></svg>`;
    await route.fulfill({ contentType: 'image/svg+xml', body }).catch(() => {}); // the page may be gone by then
  });
  return {
    hold(pattern: RegExp) {
      let release!: () => void;
      held.push({ pattern, released: new Promise<void>((resolve) => (release = resolve)) });
      page.once('close', release);
      return release;
    },
  };
}

// Serves the Steam images matching `pattern` as a w×h picture, whatever their URL says, once released.
async function steamImageAs(page: Page, pattern: RegExp, w: number, h: number) {
  let release!: () => void;
  const released = new Promise<void>((resolve) => (release = resolve));
  page.once('close', release);
  await page.route(pattern, async (route) => {
    await released;
    const body = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><rect width="100%" height="100%" fill="#456"/></svg>`;
    await route.fulfill({ contentType: 'image/svg+xml', body }).catch(() => {}); // the page may be gone by then
  });
  return release;
}

// Every `src` the lightbox's picture is given from now on.
async function recordLbSrcs(page: Page) {
  await page.locator('#screenshot-lightbox .lb-img').evaluate((img: HTMLImageElement) => {
    const w = window as Window & { srcs?: string[] };
    w.srcs = [];
    const src = Object.getOwnPropertyDescriptor(HTMLImageElement.prototype, 'src')!;
    Object.defineProperty(img, 'src', { get: src.get, set: (v: string) => (w.srcs!.push(v), src.set!.call(img, v)) });
  });
  return () => page.evaluate(() => (window as Window & { srcs?: string[] }).srcs);
}

// The `src` and computed opacity the lightbox's picture has as each slide starts on it, from now on.
async function recordLbEnters(page: Page) {
  await page.locator('#screenshot-lightbox .lb-img').evaluate((img: HTMLImageElement) => {
    const w = window as Window & { enters?: { src: string | null; opacity: string }[] };
    w.enters = [];
    const cls = Object.getOwnPropertyDescriptor(Element.prototype, 'className')!;
    Object.defineProperty(img, 'className', {
      get: cls.get,
      set: (v: string) => {
        cls.set!.call(img, v);
        if (/lb-anim-/.test(v))
          w.enters!.push({ src: img.getAttribute('src'), opacity: getComputedStyle(img).opacity });
      },
    });
  });
  return () => page.evaluate(() => (window as Window & { enters?: { src: string | null; opacity: string }[] }).enters);
}

const lbSize = (el: Locator) =>
  el.evaluate((e) => {
    const r = e.getBoundingClientRect();
    return [Math.round(r.width), Math.round(r.height)];
  });

test("F1 edge: the banner's frame takes a banner's shape while it loads", async ({ page }) => {
  await mockApi(page, { states: ['cdn-media'] });
  const cdn = await steamCdn(page);
  cdn.hold(/\/1145360\/header\.jpg/);
  await page.clock.install();
  await page.goto('/game/1145360?shot=s1');
  const img = page.locator('#screenshot-lightbox .lb-img');
  await expect(img).toHaveAttribute('src', /ss_1\.1920x1080/);
  await page.clock.pauseAt(Date.now() + 60_000);

  await page.keyboard.press('ArrowLeft');
  await expect(page.locator('.lb-counter-n')).toHaveText('1 / 7');
  const frame = page.locator('#screenshot-lightbox .lb-frame');
  await expect(frame).toBeVisible();
  const [w, h] = await lbSize(frame);
  expect(w / h).toBeCloseTo(460 / 215, 1);
});

test('F1 edge: opening on a picture still loading shows its frame', async ({ page }) => {
  await mockApi(page, { states: ['cdn-media'] });
  const cdn = await steamCdn(page);
  cdn.hold(/\/1145360\/ss_1\./);
  await page.goto('/game/1145360?shot=s1');
  await expect(page.locator('.lb-counter-n')).toHaveText('2 / 7');
  await expect(page.locator('#screenshot-lightbox .lb-frame')).toBeVisible();
  await expect(page.locator('#screenshot-lightbox .lb-img')).not.toHaveAttribute('src');
});

test('F1 edge: a picture that fails leaves its frame for the error, not an empty box under it', async ({ page }) => {
  await mockApi(page, { states: ['cdn-media'] });
  await steamCdn(page);
  await page.route(/\/1145360\/ss_2\.600x338/, (route) => route.abort());
  let failFull!: () => void;
  const fullFails = new Promise<void>((resolve) => (failFull = resolve));
  page.once('close', failFull);
  await page.route(/\/1145360\/ss_2\.1920x1080/, async (route) => {
    await fullFails;
    await route.abort().catch(() => {}); // the page may be gone by then
  });
  await page.goto('/game/1145360?shot=s1');
  const img = page.locator('#screenshot-lightbox .lb-img');
  await expect(img).toHaveAttribute('src', /ss_1\.1920x1080/);
  const thumbFailed = page.waitForEvent('requestfailed', (r) => /ss_2\.600x338/.test(r.url()));

  await page.keyboard.press('ArrowRight');
  await expect(page.locator('.lb-counter-n')).toHaveText('3 / 7');
  await thumbFailed;
  const frame = page.locator('#screenshot-lightbox .lb-frame');
  await expect(frame).toBeVisible(); // the thumbnail's failure leaves it
  failFull();
  await expect(page.locator('.lb-error')).toBeVisible();
  await expect(frame).toBeHidden();
});

test('F1 edge: a lightbox closed on a frame leaves no frame behind', async ({ page }) => {
  await mockApi(page, { states: ['cdn-media'] });
  const cdn = await steamCdn(page);
  cdn.hold(/\/1145360\/ss_1\./);
  await page.goto('/game/1145360?shot=s1');
  const frame = page.locator('#screenshot-lightbox .lb-frame');
  await expect(frame).toBeVisible();
  await page.locator('#screenshot-lightbox').evaluate((d: HTMLDialogElement) => d.close());
  await expect(page.locator('#screenshot-lightbox')).toBeHidden();
  expect(await frame.evaluate((el) => el.style.display)).toBe('none');
});

test("F1 edge: the neighbours' thumbnails wait for the shown full image, not competing with it", async ({ page }) => {
  await mockApi(page, { states: ['cdn-media'] });
  const cdn = await steamCdn(page);
  const releaseFull = cdn.hold(/\/1145360\/ss_1\.1920x1080/);
  await page.clock.install();
  await page.goto('/game/1145360?shot=s1');
  const img = page.locator('#screenshot-lightbox .lb-img');
  await expect(img).toHaveAttribute('src', /ss_1\.600x338/);
  await page.clock.pauseAt(Date.now() + 60_000);
  await page.clock.runFor(300);
  const thumbs = page.locator('#screenshot-lightbox .lb-preload[data-src*=".600x338"]');
  await expect(thumbs).toHaveCount(0);
  releaseFull();
  await expect(img).toHaveAttribute('src', /ss_1\.1920x1080/);
  await page.clock.runFor(100);
  await expect(thumbs).toHaveCount(1); // shot 2's: the banner has none of its own
});

test("F1 edge: the banner's frame is the box a 920×430 banner takes", async ({ page }) => {
  await mockApi(page, { states: ['cdn-media'] });
  await steamCdn(page);
  const releaseBanner = await steamImageAs(page, /\/1145360\/header\.jpg/, 920, 430);
  await page.goto('/game/1145360?shot=s1');
  const img = page.locator('#screenshot-lightbox .lb-img');
  await expect(img).toHaveAttribute('src', /ss_1\.1920x1080/);

  await page.keyboard.press('ArrowLeft');
  await expect(page.locator('.lb-counter-n')).toHaveText('1 / 7');
  const frame = page.locator('#screenshot-lightbox .lb-frame');
  await expect(frame).toBeVisible();
  const box = await lbSize(frame);
  releaseBanner();
  await expect
    .poll(() => img.evaluate((el: HTMLImageElement) => /header/.test(el.src) && el.complete && el.naturalWidth > 0))
    .toBe(true);
  expect(await lbSize(img)).toEqual(box);
});

test("F1 edge: a step onto a preloaded neighbour's thumbnail slides in with it from the first frame", async ({
  page,
}) => {
  await mockApi(page, { states: ['cdn-media'] });
  const cdn = await steamCdn(page);
  cdn.hold(/\/1145360\/ss_2\.1920x1080/); // its preload too, so the step lands on its thumbnail
  await page.clock.install();
  await page.goto('/game/1145360?shot=s1');
  const img = page.locator('#screenshot-lightbox .lb-img');
  await expect(img).toHaveAttribute('src', /ss_1\.1920x1080/); // the neighbours' thumbnails wait for it
  await page.clock.runFor(100); // LB_RAPID_MS: and a held key's pace
  const next = page.locator('.lb-preload[data-src*="ss_2.600x338"]');
  await expect.poll(() => next.evaluate((el: HTMLImageElement) => el.complete && el.naturalWidth > 0)).toBe(true);
  await page.clock.pauseAt(Date.now() + 60_000);
  const enters = await recordLbEnters(page);

  await page.keyboard.press('ArrowRight');
  await expect(page.locator('.lb-counter-n')).toHaveText('3 / 7');
  // Shown at once, not faded in: it was there before the slide.
  expect((await enters())![0]).toEqual({ src: expect.stringMatching(/ss_2\.600x338/), opacity: '1' });
});

test('F1 edge: within a burst of steps the lightbox swaps each picture in place, without restarting a slide', async ({
  page,
}) => {
  await mockApi(page, { states: ['cdn-media'] });
  await steamCdn(page);
  await page.clock.install();
  await page.goto('/game/1145360?shot=s1');
  const img = page.locator('#screenshot-lightbox .lb-img');
  await expect(img).toHaveAttribute('src', /ss_1\.1920x1080/);
  await page.clock.pauseAt(Date.now() + 60_000);
  await img.evaluate((el) => {
    const w = window as Window & { lbMoves?: string[] };
    w.lbMoves = [];
    new MutationObserver((records) => {
      for (const r of records) {
        if (r.type === 'attributes') w.lbMoves!.push(el.className);
        for (const n of r.addedNodes)
          if ((n as Element).classList?.contains('lb-ghost'))
            w.lbMoves!.push((n as Element).nextElementSibling === el ? 'ghost' : 'ghost over the picture');
      }
    }).observe(el.parentElement!, { attributeFilter: ['class'], childList: true, subtree: true });
  });
  const moves = () => page.evaluate(() => (window as Window & { lbMoves?: string[] }).lbMoves!.splice(0));

  await page.keyboard.press('ArrowRight'); // a lone step slides
  await expect(img).toHaveAttribute('src', /ss_2\./);
  // The picture stepped from stays under the one coming in, never dimming the screen between them.
  expect(await moves()).toEqual(expect.arrayContaining(['ghost', 'lb-img lb-anim-right']));
  for (const shot of [3, 4]) {
    await page.clock.runFor(150); // quick taps: within the burst, slower than a held key
    await page.keyboard.press('ArrowRight');
    await expect(img).toHaveAttribute('src', new RegExp(`ss_${shot}\\.`));
  }
  expect(await moves()).not.toEqual(expect.arrayContaining([expect.stringMatching(/ghost|lb-anim/)]));
});

test('F1 edge: a burst of lightbox steps fetches the full image only where it stops', async ({ page }) => {
  await mockApi(page, { states: ['cdn-media'] });
  await steamCdn(page);
  const fulls: string[] = [];
  page.on('request', (r) => /\.1920x1080\./.test(r.url()) && fulls.push(r.url().replace(/.*\/apps\//, '')));
  await page.clock.install();
  await page.goto('/game/1145360?shot=s1');
  const img = page.locator('#screenshot-lightbox .lb-img');
  await expect(img).toHaveAttribute('src', /ss_1\.1920x1080/);
  await expect.poll(() => fulls).toContain('1145360/ss_2.1920x1080.jpg'); // the neighbour's preload
  await page.clock.pauseAt(Date.now() + 60_000);
  fulls.length = 0;

  for (const shot of [2, 3, 4]) {
    if (shot > 2) await page.clock.runFor(150); // quick taps: within the burst, slower than a held key
    await page.keyboard.press('ArrowRight');
    await expect(img).toHaveAttribute('src', new RegExp(`ss_${shot}\\.`));
  }
  expect(fulls).toEqual([]); // shot 2's was in already; 3 and 4 not yet
  await page.clock.runFor(1000); // the burst settles on shot 4
  await expect(img).toHaveAttribute('src', /ss_4\.1920x1080/);
  expect(fulls[0]).toBe('1145360/ss_4.1920x1080.jpg'); // then, shown, its neighbours'
});

test('F1 edge: a held lightbox key fetches no thumbnail for the items it passes', async ({ page }) => {
  await mockApi(page, { states: ['cdn-media'] });
  await steamCdn(page);
  const thumbs: string[] = [];
  page.on('request', (r) => /\.600x338\./.test(r.url()) && thumbs.push(r.url().replace(/.*\/apps\//, '')));
  await page.clock.install();
  await page.goto('/game/1145360?shot=s1');
  const img = page.locator('#screenshot-lightbox .lb-img');
  await expect(img).toHaveAttribute('src', /ss_1\.1920x1080/);
  await page.clock.pauseAt(Date.now() + 60_000);

  for (const shot of [2, 3, 4]) {
    await page.keyboard.press('ArrowRight');
    await expect(page.locator('.lb-counter-n')).toHaveText(`${shot + 1} / 7`);
    if (shot > 2) {
      // Each step swaps to its own frame in place: no picture of an item passed, no slide restarting.
      await expect(img).not.toHaveAttribute('src');
      await expect(page.locator('#screenshot-lightbox .lb-frame')).toBeVisible();
      await expect(page.locator('#screenshot-lightbox .lb-frame')).not.toHaveClass(/lb-anim-/);
      await expect(page.locator('.lb-ghost')).toHaveCount(0);
    }
    await page.clock.runFor(33); // a key's repeat rate
  }
  // Neither the lightbox nor the panel behind; shot 4's neighbours are preloaded once it shows.
  expect(thumbs).not.toContainEqual(expect.stringMatching(/ss_3\./));
  await page.clock.runFor(1000);
  await expect(img).toHaveAttribute('src', /ss_4\.1920x1080/);
  expect(thumbs).toContain('1145360/ss_4.600x338.jpg');
});

test('F1 edge: stepping onto a preloaded screenshot shows it at once, not its thumbnail first', async ({ page }) => {
  await mockApi(page, { states: ['slow-media'] }); // a screenshot's thumbnail and full image apart
  await page.goto('/game/1145360?shot=s1');
  const next = page.locator('.lb-preload[data-src*="Screenshot%202.svg?full"]');
  // Its fetch starts once shot 1 has loaded, so two slow-media delays queue behind the page load.
  await expect
    .poll(() => next.evaluate((el: HTMLImageElement) => el.complete && el.naturalWidth > 0), { timeout: 15_000 })
    .toBe(true);
  await page.locator('#screenshot-lightbox .lb-img').evaluate((img: HTMLImageElement) => {
    const w = window as Window & { srcs?: string[] };
    w.srcs = [];
    const src = Object.getOwnPropertyDescriptor(HTMLImageElement.prototype, 'src')!;
    Object.defineProperty(img, 'src', { get: src.get, set: (v: string) => (w.srcs!.push(v), src.set!.call(img, v)) });
  });
  await page.keyboard.press('ArrowRight');
  await expect(page.locator('#screenshot-lightbox .lb-img')).toHaveAttribute('src', /Screenshot%202\.svg\?full/);
  expect(await page.evaluate(() => (window as Window & { srcs?: string[] }).srcs)).toEqual([
    expect.stringMatching(/Screenshot%202\.svg\?full/),
  ]);
});

test("F1 edge: a screenshot that loads but won't decode ahead still shows", async ({ page }) => {
  await page.addInitScript(() => {
    HTMLImageElement.prototype.decode = function (this: HTMLImageElement) {
      return new Promise((_, reject) =>
        this.addEventListener('load', () => reject(new DOMException('', 'EncodingError')), { once: true }),
      );
    };
  });
  await mockApi(page, { states: ['slow-media'] }); // not in memory yet: it waits for the decode
  await page.goto('/game/1145360?shot=s1');
  await expect(page.locator('#screenshot-lightbox .lb-img')).toHaveAttribute('src', /Screenshot%201\.svg\?full/);
  await expect(page.locator('#screenshot-lightbox .lb-img')).toHaveCSS('opacity', '1');
  await expect(page.locator('.lb-error')).toBeHidden();
});

test('F1 edge: the panel behind the lightbox follows its steps unrendered, and is scrolled to them on close', async ({
  page,
}) => {
  await page.addInitScript(() => {
    const w = window as Window & { filmScrolls?: number };
    w.filmScrolls = 0;
    const scroll = Element.prototype.scrollIntoView;
    Element.prototype.scrollIntoView = function (this: Element, ...args) {
      if (this.closest('#panel-hero')) w.filmScrolls!++;
      return scroll.apply(this, args);
    };
  });
  await asPlayer(page, ALICE, { recentGames: [620, 1145360, 892970] });
  await page.goto('/game/1145360?shot=s1');
  const panel = page.locator('#game-panel');
  await expect(page.locator('.lb-caption-text')).toHaveText('Hades');
  await expect(panel).toHaveCSS('content-visibility', 'hidden');
  const filmScrolls = () => page.evaluate(() => (window as Window & { filmScrolls?: number }).filmScrolls);
  await page.evaluate(() => ((window as Window & { filmScrolls?: number }).filmScrolls = 0));
  await page.keyboard.press('ArrowRight');
  await expect(page.locator('.lb-status')).toContainText('Screenshot 2 of 3');
  await page.keyboard.press('ArrowDown');
  await expect(page.locator('#panel-title')).toHaveText('Valheim'); // the panel did follow
  await page.keyboard.press('ArrowUp'); // back to a game with a filmstrip
  await expect(page.locator('#panel-title')).toHaveText('Hades');
  expect(await filmScrolls()).toBe(0);

  await page.keyboard.press('Escape');
  await expect(page.locator('#screenshot-lightbox')).toBeHidden();
  await expect(panel).not.toHaveCSS('content-visibility', 'hidden');
  await expect.poll(filmScrolls).toBeGreaterThan(0);
});

test(
  "F1 edge: the lightbox preloads a screenshot's neighbours only once it is in, or has failed",
  { tag: '@any-width' },
  async ({ page }) => {
    await mockApi(page, { states: ['slow-media'] }); // its images by URL, so one can be held
    const shown = await gate(page, '**/Screenshot%201.svg?full**');
    await page.goto('/game/1145360?shot=s1');
    await shown.requested;
    // Full images and posters, not counting the neighbours' thumbnails that go with them.
    const preloads = page.locator('#screenshot-lightbox .lb-preload:not([data-src$="?thumb"])');
    await expect(page.locator('.lb-status')).toContainText('Screenshot 1 of 3');
    expect(await preloads.count()).toBe(0); // not competing with the one awaited
    shown.release();
    await expect(page.locator('#screenshot-lightbox .lb-img')).toHaveAttribute('src', /Screenshot%201\.svg\?full/);
    await expect(preloads).toHaveCount(2);

    // A failed one doesn't hold its neighbours back.
    await page.route('**/Screenshot%203.svg?full**', (route) => route.fulfill({ status: 404 }));
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('ArrowRight');
    await expect(page.locator('.lb-status')).toContainText('Screenshot 3 of 3');
    await expect(page.locator('.lb-error')).toBeVisible();
    await expect(preloads).toHaveCount(2);
    await expect(page.locator('#screenshot-lightbox .lb-preload[data-src*="Screenshot%202.svg?full"]')).toHaveCount(1);
  },
);

test(
  'F1 edge: stepping games in the lightbox on Recently Looked Up shows the game stepped to',
  { tag: '@any-width' },
  async ({ page }) => {
    await asPlayer(page, ALICE, { recentGames: [620, 1145360, 892970] });
    await page.goto('/game/1145360?shot=s1');
    await expect(page.locator('.lb-caption-text')).toHaveText('Hades');
    await page.keyboard.press('ArrowDown');
    await expect(page.locator('.lb-caption-text')).toHaveText('Valheim');
    await expect(page.locator('#panel-title')).toHaveText('Valheim');
    await expect(page).toHaveURL(/\/game\/892970\?shot=banner$/);
    await expect(page.locator('#screenshot-lightbox')).toContainText('game 3 / 3');
    expect(
      await page.evaluate(() => document.getElementById('screenshot-lightbox')!.contains(document.activeElement)),
    ).toBe(true);
    await page.keyboard.press('ArrowUp');
    await page.keyboard.press('ArrowUp');
    await expect(page.locator('.lb-caption-text')).toHaveText('Portal 2');
  },
);

for (const [route, next] of [
  ['/lists/owned?game=1145360', { name: 'Terraria', url: /\/lists\/owned\?game=105600$/ }],
  ['/game/1145360', { name: 'Valheim', url: /\/game\/892970$/ }],
] as const) {
  test(
    `F1 edge: closing the lightbox after stepping games keeps the game stepped to (${route.split('/')[1]})`,
    { tag: '@any-width' },
    async ({ page }) => {
      await asPlayer(page, ALICE, { recentGames: [620, 1145360, 892970] });
      await page.goto(route);
      for (const close of ['button', 'back'] as const) {
        await page.getByRole('link', { name: 'Open in lightbox' }).click();
        await page.keyboard.press(close === 'button' ? 'ArrowDown' : 'ArrowUp');
        await expect(page.locator('#panel-title')).toHaveText(close === 'button' ? next.name : 'Hades');
        if (close === 'button') {
          await reachForControls(page);
          await page.getByRole('button', { name: 'Close lightbox' }).click();
        } else await page.goBack();
        await expect(page.locator('#screenshot-lightbox')).not.toHaveAttribute('open');
        await expect(page.locator('#panel-title')).toHaveText(close === 'button' ? next.name : 'Hades');
        if (close === 'button') await expect(page).toHaveURL(next.url);
        else await expect(page).toHaveURL(new RegExp(`${route.replace('?', '\\?')}$`));
      }
    },
  );
}

test(
  'F1 edge: closing the lightbox leaves the panel on the last item looked at',
  { tag: '@any-width' },
  async ({ page }) => {
    await asPlayer(page, ALICE);
    await page.goto('/lists/owned?game=1145360');
    await page.getByRole('link', { name: 'Open in lightbox' }).click();
    await page.getByRole('button', { name: 'Next screenshot' }).click();
    await page.getByRole('button', { name: 'Next screenshot' }).click();
    await expect(page.locator('.lb-status')).toContainText('Screenshot 1 of 3');
    await page.getByRole('button', { name: 'Close lightbox' }).click();
    await expect(page.locator('.panel-film-item[aria-current="true"]')).toHaveAccessibleName('Screenshot 1 of 3');
  },
);

test(
  "F1 edge: the panel's thumbnails are named as the lightbox counts them",
  { tag: '@any-width' },
  async ({ page }) => {
    await asPlayer(page, ALICE);
    await page.goto('/lists/owned?game=1145360');
    const names = () => page.locator('.panel-film-item').evaluateAll((items) => items.map((e) => e.ariaLabel));
    await expect
      .poll(names)
      .toEqual(['Cover', 'Trailer 1 of 1', 'Screenshot 1 of 3', 'Screenshot 2 of 3', 'Screenshot 3 of 3']);
  },
);

test("F1 edge: the panel's hero never shows the previous item while the next one loads", async ({ page }) => {
  await mockApi(page, { states: ['slow-media'] });
  await asPlayer(page, ALICE);
  await page.goto('/lists/owned?game=1145360');
  const main = page.locator('#panel-hero .panel-hero-main');
  const img = main.locator('.panel-hero-img');
  await expect(img).not.toHaveClass(/loading/); // the cover, loaded
  await page.getByRole('button', { name: 'Next', exact: true }).click();
  await page.getByRole('button', { name: 'Next', exact: true }).click();
  // Screenshot 1's full image is on its way: the cover/trailer is hidden, its thumbnail stands in.
  await expect(img).toHaveAttribute('src', /Screenshot%201\.svg\?full/);
  await expect(img).toHaveClass(/loading/);
  await expect(img).toHaveCSS('opacity', '0');
  await expect(main).toHaveAttribute('style', /Screenshot%201\.svg\?thumb/);
  await expect(img).not.toHaveClass(/loading/);

  // Another game: its title doesn't sit over this game's picture.
  await page.getByRole('link', { name: 'Next game' }).click();
  await expect(page.locator('#panel-title')).not.toHaveText('Hades');
  await expect(img).toHaveCSS('opacity', '0');
  await expect(img).not.toHaveClass(/loading/);
  await expect(img).toHaveCSS('opacity', '1');
});

test("F1 edge: a broken hero cover shows the row's capsule, not the browser's broken image", async ({ page }) => {
  await page.route('**/steam/apps/1145360/header.jpg', (route) => route.fulfill({ status: 404 }));
  await page.route('**/capsule_231x87.jpg', (route) =>
    route.fulfill({
      contentType: 'image/svg+xml',
      body: '<svg xmlns="http://www.w3.org/2000/svg" width="231" height="87"><rect width="231" height="87" fill="#d22"/></svg>',
    }),
  );
  await asPlayer(page, ALICE);
  await page.goto('/lists/owned?game=1145360');
  const main = page.locator('#panel-hero .panel-hero-main');
  await expect(main.locator('.panel-hero-img')).toHaveClass(/panel-hero-img--broken/);
  await expect(main.locator('.panel-hero-img')).toBeHidden();
  await expect(main.locator('.panel-hero-fallback-img')).toHaveAttribute('src', /capsule_231x87\.jpg/);
  await expect(main.locator('.panel-hero-fallback-img')).toBeVisible();
});

test("F1 edge: a broken hero cover whose capsule fails too shows the game's name", async ({ page }) => {
  await page.route('**/steamstatic.com/**', (route) => route.fulfill({ status: 404 }));
  await asPlayer(page, ALICE);
  await page.goto('/lists/owned?game=1145360');
  const main = page.locator('#panel-hero .panel-hero-main');
  await expect(main.locator('.panel-hero-img')).toHaveClass(/panel-hero-img--broken/);
  await expect(main.locator('.panel-hero-img')).toBeHidden();
  await expect(main.locator('.panel-hero-fallback-img')).toHaveCount(0);
  await expect(main.locator('.panel-hero-fallback')).toHaveText('Hades');
  await expect(main.locator('.panel-hero-fallback')).toBeVisible();
});

test(
  'F1 edge: a slow screenshot shows its thumbnail and a spinner until it has loaded',
  { tag: '@any-width' },
  async ({ page }) => {
    await mockApi(page, { states: ['slow-media'] });
    const full = await gate(page, '**/Screenshot%201.svg?full**'); // after its thumbnail, wherever that comes from
    await asPlayer(page, ALICE);
    await page.goto('/lists/owned?game=1145360');
    // The panel's filmstrip (desktop) has the thumbnails by the time the full image is asked for.
    await expect
      .poll(() =>
        page.locator('.panel-film-thumb').evaluateAll((imgs) => imgs.every((i) => (i as HTMLImageElement).complete)),
      )
      .toBe(true);
    await page.getByRole('link', { name: 'Open in lightbox' }).click();
    await page.keyboard.press('ArrowRight'); // past the trailer
    await page.keyboard.press('ArrowRight');
    const lb = page.locator('#screenshot-lightbox');
    const img = lb.locator('.lb-img');
    await expect(lb.locator('.lb-status')).toContainText('Screenshot 1 of 3');
    await expect(lb).toHaveClass(/lb--loading/);
    await expect(img).toHaveAttribute('src', /Screenshot%201\.svg\?thumb/);
    full.release();
    await expect(img).toHaveAttribute('src', /Screenshot%201\.svg\?full/);
    await expect(lb).not.toHaveClass(/lb--loading/);
  },
);

test(
  "F1 edge: a lightbox Retry that lands after a step doesn't paint over the shot stepped to",
  { tag: '@any-width' },
  async ({ page }) => {
    await mockApi(page, { states: ['slow-media'] });
    // Screenshot 1's full image fails; its retry answers only after the viewer has moved on.
    let retried!: () => void;
    const retryDone = new Promise<void>((resolve) => (retried = resolve));
    await page.route(/Screenshot%201\.svg\?full/, async (route) => {
      if (!route.request().url().includes('_retry=')) return route.abort();
      await new Promise((resolve) => setTimeout(resolve, 3000));
      await route.fulfill({ contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg"/>' });
      retried();
    });
    await asPlayer(page, ALICE);
    await page.clock.install();
    await page.goto('/lists/owned?game=1145360&shot=s1');
    const lb = page.locator('#screenshot-lightbox');
    const img = lb.locator('.lb-img');
    await page.getByRole('button', { name: 'Retry' }).click();
    await page.getByRole('button', { name: 'Next screenshot' }).click();
    await expect(lb.locator('.lb-status')).toContainText('Screenshot 2 of 3');
    await expect(img).toHaveAttribute('src', /Screenshot%202\.svg\?full/);
    await retryDone;
    await page.clock.runFor(300); // the stale onload's turn
    await expect(img).toHaveAttribute('src', /Screenshot%202\.svg\?full/);
  },
);

test('F1 edge: a screenshot shown below its size zooms from a visible button, or Z', async ({ page }) => {
  await page.clock.install();
  // Paused, the 3 s idle never hides the controls the steps below click, however long load stretches them.
  await page.clock.pauseAt(Date.now() + 1000);
  await asPlayer(page, ALICE);
  await page.goto('/lists/owned?game=1145360&shot=s1');
  const zoom = page.getByRole('button', { name: 'Zoom', exact: true });
  const img = page.locator('#screenshot-lightbox .lb-img');
  // The fixture screenshots are 1280×720: at full size on a large screen, zooming would only enlarge pixels.
  await page.setViewportSize({ width: 1600, height: 1000 });
  await expect(page.locator('#screenshot-lightbox')).not.toHaveClass(/lb--loading/);
  await expect(zoom).toBeHidden();
  await page.setViewportSize({ width: 800, height: 600 });
  await zoom.click();
  await expect(zoom).toHaveAttribute('aria-pressed', 'true');
  await expect(img).toHaveAttribute('style', /scale\(2\)/);
  await page.keyboard.press('z');
  await expect(zoom).toHaveAttribute('aria-pressed', 'false');
  await expect(img).not.toHaveAttribute('style', /scale/);
  // Nothing to zoom on a trailer.
  await page.getByRole('button', { name: 'Previous screenshot' }).click();
  await expect(zoom).toBeHidden();
});

test('F1 edge: stepping media leaves hidden controls hidden, flashing only the counter', async ({ page }) => {
  await page.clock.install();
  await asPlayer(page, ALICE);
  await page.goto('/lists/owned?game=1145360&shot=s1');
  const lb = page.locator('#screenshot-lightbox');
  await page.clock.runFor(3500);
  await expect(lb).toHaveClass(/lb-idle/);
  await page.keyboard.press('ArrowRight');
  await expect(page.locator('.lb-status')).toContainText('Screenshot 2 of 3');
  // Read once: a retrying assertion would just wait out the idle timer (the clock keeps running).
  expect(await lb.getAttribute('class')).toMatch(/lb-idle/);
  await expect(page.locator('.lb-counter')).toHaveCSS('opacity', '1');
  await page.clock.runFor(2000);
  await expect(page.locator('.lb-counter')).toHaveCSS('opacity', '0');
  // Tab brings the chrome back, so the focused control is never invisible.
  await page.keyboard.press('Tab');
  await expect(lb).not.toHaveClass(/lb-idle/);
});

test(
  'F1 edge: after ↓ finds no game to step to, → still slides the next screenshot in sideways',
  { tag: '@any-width' },
  async ({ page }) => {
    await asPlayer(page, ALICE);
    await page.goto('/lists/wishlist?game=1145360&shot=s1'); // Hades: not on the wishlist, so no game to step to
    await expect(page.locator('.lb-status')).toContainText('Screenshot 1 of 3');
    await page.locator('#screenshot-lightbox .lb-img').evaluate((img) => {
      const w = window as unknown as { lbAnims: string[] };
      w.lbAnims = [];
      new MutationObserver(() => w.lbAnims.push(img.className)).observe(img, { attributeFilter: ['class'] });
    });
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('ArrowRight');
    await expect(page.locator('.lb-status')).toContainText('Screenshot 2 of 3');
    const anims = await page.evaluate(() => (window as unknown as { lbAnims: string[] }).lbAnims);
    expect(anims).toContain('lb-img lb-anim-right');
  },
);

test('F1 edge: the lightbox leaves Ctrl/⌘/Alt shortcuts to the browser', { tag: '@any-width' }, async ({ page }) => {
  await asPlayer(page, ALICE);
  await page.goto('/lists/owned?game=1145360&shot=s1');
  await expect(page.locator('.lb-status')).toContainText('Screenshot 1 of 3');
  await page.evaluate(() => {
    const w = window as unknown as { taken: string[] };
    w.taken = [];
    addEventListener('keydown', (e) => e.defaultPrevented && w.taken.push(e.key));
  });
  for (const key of ['Control+r', 'Control+f', 'Meta+ArrowRight', 'Alt+ArrowDown', 'Control+z']) {
    await page.keyboard.press(key);
  }
  expect(await page.evaluate(() => (window as unknown as { taken: string[] }).taken)).toEqual([]);
  await expect(page.locator('.lb-caption-text')).toHaveText('Hades');
  await expect(page.locator('.lb-status')).toContainText('Screenshot 1 of 3');
});

test(
  'M2 edge: stepping back to a game just left in the lightbox lands where it was left',
  { tag: '@any-width' },
  async ({ page }) => {
    await asPlayer(page, ALICE);
    await page.goto('/lists/owned?game=1145360&shot=s1');
    await expect(page.locator('.lb-status')).toContainText('Screenshot 1 of 3');
    await page.keyboard.press('ArrowRight');
    await expect(page.locator('.lb-status')).toContainText('Screenshot 2 of 3');
    await page.keyboard.press('ArrowDown');
    await expect(page.locator('.lb-caption-text')).not.toHaveText('Hades');
    await page.keyboard.press('ArrowUp');
    await expect(page.locator('.lb-caption-text')).toHaveText('Hades');
    await expect(page.locator('.lb-status')).toContainText('Screenshot 2 of 3');
  },
);

// Terraria (Hades' ↓ neighbour on /lists/owned) shows only its banner until its held media are released.
const holdTerrariaMedia = (page: Page) => gate(page, '**/api/game-meta/105600');

// The panel's Refresh details sits behind the lightbox; clicked there, it refreshes the game the lightbox shows.
const refreshBehindLightbox = (page: Page) => page.locator('.btn--sm-refresh').evaluate((b: HTMLElement) => b.click());

test("F1 edge: a game's media landing under its banner keeps the banner until the first one is in, briefly", async ({
  page,
}) => {
  await asPlayer(page, ALICE);
  await mockApi(page, { states: ['cdn-media'] });
  const cdn = await steamCdn(page);
  cdn.hold(/\/105600\/ss_1\./);
  const terrariaMedia = await holdTerrariaMedia(page);
  await page.clock.install();
  await page.goto('/lists/owned?game=1145360&shot=s1');
  const img = page.locator('#screenshot-lightbox .lb-img');
  await expect(img).toHaveAttribute('src', /1145360\/ss_1\.1920x1080/);
  await page.keyboard.press('ArrowDown');
  await expect(page.locator('.lb-caption-text')).toHaveText('Terraria');
  await expect(img).toHaveAttribute('src', /105600\/header\.jpg/);
  await page.clock.pauseAt(Date.now() + 60_000);

  terrariaMedia.release();
  await expect(page.locator('.lb-counter-n')).toHaveText('2 / 7');
  // Not a step: the banner stays for the screenshot's own, up to LB_KEEP_MAX_MS.
  await expect(img).toHaveAttribute('src', /105600\/header\.jpg/);
  await page.clock.runFor(150);
  await expect(img).not.toHaveAttribute('src');
  await expect(page.locator('#screenshot-lightbox .lb-frame')).toBeVisible();
});

test(
  "F1 edge: a banner shown while a game's media streams isn't where paging back to it lands",
  { tag: '@any-width' },
  async ({ page }) => {
    await asPlayer(page, ALICE);
    const terrariaMedia = await holdTerrariaMedia(page);
    await page.goto('/lists/owned?game=1145360&shot=s1');
    const counter = page.locator('.lb-status');
    const name = page.locator('.lb-caption-text');
    await expect(counter).toContainText('Screenshot 1 of 3');
    await page.keyboard.press('ArrowRight');
    await expect(counter).toContainText('Screenshot 2 of 3');
    await page.keyboard.press('ArrowDown');
    await expect(name).toHaveText('Terraria');
    await expect(counter).toContainText('Cover');
    await page.keyboard.press('ArrowRight'); // nothing else to step to yet
    await page.keyboard.press('ArrowDown');
    await expect(name).not.toHaveText('Terraria');
    await page.keyboard.press('ArrowUp');
    await expect(name).toHaveText('Terraria');
    terrariaMedia.release();
    await expect(counter).toContainText('Screenshot 1 of 2');
  },
);

test(
  'F1 edge: paging back to a game whose media is still loading lands where it was left once it loads',
  { tag: '@any-width' },
  async ({ page }) => {
    let media = true;
    await asPlayer(page, ALICE);
    const terrariaMedia = await holdTerrariaMedia(page);
    await page.route('**/api/game-details/105600?refresh=1', (route) => {
      const req = route.request();
      const full = respond(req.method(), new URL(req.url()), req.postData());
      return route.fulfill(media ? full : { ...full, body: JSON.stringify({ ...JSON.parse(full.body), meta: null }) });
    });
    await page.goto('/lists/owned?game=1145360&shot=s1');
    const counter = page.locator('.lb-status');
    const name = page.locator('.lb-caption-text');
    await expect(counter).toContainText('Screenshot 1 of 3');
    await page.keyboard.press('ArrowDown');
    await expect(name).toHaveText('Terraria');
    terrariaMedia.release();
    await expect(counter).toContainText('Screenshot 1 of 2');
    await page.keyboard.press('ArrowRight');
    await expect(counter).toContainText('Screenshot 2 of 2');
    await page.keyboard.press('ArrowDown');
    await expect(name).not.toHaveText('Terraria');
    await page.keyboard.press('ArrowUp');
    await expect(counter).toContainText('Screenshot 2 of 2');
    // Its media goes away (a refresh the store didn't answer), then comes back.
    media = false;
    await refreshBehindLightbox(page);
    await expect(counter).toContainText('Cover');
    await page.keyboard.press('ArrowDown');
    await expect(name).not.toHaveText('Terraria');
    await page.keyboard.press('ArrowUp');
    await expect(name).toHaveText('Terraria');
    media = true;
    await refreshBehindLightbox(page);
    await expect(counter).toContainText('Screenshot 2 of 2');
  },
);

test(
  'F1 edge: ←/→ on a Cover standing in while the media streams still lets the media replace it',
  { tag: '@any-width' },
  async ({ page }) => {
    await asPlayer(page, ALICE);
    const terrariaMedia = await holdTerrariaMedia(page);
    await page.goto('/lists/owned?game=1145360&shot=s1');
    const counter = page.locator('.lb-status');
    await expect(counter).toContainText('Screenshot 1 of 3');
    await page.keyboard.press('ArrowDown');
    await expect(page.locator('.lb-caption-text')).toHaveText('Terraria');
    await expect(counter).toContainText('Cover');
    await page.keyboard.press('ArrowRight'); // nothing to step to: no pick made
    terrariaMedia.release();
    await expect(counter).toContainText('Screenshot 1 of 2');
  },
);

test(
  'M1 edge: a refresh that shrinks the media on screen still remembers where it was left',
  { tag: '@any-width' },
  async ({ page }) => {
    let shrunk = false;
    await page.route('**/api/game-details/1145360?refresh=1', (route) => {
      const req = route.request();
      const full = respond(req.method(), new URL(req.url()), req.postData());
      const body = JSON.parse(full.body);
      if (shrunk) body.meta.screenshots = body.meta.screenshots.slice(0, 2);
      return route.fulfill({ ...full, body: JSON.stringify(body) });
    });
    await asPlayer(page, ALICE);
    await page.goto('/lists/owned?game=1145360&shot=s3');
    const counter = page.locator('.lb-status');
    await expect(counter).toContainText('Screenshot 3 of 3');
    shrunk = true;
    await refreshBehindLightbox(page);
    await expect(counter).toContainText('Screenshot 2 of 2');
    await page.keyboard.press('ArrowDown');
    await expect(page.locator('.lb-caption-text')).not.toHaveText('Hades');
    await page.keyboard.press('ArrowUp');
    await expect(page.locator('.lb-caption-text')).toHaveText('Hades');
    await expect(counter).toContainText('Screenshot 2 of 2');
  },
);

test("M1 edge: a link's screenshot opens once its game's media are in", { tag: '@any-width' }, async ({ page }) => {
  await asPlayer(page, ALICE);
  const hadesMedia = await gate(page, '**/api/game-meta/1145360');
  await page.goto('/lists/owned?game=1145360&shot=s2');
  await hadesMedia.requested;
  await expect(page.locator('#panel-title')).toHaveText('Hades');
  const lightbox = page.locator('#screenshot-lightbox');
  await expect(lightbox).not.toHaveAttribute('open');
  hadesMedia.release();
  await expect(lightbox.locator('.lb-status')).toContainText('Screenshot 2 of 3');
  await expect(page).toHaveURL(/[?&]shot=s2\b/);
  expect(hadesMedia.count).toBe(1);
});

const MEDIA_FAILED = /Screenshots and trailers: the Steam store didn't answer/;

test("M1 edge: media that don't load leave the Cover, say so, and opening the game again retries", async ({ page }) => {
  await asPlayer(page, ALICE);
  let fail = true;
  await page.route('**/api/game-meta/1145360', (route) =>
    fail ? route.fulfill({ status: 502, json: { error: "Steam store didn't answer" } }) : route.fallback(),
  );
  await page.goto('/lists/owned?game=1145360&shot=s2');
  // The link opens on what there is, and says why.
  const lightbox = page.locator('#screenshot-lightbox');
  await expect(lightbox.locator('.lb-status')).toContainText('Cover');
  await expect(lightbox.locator('.lb-status')).toContainText(MEDIA_FAILED);
  await page.keyboard.press('Escape');
  await expect(lightbox).not.toHaveAttribute('open');
  await expect(page.getByRole('button', { name: 'Screenshot 1 of 3' })).toHaveCount(0);
  const panelLine = page.locator('#panel-hero').getByText(MEDIA_FAILED);
  await expect(panelLine).toBeVisible();
  fail = false;
  await page.getByRole('button', { name: 'Close', exact: true }).click(); // a phone's panel covers the table
  await row(page, 'Hades').getByText('Hades').click();
  await expect(page.getByRole('button', { name: 'Screenshot 1 of 3' })).toBeVisible();
  await expect(panelLine).toHaveCount(0);
});

test("M1 edge: a game whose media load doesn't say they didn't", { tag: '@any-width' }, async ({ page }) => {
  await asPlayer(page, ALICE);
  await page.goto('/lists/owned?game=1145360&shot=s2');
  const lightbox = page.locator('#screenshot-lightbox');
  await expect(lightbox.locator('.lb-status')).toContainText('Screenshot 2 of 3');
  await expect(lightbox.locator('.lb-status')).not.toContainText(MEDIA_FAILED);
  await page.keyboard.press('Home');
  await expect(lightbox.locator('.lb-status')).toContainText('Cover');
  await expect(lightbox.locator('.lb-status')).not.toContainText(MEDIA_FAILED);
  await expect(page.locator('#panel-hero').getByText(MEDIA_FAILED)).toHaveCount(0);
});

test(
  'F1 edge: paging back to a game only passed through lands on the kind being left',
  { tag: '@any-width' },
  async ({ page }) => {
    // Hollow Knight (screenshots), Hades, Terraria (a trailer).
    await asPlayer(page, ALICE, { recentGames: [367520, 1145360, 105600] });
    await page.goto('/game/367520?shot=s1');
    const counter = page.locator('.lb-status');
    const name = page.locator('.lb-caption-text');
    await expect(page.locator('.lb-caption-pos')).toHaveText('game 1 / 3');
    await page.keyboard.press('ArrowDown');
    await expect(name).toHaveText('Hades');
    await expect(counter).toContainText('Screenshot 1 of 3');
    await page.keyboard.press('ArrowDown');
    await expect(name).toHaveText('Terraria');
    await expect(counter).toContainText('Screenshot 1 of 2');
    await page.keyboard.press('ArrowLeft');
    await expect(counter).toContainText('Trailer 1 of 1');
    await page.keyboard.press('ArrowUp');
    await expect(name).toHaveText('Hades');
    await expect(counter).toContainText('Trailer 1 of 1');
  },
);

test('F1 edge: paging games from the Cover keeps showing covers', { tag: '@any-width' }, async ({ page }) => {
  await asPlayer(page, ALICE, { recentGames: [1145360, 105600, 367520] });
  await page.goto('/game/1145360?shot=banner');
  const counter = page.locator('.lb-status');
  const name = page.locator('.lb-caption-text');
  await expect(page.locator('.lb-caption-pos')).toHaveText('game 1 / 3');
  await expect(counter).toContainText('Cover');
  for (const next of ['Terraria', 'Hollow Knight']) {
    await page.keyboard.press('ArrowDown');
    await expect(name).toHaveText(next);
    await expect(counter).toContainText('Cover');
  }
  // Onto a game whose media is still loading: its media arriving doesn't move off the Cover.
  const terrariaMedia = await holdTerrariaMedia(page);
  await page.goto('/lists/owned?game=1145360&shot=banner');
  await expect(counter).toContainText('Cover');
  await page.keyboard.press('ArrowDown');
  await expect(name).toHaveText('Terraria');
  terrariaMedia.release();
  await expect(page.locator('#screenshot-lightbox .lb-next')).toBeEnabled();
  await expect(counter).toContainText('Cover');
});

test(
  'F1 edge: stepping past the last media or game slides back in from the other side',
  { tag: '@any-width' },
  async ({ page }) => {
    await asPlayer(page, ALICE, { recentGames: [620, 1145360, 892970] });
    await page.clock.install();
    await page.goto('/game/1145360?shot=s1');
    await expect(page.locator('.lb-caption-pos')).toHaveText('game 2 / 3');
    await page.clock.pauseAt(Date.now() + 60_000);
    // Each checked step after the last one's burst window (a burst swaps in place).
    const apart = () => page.clock.runFor(1000);
    await page.keyboard.press('End');
    await apart();
    await expect(page.locator('.lb-status')).toContainText('Screenshot 3 of 3');
    // The item enters once its picture (or its error: the Cover is off localhost) is in, so it's waited for.
    const enters = async (key: string, anim: string) => {
      await page.locator('#screenshot-lightbox .lb-img').evaluate((img) => {
        const w = window as unknown as { lbAnims: string[] };
        w.lbAnims = [];
        new MutationObserver(() => w.lbAnims.push(img.className)).observe(img, { attributeFilter: ['class'] });
      });
      await page.keyboard.press(key);
      await expect
        .poll(() => page.evaluate(() => (window as unknown as { lbAnims: string[] }).lbAnims))
        .toContain(anim);
    };
    await enters('ArrowRight', 'lb-img lb-anim-left');
    await expect(page.locator('.lb-counter-n')).toHaveText('1 / 5'); // the Cover
    await page.keyboard.press('ArrowDown');
    await expect(page.locator('.lb-caption-pos')).toHaveText('game 3 / 3');
    await apart();
    await enters('ArrowDown', 'lb-img lb-anim-top');
    await expect(page.locator('.lb-caption-pos')).toHaveText('game 1 / 3');
  },
);

test('F1 edge: on a phone, a swipe past the last media or game slides in with the finger', async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== 'phone', 'touch only');
  await asPlayer(page, ALICE, { recentGames: [620, 1145360, 892970] });
  await page.goto('/game/1145360?shot=s3');
  await expect(page.locator('.lb-status')).toContainText('Screenshot 3 of 3');
  const img = page.locator('#screenshot-lightbox .lb-img');
  const cdp = await page.context().newCDPSession(page);
  const swipe = async (points: [number, number][]) => {
    await img.evaluate((el) => {
      const w = window as unknown as { lbAnims: string[] };
      w.lbAnims = [];
      new MutationObserver(() => w.lbAnims.push(el.className)).observe(el, { attributeFilter: ['class'] });
    });
    const [[x0, y0], ...moves] = points;
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: x0, y: y0 }] });
    for (const [x, y] of moves)
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y }] });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  };
  const anims = () => page.evaluate(() => (window as unknown as { lbAnims: string[] }).lbAnims);
  const box = await visibleBox(img);
  const cx = box.x + box.width / 2,
    cy = box.y + box.height / 2;
  // Left, past the last screenshot: the Cover comes in from the right, under the finger.
  await swipe([
    [cx + 80, cy],
    [cx + 40, cy],
    [cx - 20, cy],
    [cx - 100, cy],
  ]);
  await expect(page.locator('.lb-status')).toContainText('Cover');
  expect(await anims()).toContain('lb-img lb-anim-right');
  await page.keyboard.press('ArrowDown');
  await expect(page.locator('.lb-caption-pos')).toHaveText('game 3 / 3');
  // Up, past the last game: game 1 comes in from the bottom.
  await swipe([
    [cx, cy + 60],
    [cx, cy + 30],
    [cx, cy - 20],
    [cx, cy - 100],
  ]);
  await expect(page.locator('.lb-caption-pos')).toHaveText('game 1 / 3');
  expect(await anims()).toContain('lb-img lb-anim-bottom');
});

test('F1 edge: stepping games with hidden controls flashes the game name too', async ({ page }) => {
  await page.clock.install();
  await asPlayer(page, ALICE);
  await page.goto('/lists/owned?game=1145360&shot=s1');
  const lb = page.locator('#screenshot-lightbox');
  const caption = page.locator('.lb-caption');
  await page.clock.runFor(3500);
  await expect(lb).toHaveClass(/lb-idle/);
  await page.keyboard.press('ArrowRight');
  await expect(page.locator('.lb-counter')).toHaveCSS('opacity', '1');
  await expect(caption).toHaveCSS('opacity', '0');
  await page.keyboard.press('ArrowDown');
  await expect(page.locator('.lb-caption-text')).toHaveText('Terraria');
  expect(await lb.getAttribute('class')).toMatch(/lb-idle/);
  await expect(caption).toHaveCSS('opacity', '1');
  // A media step before the flash ends shows the counter alone again.
  await page.keyboard.press('ArrowRight');
  await expect(page.locator('.lb-status')).toContainText(/Screenshot 2 of/);
  // Read once: a retrying assertion would just wait out the flash (the clock keeps running).
  expect(await lb.getAttribute('class')).not.toMatch(/lb--stepped-game/);
  await page.clock.runFor(2000);
  await expect(caption).toHaveCSS('opacity', '0');
});

test('F1 edge: any mouse move brings back all the controls, and a key hides them again', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'desktop', 'mouse only');
  await page.clock.install();
  await asPlayer(page, ALICE);
  await page.goto('/lists/owned?game=1145360&shot=s1');
  const lb = page.locator('#screenshot-lightbox');
  await page.clock.runFor(3500);
  await expect(lb).toHaveClass(/lb-idle/);
  await page.mouse.move(700, 440);
  await page.mouse.move(720, 450);
  await expect(lb).not.toHaveClass(/lb-idle/);
  await expect(page.locator('.lb-backdrop')).toHaveCSS('cursor', 'zoom-out');
  await page.clock.runFor(3500);
  await expect(lb).toHaveClass(/lb-idle/);
  // One under the mouse stays.
  await page.mouse.move(700, 440);
  await page.locator('.lb-next').hover();
  await page.clock.runFor(3500);
  await expect(lb).not.toHaveClass(/lb-idle/);
  await page.keyboard.press('ArrowRight');
  await expect(lb).toHaveClass(/lb-idle/);
  await expect(page.locator('.lb-status')).toContainText('Screenshot 2 of 3');
});

test('I2 edge: opened from the keyboard, the lightbox shows only the media; a key shows only its feedback', async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== 'desktop', 'keyboard');
  await fakePlayback(page);
  await asPlayer(page, ALICE);
  await page.goto('/lists/owned?game=1145360');
  await page.getByRole('link', { name: 'Open in lightbox' }).focus();
  await page.keyboard.press('Enter');
  const lb = page.locator('#screenshot-lightbox');
  await expect(lb).toHaveAttribute('open');
  await expect(lb).toHaveClass(/lb-idle/);
  await expect(page.locator('.lb-caption')).toHaveCSS('opacity', '0');
  await page.keyboard.press('ArrowRight'); // the trailer
  await expect(page.locator('.lb-status')).toContainText('Trailer 1 of 1');
  await page.keyboard.press(' ');
  await expect(page.locator('.lb-osd')).toHaveAttribute('data-kind', 'play');
  await expect(page.locator('.lb-osd')).toHaveClass(/lb-osd--show/);
  await page.keyboard.press(' ');
  await expect(page.locator('.lb-osd')).toHaveAttribute('data-kind', 'pause');
  await expect(lb).toHaveClass(/lb-idle/); // the pause shows the large play button, not the controls
  await page.keyboard.press('m');
  await expect(page.locator('.lb-osd')).toHaveAttribute('data-kind', 'mute');
});

test('M1 edge: the first open shows a hint at the hidden controls, once', async ({ page }, testInfo) => {
  await page.clock.install();
  await asPlayer(page, ALICE);
  await page.goto('/lists/owned?game=1145360');
  await expect(rows(page)).toHaveCount(6); // the list's there: ↑↓ have games to step to
  await page.getByRole('link', { name: 'Open in lightbox' }).click();
  const hint = page.locator('.lb-hint');
  await expect(hint).toHaveClass(/lb-hint--show/);
  await expect(hint).toHaveText(
    testInfo.project.name === 'phone' ? 'swipe ↕ games · swipe ↔ media' : '↑↓ games · ←→ media',
  );
  await page.clock.runFor(4500);
  await expect(hint).not.toHaveClass(/lb-hint--show/);
  await page.goto('/lists/owned?game=1145360&shot=s2');
  await expect(page.locator('#screenshot-lightbox')).toHaveAttribute('open');
  await expect(hint).not.toHaveClass(/lb-hint--show/);
});

test('F1 edge: on a phone, a swipe steps without bringing the controls back, and a tap does', async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== 'phone', 'touch only');
  await page.clock.install();
  await asPlayer(page, ALICE);
  await page.goto('/lists/owned?game=1145360&shot=s1');
  const lb = page.locator('#screenshot-lightbox');
  const box = await visibleBox(page.locator('#screenshot-lightbox .lb-img'));
  const y = box.y + box.height / 2;
  const cdp = await page.context().newCDPSession(page);
  await page.clock.runFor(3500);
  await expect(lb).toHaveClass(/lb-idle/);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: 300, y }] });
  for (const x of [260, 200, 120])
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y }] });
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await expect(page.locator('.lb-status')).toContainText('Screenshot 2 of 3');
  expect(await lb.getAttribute('class')).toMatch(/lb-idle/); // read once, as above
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: 195, y }] });
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await expect(lb).not.toHaveClass(/lb-idle/);
});

test("F1 edge: on a phone, a swipe past the panel's last item stays on it", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'phone', 'touch only');
  await asPlayer(page, ALICE);
  await page.goto('/lists/owned?game=1145360');
  const current = page.locator('.panel-film-item[aria-current="true"]');
  await page.getByRole('button', { name: 'Screenshot 3 of 3' }).click();
  await expect(current).toHaveAccessibleName('Screenshot 3 of 3');
  const box = await visibleBox(page.locator('#panel-hero .panel-hero-img'));
  const y = box.y + box.height / 2;
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: 300, y }] });
  for (const x of [260, 200, 120])
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y }] });
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await expect(current).toHaveAccessibleName('Screenshot 3 of 3');
  await page.getByRole('button', { name: 'Previous', exact: true }).click();
  await expect(current).toHaveAccessibleName('Screenshot 2 of 3');
});

test("F1 edge: on a phone, a slow right swipe on the panel's media steps it, without closing the panel", async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== 'phone', 'touch only');
  await page.clock.install();
  await asPlayer(page, ALICE);
  await page.goto('/lists/owned?game=1145360');
  const current = page.locator('.panel-film-item[aria-current="true"]');
  await page.getByRole('button', { name: 'Screenshot 2 of 3' }).click();
  // Synthetic events: Chromium holds back real touchmoves within its slop, the ones that matter here.
  await page.locator('#panel-hero .panel-hero-img').evaluate((img) => {
    const y = img.getBoundingClientRect().top + 20;
    const fire = (type: string, x: number) => {
      const touch = new Touch({ identifier: 1, target: img, clientX: x, clientY: y });
      const touches = type === 'touchend' ? [] : [touch];
      img.dispatchEvent(new TouchEvent(type, { bubbles: true, cancelable: true, touches, changedTouches: [touch] }));
    };
    fire('touchstart', 100);
    // 7 px decides the panel's own swipe (6 px) before the hero's (8 px).
    for (const x of [107, 115, 160, 220]) fire('touchmove', x);
    fire('touchend', 220);
  });
  await expect(current).toHaveAccessibleName('Screenshot 1 of 3');
  await page.clock.runFor(500);
  await expect(page.locator('#panel-title')).toBeVisible();
});

test('F1 edge: on a phone, the previous/next media buttons sit clear of the media and its controls', async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== 'phone', 'phone layout');
  await fakePlayback(page);
  await asPlayer(page, ALICE);
  const overlap = (a: Box, b: Box) =>
    a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
  type Box = { x: number; y: number; width: number; height: number };
  const clear = async (selector: string) => {
    for (const el of await page.locator(selector).all()) {
      const m = await visibleBox(el);
      for (const name of ['Previous screenshot', 'Next screenshot']) {
        const b = await visibleBox(page.getByRole('button', { name }));
        expect(overlap(b, m), `${name} vs ${selector}`).toBe(false);
      }
    }
  };
  await page.goto('/lists/owned?game=1145360&shot=s1');
  await clear('#screenshot-lightbox .lb-img');
  await page.goto('/lists/owned?game=1145360&shot=v1');
  await page.getByRole('button', { name: 'Play trailer' }).click();
  // At the ends of the trailer's control row.
  await clear('#screenshot-lightbox :is(.lb-vc-row > *, .lb-vc-scrub)');
});

test("F1 edge: the viewer's toolbar holds only Present, on a computer, fullscreen, zoom and close", async ({
  page,
}, testInfo) => {
  await page.clock.install();
  await page.clock.pauseAt(Date.now() + 1000); // load would otherwise outlast the lightbox's timers (testing.md)
  await asPlayer(page, ALICE);
  await page.goto('/lists/owned?game=1145360&shot=s1');
  // The address bar already holds the media's link (`?shot=`), so there is no copy button.
  const buttons = page.locator('.lb-toolbar-right button');
  await expect(buttons.last()).toBeVisible();
  await expect(buttons.first()).toBeVisible({ visible: testInfo.project.name === 'desktop' });
  expect(await buttons.evaluateAll((els) => els.map((el) => el.getAttribute('aria-label')))).toEqual([
    'Present this media',
    'Enter fullscreen',
    'Zoom',
    'Close lightbox',
  ]);
});

test('F1 edge: a trailer fills the window, fullscreen or not, its controls over it', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'desktop', 'desktop layout');
  await fakePlayback(page);
  await asPlayer(page, ALICE);
  await page.goto('/lists/owned?game=1145360&shot=v1');
  await page.getByRole('button', { name: 'Play trailer' }).click();
  const video = await visibleBox(page.locator('#screenshot-lightbox .lb-video'));
  expect(video).toEqual({ x: 0, y: 0, width: 1440, height: 900 });
});

test('I2 edge: Space on a focused lightbox button presses that button, not play/pause', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'desktop', 'keyboard');
  await fakePlayback(page);
  await asPlayer(page, ALICE);
  await page.goto('/lists/owned?game=1145360&shot=v1');
  await page.getByRole('button', { name: 'Play trailer' }).click();
  const mute = page.locator('.lb-vc-mute');
  await mute.focus();
  await page.keyboard.press(' ');
  await expect(mute).toHaveAccessibleName('Unmute');
  await expect(page.locator('.lb-vc-play')).toHaveAccessibleName('Pause');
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

test("F1 edge: the viewer's game stepper shows with its other controls, not only on hover", async ({ page }) => {
  await asPlayer(page, ALICE);
  await page.goto('/lists/owned?game=1145360&shot=s1');
  await page.mouse.move(720, 450);
  for (const sel of ['.lb-caption-pos', '.lb-game-prev', '.lb-game-next'])
    await expect(page.locator(`#screenshot-lightbox ${sel}`)).toHaveCSS('opacity', '1');
  // Tab reaches the stepper too.
  const prev = page.locator('#screenshot-lightbox .lb-game-prev');
  for (let i = 0; i < 10 && !(await prev.evaluate((el) => el === document.activeElement)); i++)
    await page.keyboard.press('Tab');
  await expect(prev).toBeFocused();
});

test("F1 edge: the viewer's ↑/↓ game buttons stay put from game to game", async ({ page }) => {
  await asPlayer(page, ALICE);
  await mockApi(page, { states: ['many-shots'] });
  await page.goto('/lists/owned?game=1145360&shot=s1');
  const boxes = () =>
    page.evaluate(() =>
      // Layout offsets: a key hides the controls, drifting them a few pixels as they go.
      ['.lb-game-prev', '.lb-game-next'].map((sel) => {
        const el = document.querySelector<HTMLElement>(`#screenshot-lightbox ${sel}`)!;
        return [el.offsetLeft, el.offsetTop];
      }),
    );
  await expect(page.locator('.lb-caption-pos')).toHaveText(/^game \d+ \/ 6$/);
  const first = await boxes();
  const names = new Set<string>();
  for (let i = 0; i < 6; i++) {
    const name = (await page.locator('.lb-caption-text').textContent())!;
    names.add(name);
    expect(await boxes()).toEqual(first);
    await page.keyboard.press('ArrowDown');
    await expect(page.locator('.lb-caption-text')).not.toHaveText(name);
  }
  expect(names.size).toBe(6);
  // Nor from one media counter to the next, short or long.
  for (const [key, label] of [
    ['Home', 'Cover'],
    ['End', 'Screenshot 24 of 24'],
  ]) {
    await page.keyboard.press(key);
    await expect(page.locator('.lb-status')).toContainText(label);
    expect(await boxes()).toEqual(first);
  }
});

test("F1 edge: a trailer's Steam title and upload month show beside its number", async ({ page }) => {
  await asPlayer(page, ALICE);
  await mockApi(page, { states: ['named-trailers'] });
  await page.goto('/lists/owned?game=1145360');
  await expect(page.getByRole('button', { name: 'Trailer 1 of 1: Launch Trailer' })).toHaveAttribute(
    'title',
    'Launch Trailer · 2026-10',
  );
  await page.goto('/lists/owned?game=1145360&shot=v1');
  await expect(page.locator('.lb-counter')).toHaveText('2 / 5· Launch Trailer· 2026-10');
  await expect(page.locator('#screenshot-lightbox [role="status"]')).toContainText('Trailer 1 of 1: Launch Trailer');
  await page.getByRole('button', { name: 'Next screenshot' }).click();
  await expect(page.locator('.lb-counter')).toHaveText('3 / 5');
});

test('F1 edge: nothing of the page shows around the media', async ({ page }) => {
  await asPlayer(page, ALICE);
  await page.goto('/lists/owned?game=1145360&shot=s1');
  await expect(page.locator('#screenshot-lightbox .lb-backdrop')).toHaveCSS('background-color', 'rgb(0, 0, 0)');
});

test("F1 edge: the lightbox's counters say what they count", async ({ page }) => {
  await asPlayer(page, ALICE);
  await page.goto('/lists/owned?game=1145360&shot=v1');
  // Two fractions side by side: the game's one says so.
  await expect(page.locator('.lb-caption-pos')).toHaveText(/^game \d+ \/ 6$/);
  await expect(page.locator('.lb-counter')).toHaveText('2 / 5');
  // Read out in full, the game named once: each kind numbered on its own (the banner, trailers, screenshots).
  const status = page.locator('#screenshot-lightbox [role="status"]');
  await expect(status).toHaveText(/^Hades, game \d+ of 6, Trailer 1 of 1$/);
  await page.getByRole('button', { name: 'Next screenshot' }).click();
  await expect(status).toHaveText('Screenshot 1 of 3');
  await expect(page.locator('.lb-counter')).toHaveText('3 / 5');
  await page.getByRole('button', { name: 'Previous screenshot' }).click();
  await page.getByRole('button', { name: 'Previous screenshot' }).click();
  await expect(status).toHaveText('Cover');
  await expect(page.getByRole('dialog', { name: 'Hades media viewer' })).toBeVisible();
});

test(
  "M3 edge: a trailer the browser won't play with sound plays muted and says so; a mute is kept",
  { tag: '@any-width' },
  async ({ page }) => {
    await fakePlayback(page);
    // A browser that plays the stream natively (so it autoplays here) and refuses sound before any click.
    await page.addInitScript(() => {
      HTMLMediaElement.prototype.canPlayType = () => 'maybe';
      const play = HTMLMediaElement.prototype.play;
      HTMLMediaElement.prototype.play = function (this: HTMLMediaElement) {
        return this.muted ? play.call(this) : Promise.reject(new DOMException('No sound yet', 'NotAllowedError'));
      };
    });
    await mockApi(page, { states: ['playable-trailers'] });
    await asPlayer(page, ALICE);
    await page.goto('/lists/owned?game=1145360&shot=v1');
    const unmute = page.locator('.lb-unmute');
    await expect(unmute).toBeVisible();
    await expect(page.locator('.lb-vc-play')).toHaveAccessibleName('Pause'); // playing, muted
    await unmute.click();
    await expect(unmute).toBeHidden();
    expect(await page.locator('.lb-video').evaluate((v: HTMLVideoElement) => v.muted)).toBe(false);
    // The viewer's own mute holds for the next trailer, even after a reload.
    await page.locator('.lb-vc-mute').click();
    await page.goto('/lists/owned?game=1145360&shot=v1');
    await expect(page.locator('.lb-vc-mute')).toHaveAccessibleName('Unmute');
    await expect(unmute).toBeHidden(); // muted by choice, not by the browser
    await expect(page.locator('.lb-vc-play')).toHaveAccessibleName('Pause');
  },
);

test(
  'M3 edge: a trailer that ends offers a replay, and its seek line reads out its time',
  { tag: '@any-width' },
  async ({ page }) => {
    await fakePlayback(page);
    await asPlayer(page, ALICE);
    await page.goto('/lists/owned?game=1145360&shot=v1');
    await page.getByRole('button', { name: 'Play trailer' }).click();
    await expect(page.getByRole('slider', { name: 'Seek' })).toHaveAttribute('aria-valuetext', '0:00 of 0:00');
    // As a browser does at the end: pause, then ended.
    await page.locator('.lb-video').evaluate(async (v: HTMLVideoElement) => {
      v.pause();
      await new Promise((resolve) => setTimeout(resolve));
      v.dispatchEvent(new Event('ended'));
    });
    const replay = page.getByRole('button', { name: 'Replay trailer' });
    await expect(replay).toBeVisible();
    await expect(replay.locator('.lucide-rotate-ccw')).toBeVisible();
    await expect(replay).toContainText('Replay'); // the arrow alone read as undo or refresh
    await replay.click();
    await expect(page.locator('.lb-vc-play')).toHaveAccessibleName('Pause');
  },
);

test('F1 edge: a paused trailer offers a large play button', { tag: '@any-width' }, async ({ page }) => {
  await fakePlayback(page);
  await asPlayer(page, ALICE);
  await page.goto('/lists/owned?game=1145360&shot=v1');
  const bigPlay = page.getByRole('button', { name: 'Play trailer' });
  await expect(bigPlay).toBeVisible();
  await bigPlay.click();
  await expect(bigPlay).toBeHidden();
  await expect(page.locator('.lb-vc-play')).toHaveAccessibleName('Pause');
  // The control draws its state: Pause while playing, not Play.
  await expect(page.locator('.lb-vc-play .lucide-pause')).toBeVisible();
  await expect(page.locator('.lb-vc-play .lucide-play')).toBeHidden();
});

test(
  'F1 edge: a trailer not yet played shows its large play button, not the control bar',
  { tag: '@any-width' },
  async ({ page }) => {
    await fakePlayback(page);
    await asPlayer(page, ALICE);
    await page.goto('/lists/owned?game=1145360&shot=v1');
    await expect(page.getByRole('button', { name: 'Play trailer' })).toBeVisible();
    await expect(page.locator('.lb-vctrls')).toBeHidden();
    await page.getByRole('button', { name: 'Play trailer' }).click();
    await expect(page.locator('.lb-vctrls')).toBeVisible();
  },
);

test("F1 edge: a paused trailer's controls idle out, leaving its large play button", async ({ page }) => {
  await page.clock.install();
  await fakePlayback(page);
  await asPlayer(page, ALICE);
  await page.goto('/lists/owned?game=1145360&shot=v1');
  await page.getByRole('button', { name: 'Play trailer' }).click();
  await page.locator('.lb-vc-play').click(); // pause
  await page.mouse.move(720, 300); // off the button: a control under the mouse stays in sight
  const lb = page.locator('#screenshot-lightbox');
  await page.clock.runFor(3500);
  await expect(lb).toHaveClass(/lb-idle/);
  await expect(page.getByRole('button', { name: 'Play trailer' })).toBeVisible();
});

test(
  'F1 edge: the viewer reopened after closing a playing trailer shows its controls',
  { tag: '@any-width' },
  async ({ page }) => {
    await page.clock.install();
    await fakePlayback(page);
    await asPlayer(page, ALICE);
    await page.goto('/lists/owned?game=1145360&shot=v1');
    await page.getByRole('button', { name: 'Play trailer' }).click();
    await page.getByRole('button', { name: 'Close lightbox' }).click();
    await page.clock.runFor(3500);
    await page.getByRole('link', { name: 'Open in lightbox' }).click();
    const lb = page.locator('#screenshot-lightbox');
    await expect(lb).toHaveAttribute('open');
    expect(await lb.getAttribute('class')).not.toMatch(/lb-idle/); // read once: the idle timer runs again
  },
);

test('F1 edge: on a phone, swiping off a playing trailer leaves hidden controls hidden', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'phone', 'touch only');
  await page.clock.install();
  await fakePlayback(page);
  await asPlayer(page, ALICE);
  await page.goto('/lists/owned?game=1145360&shot=v1');
  await page.getByRole('button', { name: 'Play trailer' }).click();
  const lb = page.locator('#screenshot-lightbox');
  await page.clock.runFor(3500);
  await expect(lb).toHaveClass(/lb-idle/);
  const box = await visibleBox(page.locator('#screenshot-lightbox .lb-video'));
  const y = box.y + box.height / 2;
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: 300, y }] });
  for (const x of [260, 200, 120])
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y }] });
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await expect(page.locator('.lb-status')).toContainText('Screenshot 1 of 3');
  expect(await lb.getAttribute('class')).toMatch(/lb-idle/); // read once, as above
});

test('M1 edge: ←/→ step past a playing trailer; Shift+←/→ and J/L seek it', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'desktop', 'keyboard');
  await fakePlayback(page);
  await asPlayer(page, ALICE);
  await page.goto('/lists/owned?game=1145360&shot=v1');
  const status = page.locator('.lb-status');
  const time = () => page.locator('.lb-video').evaluate((v: HTMLVideoElement) => v.currentTime);
  await page.getByRole('button', { name: 'Play trailer' }).click();
  await page.keyboard.press('Shift+ArrowRight');
  expect(await time()).toBe(5);
  await page.keyboard.press('l');
  expect(await time()).toBe(15);
  await page.keyboard.press('j');
  await page.keyboard.press('Shift+ArrowLeft');
  expect(await time()).toBe(0);
  await expect(status).toContainText('Trailer 1 of 1');
  await page.keyboard.press('ArrowRight');
  await expect(status).toContainText('Screenshot 1 of 3');
});

test('F1 edge: the wheel zooms toward the cursor over the picture only; a sideways swipe steps once', async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== 'desktop', 'mouse');
  await asPlayer(page, ALICE);
  await page.goto('/lists/owned?game=1145360&shot=s1');
  const img = page.locator('#screenshot-lightbox .lb-img');
  await stillShown(page, 'Screenshot 1 of 3');
  const box = await visibleBox(img);
  await page.mouse.move(box.x + 5, 450); // the backdrop, beside the picture
  await page.mouse.move(box.x - 20, 450);
  await page.mouse.wheel(0, -100);
  await expect(img).not.toHaveAttribute('style', /scale/);
  // Over the picture, near its right edge: that edge stays under the cursor.
  const at = { x: box.x + box.width - 40, y: box.y + box.height / 2 };
  await page.mouse.move(at.x, at.y);
  await page.mouse.wheel(0, -100);
  await expect(img).toHaveAttribute('style', /scale\(1\.15\)/);
  const after = await visibleBox(img);
  expect(Math.abs(after.x + after.width - 40 * 1.15 - at.x)).toBeLessThan(1);
  await page.keyboard.press('z'); // back out
  await expect(img).not.toHaveAttribute('style', /scale/);
  // One trackpad gesture, many events: one step. Frozen, so a slow event can't end the gesture early.
  await page.clock.install();
  await page.clock.pauseAt(Date.now() + 60_000);
  const counter = page.locator('#screenshot-lightbox .lb-counter-n'); // not the status line: its debounce is frozen too
  for (let i = 0; i < 8; i++) await page.mouse.wheel(30, 0);
  await expect(counter).toHaveText('4 / 5'); // Screenshot 2 of 3
  await page.clock.runFor(400); // the gesture ends
  for (let i = 0; i < 8; i++) await page.mouse.wheel(-30, 0);
  await expect(counter).toHaveText('3 / 5'); // Screenshot 1 of 3
});

test('F1 edge: on a zoomed screenshot the arrows pan it, and Esc zooms back out before closing', async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== 'desktop', 'keyboard');
  await page.setViewportSize({ width: 800, height: 600 });
  await asPlayer(page, ALICE);
  await page.goto('/lists/owned?game=1145360&shot=s1');
  const img = page.locator('#screenshot-lightbox .lb-img');
  const lb = page.locator('#screenshot-lightbox');
  // Z acts once the still is drawn below its natural size, as its button shows; "not loading" alone holds before it opens.
  await expect(lb.getByRole('button', { name: 'Zoom' })).toBeVisible();
  await page.keyboard.press('z');
  await expect(img).toHaveAttribute('style', /scale\(2\) translate\(0px, 0px\)/);
  await page.keyboard.press('ArrowRight');
  await expect(img).toHaveAttribute('style', /scale\(2\) translate\(-40px, 0px\)/);
  await expect(page.locator('.lb-status')).toContainText('Screenshot 1 of 3'); // panned, not stepped
  await page.keyboard.press('Escape');
  await expect(img).not.toHaveAttribute('style', /scale/);
  await expect(lb).toHaveAttribute('open');
  await page.keyboard.press('Escape');
  await expect(lb).not.toHaveAttribute('open');
});

test('F1 edge: a trailer pauses when the page is hidden, and stays paused', { tag: '@any-width' }, async ({ page }) => {
  await fakePlayback(page);
  await asPlayer(page, ALICE);
  await page.goto('/lists/owned?game=1145360&shot=v1');
  await page.getByRole('button', { name: 'Play trailer' }).click();
  await expect(page.locator('.lb-vc-play')).toHaveAccessibleName('Pause');
  const setHidden = (hidden: boolean) =>
    page.evaluate((h) => {
      Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => (h ? 'hidden' : 'visible') });
      document.dispatchEvent(new Event('visibilitychange'));
    }, hidden);
  await setHidden(true);
  await setHidden(false);
  await expect(page.locator('.lb-vc-play')).toHaveAccessibleName('Play');
  await expect(page.getByRole('button', { name: 'Play trailer' })).toBeVisible();
});

test("M3 edge: on a phone, the tap that brings back a trailer's controls leaves it playing", async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== 'phone', 'touch only');
  await page.clock.install();
  await fakePlayback(page);
  await asPlayer(page, ALICE);
  await page.goto('/lists/owned?game=1145360&shot=v1');
  await page.getByRole('button', { name: 'Play trailer' }).tap();
  const lb = page.locator('#screenshot-lightbox');
  await page.clock.runFor(3500);
  await expect(lb).toHaveClass(/lb-idle/);
  await page.locator('.lb-video').tap();
  await expect(lb).not.toHaveClass(/lb-idle/);
  await expect(page.locator('.lb-vc-play')).toHaveAccessibleName('Pause');
  // A tap toggles the controls, as photo and video players do; the centre button plays and pauses.
  const offCentre = { position: { x: 195, y: 250 } };
  await page.locator('.lb-video').tap(offCentre);
  await expect(lb).toHaveClass(/lb-idle/);
  await expect(page.locator('.lb-vc-play')).toHaveAccessibleName('Pause');
  await page.locator('.lb-video').tap(offCentre);
  await page.getByRole('button', { name: 'Pause trailer' }).tap();
  await expect(page.locator('.lb-vc-play')).toHaveAccessibleName('Play');
});

test('M3 edge: on a phone, a double-tap seek leaves the trailer playing', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'phone', 'touch only');
  await page.clock.install();
  await fakePlayback(page);
  await asPlayer(page, ALICE);
  await page.goto('/lists/owned?game=1145360&shot=v1');
  await page.getByRole('button', { name: 'Play trailer' }).tap();
  await page.clock.runFor(3500); // controls idled out: the first tap only brings them back
  await expect(page.locator('#screenshot-lightbox')).toHaveClass(/lb-idle/);
  // Paused, so a slow tap under load still lands within the double-tap's 300 ms.
  await page.clock.pauseAt((await page.evaluate(() => Date.now())) + 1000);
  const box = await visibleBox(page.locator('.lb-video'));
  const point = { x: box.x + box.width * 0.85, y: box.y + box.height / 2 };
  const cdp = await page.context().newCDPSession(page);
  const tap = async (times: number) => {
    for (let i = 0; i < times; i++) {
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [point] });
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    }
  };
  const time = () => page.locator('.lb-video').evaluate((v: HTMLVideoElement) => v.currentTime);
  await tap(2);
  await expect(page.locator('.lb-seek-flash-right')).toHaveClass(/lb-seek-flash--show/);
  expect(await time()).toBe(10);
  // Each further tap on that side adds 10 s more, as YouTube's do.
  await tap(1);
  await expect(page.locator('.lb-seek-flash-right')).toHaveText('20s');
  expect(await time()).toBe(20);
  await page.clock.runFor(1000);
  await expect(page.locator('.lb-vc-play')).toHaveAccessibleName('Pause');
});

test('F1 edge: on a phone, a sideways swipe drags the next media in beside the one leaving', async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== 'phone', 'touch only');
  await asPlayer(page, ALICE);
  // The panel's settle-delayed loads land right after the media do: a gesture during them loses touches (C224).
  const panelSettled = page.waitForResponse('**/api/game-news/**');
  await page.goto('/lists/owned?game=1145360&shot=s1');
  await stillShown(page, 'Screenshot 1 of 3');
  await panelSettled;
  const peek = page.locator('.lb-peek');
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: 300, y: 420 }] });
  for (let x = 280; x >= 200; x -= 20)
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y: 420 }] });
  await expect(peek).toBeVisible();
  await expect(peek).toHaveAttribute('src', /Screenshot%202/);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await expect(peek).toBeHidden();
  await expect(page.locator('.lb-status')).toContainText('Screenshot 2 of 3');
});

test('F1 edge: on a phone, a pinch zooms around the point between the fingers', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'phone', 'touch only');
  await page.clock.install();
  await page.clock.pauseAt(Date.now() + 1000); // load would otherwise outlast the lightbox's timers (testing.md)
  await asPlayer(page, ALICE);
  await page.goto('/lists/owned?game=1145360&shot=s1');
  const img = page.locator('#screenshot-lightbox .lb-img');
  // The counter, not the status line: paused, its debounced write waits.
  await expect(page.locator('.lb-counter-n')).toHaveText('3 / 5'); // screenshot 1 of 3, after the trailers
  await expect(page.locator('#screenshot-lightbox')).not.toHaveClass(/lb--loading/);
  const before = await visibleBox(img);
  const mid = { x: before.x + before.width * 0.75, y: before.y + before.height / 2 };
  const cdp = await page.context().newCDPSession(page);
  const fingers = (gap: number) => [
    { x: mid.x - gap, y: mid.y },
    { x: mid.x + gap, y: mid.y },
  ];
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: fingers(20) });
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: fingers(40) });
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await expect(img).toHaveAttribute('style', /scale\(2\)/);
  const after = await visibleBox(img);
  // The same spot of the picture is still between the fingers.
  expect(Math.abs((mid.x - after.x) / after.width - 0.75)).toBeLessThan(0.01);
});

test('M1 edge: on a phone, swiping down closes a lightbox with no list of games to page', async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== 'phone', 'touch only');
  await asPlayer(page, ALICE);
  await page.goto('/lists/wishlist?game=1145360&shot=s1'); // Hades isn't on the wishlist: no game to page to
  const lb = page.locator('#screenshot-lightbox');
  await expect(lb).toHaveAttribute('open');
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: 195, y: 350 }] });
  for (let y = 360; y <= 500; y += 20)
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: 195, y }] });
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await expect(lb).not.toHaveAttribute('open');
  await expect(page.locator('#panel-title')).toHaveText('Hades');
});

test('F1 edge: Back closes the open game, then leaves the list', { tag: '@any-width' }, async ({ page }) => {
  await asPlayer(page, ALICE);
  await page.goto('/about');
  await page.goto('/lists/owned');
  await row(page, 'Hades').getByText('Hades').click();
  await expect(page).toHaveURL(/\?game=1145360/);
  await page.goBack();
  await expect(page.locator('#game-panel')).toBeHidden();
  await expect(page).toHaveURL(/\/lists\/owned$/);
  await page.goBack();
  await expect(page).toHaveURL(/\/about$/);
});

test(
  "F1 edge: a game's name in a table links to it: a plain click opens it in place, a Ctrl/⌘-click in a new tab",
  { tag: '@any-width' },
  async ({ page, context }) => {
    await asPlayer(page, ALICE);
    await page.goto('/lists/owned');
    const link = row(page, 'Hades').getByRole('link', { name: 'Hades' });
    await expect(link).toHaveAttribute('href', '/lists/owned?game=1145360');
    const popup = context.waitForEvent('page');
    await link.click({ modifiers: ['ControlOrMeta'] });
    await expect((await popup).url()).toMatch(/\/lists\/owned\?game=1145360$/);
    await expect(page.locator('#game-panel')).toBeHidden();
    await link.click();
    await expect(page.locator('#game-panel')).toBeVisible();
    await expect(page).toHaveURL(/\/lists\/owned\?game=1145360$/);
    // Recently Looked Up names its game in the path.
    await page.goto('/game/1145360');
    await expect(row(page, 'Hades').getByRole('link', { name: 'Hades' })).toHaveAttribute('href', '/game/1145360');
  },
);

test(
  'F1 edge: the game steppers and Open in lightbox are links to where they lead, stepping in place on a plain click',
  { tag: '@any-width' },
  async ({ page, context }) => {
    await asPlayer(page, ALICE);
    await page.goto('/lists/owned?game=1145360');
    const panel = page.locator('#game-panel');
    const next = panel.getByRole('link', { name: 'Next game' });
    await expect(next).toHaveAttribute('href', /^\/lists\/owned\?game=\d+$/);
    const target = (await next.getAttribute('href'))!;
    expect(target).not.toBe('/lists/owned?game=1145360');
    await expect(panel.getByRole('link', { name: 'Previous game' })).toHaveAttribute(
      'href',
      /^\/lists\/owned\?game=\d+$/,
    );
    const popup = context.waitForEvent('page');
    await next.click({ modifiers: ['ControlOrMeta'] });
    expect((await popup).url()).toMatch(new RegExp(`${target.replace('?', '\\?')}$`));
    await expect(page).toHaveURL(/\/lists\/owned\?game=1145360$/);
    const open = panel.getByRole('link', { name: 'Open in lightbox' });
    await expect(open).toHaveAttribute('href', '/lists/owned?game=1145360&shot=banner');
    await open.click();
    await expect(page).toHaveURL(/\/lists\/owned\?game=1145360&shot=banner$/);
    const lbNext = page.locator('#screenshot-lightbox').getByRole('link', { name: 'Next game' });
    await expect(lbNext).toHaveAttribute('href', target);
    await lbNext.click();
    await expect(page).toHaveURL(new RegExp(`${target.replace('?', '\\?')}(&|$)`));
    await expect(page.locator('#screenshot-lightbox')).toHaveAttribute('open');
  },
);

test(
  "F1 edge: Back closes the lightbox, then the game, in a tab past the browser's 50-entry history cap",
  { tag: '@any-width' },
  async ({ page }) => {
    await asPlayer(page, ALICE);
    await page.goto('/lists/owned');
    // Stamped as the router stamps its pushes; Chromium stops growing `history.length` at 50.
    await page.evaluate(() => {
      for (let i = 0; i < 52; i++) history.pushState({ ...history.state, _depth: history.length - 1 }, '');
    });
    await row(page, 'Hades').getByText('Hades').click();
    await page.getByRole('link', { name: 'Open in lightbox' }).click();
    await expect(page).toHaveURL(/&shot=banner/);
    await page.goBack();
    await expect(page.locator('#screenshot-lightbox')).not.toHaveAttribute('open');
    await expect(page.locator('#game-panel')).toBeVisible();
    await expect(page).toHaveURL(/\?game=1145360$/);
    await page.goBack();
    await expect(page.locator('#game-panel')).toBeHidden();
    await expect(page).toHaveURL(/\/lists\/owned$/);
  },
);

test('F1 edge: Back closes the lightbox before the game behind it', { tag: '@any-width' }, async ({ page }) => {
  await asPlayer(page, ALICE);
  await page.goto('/lists/owned');
  await row(page, 'Hades').getByText('Hades').click();
  await page.getByRole('link', { name: 'Open in lightbox' }).click();
  await expect(page).toHaveURL(/&shot=banner/);
  await page.goBack();
  await expect(page.locator('#screenshot-lightbox')).not.toHaveAttribute('open');
  await expect(page.locator('#game-panel')).toBeVisible();
  await expect(page).toHaveURL(/\?game=1145360$/);
});

test(
  'F1 edge: after closing the game with its Close button, one Back leaves the list',
  { tag: '@any-width' },
  async ({ page }) => {
    await asPlayer(page, ALICE);
    await page.goto('/about');
    await page.goto('/lists/owned');
    await row(page, 'Hades').getByText('Hades').click();
    await page.getByRole('button', { name: 'Close', exact: true }).click();
    await expect(page.locator('#game-panel')).toBeHidden();
    await expect(page).toHaveURL(/\/lists\/owned$/);
    await page.goBack();
    await expect(page).toHaveURL(/\/about$/);
  },
);

test(
  'F1 edge: Back from a page the game panel linked to reopens that game',
  { tag: '@any-width' },
  async ({ page }) => {
    await asPlayer(page, ALICE);
    await page.goto('/about');
    await page.goto('/lists/owned');
    await row(page, 'Hades').getByText('Hades').click();
    await page.locator('#game-panel').getByText('Test Co-op Pack').click();
    await expect(page).toHaveURL(/\/lists\/bundle\//);
    await page.goBack();
    await expect(page.locator('#panel-title')).toHaveText('Hades');
    await page.goBack();
    await expect(page.locator('#game-panel')).toBeHidden();
    await page.goBack();
    await expect(page).toHaveURL(/\/about$/);
  },
);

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
    let landDetails = () => {};
    const landed = new Promise<void>((resolve) => (landDetails = resolve));
    await page.route(/\/api\/game-details\/9000\d\d$/, async (route) => {
      await landed;
      await route.fulfill({ json: { appid: 900001, meta: null, failed: ['meta'] } });
    });
    await page.goto('/search?q=hades');
    await expect(page.locator('#panel-title')).toHaveText('Hades');
    const card = await openCard(page, 'DLC');
    await card.locator('.panel-dlc-item').first().click();
    const back = page.getByRole('button', { name: 'Back to Hades', exact: true });
    await expect(back).toBeVisible();
    const lookup = page.waitForResponse(/\/api\/game-details\/9000\d\d$/);
    landDetails();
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

test('F2 edge: on /search, a lookup that fails says so', { tag: '@any-width' }, async ({ page }) => {
  await page.route(/\/api\/game-details\/1145360$/, (route) =>
    route.fulfill({ status: 502, json: { error: 'Steam store error 500' } }),
  );
  await page.goto('/search?q=hades');
  await expect(page.getByRole('status').filter({ hasText: 'Lookup failed' })).toContainText('Steam store error 500');
  await expect(cardButton(page, 'Rating')).toContainText("didn't answer");
  await page.unrouteAll();
  await page.getByRole('button', { name: 'Refresh details' }).click();
  await expect(cardButton(page, 'Rating')).not.toContainText("didn't answer");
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

  // Esc hides the dropdown, then leaves the search box, so shortcuts work again.
  await page.keyboard.press('/');
  await page.keyboard.type('zz');
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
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
    let release!: () => void;
    const held = new Promise<void>((resolve) => (release = resolve));
    await page.route('**/api/common-games', async (route) => {
      if (route.request().postData()?.includes('bob')) await held;
      await route.fallback();
    });
    await page.goto('/about?u=bob');
    await page.getByPlaceholder('Look up any game…').focus();
    const option = page.getByRole('option', { name: /Overcooked! 2/ });
    await expect(option).toBeVisible();
    await expect(option.locator('.status-mark.owned')).toHaveCount(0);
    release();
    await expect(option.locator('.status-mark.owned')).toBeVisible();
  },
);

test(
  'F1 edge: the nav search box empties after a pick and on a second Esc',
  { tag: '@any-width' },
  async ({ page }) => {
    await asPlayer(page, ALICE);
    await page.goto('/lists/owned');
    await expect(rows(page)).toHaveCount(6);
    const box = page.getByPlaceholder('Look up any game…');
    await box.fill('hollow');
    await page.getByRole('option', { name: /Hollow Knight/ }).click();
    await expect(page.locator('.game-panel')).toContainText('Hollow Knight');
    await expect(box).toHaveValue('');

    await box.fill('zz');
    await page.keyboard.press('Escape');
    await expect(box).toHaveValue('zz');
    await page.keyboard.press('Escape');
    await expect(box).toHaveValue('');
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
  'F1 edge: a search still pending when Esc or a pick closes the nav dropdown does not reopen it',
  { tag: '@any-width' },
  async ({ page }) => {
    await asPlayer(page, ALICE);
    await page.clock.install();
    await page.goto('/lists/owned');
    await expect(rows(page)).toHaveCount(6);
    const box = page.getByPlaceholder('Look up any game…');
    const dropdown = page.locator('#app-search-results');

    const held = await gate(page, '**/api/search-games?q=hades*');
    const asked = page.waitForRequest(/search-games\?q=hades/);
    await box.fill('hades');
    await asked;
    await page.keyboard.press('Escape');
    held.release();
    await page.waitForResponse(/search-games\?q=hades/);
    await page.clock.runFor(200); // let the late answer render, if it would
    await expect(dropdown).toBeHidden();

    await box.fill('hollow');
    await expect(page.getByRole('option', { name: /Hollow Knight/ })).toBeVisible();
    await page.keyboard.press('Backspace');
    await page.keyboard.press('Enter');
    await expect(page.locator('#panel-title')).toHaveText('Hollow Knight');
    await page.clock.runFor(500); // past the search debounce
    await expect(dropdown).toBeHidden();
  },
);

test(
  'F1 edge: tabbing out of the nav search box before its search answers opens no dropdown',
  { tag: '@any-width' },
  async ({ page }) => {
    await asPlayer(page, ALICE);
    await page.clock.install();
    await page.goto('/lists/owned');
    await expect(rows(page)).toHaveCount(6);
    const box = page.getByPlaceholder('Look up any game…');
    await box.fill('hades');
    await page.keyboard.press('Tab');
    await expect(box).not.toBeFocused();
    await page.clock.runFor(500); // past the search debounce
    await expect(page.locator('#app-search-results')).toBeHidden();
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

test(
  "F1 edge: the panel's More actions menu holds what the action row leaves out, and Esc closes it before the game",
  { tag: '@any-width' },
  async ({ page }) => {
    await asPlayer(page, ALICE);
    await page.goto('/lists/owned?game=1145360');
    const more = page.getByRole('button', { name: 'More actions' });
    await more.click();
    const menu = page.locator('.panel-icon-more-menu');
    await expect(menu.getByRole('link')).toHaveText(['IsThereAnyDeal ↗', 'Official website ↗']);
    await expect(more).toHaveAttribute('aria-expanded', 'true');
    await page.keyboard.press('Escape');
    await expect(menu).toBeHidden();
    await expect(page.locator('#panel-title')).toBeVisible();
    await expect(more).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(page.locator('#panel-title')).toBeHidden();
  },
);

test("F1 edge: the panel's More actions menu closes once focus leaves it", { tag: '@any-width' }, async ({ page }) => {
  await asPlayer(page, ALICE);
  await page.goto('/lists/owned?game=1145360');
  await page.getByRole('button', { name: 'More actions' }).click();
  const menu = page.locator('.panel-icon-more-menu');
  await page.keyboard.press('Tab');
  await expect(menu.getByRole('link').first()).toBeFocused();
  await menu.getByRole('button', { name: 'Copy link to this game' }).focus(); // its last item
  await page.keyboard.press('Tab');
  await expect(menu).toBeHidden();
});

test("F1 edge: Esc goes to what's above the panel's More actions menu, and to nothing once the panel is gone", async ({
  page,
}) => {
  await asPlayer(page, ALICE);
  await page.goto('/lists/owned');
  await row(page, 'Hades').getByText('Hades').click();
  await page.getByRole('button', { name: 'More actions' }).click();
  await page.keyboard.press('?');
  const shortcuts = page.getByRole('dialog', { name: 'Keyboard shortcuts' });
  await expect(shortcuts).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(shortcuts).toBeHidden();

  await page.getByRole('button', { name: 'More actions' }).click();
  await page.goBack();
  await expect(page.locator('#game-panel')).toBeHidden();
  await page.keyboard.press('?');
  await expect(shortcuts).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(shortcuts).toBeHidden();
});

test("C1 edge: the wishlist's mark is a heart, so ☆ only ever says a deal's 3-month low", async ({ page }) => {
  await asPlayer(page, ALICE);
  await page.goto(`/lists/bundle/${BUNDLE.id}`);
  const cell = row(page, 'It Takes Two').locator('.game-name-cell');
  await expect(cell.getByRole('img', { name: 'On wishlist' })).toBeVisible();
  await expect(cell).not.toContainText('☆');
  await row(page, 'It Takes Two').getByText('It Takes Two').click();
  const badge = page.locator('#game-panel').getByRole('link', { name: 'On wishlist' });
  await expect(badge.locator('.wishlist-heart')).toBeVisible();
});

test('C1 edge: a wrapped game name keeps its ✓/♥ badge right after the last word', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'phone', 'names wrap at phone width');
  await asPlayer(page, ALICE);
  await page.goto('/lists/compare?u=alice&u=bob');
  await expect(rows(page).first()).toBeVisible();
  const gaps = await page.locator('.game-name-cell').evaluateAll((cells) =>
    cells.flatMap((cell) => {
      const text = cell.firstChild!;
      const range = document.createRange();
      range.selectNodeContents(text);
      const lines = [...range.getClientRects()];
      const badge = cell.querySelector('.status-mark')?.getBoundingClientRect();
      if (lines.length < 2 || !badge) return [];
      return [Math.round(badge.left - lines.at(-1)!.right)];
    }),
  );
  expect(gaps.length).toBeGreaterThan(0);
  for (const gap of gaps) expect(gap).toBeLessThanOrEqual(8);
});

test('F1 edge: a recently looked-up game recorded without a thumbnail shows its Steam capsule', async ({ page }) => {
  // Served, else its load error swaps in the letter placeholder before the check.
  await page.route('**/620/capsule_sm_120.jpg', (route) =>
    route.fulfill({
      contentType: 'image/svg+xml',
      body: '<svg xmlns="http://www.w3.org/2000/svg" width="120" height="45"/>',
    }),
  );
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

test("I1 edge: on a phone, a bundle's table starts high, its other actions behind More actions", async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== 'phone', 'phone layout only');
  await asPlayer(page, ALICE);
  await page.goto(`/lists/bundle/${BUNDLE.id}`);
  await expect(rows(page)).toHaveCount(4);
  // How many lines a row of controls takes, by the distinct tops of those shown.
  const lines = (selector: string) =>
    page
      .locator(selector)
      .evaluateAll(
        (els) =>
          new Set(els.filter((el) => el.checkVisibility()).map((el) => Math.round(el.getBoundingClientRect().top)))
            .size,
      );
  expect(await lines('.list-hero-stats > .list-stat')).toBe(1);
  expect(await lines('.list-hero-actions > *')).toBe(1);
  expect(await lines('.dt-toolbar-actions > *')).toBeLessThanOrEqual(2);
  // Room to spare: with wider text still, More actions must not drop to a line of its own.
  await page.addStyleTag({ content: '.list-hero-actions { letter-spacing: 1px }' });
  const rowY = (name: string) => page.getByRole('link', { name }).evaluate((el) => el.getBoundingClientRect().top);
  const moreY = await page
    .getByRole('button', { name: 'More actions' })
    .evaluate((el) => el.getBoundingClientRect().top);
  expect(Math.abs(moreY - (await rowY('Get this bundle ↗')))).toBeLessThan(5);
  await expect(page.getByRole('link', { name: 'View on IsThereAnyDeal ↗' })).toBeHidden();
  await page.getByRole('button', { name: 'More actions' }).click();
  await expect(page.getByRole('link', { name: 'View on IsThereAnyDeal ↗' })).toBeVisible();
});

test("C3 edge: on a phone, the hero's More actions centres its ⋯", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'phone', 'phone layout only');
  await asPlayer(page, ALICE);
  await page.goto('/lists/compare?u=alice&u=bob');
  const more = page.getByRole('button', { name: 'More actions' });
  const centre = (box: { x: number; y: number; width: number; height: number } | null) => [
    box!.x + box!.width / 2,
    box!.y + box!.height / 2,
  ];
  const [bx, by] = centre(await visibleBox(more));
  const [ix, iy] = centre(await visibleBox(more.locator('svg')));
  expect(Math.abs(ix - bx)).toBeLessThan(1);
  expect(Math.abs(iy - by)).toBeLessThan(1);
});

test('I1 edge: on a phone, small controls still take a 24px tap', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'phone', 'phone layout only');
  // True when a tap 12px from the centre, on each side, still lands on the control.
  const takes24pxTap = async (control: Locator) => {
    await control.scrollIntoViewIfNeeded();
    return control.evaluate((el) => {
      const r = el.getBoundingClientRect();
      const [x, y] = [r.left + r.width / 2, r.top + r.height / 2];
      const d = 11.99; // a hit test excludes a box's far edge: exactly 12 would demand 25px
      const points = [
        [x, y - d],
        [x, y + d],
        [x - d, y],
        [x + d, y],
      ];
      return points.every(([px, py]) => el.contains(document.elementFromPoint(px, py)));
    });
  };
  await asPlayer(page, ALICE);
  await page.goto('/');
  await page.getByRole('button', { name: 'New list' }).click();
  await page.getByRole('textbox', { name: 'List name' }).fill('Shortlist');
  await page.keyboard.press('Enter');
  expect(await takes24pxTap(page.locator('.list-tree').getByRole('link', { name: 'Shortlist' }))).toBe(true);
  expect(await takes24pxTap(rowMenu(page, 'Shortlist'))).toBe(true);
  await rowMenu(page, 'Shortlist').click();
  expect(await takes24pxTap(page.getByRole('button', { name: 'Rename Shortlist' }))).toBe(true);
  expect(await takes24pxTap(page.getByRole('button', { name: 'Delete Shortlist' }))).toBe(true);
  await page.keyboard.press('Escape');

  await page.goto('/lists/compare');
  expect(await takes24pxTap(page.getByRole('button', { name: 'Remove Alice' }))).toBe(true);

  await page.goto('/lists/owned');
  // A header sorts from anywhere in its cell, not just its label's button.
  const header = page.locator('.dt-th[data-col-key="releaseDate"]');
  expect(await takes24pxTap(header)).toBe(true);
  const label = await visibleBox(header.locator('.dt-th-sort'));
  const cell = await visibleBox(header);
  await page.mouse.click(label.x + 4, cell.y + cell.height - 3);
  await expect(header).toHaveAttribute('aria-sort', /ascending|descending/);
  expect(await takes24pxTap(page.getByRole('link', { name: 'About' }))).toBe(true);
  await page.locator('.btn--avatar-account').click();
  expect(await takes24pxTap(page.locator('.account-chip-panel').getByRole('link', { name: 'Wishlist' }))).toBe(true);
  await page.keyboard.press('Escape');
  await page.keyboard.press('?');
  expect(
    await takes24pxTap(page.getByRole('dialog', { name: 'Keyboard shortcuts' }).getByRole('button', { name: 'Close' })),
  ).toBe(true);

  await page.goto('/');
  const friends = page.locator('.account-friends summary');
  expect(await takes24pxTap(friends)).toBe(true);
  expect(await takes24pxTap(page.getByRole('button', { name: 'Unstar Alice' }))).toBe(true);
  expect(await takes24pxTap(page.getByRole('button', { name: 'Edit', exact: true }))).toBe(true);
  await page.getByRole('button', { name: 'Edit', exact: true }).click();
  expect(await takes24pxTap(page.getByRole('button', { name: 'Remove Alice' }))).toBe(true);
  await friends.click();
  expect(await takes24pxTap(page.locator('.btn--text-friends'))).toBe(true);

  await page.getByRole('button', { name: 'Add Steam Family account' }).click();
  const fields = page.getByPlaceholder('Steam name, profile URL, or 64-bit ID…');
  await fields.nth(0).fill('alice');
  await fields.nth(1).fill('bob');
  await page.getByRole('button', { name: 'Look up', exact: true }).click();
  expect(await takes24pxTap(page.locator('.account-members').getByRole('link', { name: 'Bob ↗' }))).toBe(true);
});

const TAP_PICKS = {
  id: 'picks',
  name: 'Picks',
  kind: 'manual',
  appids: [620, 105600, 1145360, 892970],
  parentId: null,
  order: 0,
  createdAt: 0,
  updatedAt: 0,
};
const TAP_CONTROLS =
  'a[href], button, input:not([type="hidden"]), select, textarea, summary, [role="button"], [role="link"], [role="tab"], [role="menuitem"], [tabindex]:not([tabindex="-1"])';
// The same hit test over every visible control in `scope`, each scrolled to the screen's middle;
// returns the misses as `tag.class`, or `tag "name"` for a control with no class.
async function tapMisses(page: Page, scope: string): Promise<{ checked: number; misses: string[] }> {
  const all = page.locator(scope).first().locator(TAP_CONTROLS);
  // Controls shown only on hover are measured once hovered (Playwright counts opacity 0 as visible).
  const hidden = await all.evaluateAll((els) =>
    els.flatMap((el, i) => (!el.checkVisibility({ opacityProperty: true }) && el.checkVisibility() ? [i] : [])),
  );
  const measure = (els: Element[]) =>
    els.flatMap((el) => {
      if (!el.checkVisibility({ opacityProperty: true, visibilityProperty: true })) return [];
      if ((el as HTMLButtonElement).disabled) return [];
      // A link in running text is exempt (WCAG 2.5.8).
      const text = (el.textContent ?? '').trim();
      if (
        el.tagName === 'A' &&
        getComputedStyle(el).display === 'inline' &&
        (el.parentElement?.textContent ?? '').trim().length > text.length
      )
        return [];
      el.scrollIntoView({ block: 'center', inline: 'center' });
      const r = el.getBoundingClientRect();
      // Visually hidden (a 1px input behind its label) or off screen until focused (the skip link).
      if (r.width <= 1 || r.height <= 1 || r.bottom <= 0 || r.right <= 0) return [];
      if (r.top >= innerHeight || r.left >= innerWidth) return [];
      // A label takes its input's tap; a header cell sorts from anywhere (the test above).
      const targets = [el, ...((el as HTMLInputElement).labels ?? [])];
      if (el.matches('.dt-th-sort')) targets.push(el.closest('.dt-th')!);
      // A row's game name opens what a tap anywhere on its row opens.
      if (el.matches('.game-name-link')) targets.push(el.closest('tr')!);
      const [x, y] = [r.left + r.width / 2, r.top + r.height / 2];
      const d = 11.99;
      const hit = [
        [x, y - d],
        [x, y + d],
        [x - d, y],
        [x + d, y],
      ].every(([px, py]) => targets.some((t) => t.contains(document.elementFromPoint(px, py))));
      // The router's own active/inactive mark says nothing about which link it is.
      const cls = [...el.classList].find((c) => c !== 'active' && c !== 'inactive') ?? '';
      const name =
        el.getAttribute('aria-label') ||
        text.slice(0, 40) ||
        el.getAttribute('title') ||
        el.getAttribute('placeholder') ||
        el.getAttribute('type') ||
        '';
      return [{ ok: hit, key: `${el.tagName.toLowerCase()}${cls ? `.${cls}` : ` "${name}"`}` }];
    });
  const results = await all.evaluateAll(measure);
  for (const i of hidden) {
    // The same locator for both: a hover adding controls would shift a separate index.
    const control = all.nth(i);
    await control.hover({ force: true });
    results.push(...(await control.evaluateAll(measure)));
  }
  return {
    checked: results.length,
    misses: [...new Set(results.filter((r) => !r.ok).map((r) => r.key))].sort(),
  };
}

// Each main route at 390px, and what opens over it; `scope` limits the sweep to an overlay.
const TAP_CASES: { name: string; url: string; player?: null; scope?: string; act?: (page: Page) => Promise<void> }[] = [
  { name: 'home-first-visit', url: '/', player: null },
  { name: 'home', url: '/' },
  { name: 'home-editing', url: '/', act: (page) => page.getByRole('button', { name: 'Edit', exact: true }).click() },
  {
    name: 'home-tree-menu',
    url: '/',
    scope: '[popover]:popover-open',
    act: (page) => page.getByRole('button', { name: 'More actions for Picks' }).click(),
  },
  { name: 'owned', url: '/lists/owned' },
  {
    name: 'owned-new-view',
    url: '/lists/owned',
    scope: '[popover]:popover-open',
    act: (page) => page.getByRole('button', { name: 'New view' }).click(),
  },
  {
    name: 'prefs',
    url: '/lists/owned',
    scope: '[popover]:popover-open',
    act: (page) => page.getByRole('button', { name: 'Preferences' }).click(),
  },
  {
    name: 'account-chip',
    url: '/lists/owned',
    scope: '[popover]:popover-open',
    act: (page) => page.locator('.btn--avatar-account').click(),
  },
  {
    name: 'shortcuts',
    url: '/lists/owned',
    scope: 'dialog[open]',
    act: (page) => page.keyboard.press('?'),
  },
  {
    name: 'rank-menu',
    url: '/lists/wishlist',
    scope: '[popover]:popover-open',
    // The menu shows once a ranking exists: the first click starts one.
    act: async (page) => {
      await page.getByRole('button', { name: /Rank this list/ }).click();
      await page.keyboard.press('Escape');
      await expect(page.getByRole('heading', { name: /^Ranking of/ })).toBeVisible();
      await page.goto('/lists/wishlist');
      await page.getByRole('button', { name: /Rank this list/ }).click();
    },
  },
  { name: 'compare-form', url: '/lists/compare' },
  { name: 'compare', url: '/lists/compare?u=alice&u=bob' },
  {
    name: 'compare-more',
    url: '/lists/compare?u=alice&u=bob',
    act: (page) => page.getByRole('button', { name: 'More actions' }).click(),
  },
  { name: 'bundle', url: `/lists/bundle/${PICK_BUNDLE.id}` },
  { name: 'bundles', url: '/bundles' },
  { name: 'user-list', url: '/lists/picks' },
  {
    name: 'rank',
    url: '/lists/picks',
    act: (page) => page.getByRole('button', { name: /Rank this list/ }).click(),
  },
  { name: 'search', url: '/search?q=hades', act: (page) => page.keyboard.press('Escape') },
  { name: 'about', url: '/about' },
  {
    name: 'panel',
    url: '/game/1145360',
    scope: '#game-panel',
    act: (page) => expect(page.locator('#panel-title')).toHaveText('Hades'),
  },
  {
    name: 'panel-dlc',
    url: '/lists/owned?game=620',
    scope: '#game-panel',
    act: (page) => expect(page.locator('#panel-title')).toHaveText('Portal 2'),
  },
  {
    name: 'panel-more',
    url: '/game/1145360',
    scope: '.panel-icon-more-menu',
    act: (page) => page.locator('#game-panel').getByRole('button', { name: 'More actions' }).click(),
  },
];

for (const c of TAP_CASES)
  test(`I1 edge: on a phone, every control takes a 24px tap — ${c.name}`, async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'phone', 'phone layout only');
    if (c.player !== null) await asPlayer(page, ALICE, { lists: [TAP_PICKS] });
    await page.goto(c.url);
    await page.waitForLoadState('networkidle');
    await c.act?.(page);
    const { checked, misses } = await tapMisses(page, c.scope ?? 'body');
    expect(checked, 'controls swept').toBeGreaterThan(0);
    expect(misses).toEqual([]);
  });

test('I2 edge: the lightbox opens focused on its media, with no ring; Tab brings one to its controls', async ({
  page,
}, testInfo) => {
  await asPlayer(page, ALICE);
  await page.goto('/lists/owned?game=1145360');
  const hero = page.getByRole('link', { name: 'Open in lightbox' });
  const ring = () => page.evaluate(() => document.activeElement!.matches(':focus-visible'));
  if (testInfo.project.name === 'phone') await hero.tap();
  else {
    await hero.focus();
    await page.keyboard.press('Enter');
  }
  await expect(page.locator('.lb-surface')).toBeFocused();
  // Opaque, so the panel behind doesn't show through around the media.
  await expect(page.locator('.lb-backdrop')).toHaveCSS('background-color', 'rgb(0, 0, 0)');
  await expect(page.locator('.lb-surface')).toHaveCSS('outline-style', 'none');
  if (testInfo.project.name === 'phone') return;
  await page.keyboard.press('Tab');
  await expect(page.locator('#screenshot-lightbox button:focus')).toHaveCount(1);
  expect(await ring()).toBe(true);
});

test('I2 edge: Tab cycles the lightbox controls on a game with a single item', async ({ page }, testInfo) => {
  // Serves the cover from localhost, so it loads instead of showing its Retry.
  await mockApi(page, { states: ['slow-media'] });
  await asPlayer(page, ALICE);
  await page.goto('/lists/owned?game=620');
  await page.getByRole('link', { name: 'Open in lightbox' }).focus();
  await page.keyboard.press('Enter');
  const img = page.locator('.lb-img');
  await expect.poll(() => img.evaluate((el: HTMLImageElement) => el.naturalWidth)).toBeGreaterThan(0);
  await expect(page.locator('.lb-surface')).toBeFocused();
  const focused = () =>
    page.evaluate(() => {
      const el = document.activeElement as HTMLElement;
      return el.checkVisibility({ visibilityProperty: true }) ? el.ariaLabel : null;
    });
  const seen: (string | null)[] = [];
  for (let i = 0; i < 6; i++) {
    await page.keyboard.press('Tab');
    seen.push(await focused());
  }
  // Zoom only where the 1280 px cover is drawn smaller: a phone, not desktop.
  const cycle =
    testInfo.project.name === 'phone'
      ? ['Previous game', 'Next game', 'Enter fullscreen', 'Zoom', 'Close lightbox']
      : ['Previous game', 'Next game', 'Present this media', 'Enter fullscreen', 'Close lightbox'];
  expect(seen).toEqual([...cycle, ...cycle].slice(0, 6));
});

test('I2 edge: a focused lightbox control stays visible while the controls idle out', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'desktop', 'keyboard');
  await page.clock.install();
  await asPlayer(page, ALICE);
  await page.goto('/lists/owned?game=1145360&shot=s1');
  await expect(page.locator('.lb-surface')).toBeFocused();
  await page.keyboard.press('Tab');
  const focused = page.locator('#screenshot-lightbox :is(button, a):focus-visible');
  await expect(focused).toHaveCount(1);
  await page.clock.runFor(4000);
  await expect(page.locator('#screenshot-lightbox')).not.toHaveClass(/lb-idle/);
  await expect(focused).toHaveCSS('opacity', '1');
});

test('I2 edge: the lightbox is modal; ? opens the shortcuts over it, and Esc closes the innermost', async ({
  page,
}) => {
  await asPlayer(page, ALICE);
  await page.goto('/lists/owned?game=1145360&shot=s1');
  const lb = page.locator('#screenshot-lightbox');
  await expect(page.locator('.lb-status')).toContainText('Screenshot 1 of 3');
  expect(await lb.evaluate((d) => d.matches(':modal'))).toBe(true); // the page behind is inert
  await page.keyboard.press('?');
  const shortcuts = page.getByRole('dialog', { name: 'Keyboard shortcuts' });
  await expect(shortcuts).toBeVisible();
  await page.keyboard.press('ArrowRight'); // the shortcuts dialog has the keyboard
  await page.keyboard.press('Escape');
  await expect(shortcuts).toBeHidden();
  await expect(lb).toHaveAttribute('open');
  await expect(page.locator('.lb-status')).toContainText('Screenshot 1 of 3');
  await page.keyboard.press('Escape');
  await expect(lb).not.toHaveAttribute('open');
  await expect(page.locator('#panel-title')).toHaveText('Hades');
  await expect(page).toHaveURL(/\?game=1145360$/);
});

test(
  'I2 edge: a lightbox the browser closes itself leaves the address and history as a close does',
  { tag: '@any-width' },
  async ({ page }) => {
    await asPlayer(page, ALICE);
    await page.goto('/lists/owned');
    await row(page, 'Hades').getByText('Hades').click();
    await page.getByRole('link', { name: 'Open in lightbox' }).click();
    await expect(page).toHaveURL(/&shot=/);
    // As the browser does when it won't let `cancel` be cancelled (no user activation since the last).
    await page.locator('#screenshot-lightbox').evaluate((d) => (d as HTMLDialogElement).close());
    await expect(page).toHaveURL(/\?game=1145360$/);
    await expect(page.locator('#panel-title')).toHaveText('Hades');
    await page.goBack();
    await expect(page.locator('#game-panel')).toBeHidden();
    await expect(page).toHaveURL(/\/lists\/owned$/);
  },
);

test(
  "I2 edge: the panel's current thumbnail is exposed, not only coloured",
  { tag: '@any-width' },
  async ({ page }) => {
    await asPlayer(page, ALICE);
    await page.goto('/lists/owned?game=1145360');
    const current = page.locator('.panel-film-item[aria-current="true"]');
    await expect(current).toHaveAccessibleName('Cover');
    await page.getByRole('button', { name: 'Screenshot 2 of 3' }).click();
    await expect(current).toHaveAccessibleName('Screenshot 2 of 3');
    await expect(current).toHaveCount(1);
  },
);

test(
  "I2 edge: the open game's row is exposed as current, not only coloured",
  { tag: '@any-width' },
  async ({ page }) => {
    await asPlayer(page, ALICE);
    await page.goto('/lists/owned?game=1145360');
    const current = page.locator('.dt-tr[aria-current="true"]');
    await expect(current).toHaveCount(1);
    await expect(current).toContainText('Hades');
    await page.getByRole('button', { name: 'Close', exact: true }).click();
    await expect(current).toHaveCount(0);
  },
);

test(
  'I2 edge: Esc closing the panel returns focus to the row it was showing',
  { tag: '@any-width' },
  async ({ page }) => {
    await asPlayer(page, ALICE);
    await page.goto('/lists/owned?game=1145360');
    await expect(page.locator('.game-panel')).toBeVisible();
    // The panel can open before the rows land, leaving ↓ nothing to step to.
    await expect(rows(page)).toHaveCount(6);
    await page.keyboard.press('ArrowDown');
    await expect(page).not.toHaveURL(/[?&]game=1145360\b/);
    const shown = new URL(page.url()).searchParams.get('game');
    await page.keyboard.press('Escape');
    await expect(page.locator('.game-panel')).toBeHidden();
    await expect(page.locator(`tr.dt-tr[data-row-key="${shown}"]`)).toBeFocused();
    await page.keyboard.press('ArrowDown');
    await expect(page.locator(`tr.dt-tr[data-row-key="${shown}"]`)).not.toBeFocused();
    await expect(page.locator('tr.dt-tr:focus')).toHaveCount(1);
  },
);

test(
  'I2 edge: the Close button closing the panel returns focus to the row it was showing',
  { tag: '@any-width' },
  async ({ page }) => {
    await asPlayer(page, ALICE);
    await page.goto('/lists/owned');
    await row(page, 'Hades').getByText('Hades').click();
    await expect(page.locator('#panel-title')).toHaveText('Hades');
    await page.keyboard.press('ArrowDown');
    await expect(page.locator('#panel-title')).not.toHaveText('Hades');
    const shown = new URL(page.url()).searchParams.get('game');
    await page.getByRole('button', { name: 'Close', exact: true }).click();
    await expect(page.locator('.game-panel')).toBeHidden();
    await expect(page.locator(`tr.dt-tr[data-row-key="${shown}"]`)).toBeFocused();
  },
);

test('F1 edge: closing the lightbox moves the list only to a game stepped to under it', async ({ page }) => {
  await mockApi(page, { states: ['big-library'] });
  await asPlayer(page, ALICE);
  await page.goto('/lists/owned');
  await expect(page.locator('tr.dt-tr').nth(45)).toHaveCount(1); // well below the fold
  const key = await page.locator('tr.dt-tr').nth(45).getAttribute('data-row-key');
  const target = page.locator(`tr.dt-tr[data-row-key="${key}"]`);
  await target.locator('td').nth(1).click();
  await expect(page).toHaveURL(new RegExp(`game=${key}`));
  await expect(target).toBeInViewport();
  // The viewer browses away from it, then looks at its media.
  await page.evaluate(() => {
    scrollTo(0, 0);
    document.querySelector('.app-scroll')?.scrollTo(0, 0);
  });
  await expect(target).not.toBeInViewport();
  await page.getByRole('link', { name: 'Open in lightbox' }).click();
  await expect(page.locator('#screenshot-lightbox')).toHaveAttribute('open', '');
  await page.keyboard.press('Escape');
  await expect(page.locator('#screenshot-lightbox')).toBeHidden();
  await expect(target).not.toBeInViewport();
});

test('F1 edge: a lightbox closed mid-burst fetches nothing more', async ({ page }) => {
  await mockApi(page, { states: ['cdn-media'] });
  await steamCdn(page);
  const fulls: string[] = [];
  page.on('request', (r) => /\.1920x1080\./.test(r.url()) && fulls.push(r.url().replace(/.*\/apps\//, '')));
  await page.clock.install();
  await page.goto('/game/1145360?shot=s1');
  const img = page.locator('#screenshot-lightbox .lb-img');
  await expect(img).toHaveAttribute('src', /ss_1\.1920x1080/);
  await page.clock.pauseAt(Date.now() + 60_000);
  await page.keyboard.press('ArrowRight');
  await page.clock.runFor(150);
  await page.keyboard.press('ArrowRight'); // shot 3: its full image waits for the burst to stop
  await expect(img).toHaveAttribute('src', /ss_3\./);
  await page.keyboard.press('Escape');
  await expect(page.locator('#screenshot-lightbox')).toBeHidden();
  await page.clock.runFor(1000);
  // The hero behind loads shot 3 as the lightbox closes; the closed lightbox neither swaps it in nor preloads around it.
  await expect(img).toHaveAttribute('src', /ss_3\.600x338/);
  expect(fulls.filter((f) => /ss_4\./.test(f))).toEqual([]);
  await expect(page.locator('.lb-ghost')).toHaveCount(0);
});

test("F1 edge: on a phone, a swipe onto a picture still loading doesn't snap the one left back", async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== 'phone', 'touch only');
  await mockApi(page, { states: ['cdn-media'] });
  const cdn = await steamCdn(page);
  cdn.hold(/\/1145360\/ss_2\./); // thumbnail and full image
  await page.goto('/game/1145360?shot=s1');
  const img = page.locator('#screenshot-lightbox .lb-img');
  await expect(img).toHaveAttribute('src', /ss_1\.1920x1080/);
  const box = await visibleBox(img);
  const [cx, cy] = [box.x + box.width / 2, box.y + box.height / 2];
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: cx + 80, y: cy }] });
  for (const x of [cx + 40, cx - 20, cx - 100])
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y: cy }] });
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await expect(page.locator('.lb-counter-n')).toHaveText('3 / 7');
  // Gone with the finger, not back in the middle while the next one loads: its frame comes in from where the finger left it.
  await expect(img).not.toHaveAttribute('src');
  const frame = page.locator('#screenshot-lightbox .lb-frame');
  await expect(frame).toBeVisible();
  // The finger left it 180 px left of the centre: the next comes in a screen's width to the right of that.
  const enterFrom = await page.evaluate(() => `${innerWidth - 180}px 0`);
  expect(await frame.evaluate((el) => el.style.getPropertyValue('--lb-enter-from'))).toBe(enterFrom);
});

test("F1 edge: on a phone, a swipe whose peek drew the neighbour's thumbnail enters with it", async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== 'phone', 'touch only');
  await mockApi(page, { states: ['cdn-media'] });
  const cdn = await steamCdn(page);
  cdn.hold(/\/1145360\/ss_2\.1920x1080/);
  await page.goto('/game/1145360?shot=s1');
  const img = page.locator('#screenshot-lightbox .lb-img');
  await expect(img).toHaveAttribute('src', /ss_1\.1920x1080/);
  const enters = await recordLbEnters(page);
  const box = await visibleBox(img);
  const [cx, cy] = [box.x + box.width / 2, box.y + box.height / 2];
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: cx + 80, y: cy }] });
  for (const x of [cx + 40, cx - 20, cx - 100])
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y: cy }] });
  const peek = page.locator('.lb-peek');
  await expect(peek).toHaveAttribute('src', /ss_2\.600x338/);
  await expect.poll(() => peek.evaluate((el: HTMLImageElement) => el.complete && el.naturalWidth > 0)).toBe(true);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await expect(page.locator('.lb-counter-n')).toHaveText('3 / 7');
  expect((await enters())![0]).toEqual({ src: expect.stringMatching(/ss_2\.600x338/), opacity: '1' });
});

test("F1 edge: the panel's ground isn't sampled under the lightbox's game steps, only as it closes", async ({
  page,
}) => {
  await asPlayer(page, ALICE);
  const capsules: string[] = [];
  await page.route(/steamstatic\.com\/.*capsule/, (route) => {
    capsules.push(route.request().url());
    return route.fulfill({
      contentType: 'image/svg+xml',
      body: '<svg xmlns="http://www.w3.org/2000/svg" width="231" height="87"><rect width="231" height="87" fill="#d22"/></svg>',
    });
  });
  await page.goto('/lists/owned?game=1145360&shot=s1');
  await expect(page.locator('.lb-caption-text')).toHaveText('Hades');
  await expect(page.locator('#game-panel')).toHaveAttribute('style', /--panel-tint/);
  capsules.length = 0;
  for (let i = 0; i < 3; i++) {
    const before = await page.locator('.lb-caption-text').textContent();
    await page.keyboard.press('ArrowDown');
    await expect(page.locator('.lb-caption-text')).not.toHaveText(before!);
  }
  expect(capsules).toEqual([]); // neither the tint nor the list scrolling to each game behind
  await page.keyboard.press('Escape');
  await expect(page.locator('#screenshot-lightbox')).toBeHidden();
  await expect(page.locator('#game-panel')).toHaveAttribute('style', /--panel-tint/);
});

test("I2 edge: the panel's ground takes a trace of the game's art, and stays neutral when the art can't be read", async ({
  page,
}) => {
  await asPlayer(page, ALICE);
  const panel = page.locator('.game-panel');
  // The mock's CDN is unreachable: no tint, the plain surface.
  await page.goto('/lists/owned?game=1145360');
  await expect(page.locator('#panel-title')).toHaveText('Hades');
  const neutral = await panel.evaluate((el) => getComputedStyle(el).backgroundColor);
  expect(await panel.evaluate((el) => el.style.getPropertyValue('--panel-tint'))).toBe('');
  // A red capsule: the ground turns faintly red, dark enough to keep its text's contrast.
  await page.route(/steamstatic\.com/, (route) =>
    route.fulfill({
      contentType: 'image/svg+xml',
      body: '<svg xmlns="http://www.w3.org/2000/svg" width="231" height="87"><rect width="231" height="87" fill="#d22"/></svg>',
    }),
  );
  await page.reload();
  await expect(panel).toHaveAttribute('style', /--panel-tint: oklch\(0\.17 0\.040 /);
  await expect(panel).not.toHaveCSS('background-color', neutral);
  await expect(page.locator('.panel-header-sticky')).toHaveCSS(
    'background-color',
    await panel.evaluate((el) => getComputedStyle(el).backgroundColor),
  );
});

test(
  'F1 edge: under reduced motion the lightbox opens and closes without morphing',
  { tag: '@any-width' },
  async ({ page }) => {
    await asPlayer(page, ALICE);
    await page.goto('/lists/owned?game=1145360');
    await expect(page.locator('.panel-hero-img')).not.toHaveClass(/loading/);
    await page.evaluate(() => {
      const w = window as unknown as { transitions: number };
      w.transitions = 0;
      const start = document.startViewTransition.bind(document);
      document.startViewTransition = (cb) => (w.transitions++, start(cb));
    });
    await page.getByRole('link', { name: 'Open in lightbox' }).click();
    await expect(page.locator('#screenshot-lightbox')).toHaveAttribute('open');
    await page.keyboard.press('ArrowRight');
    await expect(page.locator('.lb-status')).toContainText('Trailer 1 of 1');
    await page.keyboard.press('Escape');
    await expect(page.locator('#screenshot-lightbox')).toBeHidden();
    expect(await page.evaluate(() => (window as unknown as { transitions: number }).transitions)).toBe(0);
  },
);

// Counts the panel's sliding-out copies, and the ids they duplicate while there.
async function watchPanelGhosts(page: Page) {
  await page.evaluate(() => {
    const w = window as unknown as { ghosts: number; dupIds: number; ghostRefs: number };
    w.ghosts = 0;
    w.dupIds = 0;
    w.ghostRefs = 0;
    new MutationObserver((records) => {
      for (const r of records)
        for (const n of r.addedNodes)
          if ((n as Element).classList?.contains('panel-ghost')) {
            w.ghosts++;
            const ids = [...document.querySelectorAll('[id]')].map((e) => e.id);
            w.dupIds += ids.length - new Set(ids).size;
            w.ghostRefs += (n as Element).querySelectorAll('[aria-controls], [aria-labelledby]').length;
          }
    }).observe(document.body, { childList: true, subtree: true });
  });
  return () => page.evaluate(() => (window as unknown as { ghosts: number; dupIds: number }).ghosts);
}

test(
  'I2 edge: under reduced motion, a closed panel leaves no sliding copy',
  { tag: '@any-width' },
  async ({ page }) => {
    await asPlayer(page, ALICE);
    await page.goto('/lists/owned?game=1145360');
    await expect(page.locator('#panel-title')).toHaveText('Hades');
    const ghosts = await watchPanelGhosts(page);
    await page.getByRole('button', { name: 'Close' }).click();
    await expect(page.locator('#panel-title')).toBeHidden();
    expect(await ghosts()).toBe(0);
  },
);

// Clicks a section's toggle and reports, in that same task, its body's state.
// `to`: the height the slide ends at.
const toggleSectionNow = (toggle: Locator) =>
  toggle.evaluate((b: HTMLElement) => {
    b.click();
    const body = document.getElementById(b.getAttribute('aria-controls')!);
    const slot = body?.closest<HTMLElement>('.panel-drawer-slot, .panel-card-slot');
    const animations = slot?.getAnimations() ?? [];
    const to = (animations[0]?.effect as KeyframeEffect | undefined)?.getKeyframes().at(-1)?.height;
    return body && { animations: animations.length, inert: body.inert, to: parseFloat(String(to)) };
  });

test('I2 edge: under reduced motion, a section shuts at once', async ({ page }) => {
  await asPlayer(page, ALICE);
  await page.goto('/lists/owned?game=1145360');
  const toggle = cardButton(page, 'DLC');
  await toggle.click();
  await expect(page.locator('#panel-card-dlc-body')).toBeVisible();
  expect(await toggleSectionNow(toggle)).toBeNull();
});

test.describe('with motion on', () => {
  test.use({ reducedMotion: 'no-preference' });

  test('F1 edge: the lightbox closes without morphing onto a hero that has no picture yet', async ({ page }) => {
    await mockApi(page, { states: ['cdn-media'] });
    const cdn = await steamCdn(page);
    cdn.hold(/\/1145360\/ss_2\.1920x1080/); // its preload too
    await asPlayer(page, ALICE);
    await page.goto('/lists/owned?game=1145360&shot=s1');
    const img = page.locator('#screenshot-lightbox .lb-img');
    await expect(img).toHaveAttribute('src', /ss_1\.1920x1080/);
    await page.evaluate(() => {
      const w = window as unknown as { transitions: number };
      w.transitions = 0;
      const start = document.startViewTransition.bind(document);
      document.startViewTransition = (cb) => (w.transitions++, start(cb));
    });
    await page.keyboard.press('ArrowRight');
    await expect(img).toHaveAttribute('src', /ss_2\.600x338/); // the full image still held
    await page.keyboard.press('Escape');
    await expect(page.locator('#screenshot-lightbox')).toBeHidden();
    expect(await page.evaluate(() => (window as unknown as { transitions: number }).transitions)).toBe(0);
  });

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

  test('L3 edge: a sort slides each row to its new place; typing a search moves nothing', async ({ page }) => {
    await asPlayer(page, ALICE);
    await page.goto('/lists/owned');
    await expect(rows(page)).toHaveCount(6);
    await expect(page.locator('.dt-tr--arrive')).toHaveCount(0);
    // Records each row slide's start offset as it begins: a 250 ms slide may be over by the next round trip.
    await page.evaluate(() => {
      const w = window as unknown as { slides: string[] };
      w.slides = [];
      const animate = Element.prototype.animate;
      Element.prototype.animate = function (this: Element, ...args: Parameters<Element['animate']>) {
        const [frames, options] = args as [Keyframe[], KeyframeAnimationOptions];
        if (options?.id === 'row-slide') w.slides.push(String(frames[0].translate ?? 'fade'));
        return animate.apply(this, args);
      };
    });
    const slides = () => page.evaluate(() => (window as unknown as { slides: string[] }).slides.splice(0));
    // Synthetic: the slide's start positions are read on the pointerdown.
    await page.locator('.dt-th-sort', { hasText: 'Name' }).evaluate((b: HTMLElement) => {
      b.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
      b.click();
    });
    await expect(rows(page).first()).toContainText('Hades');
    const started = await slides();
    expect(started.length).toBeGreaterThan(0);
    for (const offset of started) expect(offset).toMatch(/^0 -?\d+(\.\d+)?px$/);
    await page.evaluate(() => document.getAnimations().forEach((a) => a.id === 'row-slide' && a.finish()));
    expect(
      await page.evaluate(() =>
        [...document.querySelectorAll('tr[data-row-key]')].map((r) => {
          const cs = getComputedStyle(r);
          return `${cs.translate} ${cs.opacity}`;
        }),
      ),
    ).toEqual(Array(6).fill('none 1'));
    await page.locator('.dt-toolbar input').first().pressSequentially('hades');
    await expect(rows(page)).toHaveCount(1);
    expect(await slides()).toEqual([]);
  });

  test('L5 edge: a banner comes down into place from its first frame', { tag: '@any-width' }, async ({ page }) => {
    await page.addInitScript(() => {
      const w = window as unknown as { bannerFirstFrame: number | null };
      w.bannerFirstFrame = null;
      new MutationObserver(() => {
        const banner = document.querySelector('.pref-unsaved-banner');
        if (!banner || w.bannerFirstFrame !== null) return;
        w.bannerFirstFrame = -1;
        // Read in the frame it first paints: its transition has only just started there.
        requestAnimationFrame(() => (w.bannerFirstFrame = Number(getComputedStyle(banner).opacity)));
      }).observe(document, { childList: true, subtree: true });
    });
    await asPlayer(page, ALICE);
    const tv = JSON.stringify({ sorts: [{ key: 'name', dir: 'desc' }] });
    await page.goto(`/lists/owned?tv=${encodeURIComponent(tv)}`);
    const banner = page.locator('.pref-unsaved-banner');
    await expect(banner).toHaveCSS('opacity', '1');
    await expect(banner).toHaveCSS('translate', 'none');
    const first = await page.evaluate(() => (window as unknown as { bannerFirstFrame: number }).bannerFirstFrame);
    expect(first).toBeGreaterThanOrEqual(0);
    expect(first).toBeLessThan(1);
  });

  test('A1 edge: an Explore card lifts under a mouse and stays up at its bottom edge; not under a finger', async ({
    page,
  }, testInfo) => {
    await asPlayer(page, ALICE);
    await page.goto('/');
    const card = page
      .locator('.explore-card')
      .filter({ has: page.getByRole('link', { name: 'Wishlist', exact: true }) });
    const box = await visibleBox(card);
    await page.mouse.move(box.x + box.width / 2, box.y + box.height - 1);
    if (testInfo.project.name === 'phone') {
      await expect(card).toHaveCSS('translate', 'none');
      return;
    }
    await expect(card).toHaveCSS('translate', '0px -3px');
    await page.evaluate(() => document.getAnimations().forEach((a) => a.finish()));
    // A move re-tests the hover against the lifted card, at once: without the gap filled, it drops.
    await page.mouse.move(box.x + box.width / 2 + 1, box.y + box.height - 1);
    expect(await card.evaluate((c) => c.matches(':hover'))).toBe(true);
  });

  test(
    'B1 edge: a hero count counts to its new value, the final value what is read out throughout',
    { tag: '@any-width' },
    async ({ page }) => {
      await asPlayer(page, ALICE);
      await page.goto('/bundles');
      const fresh = page.getByRole('button', { name: /^New \d/ });
      await expect(fresh).toHaveAccessibleName(/^New 2\b/);
      // Showing only the bundle ending soon leaves one of the two new ones. Read in the click's own
      // task: the count is over 400 ms later.
      const mid = await page.getByRole('button', { name: /^Ending soon \d/ }).evaluate((b: HTMLElement) => {
        b.click();
        const drawn = document.querySelector('.list-stat-count');
        return { drawn: drawn?.textContent, hidden: drawn?.ariaHidden, read: drawn?.nextElementSibling?.textContent };
      });
      expect(mid).toEqual({ drawn: '2', hidden: 'true', read: '1' });
      await expect(page.locator('.list-stat-count')).toHaveCount(0);
      await expect(fresh).toHaveAccessibleName(/^New 1\b/);
      await expect(fresh.locator('.list-stat-value')).toHaveText('1');
    },
  );

  test(
    'I2 edge: a click slides a section open and shut, its body inert on the way out; a reopened game just shows it',
    { tag: '@any-width' },
    async ({ page }) => {
      await asPlayer(page, ALICE);
      await page.goto('/lists/owned?game=1145360');
      const toggle = cardButton(page, 'DLC');
      const body = page.locator('#panel-card-dlc-body');
      // Not the loading shimmer's endless loop, which can't be finished.
      const finishAll = () =>
        page.evaluate(() =>
          document.getAnimations().forEach((a) => a.effect?.getComputedTiming().endTime !== Infinity && a.finish()),
        );
      const opening = await toggleSectionNow(toggle);
      expect(opening).toMatchObject({ animations: 1, inert: false });
      await finishAll();
      await expect(body).toBeVisible();
      // Into an empty drawer, the slide still ends at the drawer's height, not 0.
      const slot = body.locator('xpath=ancestor::div[contains(@class, "-slot")][1]');
      expect(opening!.to).toBeGreaterThan(0);
      expect(opening!.to).toBeCloseTo(await slot.evaluate((el) => el.getBoundingClientRect().height), 0);
      expect(await toggleSectionNow(toggle)).toEqual({ animations: 1, inert: true, to: 0 });
      await finishAll();
      await expect(body).toHaveCount(0);
      await toggle.click();
      await finishAll();
      await page.getByRole('link', { name: 'Next game' }).click();
      await expect(page.locator('#panel-title')).not.toHaveText('Hades');
      await page.getByRole('link', { name: 'Previous game' }).click();
      await expect(page.locator('#panel-title')).toHaveText('Hades');
      await expect(body).toBeVisible();
      expect(await body.evaluate((b) => b.getAnimations().length)).toBe(0);
    },
  );

  test(
    'I2 edge: a closed panel slides out as a copy without ids, which then goes',
    { tag: '@any-width' },
    async ({ page }) => {
      await asPlayer(page, ALICE);
      await page.goto('/lists/owned?game=1145360');
      await expect(page.locator('#panel-title')).toHaveText('Hades');
      const ghosts = await watchPanelGhosts(page);
      await page.getByRole('button', { name: 'Close' }).click();
      await expect.poll(ghosts).toBe(1);
      expect(await page.evaluate(() => (window as unknown as { dupIds: number }).dupIds)).toBe(0);
      // Nor references to ids the live panel answers.
      expect(await page.evaluate(() => (window as unknown as { ghostRefs: number }).ghostRefs)).toBe(0);
      await expect(page.locator('.panel-ghost')).toHaveCount(0);
      await expect(page.locator('#panel-title')).toBeHidden();
      await expect(row(page, 'Hades')).toBeFocused();
    },
  );

  test('I2 edge: leaving the route closes the panel without a sliding copy', async ({ page }) => {
    await asPlayer(page, ALICE);
    await page.goto('/lists/owned?game=1145360');
    await expect(page.locator('#panel-title')).toHaveText('Hades');
    const ghosts = await watchPanelGhosts(page);
    // A DOM click: on a phone the panel covers the nav.
    await page.getByRole('link', { name: 'Home', exact: true }).evaluate((a: HTMLElement) => a.click());
    await expect(page).toHaveURL(/\/$/);
    await expect(page.locator('#panel-title')).toBeHidden();
    expect(await ghosts()).toBe(0);
  });

  test('I2 edge: on a phone, a swiped-away panel leaves no second, sliding copy', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'phone', 'touch only');
    await page.clock.install();
    await asPlayer(page, ALICE);
    await page.goto('/lists/owned?game=1145360');
    await expect(page.locator('#panel-title')).toHaveText('Hades');
    const ghosts = await watchPanelGhosts(page);
    // Synthetic events: Chromium holds back real touchmoves within its slop.
    await page.locator('#panel-title').evaluate((title) => {
      const y = title.getBoundingClientRect().top + 5;
      const fire = (type: string, x: number) => {
        const touch = new Touch({ identifier: 1, target: title, clientX: x, clientY: y });
        const touches = type === 'touchend' ? [] : [touch];
        title.dispatchEvent(
          new TouchEvent(type, { bubbles: true, cancelable: true, touches, changedTouches: [touch] }),
        );
      };
      fire('touchstart', 40);
      for (const x of [50, 100, 160, 220]) fire('touchmove', x);
      fire('touchend', 220);
    });
    await page.clock.runFor(500);
    await expect(page.locator('#panel-title')).toBeHidden();
    expect(await ghosts()).toBe(0);
  });

  test('I2 edge: the panel slides in to rest, focus on its title', { tag: '@any-width' }, async ({ page }) => {
    await asPlayer(page, ALICE);
    await page.goto('/lists/owned');
    await row(page, 'Hades').getByText('Hades').click();
    const panel = page.locator('.game-panel');
    await expect(panel).toHaveCSS('opacity', '1');
    await expect(panel).toHaveCSS('translate', 'none');
    await expect(page.locator('#panel-title')).toHaveText('Hades');
    await expect(page.locator('#panel-title')).toBeFocused();
    await expect(page.locator('.panel-hero-img')).toHaveCSS('opacity', '1');
  });

  for (const viewTransitions of [true, false]) {
    test(`I2 edge: a row click morphs into the panel's hero, focus on its title, Back closing it (View Transitions ${viewTransitions ? 'on' : 'absent'})`, async ({
      page,
    }) => {
      if (!viewTransitions)
        await page.addInitScript(() => delete (Document.prototype as Partial<Document>).startViewTransition);
      // The morph needs a loaded thumbnail; the CDN is otherwise unreachable here.
      await page.route(/steamstatic\.com/, (route) =>
        route.fulfill({
          contentType: 'image/svg+xml',
          body: '<svg xmlns="http://www.w3.org/2000/svg" width="231" height="87"><rect width="231" height="87" fill="#468"/></svg>',
        }),
      );
      await asPlayer(page, ALICE);
      await page.goto('/lists/owned');
      await expect(rows(page)).toHaveCount(6);
      await expect(row(page, 'Hades').locator('.game-thumb')).toHaveJSProperty('complete', true);
      // The hero's name as the new view is captured: its image loading within the wait (as a cached
      // one does) once cleared the hero's whole style attribute, name included, so nothing morphed.
      const started = page.evaluate(
        () =>
          new Promise<string | false>((resolve) => {
            const start = document.startViewTransition?.bind(document);
            if (!start) return resolve(false);
            document.startViewTransition = (cb) =>
              start(async () => {
                await (cb as () => Promise<void>)();
                resolve(document.querySelector<HTMLElement>('#panel-hero .panel-hero-main')!.style.viewTransitionName);
              });
          }),
      );
      await row(page, 'Hades').getByText('Hades').click();
      expect(await started).toBe(viewTransitions && 'game-art');
      await expect(page.locator('#panel-title')).toHaveText('Hades');
      await expect(page.locator('#panel-title')).toBeFocused();
      await expect(page.locator('.panel-hero-img')).toHaveCSS('opacity', '1');
      await expect(page.locator('.game-panel')).toHaveCSS('translate', 'none');
      await expect(page.locator('[style*="view-transition-name"]')).toHaveCount(0);
      await page.goBack();
      await expect(page.locator('.game-panel')).toBeHidden();
      await expect(page).not.toHaveURL(/[?&]game=/);
    });
  }

  test(
    "F1 edge: a click on the panel's picture grows it into the lightbox, focused, Back closing only that",
    { tag: '@any-width' },
    async ({ page }) => {
      await asPlayer(page, ALICE);
      await page.goto('/lists/owned?game=1145360');
      await page.getByRole('button', { name: 'Screenshot 1 of 3' }).click();
      await expect(page.locator('.panel-hero-img')).not.toHaveClass(/loading/);
      const started = page.evaluate(
        () =>
          new Promise<boolean>((resolve) => {
            const start = document.startViewTransition.bind(document);
            document.startViewTransition = (cb) => (resolve(true), start(cb));
          }),
      );
      await page.getByRole('link', { name: 'Open in lightbox' }).click();
      expect(await started).toBe(true);
      await expect(page.locator('.lb-surface')).toBeFocused();
      await expect(page.locator('#screenshot-lightbox')).toHaveCSS('opacity', '1');
      await expect(page.locator('.lb-img')).toHaveAttribute('src', /Screenshot%201%3C/);
      await expect(page.locator('.lb-img')).toHaveCSS('opacity', '1');
      await expect(page.locator('[style*="view-transition-name"]')).toHaveCount(0);
      await page.goBack();
      await expect(page.locator('#screenshot-lightbox')).toBeHidden();
      await expect(page.locator('#panel-title')).toHaveText('Hades');
    },
  );

  test(
    'F1 edge: closing the lightbox shrinks its picture back into the panel; a step fades the old one out',
    { tag: '@any-width' },
    async ({ page }) => {
      await asPlayer(page, ALICE);
      await page.goto('/lists/owned?game=1145360');
      await page.getByRole('button', { name: 'Screenshot 1 of 3' }).click();
      await expect(page.locator('.panel-hero-img')).not.toHaveClass(/loading/);
      await page.getByRole('link', { name: 'Open in lightbox' }).click();
      await expect(page.locator('#screenshot-lightbox')).toHaveCSS('opacity', '1');
      await expect(page.locator('.lb-img')).not.toHaveClass(/lb-anim/);
      // Recorded as they happen: the ghost and the entry class live only as long as the animation, which load can outrun.
      await page.evaluate(() => {
        const w = window as unknown as { seen: string[] };
        w.seen = [];
        const img = document.querySelector('.lb-img')!;
        new MutationObserver(() => w.seen.push(img.className)).observe(img, { attributeFilter: ['class'] });
        new MutationObserver((records) => {
          for (const r of records)
            for (const n of r.addedNodes) if ((n as Element).classList?.contains('lb-ghost')) w.seen.push('ghost');
        }).observe(document.querySelector('.lb-stage')!, { childList: true });
      });
      await page.keyboard.press('ArrowRight');
      const seen = () => page.evaluate(() => (window as unknown as { seen: string[] }).seen);
      await expect.poll(seen).toContain('ghost');
      await expect.poll(seen).toContainEqual(expect.stringMatching(/lb-anim-right/));
      await expect(page.locator('.lb-ghost')).toHaveCount(0); // gone once faded
      await expect(page.locator('.lb-img')).not.toHaveClass(/lb-anim/);
      await page.evaluate(() => {
        const w = window as unknown as { transitions: number };
        w.transitions = 0;
        const start = document.startViewTransition.bind(document);
        document.startViewTransition = (cb) => (w.transitions++, start(cb));
      });
      await page.keyboard.press('Escape');
      expect(await page.evaluate(() => (window as unknown as { transitions: number }).transitions)).toBe(1);
      await expect(page.locator('#screenshot-lightbox')).toBeHidden();
      await expect(page.locator('.panel-hero-img')).toHaveAttribute('src', /Screenshot%202/);
      await expect(page.locator('[style*="view-transition-name"]')).toHaveCount(0);
      await expect(page.locator('.panel-hero-open')).toBeFocused();
    },
  );

  test('F1 edge: a swiped-away screenshot carries on out beside the next, not fading where it was let go', async ({
    page,
  }, testInfo) => {
    test.skip(testInfo.project.name !== 'phone', 'touch only');
    await page.goto('/game/1145360?shot=s1');
    const img = page.locator('#screenshot-lightbox .lb-img');
    await expect(img).toHaveAttribute('alt', /Screenshot 1 of 3/); // not the lone Cover: it takes no step
    await expect(img).toHaveCSS('opacity', '1');
    // Read as it's added: it lives only for its animation.
    await page.evaluate(() => {
      const w = window as unknown as { ghost: { animation: string; to: string } | null };
      w.ghost = null;
      new MutationObserver((records) => {
        for (const r of records)
          for (const n of r.addedNodes) {
            const el = n as HTMLElement;
            if (!el.classList?.contains('lb-ghost')) continue;
            w.ghost = { animation: getComputedStyle(el).animationName, to: el.style.getPropertyValue('--lb-exit-to') };
          }
      }).observe(document.querySelector('.lb-stage')!, { childList: true });
    });
    const box = await visibleBox(img);
    const y = box.y + box.height / 2;
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: 300, y }] });
    for (const x of [260, 200, 120])
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y }] });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await expect(page.locator('.lb-status')).toContainText('Screenshot 2 of 3');
    const ghost = await page.evaluate(() => (window as unknown as { ghost: { animation: string; to: string } }).ghost);
    const enterFrom = await img.evaluate((el) => el.style.getPropertyValue('--lb-enter-from'));
    // As far as the next one comes in, so the two move as one.
    expect(ghost.animation).toBe('lb-exit');
    expect(parseFloat(ghost.to)).toBe(-parseFloat(enterFrom));
  });

  test("F1 edge: a step slides at once onto the next picture's frame, where its thumbnail lands and sharpens", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 600 }); // height-bound: the box follows the URL's aspect
    await mockApi(page, { states: ['cdn-media'] });
    const cdn = await steamCdn(page);
    const releaseThumb = cdn.hold(/\/1145360\/ss_2\.600x338/);
    const releaseFull = cdn.hold(/\/1145360\/ss_2\.1920x1080/); // its preload too
    await page.clock.install();
    await page.goto('/game/1145360?shot=s1');
    const img = page.locator('#screenshot-lightbox .lb-img');
    const frame = page.locator('#screenshot-lightbox .lb-frame');
    await expect(img).toHaveAttribute('src', /ss_1\.1920x1080/);
    await expect(img).toHaveCSS('opacity', '1');
    const srcs = await recordLbSrcs(page);
    await page.clock.pauseAt(Date.now() + 60_000);
    // Slowed down, so what the slide moves is still there to be read.
    await page.addStyleTag({ content: '.lb-ghost, .lb-img, .lb-frame { animation-duration: 60s !important; }' });

    await page.keyboard.press('ArrowRight');
    await expect(page.locator('.lb-counter-n')).toHaveText('3 / 7');
    // At once, the clock paused: shot 1 pushed out, the frame coming in with nothing of shot 1 in it.
    await expect(page.locator('.lb-ghost')).toHaveAttribute('src', /ss_1\.1920x1080/);
    await expect(img).toHaveClass(/lb-anim-right/);
    await expect(img).not.toHaveAttribute('src');
    await expect(frame).toBeVisible();
    await expect(frame).toHaveClass(/lb-anim-right/);

    const box = await lbSize(frame);
    releaseThumb();
    await expect(img).toHaveAttribute('src', /ss_2\.600x338/);
    // Lands on its frame, which goes once the picture has faded in over it.
    expect(await lbSize(img)).toEqual(box);
    await expect(img).toHaveCSS('opacity', '1');
    await expect(frame).toBeHidden();
    releaseFull();
    await expect(img).toHaveAttribute('src', /ss_2\.1920x1080/);
    // The frame's box from the start: no jump as it sharpens.
    expect(await lbSize(img)).toEqual(box);
    expect(await srcs()).toEqual([expect.stringMatching(/ss_2\.600x338/), expect.stringMatching(/ss_2\.1920x1080/)]);
  });

  test('F1 edge: stepping on from a frame pushes the frame out', async ({ page }) => {
    await mockApi(page, { states: ['cdn-media'] });
    const cdn = await steamCdn(page);
    cdn.hold(/\/1145360\/ss_[23]\./);
    await page.clock.install();
    await page.goto('/game/1145360?shot=s1');
    const img = page.locator('#screenshot-lightbox .lb-img');
    await expect(img).toHaveAttribute('src', /ss_1\.1920x1080/);
    await page.clock.pauseAt(Date.now() + 60_000);
    await page.addStyleTag({ content: '.lb-ghost, .lb-img, .lb-frame { animation-duration: 60s !important; }' });

    await page.keyboard.press('ArrowRight');
    await expect(page.locator('.lb-counter-n')).toHaveText('3 / 7');
    await page.clock.runFor(300); // past the burst: the next step slides
    await page.keyboard.press('ArrowRight');
    await expect(page.locator('.lb-counter-n')).toHaveText('4 / 7');
    const ghost = page.locator('.lb-ghost');
    await expect(ghost).toHaveCount(1);
    await expect(ghost).toHaveClass(/lb-frame/);
    await expect(page.locator('#screenshot-lightbox .lb-frame:not(.lb-ghost)')).toBeVisible();
  });

  test('F1 edge: a picture of another shape than its frame leaves no bars beside it once faded in', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 600 });
    await mockApi(page, { states: ['cdn-media'] });
    const cdn = await steamCdn(page);
    cdn.hold(/\/1145360\/ss_2\.600x338/);
    const releaseFull = await steamImageAs(page, /\/1145360\/ss_2\.1920x1080/, 1440, 1080); // a 4:3 shot
    await page.goto('/game/1145360?shot=s1');
    const img = page.locator('#screenshot-lightbox .lb-img');
    const frame = page.locator('#screenshot-lightbox .lb-frame');
    await expect(img).toHaveAttribute('src', /ss_1\.1920x1080/);

    await page.keyboard.press('ArrowRight');
    await expect(frame).toBeVisible();
    await expect(img).toHaveCSS('opacity', '0');
    await page.addStyleTag({ content: '.lb-img { transition-duration: 60s !important; }' });
    releaseFull();
    await expect(img).toHaveAttribute('src', /ss_2\.1920x1080/);
    // Under it while it fades in, so the fade never dips to black; gone once it's in.
    await expect(frame).toBeVisible();
    await img.evaluate((el) => el.getAnimations().forEach((a) => a.finish()));
    await expect(frame).toBeHidden();
  });

  test('F1 edge: a thumbnail pushed out keeps the box it had on screen', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 600 }); // height-bound: the box follows the URL's aspect
    await mockApi(page, { states: ['cdn-media'] });
    const cdn = await steamCdn(page);
    cdn.hold(/\/1145360\/ss_(2\.1920x1080|3\.)/);
    (await steamImageAs(page, /\/1145360\/ss_2\.600x338/, 600, 450))(); // a 4:3 shot, at once
    await page.clock.install();
    await page.goto('/game/1145360?shot=s1');
    const img = page.locator('#screenshot-lightbox .lb-img');
    await expect(img).toHaveAttribute('src', /ss_1\.1920x1080/);
    await page.clock.pauseAt(Date.now() + 60_000);
    await page.addStyleTag({ content: '.lb-ghost, .lb-img, .lb-frame { animation-duration: 60s !important; }' });

    await page.keyboard.press('ArrowRight');
    await expect(img).toHaveAttribute('src', /ss_2\.600x338/);
    const box = await lbSize(img);
    await page.clock.runFor(300); // past the burst: the next step slides
    await page.keyboard.press('ArrowRight');
    await expect(page.locator('.lb-counter-n')).toHaveText('4 / 7');
    const ghost = page.locator('.lb-ghost[src*="ss_2.600x338"]');
    await expect(ghost).toHaveCount(1);
    expect(await lbSize(ghost)).toEqual(box);
  });

  test('F1 edge: a step back onto a decoded picture while the last one fades in shows it at once', async ({ page }) => {
    await mockApi(page, { states: ['cdn-media'] });
    const cdn = await steamCdn(page);
    const releaseThumb = cdn.hold(/\/1145360\/ss_2\.600x338/);
    cdn.hold(/\/1145360\/ss_2\.1920x1080/);
    await page.clock.install();
    await page.goto('/game/1145360?shot=s1');
    const img = page.locator('#screenshot-lightbox .lb-img');
    await expect(img).toHaveAttribute('src', /ss_1\.1920x1080/);
    await page.clock.pauseAt(Date.now() + 60_000);

    await page.keyboard.press('ArrowRight');
    await expect(page.locator('.lb-counter-n')).toHaveText('3 / 7');
    await page.clock.runFor(300); // past the burst: the next step slides
    await expect(img).toHaveCSS('opacity', '0');
    await page.addStyleTag({ content: '.lb-img { transition-duration: 60s !important; }' });
    releaseThumb();
    await expect(img).toHaveAttribute('src', /ss_2\.600x338/); // fading in, for a minute
    const enters = await recordLbEnters(page);
    await page.keyboard.press('ArrowLeft');
    await expect(page.locator('.lb-counter-n')).toHaveText('2 / 7');
    expect((await enters())![0]).toEqual({ src: expect.stringMatching(/ss_1\.1920x1080/), opacity: '1' });
  });

  test('F1 edge: a step from a frame onto a decoded picture shows it at once, not faded in', async ({ page }) => {
    await mockApi(page, { states: ['cdn-media'] });
    const cdn = await steamCdn(page);
    cdn.hold(/\/1145360\/ss_2\./);
    await page.clock.install();
    await page.goto('/game/1145360?shot=s1');
    const img = page.locator('#screenshot-lightbox .lb-img');
    await expect(img).toHaveAttribute('src', /ss_1\.1920x1080/);
    await page.clock.pauseAt(Date.now() + 60_000);

    await page.keyboard.press('ArrowRight');
    await expect(page.locator('#screenshot-lightbox .lb-frame')).toBeVisible();
    await page.clock.runFor(300); // past the burst: the next step slides
    await expect(img).toHaveCSS('opacity', '0');
    await page.addStyleTag({ content: '.lb-img { transition-duration: 60s !important; }' });
    const enters = await recordLbEnters(page);
    await page.keyboard.press('ArrowLeft');
    await expect(page.locator('.lb-counter-n')).toHaveText('2 / 7');
    expect((await enters())![0]).toEqual({ src: expect.stringMatching(/ss_1\.1920x1080/), opacity: '1' });
  });

  test("F1 edge: the close morph doesn't carry the frame under a picture still fading in", async ({ page }) => {
    await mockApi(page, { states: ['cdn-media'] });
    const cdn = await steamCdn(page);
    cdn.hold(/\/1145360\/ss_2\.600x338/);
    const releaseFull = cdn.hold(/\/1145360\/ss_2\.1920x1080/);
    await asPlayer(page, ALICE);
    await page.goto('/lists/owned?game=1145360&shot=s1');
    const img = page.locator('#screenshot-lightbox .lb-img');
    const frame = page.locator('#screenshot-lightbox .lb-frame');
    await expect(img).toHaveAttribute('src', /ss_1\.1920x1080/);
    await page.keyboard.press('ArrowRight');
    await expect(frame).toBeVisible();
    await expect(img).toHaveCSS('opacity', '0');
    await page.addStyleTag({ content: '.lb-img { transition-duration: 60s !important; }' });
    releaseFull();
    await expect(img).toHaveAttribute('src', /ss_2\.1920x1080/);
    await expect(frame).toBeVisible();
    // The frame's display as the morph snapshots the lightbox.
    await page.evaluate(() => {
      const w = window as unknown as { framesAtMorph: string[] };
      w.framesAtMorph = [];
      const start = document.startViewTransition.bind(document);
      document.startViewTransition = (cb) => {
        w.framesAtMorph.push(document.querySelector<HTMLElement>('#screenshot-lightbox .lb-frame')!.style.display);
        return start(cb);
      };
    });
    await page.keyboard.press('Escape');
    await expect(page.locator('#screenshot-lightbox')).toBeHidden();
    expect(await page.evaluate(() => (window as unknown as { framesAtMorph: string[] }).framesAtMorph)).toEqual([
      'none',
    ]);
  });

  test('F1 edge: on a phone, a swipe that starts on a frame drags the picture that lands in it', async ({
    page,
  }, testInfo) => {
    test.skip(testInfo.project.name !== 'phone', 'touch only');
    await mockApi(page, { states: ['cdn-media'] });
    const cdn = await steamCdn(page);
    const releaseThumb = cdn.hold(/\/1145360\/ss_2\.600x338/);
    cdn.hold(/\/1145360\/ss_(2\.1920x1080|3\.)/);
    await page.goto('/game/1145360?shot=s1');
    const img = page.locator('#screenshot-lightbox .lb-img');
    const frame = page.locator('#screenshot-lightbox .lb-frame');
    await expect(img).toHaveAttribute('src', /ss_1\.1920x1080/);
    await page.keyboard.press('ArrowRight');
    await expect(frame).toBeVisible();
    await expect(frame).not.toHaveClass(/lb-anim-/); // its slide in over
    await expect(page.locator('.lb-ghost')).toHaveCount(0);
    await page.addStyleTag({ content: '.lb-ghost { animation-duration: 60s !important; }' });

    const box = await visibleBox(frame);
    const [cx, cy] = [box.x + box.width / 2, box.y + box.height / 2];
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: cx + 80, y: cy }] });
    for (const x of [cx + 40, cx - 20, cx - 100])
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y: cy }] });
    releaseThumb();
    await expect(img).toHaveAttribute('src', /ss_2\.600x338/);
    // Under the finger with its frame, not back in the middle.
    expect(await img.evaluate((el) => el.style.transform)).toBe('translate(-180px, 0px)');
    expect(await frame.evaluate((el) => el.style.transform)).toBe('translate(-180px, 0px)');
    const left = await img.evaluate((el) => el.getBoundingClientRect().left);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await expect(page.locator('.lb-counter-n')).toHaveText('4 / 7');
    // Pushed out from where the finger left it.
    const ghostLeft = await page.locator('.lb-ghost').evaluate((el) => parseFloat(el.style.left));
    expect(ghostLeft).toBeCloseTo(left, 0);
  });

  test('F1 edge: a step while the last slide still runs restarts it, leaving one outgoing picture', async ({
    page,
  }) => {
    await page.clock.install();
    await page.goto('/game/1145360?shot=s1');
    const img = page.locator('#screenshot-lightbox .lb-img');
    await expect(img).toHaveAttribute('alt', /Screenshot 1 of 3/); // not the lone Cover: it takes no step
    await expect(img).toHaveCSS('opacity', '1');
    await page.clock.pauseAt(Date.now() + 60_000);
    await page.clock.runFor(1000);
    // Slowed down, so the next step lands during the slide whatever the machine's pace.
    await page.addStyleTag({ content: '.lb-ghost, .lb-img { animation-duration: 60s !important; }' });
    await page.keyboard.press('ArrowRight');
    await expect(img).toHaveClass(/lb-anim-right/);
    await expect(page.locator('.lb-ghost')).toHaveCount(1);
    await img.evaluate((el) => ((window as unknown as { first: Animation }).first = el.getAnimations()[0]));
    await page.clock.runFor(300); // past the burst window, which would swap in place
    await page.keyboard.press('ArrowLeft');
    await expect(img).toHaveClass(/lb-anim-left/);
    const restarted = await img.evaluate((el) => {
      const anims = el.getAnimations();
      return anims.length === 1 && anims[0] !== (window as unknown as { first: Animation }).first;
    });
    expect(restarted).toBe(true);
    await expect(page.locator('.lb-ghost')).toHaveCount(1);
  });

  test('F1 edge: a key step pushes the picture out a screen away, with no crossfade', async ({ page }) => {
    await page.goto('/game/1145360?shot=s1');
    const img = page.locator('#screenshot-lightbox .lb-img');
    await expect(img).toHaveAttribute('alt', /Screenshot 1 of 3/); // not the lone Cover: it takes no step
    await expect(img).toHaveCSS('opacity', '1');
    // The open's own animations done, named if not: only the step's are recorded (the lightbox's only: testing.md).
    await expect
      .poll(() =>
        img.evaluate(() =>
          document
            .querySelector('#screenshot-lightbox')!
            .getAnimations({ subtree: true })
            .filter((a) => a.playState === 'running')
            .map(
              (a) =>
                `${((a.effect as KeyframeEffect).target as Element).className}: ${(a as CSSAnimation).animationName ?? (a as CSSTransition).transitionProperty}`,
            ),
        ),
      )
      .toEqual([]);
    // Read as they start: each lives only for its animation.
    await page.evaluate(() => {
      const w = window as unknown as { anims: string[] };
      w.anims = [];
      const record = (el: Element) => {
        for (const a of el.getAnimations()) {
          const frames = (a.effect as KeyframeEffect).getKeyframes();
          const name = (a as CSSAnimation).animationName ?? (a as CSSTransition).transitionProperty;
          w.anims.push(`${el.className}: ${frames.some((f) => 'opacity' in f) ? 'fades' : 'slides'} (${name})`);
        }
      };
      document
        .querySelector('.lb-surface')!
        .addEventListener('animationstart', (e) => record(e.target as Element), true);
    });
    await page.keyboard.press('ArrowRight');
    await expect(page.locator('.lb-status')).toContainText('Screenshot 2 of 3');
    const anims = () => page.evaluate(() => (window as unknown as { anims: string[] }).anims);
    await expect
      .poll(anims)
      .toEqual(expect.arrayContaining(['lb-ghost: slides (lb-exit)', 'lb-img lb-anim-right: slides (lb-enter)']));
    expect(await anims()).not.toEqual(expect.arrayContaining([expect.stringMatching(/fades/)]));
    const width = await page.evaluate(() => innerWidth);
    expect(await img.evaluate((el) => el.style.getPropertyValue('--lb-enter-from'))).toBe(`${width}px 0`);
  });

  test('F1 edge: stepping off a trailer fades it out too, not through black', async ({ page }) => {
    await fakePlayback(page);
    await mockApi(page, { states: ['playable-trailers'] });
    await page.clock.install();
    await page.goto('/game/1145360?shot=v1');
    const video = page.locator('#screenshot-lightbox .lb-video');
    await expect(video).toBeVisible();
    await page.clock.pauseAt(Date.now() + 60_000);
    // Each step after the last one's burst window (a burst swaps in place).
    const apart = () => page.clock.runFor(1000);
    // Counted as added: each lives only for its fade.
    await page.evaluate(() => {
      const w = window as unknown as { ghosts: string[] };
      w.ghosts = [];
      new MutationObserver((records) => {
        for (const r of records)
          for (const n of r.addedNodes) {
            const el = n as HTMLElement;
            if (el.classList?.contains('lb-ghost')) w.ghosts.push(el instanceof HTMLImageElement ? el.src : el.tagName);
          }
      }).observe(document.querySelector('.lb-stage')!, { childList: true });
    });
    const ghosts = () => page.evaluate(() => (window as unknown as { ghosts: string[] }).ghosts);
    // No frame yet (the fixture stream never has one, whatever its readyState says): its poster fades out.
    await video.evaluate((v: HTMLVideoElement) =>
      Object.defineProperty(v, 'readyState', { configurable: true, get: () => 2 }),
    );
    await page.keyboard.press('ArrowRight');
    await expect.poll(ghosts).toEqual([expect.stringMatching(/Trailer/)]);
    // A frame: it does.
    await apart();
    await page.keyboard.press('ArrowLeft');
    await video.evaluate((v: HTMLVideoElement) => {
      for (const [k, n] of [
        ['videoWidth', 320],
        ['videoHeight', 180],
      ] as const)
        Object.defineProperty(v, k, { configurable: true, get: () => n });
    });
    await apart();
    await page.keyboard.press('ArrowRight');
    await expect.poll(ghosts).toEqual([expect.stringMatching(/Trailer/), expect.anything(), 'CANVAS']);
  });

  test('I2 edge: a nav popover rises to rest and Esc hands focus back', { tag: '@any-width' }, async ({ page }) => {
    await asPlayer(page, ALICE);
    await page.goto('/lists/owned');
    const prefs = page.getByLabel('Preferences');
    await prefs.click();
    const panel = page.locator('.site-nav-prefs-panel');
    await expect(panel).toHaveCSS('opacity', '1');
    await expect(panel).toHaveCSS('translate', '0px');
    await page.keyboard.press('Escape');
    await expect(panel).toBeHidden();
    await expect(prefs).toBeFocused();
  });

  test('L3 edge: a table menu fades in from its first frame to rest', { tag: '@any-width' }, async ({ page }) => {
    await asPlayer(page, ALICE);
    await page.goto('/lists/owned');
    const columns = page.getByRole('button', { name: 'Columns', exact: true });
    await columns.waitFor();
    // Read in the frame the menu first paints: its transition has only just started there.
    const firstFrame = await columns.evaluate(async (b: HTMLElement) => {
      b.click();
      await new Promise(requestAnimationFrame);
      return Number(getComputedStyle(document.querySelector('.dt-dd')!).opacity);
    });
    expect(firstFrame).toBeLessThan(1);
    const menu = page.locator('.dt-dd');
    await expect(menu).toHaveCSS('opacity', '1');
    await expect(menu).toHaveCSS('scale', 'none');
  });
});

test(
  'I2 edge: closing a game with no row returns focus to the row it was opened from',
  { tag: '@any-width' },
  async ({ page }) => {
    await asPlayer(page, ALICE);
    // The DLC hopped to has no fixture details; the store not answering is enough here.
    await page.route(/\/api\/game-details\/9000\d\d$/, (route) =>
      route.fulfill({ json: { appid: 900001, meta: null, failed: ['meta'] } }),
    );
    await page.goto('/lists/owned');
    await row(page, 'Hades').focus();
    await page.keyboard.press('Enter');
    await expect(page.locator('#panel-title')).toHaveText('Hades');
    const card = await openCard(page, 'DLC');
    await card.locator('.panel-dlc-item').first().click();
    await expect(page.locator('#panel-title')).not.toHaveText('Hades');
    await page.keyboard.press('Escape');
    await expect(page.locator('.game-panel')).toBeHidden();
    await expect(row(page, 'Hades')).toBeFocused();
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

test('I2 edge: a game outside the list shows the age of its details', { tag: '@any-width' }, async ({ page }) => {
  await asPlayer(page, ALICE);
  await page.goto('/lists/owned?game=1426210');
  await expect(page.locator('#panel-title')).not.toBeEmpty();
  await expect(page.locator('.panel-refresh-age')).not.toBeEmpty();
});

test(
  "I3 edge: a DLC's panel names its way back after the game it came from",
  { tag: '@any-width' },
  async ({ page }) => {
    await asPlayer(page, ALICE);
    await page.route(/\/api\/game-details\/9000\d\d$/, (route) =>
      route.fulfill({ json: { appid: 900001, meta: null, failed: ['meta'] } }),
    );
    await page.goto('/lists/owned?game=1145360');
    const card = await openCard(page, 'DLC');
    await card.locator('.panel-dlc-item').first().click();
    await page.getByRole('button', { name: 'Back to Hades', exact: true }).click();
    await expect(page.locator('#panel-title')).toHaveText('Hades');
  },
);

test('I2 edge: the shortcuts dialog says how to open the lightbox from the panel', async ({ page }) => {
  await asPlayer(page, ALICE);
  await page.goto('/lists/owned');
  await expect(rows(page)).toHaveCount(6);
  await page.keyboard.press('?');
  const section = page.locator('.shortcuts-section').filter({ hasText: 'Game panel' });
  await expect(section.locator('.shortcuts-row').filter({ hasText: 'lightbox' })).toContainText('Enter');
});

test('I2 edge: the shortcuts dialog draws all four arrow keys the same size, still read as ← → ↑ ↓', async ({
  page,
}) => {
  await asPlayer(page, ALICE);
  await page.goto('/lists/owned');
  await expect(rows(page)).toHaveCount(6);
  await page.keyboard.press('?');
  const arrows = page.getByRole('dialog', { name: 'Keyboard shortcuts' }).locator('kbd', { hasText: /^[←→↑↓]$/ });
  await expect(arrows.first()).toBeVisible();
  const caps = await arrows.evaluateAll((els) =>
    els.map((el) => {
      const r = el.getBoundingClientRect();
      return { key: el.textContent, size: `${r.width.toFixed(1)}×${r.height.toFixed(1)}` };
    }),
  );
  expect(new Set(caps.map((c) => c.key))).toEqual(new Set(['←', '→', '↑', '↓']));
  expect(new Set(caps.map((c) => c.size)).size).toBe(1);
});

test('I2 edge: every shortcut description starts at the same x', async ({ page }) => {
  await asPlayer(page, ALICE);
  await page.goto('/lists/owned');
  await expect(rows(page)).toHaveCount(6);
  await page.keyboard.press('?');
  const dialog = page.getByRole('dialog', { name: 'Keyboard shortcuts' });
  await expect(dialog).toBeVisible();
  const lefts = await dialog
    .locator('.shortcuts-row > dd')
    .evaluateAll((els) => els.map((el) => Math.round(el.getBoundingClientRect().left)));
  expect(lefts.length).toBeGreaterThan(10);
  expect(new Set(lefts).size).toBe(1);
  const overflowing = await dialog
    .locator('.shortcuts-keys')
    .evaluateAll((els) => els.filter((el) => el.scrollWidth > el.clientWidth).map((el) => el.textContent));
  expect(overflowing).toEqual([]);
});

test('I2 edge: the shortcuts dialog takes focus, keeps it, and gives it back on close', async ({ page }) => {
  await asPlayer(page, ALICE);
  await page.goto('/lists/owned');
  await row(page, 'Hades').focus();
  await page.keyboard.press('?');
  const dialog = page.getByRole('dialog', { name: 'Keyboard shortcuts' });
  await expect(dialog.getByRole('button', { name: 'Close' })).toBeFocused();
  await page.keyboard.press('Tab');
  expect(await dialog.evaluate((el) => el.contains(document.activeElement))).toBe(true);
  await page.keyboard.press('Shift+Tab');
  expect(await dialog.evaluate((el) => el.contains(document.activeElement))).toBe(true);
  // A click on its text drops focus to <body>; Tab must still not leave for the page behind.
  await dialog.locator('.shortcuts-row').last().click();
  await page.keyboard.press('Tab');
  expect(await dialog.evaluate((el) => el.contains(document.activeElement))).toBe(true);
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(row(page, 'Hades')).toBeFocused();
});

test(
  'I2 edge: controls name what they act on, and only toggles carry a pressed state',
  { tag: '@any-width' },
  async ({ page }) => {
    await asPlayer(page, ALICE);
    await page.goto('/');
    await expect(page.locator('.btn--avatar-account')).toHaveAccessibleName(/Alice/);
    await page.getByRole('button', { name: 'New list' }).click();
    await page.getByRole('textbox', { name: 'List name' }).fill('Shortlist');
    await page.keyboard.press('Enter');
    await rowMenu(page, 'Shortlist').click();
    await expect(page.getByRole('button', { name: 'Rename Shortlist' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Delete Shortlist' })).toBeVisible();
    await page.keyboard.press('Escape');

    await page.getByRole('button', { name: 'New combined list' }).click();
    const form = page.locator('.combine-form');
    await form.getByRole('combobox', { name: 'How to combine the sources' }).selectOption('subtract');
    const sources = form.locator('.combine-sources input[type="checkbox"]');
    await sources.nth(0).check();
    await sources.nth(1).check();
    const ordered = form.locator('.combine-sources-ordered li');
    const first = (await ordered.nth(0).locator('.combine-source-label').innerText()).trim();
    await expect(ordered.nth(0).getByRole('button', { name: `Move ${first} down` })).toBeVisible();

    await page.goto('/lists/compare?u=alice&u=bob');
    await expect(page.getByRole('combobox', { name: "How to combine these players' libraries" })).toHaveValue(
      'group-by-membership',
    );

    await page.goto('/bundles');
    // A tile's button is named by its label and value.
    const updated = page.getByRole('button', { name: /^Updated \S/ });
    await expect(updated).toBeVisible();
    await expect(updated).not.toHaveAttribute('aria-pressed');
    await expect(page.getByRole('button', { name: /^Prices \S/ })).not.toHaveAttribute('aria-pressed');
    const ending = page.getByRole('button', { name: /^Ending soon \d/ });
    if (await ending.count()) await expect(ending).toHaveAttribute('aria-pressed', 'false');
  },
);

test('I2 edge: icon-only controls have names', { tag: '@any-width' }, async ({ page }) => {
  await asPlayer(page, ALICE);
  await page.goto(`/lists/bundle/${BUNDLE.id}`);
  await expect(rows(page)).toHaveCount(4);
  await expect(page.getByRole('link', { name: 'Previous bundle' })).toHaveCount(1);
  await expect(page.getByRole('link', { name: 'Next bundle' })).toHaveCount(1);
  await page.getByRole('button', { name: 'Columns', exact: true }).click();
  await expect(page.locator('.dt-dd')).toContainText('Image');
});

test(
  'I2 edge: Esc in the lightbox closes only it, drops its shot from the URL, and one Back closes the game',
  { tag: '@any-width' },
  async ({ page }) => {
    await asPlayer(page, ALICE);
    await page.goto('/about');
    await page.goto('/lists/owned');
    await row(page, 'Hades').getByText('Hades').click();
    await page.getByRole('link', { name: 'Open in lightbox' }).click();
    await expect(page).toHaveURL(/&shot=banner/);
    await page.keyboard.press('Escape');
    await expect(page.locator('#screenshot-lightbox')).not.toHaveAttribute('open');
    await expect(page.locator('#panel-title')).toHaveText('Hades');
    await expect(page).toHaveURL(/\?game=1145360$/);
    await page.goBack();
    await expect(page.locator('#game-panel')).toBeHidden();
    await expect(page).toHaveURL(/\/lists\/owned$/);
  },
);

test('I2 edge: a click beside the shortcuts dialog closes it', async ({ page }) => {
  await asPlayer(page, ALICE);
  await page.goto('/lists/owned');
  await expect(rows(page)).toHaveCount(6);
  await page.keyboard.press('?');
  const dialog = page.getByRole('dialog', { name: 'Keyboard shortcuts' });
  await expect(dialog).toBeVisible();
  await page.mouse.click(5, 5); // a corner the dialog never covers
  await expect(dialog).toBeHidden();
});

test('I2 edge: a click outside closes each nav popover, and opening one closes the other', async ({ page }) => {
  await asPlayer(page, ALICE);
  await page.goto('/lists/wishlist');
  // The rank menu only replaces the Rank button once the list has a ranking.
  await page.getByRole('button', { name: /Rank this list/ }).click();
  await page.keyboard.press('Escape');
  await page.goto('/lists/wishlist');
  await expect(rows(page)).toHaveCount(4);

  const prefs = page.locator('.site-nav-prefs-panel');
  const account = page.locator('.account-chip-panel');
  const rank = page.locator('.rank-menu-panel');
  // In the left gutter, which no popover covers (clampPopoverLeft keeps them 12px in).
  const outside = async () => {
    const title = await visibleBox(page.locator('.list-hero-title'));
    await page.mouse.click(5, title.y + title.height / 2);
  };
  const triggers = [
    [prefs, () => page.getByLabel('Preferences').click()],
    [account, () => page.locator('.btn--avatar-account').click()],
    [rank, () => page.getByText(/Rank this list/).click()],
  ] as const;
  for (const [panel, open] of triggers) {
    await open();
    await expect(panel).toBeVisible();
    await outside();
    await expect(panel).toBeHidden();
  }
  // The nav's popovers can cover the rank menu's trigger, so that one only opens first.
  for (const [[panel, open], [next, openNext]] of [
    [triggers[0], triggers[1]],
    [triggers[1], triggers[0]],
    [triggers[2], triggers[0]],
  ]) {
    await open();
    await expect(panel).toBeVisible();
    await openNext();
    await expect(next).toBeVisible();
    await expect(panel).toBeHidden();
    await outside();
  }
});

test('I2 edge: a hidden achievement is revealed by Enter, and by Space, keeping focus on it', async ({ page }) => {
  await page.route('**/api/achievements/**', (route) => {
    const req = route.request();
    const body = JSON.parse(respond(req.method(), new URL(req.url()), req.postData()).body);
    for (const a of body.achievements) Object.assign(a, { hidden: true, achieved: false, unlocktime: null });
    body.unlocked = 0;
    return route.fulfill({ json: body });
  });
  await asPlayer(page, ALICE);
  await page.goto('/lists/owned?game=1145360');
  const card = await openCard(page, 'Achievements');
  const hidden = card.getByRole('button', { name: /Hidden achievement/ });
  await expect(hidden).toHaveCount(2);
  await hidden.first().focus();
  await page.keyboard.press('Enter');
  await expect(card).toContainText('First steps');
  await expect(hidden).toHaveCount(1);
  // Focus stays on what was just revealed, so it's read out, not dropped to <body>.
  await expect(card.locator('.panel-achievement-row').filter({ hasText: 'First steps' })).toBeFocused();
  await hidden.focus();
  await page.keyboard.press(' ');
  await expect(card).toContainText('Completionist');
  await expect(hidden).toHaveCount(0);
  await expect(card.locator('.panel-achievement-row').filter({ hasText: 'Completionist' })).toBeFocused();
});

test("I2 edge: Enter or Space on the panel's hero opens the lightbox once", { tag: '@any-width' }, async ({ page }) => {
  await asPlayer(page, ALICE);
  await page.clock.install();
  await page.goto('/lists/owned?game=1145360');
  await expect(page.locator('#panel-title')).toHaveText('Hades');
  const entries = await page.evaluate(() => history.length);
  // A button takes Enter on keydown, Space on keyup: neither may also press the lightbox's Close.
  for (const key of ['Enter', ' ']) {
    await page.getByRole('link', { name: 'Open in lightbox' }).focus();
    await page.keyboard.press(key);
    await expect(page.locator('.lb-surface')).toBeFocused();
    await page.clock.runFor(200); // past a second activation's close
    await expect(page.locator('#screenshot-lightbox')).toHaveAttribute('open');
    expect(await page.evaluate(() => history.length)).toBe(entries + 1);
    await page.goBack();
    await expect(page.locator('#screenshot-lightbox')).not.toHaveAttribute('open');
    await expect(page.locator('#panel-title')).toHaveText('Hades');
  }
});

// Visible headings' levels, and the unnamed navigation/complementary landmarks.
const structure = (page: Page) =>
  page.evaluate(() => {
    const shown = (sel: string) => [...document.querySelectorAll<HTMLElement>(sel)].filter((e) => e.checkVisibility());
    const named = (e: Element) => e.hasAttribute('aria-label') || e.hasAttribute('aria-labelledby');
    return {
      levels: shown('h1, h2, h3, h4, h5, h6, [role=heading]').map((h) =>
        Number(h.getAttribute('aria-level') ?? h.tagName[1]),
      ),
      unnamedNavs: shown('nav, [role=navigation]').filter((e) => !named(e)).length,
      unnamedPanels: shown('aside, [role=complementary]').filter((e) => !named(e)).length,
    };
  });

test('I3.1-2,4: each main page and the open game have one h1, first, skip no heading level, and name every landmark', async ({
  page,
}) => {
  await asPlayer(page, ALICE);
  await page.goto('/lists/wishlist');
  await page.getByRole('button', { name: /Rank this list/ }).click();
  await expect(page).toHaveURL(/\/rank$/);
  const rank = new URL(page.url()).pathname;
  for (const [path, ready] of [
    ['/', page.getByText('Your lists')],
    ['/lists/owned', rows(page).first()],
    ['/about', page.getByRole('heading', { name: 'Contact' })],
    ['/search?q=hades', rows(page).first()],
    ['/bundles', rows(page).first()],
    [rank, page.getByText('Which do you prefer?')],
    ['/lists/owned?game=1145360', page.getByRole('complementary', { name: 'Hades' })],
  ] as const) {
    await page.goto(path);
    await expect(ready).toBeVisible();
    for (const landmark of [
      page.getByRole('banner'),
      page.getByRole('navigation', { name: 'Main', exact: true }),
      page.getByRole('search'),
      page.getByRole('main'),
    ])
      await expect(landmark, path).toBeVisible();
    const { levels, unnamedNavs, unnamedPanels } = await structure(page);
    expect(levels[0], path).toBe(1);
    expect(levels.filter((l) => l === 1).length, path).toBe(1);
    for (const [i, level] of levels.entries()) if (i) expect(level, path).toBeLessThanOrEqual(levels[i - 1] + 1);
    expect(unnamedNavs, path).toBe(0);
    expect(unnamedPanels, path).toBe(0);
  }
  // The open game's sections are headings under its name.
  const panel = page.getByRole('complementary', { name: 'Hades' });
  await expect(panel.getByRole('heading', { level: 2, name: 'Hades' })).toBeVisible();
  for (const name of ['Price', 'Owned by', /^To beat,/, /^Achievements,/])
    await expect(panel.getByRole('heading', { level: 3, name })).toBeVisible();
});

test('I3.3: each field on Home, the combine form and Compare says what it is for', async ({ page }) => {
  await asPlayer(page, ALICE);
  await page.goto('/');
  await expect(page.getByRole('search').getByRole('textbox', { name: 'Look up any game' })).toBeVisible();
  await expect(page.getByRole('textbox', { name: 'Steam name, profile URL, or 64-bit ID' })).toBeVisible();
  await page.getByRole('button', { name: 'New combined list' }).click();
  await expect(page.getByRole('textbox', { name: 'Combined list name (optional)' })).toBeVisible();
  await expect(page.getByRole('combobox', { name: 'How to combine the sources' })).toBeVisible();
  await expect(
    page.getByRole('group', { name: 'Pick at least 2 sources:' }).getByRole('checkbox', { name: 'Alice — Owned' }),
  ).toBeVisible();

  await page.goto('/lists/compare');
  await expect(page.getByRole('combobox', { name: 'Player 1', exact: true })).toBeVisible();
  await expect(page.getByRole('combobox', { name: 'Player 2', exact: true })).toBeVisible();
});

test('I2.1: into a list from the keyboard — skip link, and R with no panel open', async ({ page }) => {
  await asPlayer(page, ALICE);
  await page.goto('/lists/owned');
  await expect(rows(page)).toHaveCount(6);

  await page.keyboard.press('Tab');
  await expect(page.getByRole('link', { name: 'Skip to table' })).toBeFocused();
  await page.keyboard.press('Enter');
  expect(await page.evaluate(() => document.activeElement?.closest('tbody') != null)).toBe(true);

  // The closed shortcuts dialog isn't rendered, so it's no Tab stop; open, it is.
  const dialog = page.getByRole('dialog', { name: 'Keyboard shortcuts', includeHidden: true });
  await expect(dialog).toBeHidden();
  await page.keyboard.press('?');
  await expect(dialog).toBeVisible();
  await dialog.getByRole('button', { name: 'Close' }).click();

  await page.keyboard.press('r');
  await expect(page).toHaveURL(/[?&]game=\d+/);
  await expect(page.locator('.game-panel')).toBeVisible();
});

test('I2 edge: R pressed while the closed shortcuts dialog steps back still opens a game', async ({ page }) => {
  await asPlayer(page, ALICE);
  await page.goto('/lists/owned');
  await expect(rows(page)).toHaveCount(6);
  await page.keyboard.press('?');
  await expect(page.getByRole('dialog', { name: 'Keyboard shortcuts' })).toBeVisible();
  // R right as the close's deferred Back starts, before it lands.
  await page.evaluate(() => {
    const go = history.go.bind(history);
    history.go = (delta) => {
      history.go = go;
      go(delta);
      document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'r', bubbles: true }));
    };
  });
  await page.getByRole('dialog', { name: 'Keyboard shortcuts' }).getByRole('button', { name: 'Close' }).click();
  await expect(page).toHaveURL(/[?&]game=\d+/);
  await expect(page.locator('.game-panel')).toBeVisible();
  await page.goBack();
  await expect(page.locator('.game-panel')).toBeHidden();
  await expect(page).toHaveURL(/\/lists\/owned$/);
});

test("S1: share my wishlist's view; a fresh browser sees my games with my layout", async ({ page, browser }) => {
  await asPlayer(page, ALICE);
  await page.goto('/lists/wishlist');
  await expect(rows(page)).toHaveCount(4);
  await page.locator('thead th').filter({ hasText: /^Name/ }).click();
  await page.evaluate(() => {
    (window as unknown as { copied: string[] }).copied = [];
    navigator.clipboard.writeText = async (text) => void (window as unknown as { copied: string[] }).copied.push(text);
  });
  await page.getByRole('button', { name: /Share layout/ }).click();
  const link = await page.evaluate(() => (window as unknown as { copied: string[] }).copied[0]);
  expect(new URL(link).searchParams.get('u')).toBe(ALICE.steamid);

  const friend = await (await browser.newContext()).newPage();
  friend.on('pageerror', (err) => pageErrors.push(err.message));
  await mockApi(friend);
  await friend.goto(link);
  await expect(friend.getByRole('heading', { name: "Alice's Wishlist" })).toBeVisible();
  await expect(friend.getByText('This table uses a layout from a shared link')).toBeVisible();
  await expect(rows(friend)).toHaveCount(4);
});

test('S1 edge: sharing an unchanged layout sends no layout, so no shared-layout banner', async ({ page }) => {
  await asPlayer(page, ALICE);
  await page.goto('/lists/wishlist');
  await expect(rows(page)).toHaveCount(4);
  await page.evaluate(() => {
    (window as unknown as { copied: string[] }).copied = [];
    navigator.clipboard.writeText = async (text) => void (window as unknown as { copied: string[] }).copied.push(text);
  });
  await page.getByRole('button', { name: /Share layout/ }).click();
  const link = await page.evaluate(() => (window as unknown as { copied: string[] }).copied[0]);
  expect(new URL(link).searchParams.has('tv')).toBe(false);
});

test("S1 edge: a comparison's shared layout survives the link's rewrite to resolved players", async ({ page }) => {
  const tv = JSON.stringify({ sorts: [{ key: 'name', dir: 'desc' }] });
  await page.goto(`/lists/compare?u=alice&u=bob&tv=${encodeURIComponent(tv)}`);
  await expect(page.getByText('This table uses a layout from a shared link')).toBeVisible();
  await expect(page).not.toHaveURL(/[?&]u=alice/);
});

test("S2 edge: copying a game's link is announced, not only shown as ✓", async ({ page }) => {
  await asPlayer(page, ALICE);
  await page.goto('/lists/owned?game=1145360');
  await page.evaluate(() => {
    navigator.clipboard.writeText = async () => {};
  });
  await page.getByRole('button', { name: 'More actions' }).click();
  await page.getByRole('button', { name: 'Copy link to this game' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Copied to clipboard' })).toHaveCount(1);
});

test("Y1.1,3: signed in on a new device, the account's lists win over this browser's newer ones", async ({ page }) => {
  await asPlayer(page, BOB, { updatedAt: Date.now() }); // newer than the account's prefs, still not trusted
  await mockApi(page, { states: ['signed-in'] });
  const pushed: Record<string, string> = {}; // key → every body pushed for it
  page.on('request', (req) => {
    const key = new URL(req.url()).pathname.split('/').pop()!;
    if (req.method() === 'PUT') pushed[key] = (pushed[key] ?? '') + req.postData();
  });
  await page.goto('/');

  await expect(page.getByRole('main')).toContainText(SYNCED_LIST); // adopted, then reloaded
  await expect(page.getByRole('banner')).toContainText('Alice');
  expect(pushed.recentAccounts).toContain(BOB.steamid); // a key the account lacks still goes up
  // Home may refresh Alice's slot (its vanity) and push that; never this browser's Bob.
  expect(pushed.myAccount ?? '').not.toContain(BOB.steamid);
  expect(pushed.currentAccount ?? '').not.toContain(BOB.steamid);

  await page.getByRole('banner').getByText('Alice', { exact: true }).click();
  await expect(page.getByText('Signed in — your accounts/lists/settings sync')).toBeVisible();
});

test("Y3 edge: a game's lists edited in one tab show in the other without a reload", async ({ page }) => {
  await asPlayer(page, ALICE, { lists: [picksList([620])] });
  await page.goto('/game/1145360');
  const other = await page.context().newPage(); // same context: the tabs share localStorage
  other.on('pageerror', (err) => pageErrors.push(err.message));
  await other.goto('/game/1145360');
  const panel = page.locator('#game-panel');
  const otherPanel = other.locator('#game-panel');

  await panel.getByRole('button', { name: 'Add to list' }).click();
  await panel.getByRole('checkbox', { name: 'Picks' }).check();
  await expect(otherPanel.getByRole('button', { name: 'In 1 list: add or remove' })).toBeVisible();

  await otherPanel.getByRole('button', { name: 'In 1 list: add or remove' }).click();
  await otherPanel.getByRole('checkbox', { name: 'Picks' }).uncheck();
  await expect(panel.getByRole('button', { name: 'Add to list' })).toBeVisible();
});

test("Y3 edge: ranking one list in two tabs keeps both tabs' answers", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name === 'phone', 'a keyboard path');
  await asPlayer(page, ALICE);
  await page.goto('/lists/owned');
  await rankChosen(page, ['Portal 2', 'Terraria', 'Hades', 'Valheim']);
  await expect(page.locator('.rank-card-pick')).toHaveCount(2);
  const other = await page.context().newPage(); // same context: the tabs share localStorage
  other.on('pageerror', (err) => pageErrors.push(err.message));
  await other.goto(page.url());
  await expect(other.locator('.rank-card-pick')).toHaveCount(2);
  const excluded = () =>
    page.evaluate(() => {
      const blob = JSON.parse(localStorage.getItem('steam.isonoe.net:prefs')!);
      const key = Object.keys(blob).find((k) => k.startsWith('ranking:'))!;
      return (blob[key].value.excluded as number[]).length;
    });

  // The other tab shows the details of the game both tabs ask about (Portal 2, on the right), which this tab excludes.
  const right = (p: Page) => p.locator('.rank-card').nth(1);
  await expect(right(page)).toContainText('Portal 2');
  await expect(right(other)).toContainText('Portal 2');
  await other.bringToFront();
  await other.keyboard.press('i');
  await other.keyboard.press('ArrowRight');
  await expect(other.locator('#panel-title')).toHaveText('Portal 2');
  await page.bringToFront();
  await page.keyboard.press('x');
  await page.keyboard.press('ArrowRight');
  await expect.poll(excluded).toBe(1);
  // It follows: a new pair, and the panel on the game gone from it closes.
  await expect(right(other)).not.toContainText('Portal 2');
  await expect(other.locator('#panel-title')).toBeHidden();

  // A pick holding focus there keeps it as the pair changes under it.
  await other.locator('.rank-card-pick').first().focus();
  await page.keyboard.press('x');
  await page.keyboard.press('ArrowLeft');
  await expect.poll(excluded).toBe(2);
  await expect.poll(() => other.evaluate(() => document.activeElement?.className)).toContain('rank-card-pick');
  await other.bringToFront();
  await other.keyboard.press('x');
  await other.keyboard.press('ArrowLeft');
  await expect.poll(excluded).toBe(3);
});

test("R1 edge: an answer the browser can't store still moves the ranking on", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name === 'phone', 'a keyboard path');
  await asPlayer(page, ALICE);
  await page.addInitScript(() => {
    const setItem = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key: string, value: string) {
      if ((window as { storageFull?: boolean }).storageFull && key === 'steam.isonoe.net:prefs')
        throw new DOMException('full', 'QuotaExceededError');
      setItem.call(this, key, value);
    };
  });
  await page.goto('/lists/owned');
  await rankChosen(page, ['Portal 2', 'Terraria', 'Hades', 'Valheim']);
  await expect(page.locator('.rank-card-pick')).toHaveCount(2);
  await page.evaluate(() => ((window as { storageFull?: boolean }).storageFull = true));
  const left = (await page.locator('.rank-card').first().textContent())!;
  await page.keyboard.press('x');
  await page.keyboard.press('ArrowLeft');
  await expect(page.locator('.rank-card').first()).not.toHaveText(left);
});

test('Y1 edge: signing out switches the account menu back to signing in', async ({ page }) => {
  await mockApi(page, { states: ['signed-in'] });
  await page.route('**/auth/logout', (route) => route.fulfill({ json: { ok: true } }));
  await page.goto('/about');
  await page.getByRole('banner').getByText('Alice', { exact: true }).click();
  await page.getByRole('button', { name: 'Sign out' }).click();
  await expect(page.getByRole('link', { name: 'Sign in with Steam' })).toBeVisible();
  await expect(page.getByText('Signed in — your accounts/lists/settings sync')).toHaveCount(0);
});

test('Y1 edge: deleting the synced copy asks first, then signs out with no expired notice', async ({ page }) => {
  await mockApi(page, { states: ['signed-in'] });
  const deletes: string[] = [];
  page.on('request', (r) => {
    if (r.method() === 'DELETE') deletes.push(new URL(r.url()).pathname);
  });
  await page.goto('/about');
  await page.getByRole('banner').getByText('Alice', { exact: true }).click();
  const deleteButton = page.getByRole('button', { name: 'Delete synced copy…' });

  page.once('dialog', (dialog) => void dialog.dismiss());
  await deleteButton.click();
  await expect(page.getByText('Signed in — your accounts/lists/settings sync')).toBeVisible();

  page.once('dialog', (dialog) => {
    expect(dialog.message()).toContain('Every device gets signed out');
    void dialog.accept();
  });
  await deleteButton.click();
  await expect(page.getByRole('link', { name: 'Sign in with Steam' })).toBeFocused();
  await expect(page.getByRole('status').filter({ hasText: 'Synced copy deleted.' })).toHaveCount(1);
  await expect(page.getByText('Your Steam sign-in expired')).toHaveCount(0);
  // Only the confirmed click sent one: the dismissed one sent nothing.
  expect(deletes).toEqual(['/api/me']);
});

test(
  'Y1 edge: a Steam sign-in that expired shows on the account chip until signing in again or staying signed out',
  { tag: '@any-width' },
  async ({ page }) => {
    await asPlayer(page, ALICE);
    // Signed in on this browser before: once, so Stay signed out survives the reload below.
    await page.addInitScript((steamid) => {
      if (sessionStorage.getItem('seeded')) return;
      sessionStorage.setItem('seeded', '1');
      localStorage.setItem('steam.isonoe.net:signed-in-as', steamid);
    }, ALICE.steamid);
    await mockApi(page);
    await page.goto('/about');

    const chip = page.getByRole('button', { name: /^Account: Alice — Steam sign-in expired/ });
    await expect(chip).toBeVisible();
    await chip.click();
    await expect(page.getByText('Your Steam sign-in expired')).toBeVisible();
    await expect(page.getByRole('link', { name: 'Sign in again' })).toHaveAttribute('href', '/auth/steam/login');
    await expect(page.getByRole('link', { name: 'Sign in with Steam' })).toHaveCount(0);

    await page.getByRole('button', { name: 'Stay signed out' }).click();
    await expect(page.getByText('Your Steam sign-in expired')).toHaveCount(0);
    await expect(page.getByRole('link', { name: 'Sign in with Steam' })).toBeVisible();
    await page.reload();
    await expect(page.getByRole('button', { name: 'Account: Alice', exact: true })).toBeVisible();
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
  'S3 edge: a publisher\'s list link opens in a fresh browser, "/" in its name included',
  { tag: '@any-width' },
  async ({ page }) => {
    await page.goto(`/lists/publisher?name=${encodeURIComponent('Feral Interactive (Mac/Linux)')}`);
    await expect(page.locator('.list-hero-title')).toHaveText('Published by Feral Interactive (Mac/Linux)');
    await expect(rows(page)).toHaveCount(1);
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

const FERAL = 'p:Feral%20Interactive%20%28Mac%2FLinux%29'; // as encodeListFormula escapes it

test(
  'S3 edge: a shared list with a publisher\'s name holding parens and "/" opens',
  { tag: '@any-width' },
  async ({ page }) => {
    await page.goto(sharedUrl(`union:(${FERAL};r)`));
    await expect(page.locator('.list-hero-title')).toHaveText(
      'Published by Feral Interactive (Mac/Linux) ∪ Recently Looked Up',
    );
    await expect(rows(page)).toHaveCount(1);
  },
);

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

test('B5.1-2: PC Game Pass lists its Steam games for the region, and names the ones not on Steam', async ({ page }) => {
  await mockApi(page);
  await asPlayer(page, ALICE);
  await page.goto('/');
  const requested = page.waitForRequest((req) => /\/api\/game-pass\?country=[A-Z]{2}$/.test(req.url()));
  await page.getByRole('link', { name: 'PC Game Pass' }).click();
  await requested;
  await expect(rows(page)).toHaveCount(4);
  await expect(page.getByRole('button', { name: /Rank this list/ })).toBeVisible();
  await expect(page.getByRole('main')).toContainText(
    /PC Game Pass's catalog for .+\. Game Pass plays them through the Xbox app/,
  );
  await page.getByRole('button', { name: /2 more in PC Game Pass, not on Steam/ }).click();
  await expect(page.getByRole('link', { name: 'Xbox Exclusive Quest' })).toHaveAttribute(
    'href',
    'https://www.xbox.com/games/store/_/9NXBOXONLY01',
  );
  await expect(page.getByRole('link', { name: '9NUNNAMED002' })).toBeVisible();
});

test('B5.3: my wishlist ∩ PC Game Pass as a combined list', async ({ page }) => {
  await mockApi(page);
  await asPlayer(page, ALICE);
  await page.goto('/');
  await page.getByRole('button', { name: 'New combined list' }).click();
  const form = page.locator('.combine-form');
  await form.getByRole('combobox', { name: 'How to combine the sources' }).selectOption('intersect');
  await form.getByRole('checkbox', { name: 'Alice — Wishlist' }).check();
  await form.getByRole('checkbox', { name: 'PC Game Pass' }).check();
  await form.getByRole('button', { name: 'Create combined list' }).click();
  await expect(rows(page)).toHaveCount(2);
  await expect(page.locator('.list-formula')).toContainText('PC Game Pass');
  const forced = page.waitForRequest((req) => /\/api\/game-pass\?.*refresh=1/.test(req.url()));
  await page.getByRole('button', { name: /^Updated\b/ }).click();
  await forced;
});

test('B5 edge: the catalog down says so, and Updated retries it', { tag: '@any-width' }, async ({ page }) => {
  await mockApi(page, { states: ['upstream-down'] });
  await asPlayer(page, ALICE);
  await page.goto('/lists/game-pass');
  await expect(page.locator('.list-status')).toContainText("The PC Game Pass catalog didn't answer");
  await mockApi(page);
  const forced = page.waitForRequest((req) => /\/api\/game-pass\?.*refresh=1/.test(req.url()));
  await page.getByRole('button', { name: /^Updated\b/ }).click();
  await forced;
  await expect(rows(page)).toHaveCount(4);
});

test(
  'B5 edge: without an IsThereAnyDeal key, PC Game Pass says why it is unavailable',
  { tag: '@any-width' },
  async ({ page }) => {
    await mockApi(page, { states: ['no-itad'] });
    await asPlayer(page, ALICE);
    await page.goto('/lists/game-pass');
    await expect(page.locator('.list-status')).toContainText(
      "PC Game Pass isn't available on this instance: it isn't connected to IsThereAnyDeal.",
    );
  },
);

// arrivals.ts's seen times, as stored in the prefs blob.
const seenPrefs = (page: Page) =>
  page.evaluate(() =>
    Object.fromEntries(
      Object.entries(JSON.parse(localStorage.getItem('steam.isonoe.net:prefs') ?? '{}'))
        .filter(([key, entry]) => key.startsWith('arrivals-seen:') && (entry as { value: unknown }).value)
        .map(([key, entry]) => [key, (entry as { value: unknown }).value]),
    ),
  );

async function showArrived(page: Page) {
  await page.getByRole('button', { name: 'Columns', exact: true }).click();
  await page
    .locator('.dt-dd')
    .getByRole('button', { name: /^Play Time & Dates/ })
    .click();
  await page.locator('.dt-dd').getByRole('button', { name: 'Arrived' }).click();
  await page.keyboard.press('Escape');
}

// `name`'s Arrived cell.
async function arrivedCell(page: Page, name: string): Promise<Locator> {
  const column = await page
    .getByRole('columnheader', { name: /Arrived/ })
    .evaluate((th) => [...th.parentElement!.children].indexOf(th));
  return row(page, name).locator('td').nth(column);
}
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const RANGE = /^\d{4}-\d{2}-\d{2} – \d{4}-\d{2}-\d{2}$/;

test('L6.1-2: Owned and PC Game Pass date what the server saw arrive: a day, a range, "before" its first read', async ({
  page,
}) => {
  await asPlayer(page, ALICE);
  await page.goto('/lists/owned');
  await expect(rows(page)).toHaveCount(ALICE.owned.length);
  await showArrived(page);
  await expect(await arrivedCell(page, 'Hollow Knight')).toHaveText(DAY);
  await expect(await arrivedCell(page, 'Valheim')).toHaveText(RANGE);
  await expect(await arrivedCell(page, 'Portal 2')).toHaveText(/^before \d{4}-\d{2}-\d{2}$/);
  // Not in the server's read of the account: nobody knows when it arrived.
  await expect(await arrivedCell(page, 'Hades')).toHaveText('—');

  // The mock dates the US catalog only.
  await page.route(/\/api\/game-pass\?/, (route) => {
    const url = new URL(route.request().url());
    url.searchParams.set('country', 'US');
    return route.fulfill(respond('GET', url, null));
  });
  await page.goto('/lists/game-pass');
  await expect(rows(page)).toHaveCount(4);
  await showArrived(page);
  await expect(await arrivedCell(page, 'It Takes Two')).toHaveText(DAY);
  await expect(await arrivedCell(page, 'Overcooked! 2')).toHaveText(RANGE);
  await expect(await arrivedCell(page, 'Portal 2')).toHaveText(/^before /);
  await expect(await arrivedCell(page, 'Hollow Knight')).toHaveText('—');
});

const newTile = (page: Page) => page.locator('.list-stat', { hasText: /^New/ });

// Owned as the server dates it: every game from `firstRead`, Stardew Valley arriving on `bought.at` once set (UTC days).
async function datedLibrary(page: Page, firstRead: string) {
  const bought = { at: '' };
  await page.route(/\/api\/common-games(\?refresh=1)?$/, (route) => {
    const req = route.request();
    const body = JSON.parse(respond(req.method(), new URL(req.url()), req.postData()).body);
    body.arrivals = { since: firstRead, at: {} };
    if (bought.at) {
      body.games.push({ appid: 413150, name: 'Stardew Valley' });
      body.playtime[413150] = { [body.players[0].steamid]: 0 };
      body.arrivals.at[413150] = [bought.at, firstRead];
    }
    return route.fulfill({ json: body });
  });
  return bought;
}

test('L6.3-4: New on a `?u=` link counts what arrived since my first look, shows only those, and Mark as seen clears it', async ({
  page,
}) => {
  await page.clock.install({ time: new Date('2026-11-01T10:00:00') });
  await asPlayer(page, ALICE);
  const bought = await datedLibrary(page, '2026-10-01');
  await page.goto('/lists/owned?u=bob');
  await expect(rows(page)).toHaveCount(BOB.owned.length);
  // The first visit is my first look: written silently, nothing new yet.
  await expect
    .poll(async () => Object.keys(await seenPrefs(page)))
    .toEqual([`arrivals-seen:account-owned:${BOB.steamid}`]);
  await expect(newTile(page)).toHaveCount(0);

  await page.clock.setSystemTime(new Date('2026-11-03T10:00:00'));
  bought.at = '2026-11-03';
  await page.getByRole('button', { name: /^Updated\b/ }).click();
  await expect(newTile(page)).toContainText('1');
  await expect(newTile(page)).toContainText('since 2026-11-01');
  await newTile(page).getByRole('button').click();
  await expect(rows(page)).toHaveCount(1);
  await expect(row(page, 'Stardew Valley')).toBeVisible();
  await expect(page.getByRole('columnheader', { name: /Arrived/ })).toBeVisible();
  await expect(page.getByText(/Unsaved changes/)).toHaveCount(0); // Arrived shows only while New is pressed
  // New means nothing to a link's recipient: the link leaves it out, and says so.
  await page.evaluate(() => {
    navigator.clipboard.writeText = async () => {};
  });
  await page.getByRole('button', { name: 'Share layout' }).click();
  await expect(page.getByRole('button', { name: 'Share layout' })).toHaveText('Copied, without New');
  // The columns behind New filter from the header too, as does Name.
  await page.getByRole('button', { name: 'Filter', exact: true }).click();
  for (const key of ['arrivalNew', 'arrived', 'name'])
    await expect(page.locator(`[data-filter-col-key="${key}"]`)).toBeVisible();
  await page.keyboard.press('Escape');

  await page.getByRole('button', { name: 'Mark as seen' }).click();
  await expect(newTile(page)).toHaveCount(0);
  await expect(rows(page)).toHaveCount(BOB.owned.length + 1);
  await expect(page.getByRole('columnheader', { name: /Arrived/ })).toHaveCount(0);
  await expect(page.getByText(/Unsaved changes/)).toHaveCount(0);
  await page.reload();
  await expect(rows(page)).toHaveCount(BOB.owned.length + 1);
  await expect(newTile(page)).toHaveCount(0);
});

test("L6 edge: a friend's library has no New on my first look, then counts what arrived after it", async ({ page }) => {
  await page.clock.install({ time: new Date('2026-11-01T10:00:00') });
  await asPlayer(page, ALICE, { current: CAROL });
  const bought = await datedLibrary(page, '2026-10-01');
  await page.goto('/lists/owned');
  await expect(rows(page)).toHaveCount(CAROL.owned.length);
  await expect
    .poll(async () => Object.keys(await seenPrefs(page)))
    .toEqual([`arrivals-seen:account-owned:${CAROL.steamid}`]);
  await expect(newTile(page)).toHaveCount(0);
  await page.clock.setSystemTime(new Date('2026-11-03T10:00:00'));
  bought.at = '2026-11-03';
  await page.getByRole('button', { name: /^Updated\b/ }).click();
  await expect(newTile(page)).toContainText('1');
});

test('L6 edge: a slow sign-in check holds neither the rows nor a seen time my account already has', async ({
  page,
}) => {
  const key = `arrivals-seen:account-owned:${ALICE.steamid}`;
  // Alice's account last looked 10 days ago, on another device: both mock arrivals came after.
  const seen = { at: new Date(Date.now() - 10 * 86400_000).toISOString() };
  await asPlayer(page, ALICE);
  let release!: () => void;
  const released = new Promise<void>((resolve) => (release = resolve));
  await page.route('**/api/me', async (route) => {
    await released;
    await route.fulfill({
      json: { steamid: ALICE.steamid, prefs: { [key]: { value: seen, updatedAt: Date.now() - 86400_000 } } },
    });
  });
  await page.route('**/api/me/prefs/**', (route) => route.fulfill({ json: { ok: true } }));
  await page.goto('/lists/owned');
  await expect(rows(page)).toHaveCount(ALICE.owned.length);
  await expect(newTile(page)).toHaveCount(0);
  expect(await seenPrefs(page)).toEqual({});
  release();
  await expect(newTile(page)).toContainText('2');
  // Polled: adopting the account's prefs reloads the page.
  await expect.poll(() => seenPrefs(page).catch(() => null)).toEqual({ [key]: seen });
  await expect(newTile(page)).toContainText('2');
});

test('L6 edge: a shared link filtered on Arrived shows its recipient the same rows', async ({ page, browser }) => {
  await asPlayer(page, ALICE);
  const library = respond('POST', new URL('/api/common-games', 'http://localhost'), '{"members":["alice"]}');
  const [arrived] = JSON.parse(library.body).arrivals.at[367520];
  const filters = { arrived: [arrived] };
  await page.goto(`/lists/owned?tv=${encodeURIComponent(JSON.stringify({ filters }))}`);
  await expect(rows(page)).toHaveCount(1);
  await expect(row(page, 'Hollow Knight')).toBeVisible();

  await page.evaluate(() => {
    (window as unknown as { copied: string[] }).copied = [];
    navigator.clipboard.writeText = async (text) => void (window as unknown as { copied: string[] }).copied.push(text);
  });
  await page.getByRole('button', { name: 'Share layout' }).click();
  await expect(page.getByRole('button', { name: 'Share layout' })).not.toHaveText(/without/);
  const link = await page.evaluate(() => (window as unknown as { copied: string[] }).copied[0]);
  expect(new URL(link).searchParams.get('tv') ?? '').toContain('arrived');
  const friend = await (await browser.newContext()).newPage();
  friend.on('pageerror', (err) => pageErrors.push(err.message));
  await mockApi(friend);
  await friend.goto(link);
  await expect(rows(friend)).toHaveCount(1);
  await expect(row(friend, 'Hollow Knight')).toBeVisible();
});

test('L6 edge: an Arrived filter no game matches says why, and clears', async ({ page }) => {
  await asPlayer(page, ALICE);
  // Built from a browser's own dates, before the server dated arrivals.
  const filters = { arrived: ['2026-12-14T14:02:02.902Z'] };
  await page.goto(`/lists/owned?tv=${encodeURIComponent(JSON.stringify({ filters }))}`);
  const note = page.getByRole('status').filter({ hasText: /Arrived filter/ });
  await expect(note).toBeVisible();
  await note.getByRole('button', { name: 'Clear the Arrived filter' }).click();
  await expect(rows(page)).toHaveCount(ALICE.owned.length);
  await expect(note).toHaveCount(0);
});

test('L6 edge: an Arrived filter on the undated games matches them, with no note', async ({ page }) => {
  await asPlayer(page, ALICE);
  const filters = { arrived: [''] };
  await page.goto(`/lists/owned?tv=${encodeURIComponent(JSON.stringify({ filters }))}`);
  // Every game but the two the server dated: "before" its first read, or "—".
  await expect(rows(page)).toHaveCount(ALICE.owned.length - 2);
  await expect(row(page, 'Hades')).toBeVisible();
  await expect(page.getByRole('status').filter({ hasText: /Arrived filter/ })).toHaveCount(0);
});

test('L6 edge: no New on my own Wishlist', async ({ page }) => {
  await page.clock.install({ time: new Date('2026-11-01T10:00:00') });
  await asPlayer(page, ALICE);
  await page.goto('/lists/wishlist');
  await expect(rows(page)).toHaveCount(ALICE.wishlist!.length);
  await page.clock.setSystemTime(new Date('2026-11-03T10:00:00'));
  await page.getByRole('button', { name: /^Updated\b/ }).click();
  await expect(page.locator('.list-stat', { hasText: /^Updated/ })).not.toContainText('Refreshing');
  await expect(newTile(page)).toHaveCount(0);
  expect(await seenPrefs(page)).toEqual({});
});

test("L6 edge: a friend's Wishlist counts what they added after my last look, the same day too", async ({ page }) => {
  await page.clock.install({ time: new Date('2026-11-03T10:00:00Z') });
  await asPlayer(page, ALICE, { current: BOB });
  let added = false;
  await page.route(/\/api\/wishlist(\?refresh=1)?$/, (route) => {
    const req = route.request();
    const body = JSON.parse(respond(req.method(), new URL(req.url()), req.postData()).body);
    // Steam dates a wishlisted game by its UTC day only: one there at my first look, one added after it.
    body.items.push({ appid: 892970, priority: 0, dateAdded: '2026-11-03' });
    if (added) body.items.push({ appid: 105600, priority: 0, dateAdded: '2026-11-03' });
    return route.fulfill({ json: body });
  });
  await page.goto('/lists/wishlist');
  await expect(rows(page)).toHaveCount(BOB.wishlist!.length + 1);
  await expect(newTile(page)).toHaveCount(0);
  await page.clock.setSystemTime(new Date('2026-11-03T15:00:00Z'));
  added = true;
  await page.getByRole('button', { name: /^Updated\b/ }).click();
  await expect(newTile(page)).toContainText('1');
  await newTile(page).getByRole('button').click();
  await expect(rows(page)).toHaveCount(1);
  await expect(row(page, 'Terraria')).toBeVisible();
});

test("L6 edge: a friend's Wishlist opened from a `?u=` link counts New too", async ({ page }) => {
  await page.clock.install({ time: new Date('2026-11-03T10:00:00Z') });
  await asPlayer(page, ALICE);
  let added = false;
  await page.route(/\/api\/wishlist(\?refresh=1)?$/, (route) => {
    const req = route.request();
    const body = JSON.parse(respond(req.method(), new URL(req.url()), req.postData()).body);
    if (added) body.items.push({ appid: 105600, priority: 0, dateAdded: '2026-11-04' });
    return route.fulfill({ json: body });
  });
  await page.goto('/lists/wishlist?u=bob');
  await expect(rows(page)).toHaveCount(BOB.wishlist!.length);
  await expect
    .poll(async () => Object.keys(await seenPrefs(page)))
    .toEqual([`arrivals-seen:account-wishlist:${BOB.steamid}`]);
  await expect(newTile(page)).toHaveCount(0);
  await page.clock.setSystemTime(new Date('2026-11-04T10:00:00Z'));
  added = true;
  await page.getByRole('button', { name: /^Updated\b/ }).click();
  await expect(newTile(page)).toContainText('1');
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
