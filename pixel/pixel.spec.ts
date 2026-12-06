import { FIXED } from './clock.ts';
import fs from 'node:fs';
import path from 'node:path';
import { test, expect, type Page } from '@playwright/test';
import { mockApi } from '../e2e/mockApi.ts';
import { asPlayer, gate } from '../e2e/state.ts';
import { hookPresentation } from '../e2e/presentationHooks.ts';
import { ALICE, CAROL } from '../e2e/fixtures.ts';

const REFS = process.env.PIXEL_REFS ?? path.resolve(__dirname, '../../pixel-refs');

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
  // The page's timers stop 1 s in: the lightbox's idle hide and CopyButton's reset are real timeouts.
  paused?: boolean;
  // Seeds a saved view on Owned.
  views?: boolean;
}

const SHORT_VIEW = { id: 'short', name: 'Short', tableView: { rangeFilters: { playtime: { min: '', max: '2' } } } };

// Pixels show resting states only (geometry is theirs: margins and sizes resolve to layout-timed used values, left out); the computed styles of every element, and of each control
// under a forced :hover, :active and :focus-visible, must match the reference too (dumped beside the PNGs).
const PROPS = [
  'color',
  'background-color',
  'background-image',
  'border-top-color',
  'border-right-color',
  'border-bottom-color',
  'border-left-color',
  'border-top-width',
  'border-right-width',
  'border-bottom-width',
  'border-left-width',
  'border-top-style',
  'border-top-left-radius',
  'border-top-right-radius',
  'border-bottom-right-radius',
  'border-bottom-left-radius',
  'padding-top',
  'padding-right',
  'padding-bottom',
  'padding-left',

  'row-gap',
  'column-gap',
  'outline-color',
  'outline-style',
  'outline-width',
  'outline-offset',
  'box-shadow',
  'font-size',
  'font-weight',
  'opacity',
  'cursor',

  'text-decoration-line',
  'scale',
  'translate',
  'display',
  'visibility',
];
const STATES = ['hover', 'active', 'focus-visible'];
const CONTROLS = 'button, a[href], input, select, summary, [role="button"], [tabindex]';

async function dumpStyles(page: Page) {
  const read = (props: string[]) =>
    function (this: Element) {
      const cs = getComputedStyle(this);
      return props.map((p) => cs.getPropertyValue(p)).join('|');
    };
  const all = await page.evaluate((props) => {
    const path = (el: Element) => {
      const parts: string[] = [];
      for (let e: Element | null = el; e && e !== document.documentElement; e = e.parentElement)
        parts.unshift(
          `${e.tagName.toLowerCase()}${e.id ? '#' + e.id : ''}:${[...(e.parentElement?.children ?? [])].indexOf(e)}`, // no classes: lane C renames them
        );
      return parts.join('>');
    };
    return Object.fromEntries(
      [...document.querySelectorAll('body *')].map((el) => {
        const cs = getComputedStyle(el);
        return [path(el), props.map((p) => cs.getPropertyValue(p)).join('|')];
      }),
    );
  }, PROPS);
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('DOM.enable');
  await cdp.send('CSS.enable');
  const { root } = await cdp.send('DOM.getDocument', { depth: -1 });
  const { nodeIds } = await cdp.send('DOM.querySelectorAll', { nodeId: root.nodeId, selector: CONTROLS });
  const forced: Record<string, string> = {};
  for (const [i, nodeId] of nodeIds.entries()) {
    const { object } = await cdp.send('DOM.resolveNode', { nodeId });
    for (const state of STATES) {
      await cdp.send('CSS.forcePseudoState', { nodeId, forcedPseudoClasses: [state] });
      const { result } = await cdp.send('Runtime.callFunctionOn', {
        objectId: object.objectId,
        functionDeclaration: read(PROPS).toString(),
        returnByValue: true,
      });
      forced[`${i}:${state}`] = result.value;
    }
    await cdp.send('CSS.forcePseudoState', { nodeId, forcedPseudoClasses: [] });
  }
  await cdp.detach();
  return { all, forced };
}

async function expectStyles(page: Page, name: string, project: string) {
  const file = path.join(REFS, project, `${name}.styles.json`);
  // Like toHaveScreenshot: two dumps in a row must agree (a late reflow under load once moved a margin).
  let now = await dumpStyles(page);
  for (let i = 0, prev = ''; i < 5 && JSON.stringify(now) !== prev; i++) {
    prev = JSON.stringify(now);
    now = await dumpStyles(page);
  }
  const mode = test.info().config.updateSnapshots;
  if (mode === 'all' || mode === 'changed' || !fs.existsSync(file)) {
    if (mode !== 'none') return fs.writeFileSync(file, JSON.stringify(now));
  }
  const ref = JSON.parse(fs.readFileSync(file, 'utf8'));
  const diff = (a: Record<string, string>, b: Record<string, string>) =>
    [...new Set([...Object.keys(a), ...Object.keys(b)])]
      .filter((k) => a[k] !== b[k])
      .slice(0, 10)
      .map((k) => ({ k, ref: a[k], now: b[k] }));
  expect([...diff(ref.all, now.all), ...diff(ref.forced, now.forced)], `${name}: computed styles`).toEqual([]);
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
  // A Metacritic score keeps the rating card's own Retry (panel.tsx) when Steam reviews fail.
  {
    name: 'panel-rating-retry',
    url: '/game/892970',
    states: ['upstream-down'],
    act: async (page) => {
      await page.getByRole('button', { name: /^Rating, 85/ }).click();
      await expect(page.getByRole('button', { name: 'Retry' })).toBeVisible();
    },
  },
  {
    name: 'panel-slow-meta',
    url: '/game/1145360',
    before: async (page) => void (await gate(page, '**/api/game-meta**')),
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
  {
    name: 'lightbox-shot',
    url: '/lists/owned?game=1145360&shot=s1',
    act: lightboxReady,
    viewportOnly: true,
    paused: true,
  },
  {
    name: 'lightbox-video',
    url: '/lists/owned?game=1145360&shot=v1',
    act: lightboxReady,
    viewportOnly: true,
    paused: true,
  },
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
  {
    name: 'forced-colors-dialog',
    url: '/lists/owned',
    only: 'desktop',
    act: async (page) => {
      await page.keyboard.press('?');
    },
    viewportOnly: true,
  },
  {
    name: 'forced-colors-lightbox',
    url: '/lists/owned?game=1145360&shot=s1',
    act: lightboxReady,
    viewportOnly: true,
    paused: true,
  },
  {
    name: 'view-manage-popover',
    url: '/lists/owned?view=short',
    views: true,
    act: async (page) => {
      await page.getByRole('button', { name: 'Manage Short' }).click();
    },
    viewportOnly: true,
  },
  {
    name: 'view-new-popover',
    url: '/lists/owned',
    views: true,
    act: async (page) => {
      await page.getByRole('button', { name: 'New view' }).click();
    },
    viewportOnly: true,
  },
  {
    name: 'tree-menu-popover',
    url: '/',
    act: async (page) => {
      await page.getByRole('button', { name: 'More actions for Picks' }).click();
    },
    viewportOnly: true,
  },
  {
    name: 'rank-menu-popover',
    url: '/lists/wishlist',
    act: async (page) => {
      await page.getByRole('button', { name: /Rank this list/ }).click();
      await page.keyboard.press('Escape');
      await page.goto('/lists/wishlist');
      await page.getByRole('button', { name: /Rank this list/ }).click();
      await expect(page.locator('.rank-menu-panel')).toBeVisible();
    },
    viewportOnly: true,
  },
  {
    name: 'copied',
    url: '/lists/owned',
    paused: true,
    act: async (page) => {
      await page.getByRole('banner').getByRole('button', { name: /Alice/ }).first().click();
      await page.locator('.account-chip-panel').getByRole('button', { name: /Copy/ }).first().click();
    },
    viewportOnly: true,
  },
];

for (const c of CASES) {
  test(c.name, async ({ page }, info) => {
    test.skip(!!c.only && c.only !== info.project.name, `${c.only} only`);
    if (c.paused) {
      await page.clock.install({ time: FIXED });
      await page.clock.pauseAt(FIXED + 1000);
    } else await page.clock.setFixedTime(FIXED);
    await mockApi(page, { states: c.states ?? [] });
    if (c.player !== null)
      await asPlayer(page, c.player ?? ALICE, {
        lists: [picks],
        ...(c.views && { listViews: { owned: [SHORT_VIEW] } }),
      });
    if (c.name.startsWith('forced-colors')) await page.emulateMedia({ forcedColors: 'active' });
    await c.before?.(page);
    await page.goto(c.url);
    // A held request (before) never lets the network idle: those cases wait on their own locator.
    if (!c.before) await page.waitForLoadState('networkidle');
    await c.act?.(page);
    await expect(page).toHaveScreenshot(`${c.name}.png`, { fullPage: !c.viewportOnly, timeout: 15_000 });
    // A held request's case races its image's failure in the styles; its pixels still count.
    if (!c.before) await expectStyles(page, c.name, info.project.name);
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
  // The caption hides after a real idle delay (the popup's clock can't be faked): a pointer move wakes it.
  await tv.mouse.move(480, 270);
  await expect(tv.locator('.pres')).toHaveClass(/pres--awake/);
  await expect(tv).toHaveScreenshot('present.png', { timeout: 15_000 });
  await expect(page).toHaveScreenshot('present-main.png', { timeout: 15_000 });
});
