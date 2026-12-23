import type { Page } from '@playwright/test';

// A data table's game rows, group headers and their totals left out.
export const rows = (page: Page) => page.locator('tbody tr:not(.dt-group-row, .dt-agg-row)');
export const row = (page: Page, name: string) => rows(page).filter({ hasText: name });

export const groupRows = (page: Page) => page.locator('.dt-group-row');

// Opens the table's Filter menu on one column, found by searching its label.
export async function filterColumn(page: Page, label: string, key: string) {
  await page.getByRole('button', { name: 'Filter', exact: true }).click();
  await page.locator('.dt-filter-cols-search').fill(label);
  await page.locator(`[data-filter-col-key="${key}"]`).click();
}

// Checks these rows, then ranks them: the button counts what's checked.
export async function rankChosen(page: Page, names: string[]) {
  for (const name of names) await row(page, name).getByRole('checkbox').check();
  await page.getByRole('button', { name: `Rank ${names.length} games` }).click();
}
