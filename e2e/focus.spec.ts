// Where focus goes (ui-guidelines.md's Keyboard): the skip link, the ranking's answers, the panel's open.
import type { Page } from '@playwright/test';
import { test, expect } from './test.ts';
import { mockApi } from './mockApi.ts';
import { asPlayer, gate } from './state.ts';
import { row, rows } from './rows.ts';
import { ALICE } from './fixtures.ts';

const EMPTY = {
  id: 'empty',
  name: 'Empty',
  parentId: null,
  order: 0,
  createdAt: 0,
  updatedAt: 0,
  kind: 'manual',
  appids: [],
};

async function skipLinkName(page: Page): Promise<string> {
  await page.keyboard.press('Tab');
  const link = page.locator('.skip-link');
  await expect(link).toBeFocused();
  return (await link.textContent())!.trim();
}

test('I2 edge: the skip link names the table only where table rows show', async ({ page }) => {
  await asPlayer(page, ALICE, { lists: [EMPTY] });

  await page.goto('/lists/owned');
  await expect(rows(page)).toHaveCount(6);
  expect(await skipLinkName(page)).toBe('Skip to table');
  await page.keyboard.press('Enter');
  expect(await page.evaluate(() => document.activeElement?.closest('tbody') != null)).toBe(true);

  const noRows: [string, () => Promise<void>][] = [
    ['/', () => expect(page.getByRole('main')).toContainText('Owned: 6')],
    ['/lists/compare', () => expect(page.getByRole('combobox', { name: 'Player 1', exact: true })).toBeVisible()],
    ['/about', () => expect(page.getByRole('main')).not.toBeEmpty()],
    ['/lists/empty', () => expect(page.getByRole('main')).toContainText('Empty')],
    ['/lists/owned?u=frank', () => expect(page.locator('.list-status')).toBeVisible()],
  ];
  for (const [url, ready] of noRows) {
    await page.goto(url);
    await ready();
    expect(await skipLinkName(page), url).toBe('Skip to content');
    await page.keyboard.press('Enter');
    await expect(page.locator('main'), url).toBeFocused();
  }
});

test('I2 edge: the skip link says content when the list fails to load', async ({ page }) => {
  await page.route('**/api/common-games**', (route) =>
    route.fulfill({ status: 502, contentType: 'application/json', body: '{"error":"Steam did not answer"}' }),
  );
  await asPlayer(page, ALICE);
  await page.goto('/lists/owned');
  await expect(page.getByRole('main')).toContainText('Steam did not answer');
  expect(await skipLinkName(page)).toBe('Skip to content');
});

test('I2 edge: the skip link goes where it said when rows arrive while it has focus', async ({ page }) => {
  const list = await gate(page, '**/api/common-games**');
  await asPlayer(page, ALICE);
  await page.goto('/lists/owned');
  await list.requested;
  expect(await skipLinkName(page)).toBe('Skip to content');
  list.release();
  await expect(rows(page)).toHaveCount(6);
  await page.keyboard.press('Enter');
  await expect(page.locator('main')).toBeFocused();
});

const SHORTLIST = { ...EMPTY, id: 'shortlist', name: 'Shortlist', appids: [620, 105600, 413150, 1145360] };
const pick = (page: Page, side: number) => page.locator('.rank-card').nth(side).locator('.rank-card-pick');
// The game shown on a side, by its header image: the name fills in later.
const shown = (page: Page, side: number) => pick(page, side).locator('img').getAttribute('src');

async function startRanking(page: Page) {
  await asPlayer(page, ALICE, { lists: [SHORTLIST] });
  await page.goto('/lists/shortlist');
  await page.getByRole('button', { name: /Rank this list/ }).click();
  await expect(pick(page, 0)).toBeFocused();
}

test('R1 edge: answering with Enter keeps focus on the same side, then lands on the done heading', async ({ page }) => {
  await startRanking(page);
  let answers = 0;
  let stayed = false;
  let side = 0;
  while ((await page.locator('.rank-pair').count()) > 0) {
    await expect(pick(page, side), `after ${answers} answers`).toBeFocused();
    const next = answers % 2;
    if (next !== side) await pick(page, next).focus();
    side = next;
    const before = await shown(page, side);
    await page.keyboard.press('Enter');
    answers++;
    if ((await page.locator('.rank-pair').count()) > 0 && (await shown(page, side)) === before) stayed = true;
  }
  expect(answers).toBeGreaterThan(2);
  expect(stayed, "a pair where the pressed side's game stays").toBe(true);
  await expect(page.getByRole('heading', { name: /^Every game in this list is ranked/ })).toBeFocused();
});

test('R1 edge: excluding a game from the keyboard keeps focus on its side', async ({ page }) => {
  await startRanking(page);
  await pick(page, 1).focus();
  await page.keyboard.press('x');
  await expect(page.getByRole('heading', { name: /^Exclude which game/ })).toBeVisible();
  const excluded = await shown(page, 1);
  await page.keyboard.press('ArrowRight');
  await expect(page.getByText(/· 1 excluded/)).toBeVisible();
  await expect(pick(page, 1)).toBeFocused();
  expect(await shown(page, 1)).not.toBe(excluded);

  // Its Exclude button goes with its card: the same side's pick takes focus.
  await page
    .locator('.rank-card')
    .nth(1)
    .getByRole('button', { name: /exclude$/ })
    .focus();
  await page.keyboard.press('Enter');
  await expect(page.getByText(/· 2 excluded/)).toBeVisible();
  await expect(pick(page, 1)).toBeFocused();
});

const title = (page: Page) => page.locator('#panel-title');

test('R1 edge: an answer that closes the open panel lands on the next pair, not the page', async ({ page }) => {
  await startRanking(page);
  await page.getByRole('link', { name: 'Details', exact: true }).nth(1).click();
  await expect(title(page)).toBeFocused();
  // From the keyboard: on a phone the panel covers the cards. Until the pair drops the open game.
  while (await page.locator('#game-panel').isVisible()) {
    await pick(page, 0).focus();
    const before = [await shown(page, 0), await shown(page, 1)];
    await page.keyboard.press('Enter');
    await expect.poll(async () => [await shown(page, 0), await shown(page, 1)]).not.toEqual(before);
  }
  await expect(pick(page, 0)).toBeFocused();
});

test('F1 edge: opening the panel from a row focuses its title', async ({ page }) => {
  await asPlayer(page, ALICE);
  await page.goto('/lists/owned');
  await row(page, 'Hades').getByText('Hades').click();
  await expect(title(page)).toHaveText('Hades');
  await expect(title(page)).toBeFocused();
  // A game with no media: no hero ever renders, the same rule.
  await page.keyboard.press('Escape');
  await row(page, 'Portal 2').focus();
  await page.keyboard.press('Enter');
  await expect(title(page)).toHaveText('Portal 2');
  await expect(title(page)).toBeFocused();
  // Enter on the title triggers nothing.
  await page.keyboard.press('Enter');
  await expect(page.locator('#screenshot-lightbox')).toBeHidden();
  await expect(title(page)).toBeFocused();
});

test('F1 edge: a deep link opens the panel focused on its title', async ({ page }) => {
  await asPlayer(page, ALICE);
  for (const url of ['/lists/owned?game=1145360', '/game/1145360', '/game/620']) {
    await page.goto(url);
    await expect(title(page), url).not.toBeEmpty();
    await expect(title(page), url).toBeFocused();
  }
});

test('F1 edge: with slow media, focus stays on the title once the hero renders', async ({ page }) => {
  await mockApi(page, { states: ['slow-media'] });
  await asPlayer(page, ALICE);
  await page.goto('/game/1145360');
  await expect(title(page)).toBeFocused();
  await expect(page.locator('.panel-hero-img')).not.toHaveClass(/loading/, { timeout: 10_000 });
  await expect(title(page)).toBeFocused();
});

test('F1 edge: Enter on a search result focuses the panel title', async ({ page }) => {
  await asPlayer(page, ALICE);
  await page.goto('/search?q=dead&game=588650');
  await expect(title(page)).toHaveText('Dead Cells');
  await row(page, 'Left 4 Dead 2').focus();
  await page.keyboard.press('Enter');
  await expect(title(page)).toHaveText('Left 4 Dead 2');
  await expect(title(page)).toBeFocused();
  // Stepping moves the row's focus along instead, so its ring walks the results.
  await page.keyboard.press('ArrowDown');
  await expect(title(page)).not.toHaveText('Left 4 Dead 2');
  const shown = (await title(page).textContent())!;
  await expect(row(page, shown)).toBeFocused();
});

// Never the search box, which would open a phone's keyboard.
for (const [how, pickResult] of [
  ['a click', (page: Page) => page.locator('.game-search-result', { hasText: 'Dead Cells' }).first().click()],
  ['Enter', (page: Page) => page.getByPlaceholder('Look up any game…').press('Enter')],
] as const) {
  const lookUp = async (page: Page) => {
    await page.getByPlaceholder('Look up any game…').fill('Dead Cells');
    await expect(page.locator('.game-search-result', { hasText: 'Dead Cells' }).first()).toBeVisible();
    await pickResult(page);
    await expect(title(page)).toHaveText('Dead Cells');
    await expect(title(page)).toBeFocused();
  };

  test(`F1 edge: closing a game looked up with ${how} over a list focuses the page`, async ({ page }) => {
    await asPlayer(page, ALICE);
    await page.goto('/lists/owned');
    await expect(rows(page)).toHaveCount(6);
    await lookUp(page);
    await page.keyboard.press('Escape');
    await expect(page.locator('main')).toBeFocused();
    await expect(page).toHaveURL(/\/lists\/owned$/);
    await lookUp(page);
    await page.locator('#panel-close').click();
    await expect(page.locator('main')).toBeFocused();
  });

  test(`F1 edge: closing a game looked up with ${how} from Home focuses the page`, async ({ page }) => {
    await asPlayer(page, ALICE);
    await page.goto('/');
    for (const close of [() => page.keyboard.press('Escape'), () => page.goBack()]) {
      await lookUp(page);
      await expect(page).toHaveURL(/\/game\/588650$/);
      await close();
      await expect(page).toHaveURL(/\/$/);
      await expect(page.locator('#game-panel')).toBeHidden();
      await expect(page.locator('main')).toBeFocused();
    }
  });
}

test("F1 edge: closing a looked-up game doesn't scroll the page", async ({ page }) => {
  await asPlayer(page, ALICE);
  await page.setViewportSize({ width: page.viewportSize()!.width, height: 400 });
  await page.goto('/lists/owned');
  await expect(rows(page)).toHaveCount(6);
  await page.getByPlaceholder('Look up any game…').fill('Dead Cells');
  await expect(page.locator('.game-search-result', { hasText: 'Dead Cells' }).first()).toBeVisible();
  await page.keyboard.press('Enter');
  await expect(title(page)).toHaveText('Dead Cells');
  await page.keyboard.press('Escape');
  await expect(page.locator('main')).toBeFocused();
  await expect(page).toHaveURL(/\/lists\/owned$/);
  await expect(page.locator('.app-search-wrap')).toBeInViewport({ ratio: 1 });
});

test('F1 edge: a link followed with a game open keeps the focus', async ({ page }) => {
  await asPlayer(page, ALICE);
  await page.goto('/lists/owned');
  await row(page, 'Hades').getByText('Hades').click();
  await expect(title(page)).toBeFocused();
  const bundles = page.getByRole('link', { name: 'Bundles', exact: true });
  await bundles.focus();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/\/bundles$/);
  await expect(page.locator('#game-panel')).toBeHidden();
  await expect(bundles).toBeFocused();
});

test('I1 edge: on a phone, the panel fills the screen', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'phone', 'phone layout only');
  await asPlayer(page, ALICE);
  for (const url of ['/lists/owned?game=1145360', '/search?q=dead&game=550', '/game/620']) {
    await page.goto(url);
    const panel = page.locator('#game-panel');
    await expect(panel).toHaveCSS('translate', 'none');
    expect(await panel.boundingBox(), url).toEqual({ x: 0, y: 0, width: 390, height: 844 });
  }
});
