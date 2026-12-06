import { FIXED } from './clock.ts';
import { test, expect, type Page } from '@playwright/test';
import { mockApi } from '../e2e/mockApi.ts';
import { asPlayer, gate } from '../e2e/state.ts';
import { hookPresentation } from '../e2e/presentationHooks.ts';
import { ALICE, CAROL } from '../e2e/fixtures.ts';

// Pixel identity of the UI across the consolidation's phase A: run with
// `npx playwright test -c pixel/playwright.config.ts` (add --update-snapshots on the merge-base only).

const picks = {
  id: 'picks',
  name: 'Picks',
  kind: 'manual',
  appids: [620, 105600, 1145360, 892970],
  parentId: null,
  order: 0,
  createdAt: 0,
  updatedAt: 0,
};

interface Case {
  name: string;
  url: string;
  player?: typeof ALICE | null;
  states?: string[];
  // Runs after the page settles: open an overlay, move focus…
  act?: (page: Page) => Promise<void>;
  // Before goto: hold requests (gate) or hook a window.
  before?: (page: Page) => Promise<void>;
  only?: 'desktop' | 'phone';
  viewportOnly?: boolean;
}

const panelReady = (page: Page) => expect(page.locator('#panel-title')).not.toBeEmpty();
const lightboxReady = (page: Page) => expect(page.getByRole('dialog').first()).toBeVisible();

const CASES: Case[] = [
  { name: 'home-first-visit', url: '/', player: null },
  { name: 'home', url: '/' },
  { name: 'home-carol', url: '/', player: CAROL },
  { name: 'owned', url: '/lists/owned' },
  { name: 'owned-no-itad', url: '/lists/owned', states: ['no-itad'] },
  { name: 'owned-upstream-down', url: '/lists/owned', states: ['upstream-down'] },
  { name: 'owned-stale', url: '/lists/owned', states: ['stale'] },
  { name: 'owned-private', url: '/lists/owned?u=frank' },
  { name: 'wishlist', url: '/lists/wishlist' },
  { name: 'compare-form', url: '/lists/compare' },
  { name: 'compare', url: '/lists/compare?u=alice&u=bob' },
  { name: 'publisher', url: '/lists/publisher?name=indie.io' },
  { name: 'game-pass', url: '/lists/game-pass' },
  { name: 'bundle', url: '/lists/bundle/90002' },
  { name: 'bundle-classic', url: '/lists/bundle/90001' },
  {
    name: 'bundle-pick-owned',
    url: '/lists/bundle/90002',
    act: async (page) => {
      await page
        .getByRole('row', { name: /Portal 2/ })
        .getByRole('checkbox')
        .check();
      await expect(page.locator('.selection-pick-owned')).toBeVisible();
    },
  },
  {
    name: 'bundle-pick-saving',
    url: '/lists/bundle/90002',
    act: async (page) => {
      await page
        .getByRole('row', { name: /Don't Starve Together/ })
        .getByRole('checkbox')
        .check();
      await expect(page.locator('.selection-pick-savings')).toBeVisible();
    },
  },
  { name: 'user-list', url: '/lists/picks' },
  { name: 'missing-list', url: '/lists/not-in-this-browser' },
  {
    name: 'rank',
    url: '/lists/picks',
    act: async (page) => {
      await page.getByRole('button', { name: /Rank this list/ }).click();
    },
  },
  { name: 'bundles', url: '/bundles' },
  { name: 'search', url: '/search?q=hades' },
  { name: 'search-panel', url: '/search?q=dead&game=550', act: panelReady },
  { name: 'about', url: '/about' },
  { name: 'not-found', url: '/nope' },
  { name: 'game', url: '/game/1145360', act: panelReady },
  { name: 'game-empty', url: '/game' },
  { name: 'panel-over-owned', url: '/lists/owned?game=1145360', act: panelReady, viewportOnly: true },
  { name: 'panel-upstream-down', url: '/game/1145360', states: ['upstream-down'], act: panelReady },
  { name: 'panel-store-down', url: '/game/1145360', states: ['store-down'], act: panelReady },
  {
    name: 'panel-slow-meta',
    url: '/game/1145360',
    before: async (page) => void (await gate(page, '**/api/game-meta**')),
    act: panelReady,
  },
  {
    name: 'panel-slow-media',
    url: '/game/1145360',
    states: ['slow-media'],
    before: async (page) => void (await gate(page, /\/(media|img)\//)),
    act: panelReady,
  },
  { name: 'panel-dlc', url: '/lists/owned?game=620', act: panelReady, viewportOnly: true },
  {
    name: 'panel-more-menu',
    url: '/game/1145360',
    act: async (page) => {
      await panelReady(page);
      await page.locator('#game-panel').getByRole('button', { name: /More/ }).first().click();
    },
    viewportOnly: true,
  },
  { name: 'lightbox-shot', url: '/lists/owned?game=1145360&shot=s1', act: lightboxReady, viewportOnly: true },
  { name: 'lightbox-video', url: '/lists/owned?game=1145360&shot=v1', act: lightboxReady, viewportOnly: true },
  {
    name: 'prefs-popover',
    url: '/lists/owned',
    act: async (page) => {
      await page.getByRole('button', { name: 'Preferences' }).click();
    },
    viewportOnly: true,
  },
  {
    name: 'account-popover',
    url: '/lists/owned',
    act: async (page) => {
      await page.getByRole('banner').getByRole('button', { name: /Alice/ }).first().click();
    },
    viewportOnly: true,
  },
  {
    name: 'shortcuts-dialog',
    url: '/lists/owned',
    only: 'desktop',
    act: async (page) => {
      await page.keyboard.press('?');
    },
    viewportOnly: true,
  },
  {
    name: 'focus-visible',
    url: '/lists/owned',
    act: async (page) => {
      for (let i = 0; i < 4; i++) await page.keyboard.press('Tab');
    },
    viewportOnly: true,
  },
  { name: 'forced-colors', url: '/lists/owned?game=1145360', act: panelReady, viewportOnly: true },
];

for (const c of CASES) {
  test(c.name, async ({ page }, info) => {
    test.skip(!!c.only && c.only !== info.project.name, `${c.only} only`);
    await page.clock.setFixedTime(FIXED);
    await mockApi(page, { states: c.states ?? [] });
    if (c.player !== null) await asPlayer(page, c.player ?? ALICE, { lists: [picks] });
    if (c.name === 'forced-colors') await page.emulateMedia({ forcedColors: 'active' });
    await c.before?.(page);
    await page.goto(c.url);
    await page.waitForLoadState('networkidle', { timeout: 5000 }).catch(() => {});
    await c.act?.(page);
    await expect(page).toHaveScreenshot(`${c.name}.png`, { fullPage: !c.viewportOnly, timeout: 15_000 });
  });
}

test('present', async ({ page }, info) => {
  test.skip(info.project.name !== 'desktop', 'desktop only');
  await page.clock.setFixedTime(FIXED);
  await mockApi(page);
  await asPlayer(page, ALICE);
  await hookPresentation(page, { neverActivated: true });
  await page.goto('/game/1145360');
  await panelReady(page);
  const popup = page.waitForEvent('popup');
  await page.keyboard.press('p');
  const tv = await popup;
  await expect(tv.locator('.pres-caption-name')).toHaveText('Hades');
  await expect(tv).toHaveScreenshot('present.png', { timeout: 15_000 });
  await expect(page).toHaveScreenshot('present-main.png', { timeout: 15_000 });
});
