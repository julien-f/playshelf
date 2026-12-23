// Phone, keyboard and screen reader (journeys I1-I3) across pages. The skip link: focus.spec.ts; popovers: overlays.spec.ts.
import type { Locator, Page } from '@playwright/test';
import { test, expect } from './test.ts';
import { asPlayer, cardButton, openCard, visibleBox, rowMenu } from './state.ts';
import { row, rows, rankChosen } from './rows.ts';
import { ALICE, BUNDLE, PICK_BUNDLE } from './fixtures.ts';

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

test.describe('with motion on', () => {
  test.use({ reducedMotion: 'no-preference' });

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
