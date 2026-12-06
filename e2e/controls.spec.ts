// The shared controls' states (Chip.tsx, CopyButton.tsx): what a screen reader and a pointer learn from them.
import { test, expect } from '@playwright/test';
import { mockApi } from './mockApi.ts';
import { asPlayer } from './state.ts';
import { ALICE } from './fixtures.ts';
import { COPIED_MS } from '../public/clipboard.ts';

test.beforeEach(async ({ page }) => {
  await mockApi(page);
});

test("A3 edge: an account's copy button reads Copied!, then resets", async ({ page }) => {
  await asPlayer(page, ALICE);
  await page.addInitScript(() => {
    navigator.clipboard.writeText = async () => {};
  });
  await page.clock.install();
  await page.clock.pauseAt(Date.now() + 60_000);
  await page.goto('/lists/owned');
  await page.getByRole('banner').getByRole('button', { name: /Alice/ }).first().click();
  const copy = page.locator('.account-chip-panel').getByRole('button', { name: /Copy/ }).first();
  const name = await copy.getAttribute('aria-label');
  await copy.click();
  await expect(copy).toHaveAttribute('title', 'Copied!');
  await expect(copy).toHaveClass(/\bis-copied\b/);
  await expect(copy).toHaveAccessibleName(name!);
  await page.clock.runFor(COPIED_MS);
  await expect(copy).toHaveAttribute('title', name!);
  await expect(copy).not.toHaveClass(/\bis-copied\b/);
});

test('F3 edge: a tag in the panel over a list is a filter chip that reads pressed once applied', async ({ page }) => {
  await asPlayer(page, ALICE, { openCards: ['tags'] });
  await page.goto('/lists/owned?game=620');
  const tag = page.locator('.panel-tags').getByRole('button').first();
  await expect(tag).toHaveAttribute('aria-pressed', 'false');
  await tag.click();
  await expect(tag).toHaveAttribute('aria-pressed', 'true');
});
