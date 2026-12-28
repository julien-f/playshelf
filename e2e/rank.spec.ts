// Ranking (journeys R1-R3).
import { test, expect } from './test.ts';
import { asPlayer, cardButton, gate, visibleBox } from './state.ts';
import { row, rows, rankChosen } from './rows.ts';
import { ALICE } from './fixtures.ts';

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

test('R1 edge: Undo right after resuming says it covers the answers from here on', async ({ page }) => {
  await asPlayer(page, ALICE);
  await page.goto('/lists/owned');
  await rankChosen(page, ['Portal 2', 'Terraria', 'Hades']);
  const undo = page.getByRole('button', { name: /^Undo/ });
  const why = page.getByText('Undo covers your answers from here on');
  await page.getByRole('button', { name: /^Tie/ }).click();
  await expect(undo).toBeEnabled();
  await expect(why).toHaveCount(0);
  await page.getByRole('link', { name: 'Back to list' }).click();
  await page.getByRole('link', { name: /^Continue: \d+ chosen left$/ }).click();

  await expect(undo).toBeDisabled();
  await expect(undo).toHaveAccessibleDescription('Undo covers your answers from here on.');
  await expect(why).toBeInViewport();
  await page.getByRole('button', { name: /^Tie/ }).click();
  await expect(page.locator('.rank-done')).toBeVisible();
  await page.getByRole('button', { name: 'Undo last answer' }).click();
  await expect(undo).toBeDisabled();
  await expect(why).toBeVisible();
});

test("R1 edge: Rank all instead leaves nothing to undo, and doesn't claim this session's answers are", async ({
  page,
}) => {
  await asPlayer(page, ALICE);
  await page.goto('/lists/owned');
  await rankChosen(page, ['Portal 2', 'Terraria', 'Hades']);
  const undo = page.getByRole('button', { name: /^Undo/ });
  await page.getByRole('button', { name: /^Tie/ }).click();
  await expect(undo).toBeEnabled();
  await page.getByRole('button', { name: 'Rank all instead' }).click();
  await expect(undo).toBeDisabled();
  await expect(undo).toHaveAccessibleDescription('Undo covers your answers from here on.');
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

test('R1 edge: Esc right after Rank this list stops, however slow the network', async ({ page }) => {
  await asPlayer(page, ALICE);
  await page.goto('/lists/wishlist');
  await expect(rows(page)).not.toHaveCount(0);
  const code = await gate(page, /\/RankRoute[^/]*\.js/);
  await page.getByRole('button', { name: /Rank this list/ }).click();
  await page.keyboard.press('Escape');
  code.release();
  await expect(page.getByRole('link', { name: 'Continue ranking' })).toBeVisible();
});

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

test("R1 edge: a game looked up over the ranking's open panel closes back to the ranking", async ({ page }) => {
  await asPlayer(page, ALICE);
  await page.goto('/lists/owned');
  await rankChosen(page, ['Portal 2', 'Hades']);
  await page.getByRole('link', { name: 'Details', exact: true }).first().click();
  const title = page.locator('#panel-title');
  await expect(title).not.toBeEmpty();
  const ranked = (await title.textContent())!;
  const address = page.url();
  await page.getByPlaceholder('Look up any game…').fill('Dead Cells');
  await expect(page.locator('.game-search-result', { hasText: 'Dead Cells' }).first()).toBeAttached();
  await page.getByPlaceholder('Look up any game…').press('Enter');
  await expect(title).toHaveText('Dead Cells');
  await expect(page).toHaveURL(/\/game\/588650$/);
  await page.keyboard.press('Escape');
  await expect(page).toHaveURL(address);
  await expect(title).toHaveText(ranked);
});
