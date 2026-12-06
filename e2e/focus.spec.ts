// Where focus goes (ui-guidelines.md's Keyboard): the skip link, the ranking's answers, the panel's open.
import { test, expect, type Page } from '@playwright/test';
import { mockApi } from './mockApi.ts';
import { asPlayer } from './state.ts';
import { rows } from './rows.ts';
import { ALICE } from './fixtures.ts';

let pageErrors: string[];
test.beforeEach(async ({ page }) => {
  pageErrors = [];
  page.on('pageerror', (err) => pageErrors.push(err.message));
  await mockApi(page);
});
test.afterEach(() => {
  expect(pageErrors, 'uncaught page errors').toEqual([]);
});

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
