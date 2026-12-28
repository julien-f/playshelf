// Comparing libraries (journeys C1-C7), saved comparisons included.
import type { Locator, Page } from '@playwright/test';
import { test, expect } from './test.ts';
import { LIMITED, mockApi, respond, patchJson, playTenHoursEach } from './mockApi.ts';
import {
  allowSearches,
  asPlayer,
  searchRequests,
  sharedUrl,
  cardButton,
  gate,
  openCard,
  visibleBox,
  PRIVATE_LIBRARY,
  unfoldHeroActions,
} from './state.ts';
import { row, rows, groupRows, filterColumn } from './rows.ts';
import { ALICE, BOB, BUNDLE, CAROL, DAVE, ERIN, FRANK, SIGNED_IN, signedInPrefs, type Player } from './fixtures.ts';

// The address of the comparison of these players, in this order.
const comparison = (op: string, ...players: Player[]) =>
  `/lists/shared?f=${op}:(${players.map((p) => `o:${p.steamid}`).join(';')})`;

test('C1 edge: switching account from a comparison keeps the comparison open', async ({ page }) => {
  await asPlayer(page, ALICE, { otherAccounts: ['Dana'] });
  await page.goto('/lists/compare?u=alice&u=bob');
  await page.locator('.btn--avatar-account').click();
  await page.locator('#account-chip-panel').getByRole('link', { name: /Dana/ }).click();
  await expect(page.locator('.btn--avatar-account')).toHaveAccessibleName(/Dana/);
  await expect(page).toHaveURL(comparison('group-by-membership', ALICE, BOB));
  await expect(groupRows(page)).toHaveCount(3);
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
  await expect.poll(async () => (await columnKeys(page)).slice(0, 3)).toEqual(['capsule', 'name', 'similarity']);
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

// The shown columns' keys, in order.
const columnKeys = (page: Page) =>
  page.locator('thead th[data-col-key]').evaluateAll((ths) => ths.map((th) => th.getAttribute('data-col-key')!));

test('C1.5: filtering a comparison by tag shows Tag Match beside Name, until cleared', async ({ page }, testInfo) => {
  await asPlayer(page, ALICE);
  await page.goto('/lists/compare?u=alice&u=bob&u=carol');
  await expect(groupRows(page)).toHaveCount(6);
  const before = await columnKeys(page);
  await filterColumn(page, 'Tags', 'tags');
  await page.getByRole('checkbox', { name: 'Co-op', exact: true }).click();
  await page.keyboard.press('Escape');
  const beside = before.flatMap((key) => (key === 'name' ? ['name', 'tagMatch'] : [key]));
  await expect.poll(() => columnKeys(page)).toEqual(beside);
  const header = page.getByRole('columnheader', { name: /Tag Match/ });
  if (testInfo.project.name === 'desktop') await expect(header).toBeInViewport({ ratio: 1 });
  // The move is no change of the column order, and Save doesn't keep it.
  const banner = page.locator('.pref-unsaved-banner');
  await expect(banner).toContainText('Unsaved changes to your comparison layout (Filters)');
  await page.reload();
  await expect.poll(() => columnKeys(page)).toEqual(beside);
  await banner.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(banner).toHaveCount(0);
  const saved = await page.evaluate(
    () => JSON.parse(localStorage.getItem('steam.isonoe.net:prefs')!).compareListView.value,
  );
  expect(saved.filters).toEqual({ tags: ['Co-op'] });
  expect(saved).not.toHaveProperty('columnOrder');
  // Back in its own place, hidden, once the filter goes.
  await page.locator('.dt-chip--filter', { hasText: 'Tags' }).getByRole('button').last().click();
  await expect.poll(() => columnKeys(page)).toEqual(before);
  await expect(banner).toContainText('Unsaved changes to your comparison layout (Filters)');
  await showTagMatch(page);
  await expect.poll(async () => (await columnKeys(page)).indexOf('tagMatch')).toBeGreaterThan(before.indexOf('genres'));
});

test('C1 edge: a tag-filtered comparison changing mode keeps Tag Match beside Name, only the filter unsaved', async ({
  page,
}) => {
  await asPlayer(page, ALICE);
  await page.goto('/lists/compare?u=alice&u=bob&op=intersect');
  await expect(rows(page).first()).toBeVisible();
  await filterCoop(page);
  const banner = page.locator('.pref-unsaved-banner');
  const onlyTheFilter = 'Unsaved changes to your comparison layout (Filters)';
  await mode(page).selectOption('group-by-membership');
  await expect(groupRows(page).first()).toBeVisible();
  await expect.poll(() => leadColumns(page)).toEqual(['capsule', 'name', 'tagMatch']);
  expect(await columnKeys(page)).toContain('bestDealPrice'); // Intersect has none
  await expect(banner).toContainText(onlyTheFilter);
  // Sorting by Tag Match alone replaces the rating sort, not the layout's.
  await page.locator('.dt-th[data-col-key="tagMatch"] .dt-th-sort').click();
  await expect(page.locator('thead th[data-col-key="steamdbRating"]')).not.toHaveAttribute('aria-sort', 'descending');
  await expect(banner).toContainText(onlyTheFilter);
  await mode(page).selectOption('intersect');
  await expect(groupRows(page)).toHaveCount(0);
  await expect.poll(() => leadColumns(page)).toEqual(['capsule', 'name', 'tagMatch']);
  expect(await columnKeys(page)).not.toContain('bestDealPrice');
  await expect(banner).toContainText(onlyTheFilter);
});

test('C1 edge: a grouped comparison is best-rated first inside each group, also after a reset', async ({ page }) => {
  await asPlayer(page, ALICE);
  await page.goto('/lists/compare?u=alice&u=bob');
  await expect(groupRows(page)).toHaveCount(3);
  const rating = page.locator('thead th[data-col-key="steamdbRating"]');
  await expect(rating).toHaveAttribute('aria-sort', 'descending');
  await page.locator('.dt-th[data-col-key="name"] .dt-th-sort').click();
  await expect(rating).not.toHaveAttribute('aria-sort', 'descending');
  await unfoldHeroActions(page);
  await page.getByRole('button', { name: 'Reset layout' }).click();
  await expect(rating).toHaveAttribute('aria-sort', 'descending');
  await expect(groupRows(page)).toHaveCount(3);
});

test('C1 edge: a view made from a tag filter keeps Tag Match beside Name only while it is filtered', async ({
  page,
}) => {
  await asPlayer(page, ALICE);
  await page.goto('/lists/owned');
  await expect(rows(page)).toHaveCount(6);
  await filterColumn(page, 'Tags', 'tags');
  await page.getByRole('checkbox', { name: 'Co-op', exact: true }).click();
  await page.keyboard.press('Escape');
  await unfoldHeroActions(page);
  await page.getByRole('button', { name: 'New view' }).click();
  await page.getByRole('button', { name: 'Save as view' }).click();
  await page.getByRole('textbox', { name: 'Save the table as it is now' }).fill('Co-op');
  await page.getByRole('textbox', { name: 'Save the table as it is now' }).press('Enter');
  await expect(page).toHaveURL(/view=/);
  await expect.poll(async () => (await columnKeys(page)).slice(0, 3)).toEqual(['capsule', 'name', 'tagMatch']);
  const views = await page.evaluate(
    () => JSON.parse(localStorage.getItem('steam.isonoe.net:prefs')!).listViews.value.owned,
  );
  expect(views[0].tableView).not.toHaveProperty('columnOrder');
});

// Filters the table on Co-op, which brings Tag Match.
async function filterCoop(page: Page) {
  await filterColumn(page, 'Tags', 'tags');
  await page.getByRole('checkbox', { name: 'Co-op', exact: true }).click();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('columnheader', { name: /Tag Match/ })).toBeVisible();
}
async function filterIndie(page: Page) {
  await filterColumn(page, 'Genres', 'genres');
  await page.getByRole('checkbox', { name: 'Indie', exact: true }).click();
  await page.keyboard.press('Escape');
}
const clearTags = (page: Page) =>
  page.locator('.dt-chip--filter', { hasText: 'Tags' }).getByRole('button').last().click();
const leadColumns = async (page: Page) => (await columnKeys(page)).slice(0, 3);

// Shows Tag Match from the Columns menu.
async function showTagMatch(page: Page) {
  await page.getByRole('button', { name: 'Columns', exact: true }).click();
  await page
    .locator('.dt-dd')
    .getByRole('button', { name: /^Classification/ })
    .click();
  await page.locator('.dt-dd').getByRole('button', { name: 'Tag Match' }).click();
  await page.keyboard.press('Escape');
}

test('C1 edge: a view made from a similarity sort, or switched back to, keeps Similarity beside Name', async ({
  page,
}) => {
  await asPlayer(page, ALICE, { openCards: ['similar'] });
  await page.goto('/lists/owned');
  await expect(rows(page)).toHaveCount(6);
  await filterIndie(page); // a change of its own, for All games to keep a draft
  await row(page, 'Valheim').getByText('Valheim').click();
  await page.getByRole('button', { name: 'Sort list by similarity' }).click();
  await expect.poll(() => leadColumns(page)).toEqual(['capsule', 'name', 'similarity']);
  await page.locator('#game-panel').getByRole('button', { name: 'Close', exact: true }).click();
  await unfoldHeroActions(page);
  await page.getByRole('button', { name: 'New view' }).click();
  await page.getByRole('button', { name: 'Save as view' }).click();
  await page.getByRole('textbox', { name: 'Save the table as it is now' }).fill('Like Valheim');
  await page.getByRole('textbox', { name: 'Save the table as it is now' }).press('Enter');
  await expect(page).toHaveURL(/view=/);
  await expect.poll(() => leadColumns(page)).toEqual(['capsule', 'name', 'similarity']);
  await page.getByRole('navigation', { name: 'Views' }).getByRole('link', { name: 'All games' }).click();
  await expect(page).not.toHaveURL(/view=/);
  await expect.poll(() => leadColumns(page)).toEqual(['capsule', 'name', 'similarity']);
});

test('C1 edge: another filter leaves Tag Match and the sort as I set them', async ({ page }, testInfo) => {
  await asPlayer(page, ALICE);
  await page.goto('/lists/owned');
  await expect(rows(page)).toHaveCount(6);
  await filterCoop(page);
  const name = page.getByRole('columnheader', { name: /^Name/ });
  await name.locator('.dt-th-sort').click();
  await expect(name).toHaveAttribute('aria-sort', 'ascending');
  // A phone's narrow table has no room to drag a header past the next one.
  if (testInfo.project.name === 'desktop') {
    const further = (await columnKeys(page))[4];
    await page.locator('th[data-col-key="tagMatch"]').dragTo(page.locator(`th[data-col-key="${further}"]`));
    await expect.poll(() => leadColumns(page)).toEqual(['capsule', 'name', 'steamdbRating']);
  }
  const mine = await columnKeys(page);
  await filterIndie(page);
  await expect(page.locator('.dt-chip--filter', { hasText: 'Genres' })).toBeVisible();
  await expect(name).toHaveAttribute('aria-sort', 'ascending');
  expect(await columnKeys(page)).toEqual(mine);
});

test('C1 edge: Free now leaves a Tag Match shown by hand', async ({ page }) => {
  await asPlayer(page, ALICE);
  await mockApi(page, { states: ['giveaway'] });
  await page.goto('/lists/wishlist');
  const tile = page.getByRole('button', { name: /^Free now/ });
  await expect(tile).toBeVisible();
  await showTagMatch(page);
  const header = page.getByRole('columnheader', { name: /Tag Match/ });
  await expect(header).toBeVisible();
  await tile.click();
  await expect(rows(page)).toHaveCount(1);
  await expect(header).toBeVisible();
});

test('C1 edge: Tag Match stays the lead beside Name when my own layout, tag filtered too, comes back', async ({
  page,
}) => {
  await asPlayer(page, ALICE);
  await page.goto('/lists/owned');
  await expect(rows(page)).toHaveCount(6);
  await filterCoop(page);
  const banner = page.locator('.pref-unsaved-banner');
  await banner.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(banner).toHaveCount(0);
  const lead = async () => {
    await expect.poll(() => leadColumns(page)).toEqual(['capsule', 'name', 'tagMatch']);
    await expect(page.getByRole('columnheader', { name: /Tag Match/ })).toHaveAttribute('aria-sort', 'descending');
  };
  // Discard undoes what the banner names, not Tag Match.
  await filterIndie(page);
  await banner.getByRole('button', { name: 'Discard' }).click();
  await expect(banner).toHaveCount(0);
  await lead();

  const tv = {
    filters: { tags: ['Co-op'] },
    visibleCols: ['capsule', 'name', 'rating', 'tagMatch'],
    sorts: [{ key: 'tagMatch', dir: 'desc' }],
  };
  await page.goto(`/lists/owned?tv=${encodeURIComponent(JSON.stringify(tv))}`);
  await expect(banner).toContainText('for this visit only');
  await lead();
  await banner.getByRole('button', { name: 'Use my own' }).click();
  await expect(banner).toHaveCount(0);
  await lead();
});

test("C1 edge: over a saved column order, Tag Match goes back to its place once the filter's cleared", async ({
  page,
}) => {
  await asPlayer(page, ALICE);
  await page.goto('/lists/owned');
  await expect(rows(page)).toHaveCount(6);
  await page.locator('th[data-col-key="genres"]').dragTo(page.locator('th[data-col-key="name"]'));
  await expect.poll(async () => (await columnKeys(page)).slice(0, 4)).toContain('genres');
  await page.locator('.pref-unsaved-banner').getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.locator('.pref-unsaved-banner')).toHaveCount(0);
  const before = await columnKeys(page);
  await filterCoop(page);
  await expect
    .poll(() => columnKeys(page))
    .toEqual(before.flatMap((key) => (key === 'name' ? ['name', 'tagMatch'] : [key])));
  await clearTags(page);
  await expect.poll(() => columnKeys(page)).toEqual(before);
  await expect(page.locator('.pref-unsaved-banner')).toHaveCount(0);
  await showTagMatch(page);
  await expect.poll(() => columnKeys(page)).toEqual([...before, 'tagMatch']);
});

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
    await patchJson(page, '**/api/common-games', playTenHoursEach);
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

test('C7 edge: Players opened or folded without my click, as by find in page, is not remembered', async ({ page }) => {
  await asPlayer(page, ALICE);
  await page.goto('/lists/compare?u=dave&u=erin');
  const players = page.locator('.list-players');
  const open = await players.evaluate((el: HTMLDetailsElement) => el.open);
  await players.evaluate(
    (el: HTMLDetailsElement) =>
      new Promise<void>((resolve) => {
        el.addEventListener('toggle', () => resolve(), { once: true });
        el.open = !el.open;
      }),
  );
  await expect(players).toHaveJSProperty('open', !open);
  const stored = await page.evaluate(() => JSON.parse(localStorage.getItem('steam.isonoe.net:prefs')!));
  expect(stored).not.toHaveProperty('playersOpen');
});

test('C7 edge: Players stays as I last left it, on this device, and only my click is remembered', async ({
  page,
}, testInfo) => {
  const stored = () =>
    page.evaluate(() => JSON.parse(localStorage.getItem('steam.isonoe.net:prefs') ?? '{}').playersOpen?.value);
  const byDefault = testInfo.project.name !== 'phone';
  const players = page.locator('.list-players');
  await asPlayer(page, ALICE);
  await page.goto('/lists/compare?u=dave&u=erin');
  await expect(players).toHaveJSProperty('open', byDefault);
  // Neither the default nor the one-line Players of a group without profiles is a choice.
  await page.goto('/lists/compare?u=alice&u=bob&u=carol');
  await expect(page.getByText(/^Players \(3\): too few games/)).toBeVisible();
  expect(await stored()).toBeUndefined();

  await page.goto('/lists/compare?u=dave&u=erin');
  await players.locator('summary').click();
  await expect(players).toHaveJSProperty('open', !byDefault);
  expect(await stored()).toBe(!byDefault);
  await page.goto('/lists/compare?u=alice&u=bob&u=carol');
  await expect(page.getByText(/^Players \(3\): too few games/)).toBeVisible();
  expect(await stored()).toBe(!byDefault);
  // Another comparison opens the same way; the keyboard counts as a click.
  await page.goto('/lists/compare?u=alice&u=dave&u=erin');
  await expect(players).toHaveJSProperty('open', !byDefault);
  await players.locator('summary').press('Enter');
  await expect(players).toHaveJSProperty('open', byDefault);
  expect(await stored()).toBe(byDefault);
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
    await expect(switchBack).toHaveAttribute('href', comparison('group-by-membership', DAVE, ERIN));
    await switchBack.click();
    await expect(page.locator('.list-players summary')).toHaveText(
      'Players · Dave & Erin share 2 of their top 10 tags',
    );
  },
);

test(
  'C7 edge: with no profile for any player, Players is one line saying why',
  { tag: '@any-width' },
  async ({ page }) => {
    await asPlayer(page, ALICE);
    await page.goto('/lists/compare?u=alice&u=bob&u=carol');
    const line = page.getByText('Players (3): too few games played here for a profile', { exact: true });
    await expect(line).toBeVisible();
    await expect(page.locator('.list-players')).toHaveCount(0);
    await expect(page.getByText('too few games played')).toHaveCount(1); // not again as Group Fit's note
    // Intersect drops the section, so the status line says it.
    await page.goto('/lists/compare?u=alice&u=bob&op=intersect');
    await expect(page.locator('.list-score-note')).toContainText('Group Fit leaves out Alice, Bob');
  },
);

test('C7 edge: a player with too few games played says so', { tag: '@any-width' }, async ({ page }) => {
  await page.goto('/lists/compare?u=alice&u=dave');
  const players = await openPlayers(page);
  await expect(playerLine(players, 'Alice')).toContainText('too few games played here for a profile');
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

  await page.goto(comparison('group-by-membership', CAROL, BOB, ALICE)); // whoever comes first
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

test('C3 edge: a saved comparison keeps the name its page had', async ({ page }) => {
  await asPlayer(page, ALICE);
  await page.goto('/lists/compare?u=alice&u=bob');
  await expect(page).toHaveURL(comparison('group-by-membership', ALICE, BOB)); // the title shows while still resolving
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
    await expect(page.getByText('Players (2): too few games played here for a profile')).toBeVisible();
    await row(page, 'Portal 2').getByText('Portal 2').click();
    const owners = (await openCard(page, 'Owned by')).locator('.panel-owner');
    await expect(owners).toHaveCount(2);
    await expect(owners.filter({ hasText: 'Alice' })).toContainText('10h played');
    await expect(owners.filter({ hasText: 'Bob' })).toHaveText('Bobnever played'); // said once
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

const mode = (page: Page) => page.getByLabel("How to combine these players' libraries");

test('C1 edge: an old link opens its comparison, in its mode, on its game', { tag: '@any-width' }, async ({ page }) => {
  await asPlayer(page, ALICE);
  for (const [op, title] of [
    ['union', 'Alice vs. Bob'],
    ['intersect', 'Alice vs. Bob'],
    ['subtract', 'Alice − Bob'],
    ['group-by-membership', 'Alice vs. Bob'],
  ]) {
    await page.goto(`/lists/compare?u=bob&u=alice&op=${op}`);
    await expect(page).toHaveURL(comparison(op, ALICE, BOB));
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(title);
    await expect(mode(page)).toHaveValue(op);
  }
  await page.goto('/lists/compare?u=alice&u=bob&op=constructor&game=1145360&shot=1');
  await expect(page).toHaveURL(`${comparison('group-by-membership', ALICE, BOB)}&game=1145360&shot=1`);
  await expect(page.locator('#panel-title')).toHaveText('Hades');
  await expect(page.getByRole('dialog', { name: 'Hades media viewer' })).toBeVisible();
});

test("C1 edge: a comparison's mode is in its address, Back returning to the one before, then to the form", async ({
  page,
}) => {
  await asPlayer(page, ALICE);
  await page.goto('/lists/compare');
  const nav = page.getByRole('navigation', { name: 'Main', exact: true }).getByRole('link', { name: 'Compare' });
  const box = page.locator('.compare-form').getByRole('combobox').nth(1);
  await box.fill('bob');
  await page.getByRole('button', { name: 'Compare libraries' }).click();
  await expect(groupRows(page)).toHaveCount(3);
  await expect(nav).toHaveClass(/(^| )active/);
  await mode(page).selectOption('intersect');
  await expect(page).toHaveURL(comparison('intersect', ALICE, BOB));
  await expect(rows(page)).toHaveCount(2);
  await page.goBack();
  await expect(page).toHaveURL(comparison('group-by-membership', ALICE, BOB));
  await expect(groupRows(page)).toHaveCount(3);
  await page.goBack();
  await expect(page).toHaveURL('/lists/compare');
  await expect(page.locator('.compare-form')).toBeVisible();
});

test("C1 edge: a Subtract's link means the same to whoever opens it", async ({ page }) => {
  await asPlayer(page, BOB);
  await page.goto(comparison('subtract', ALICE, BOB));
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Alice − Bob');
  await expect(rows(page)).toHaveCount(4);
  await expect(row(page, 'Hades')).toBeVisible(); // Alice's, not Bob's

  // Also when it first fails, then loads on being asked again.
  let failed = false;
  await page.route('**/api/common-games', (route) => {
    if (failed || !route.request().postData()?.includes(ALICE.steamid)) return route.fallback();
    failed = true;
    return route.fulfill({ status: 502, json: { error: 'Steam request failed' } });
  });
  await page.reload();
  await expect(rows(page)).toHaveCount(4);
  expect(failed).toBe(true);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Alice − Bob');
});

test("C1 edge: Edit players starts from the comparison's own, Cancel and Back returning to it", async ({ page }) => {
  await asPlayer(page, ALICE);
  await page.goto(comparison('intersect', ALICE, BOB));
  const edit = async () => {
    await expect(rows(page)).toHaveCount(2);
    await unfoldHeroActions(page);
    await page.getByRole('button', { name: 'Edit players' }).click();
    await expect(page.locator('.compare-token')).toHaveCount(2);
  };
  await edit();
  await page.locator('.compare-form').getByRole('button', { name: 'Cancel' }).click();
  await expect(page).toHaveURL(comparison('intersect', ALICE, BOB));
  await edit();
  await page.getByRole('button', { name: 'Add player' }).click();
  await page.locator('.compare-form').getByRole('combobox').nth(2).fill('carol');
  await page.getByRole('button', { name: 'Compare', exact: true }).click();
  await expect(page).toHaveURL(comparison('intersect', ALICE, BOB, CAROL));
  await page.goBack();
  await expect(page).toHaveURL(comparison('intersect', ALICE, BOB));
  await expect(rows(page)).toHaveCount(2);
});

test('C1 edge: a comparison link with a player gone private says who, and Back leaves', async ({ page }) => {
  await asPlayer(page, ALICE);
  await page.goto('/about');
  const frank = FRANK.steamid;
  await page.goto(sharedUrl(`union:(o:${BOB.steamid};o:${ALICE.steamid};o:${frank})`));
  await expect(page.locator('.compare-failures strong')).toHaveText('Frank');
  await expect(page.locator('.compare-failures')).toContainText(PRIVATE_LIBRARY);
  await page.goBack();
  await expect(page).toHaveURL('/about');
  await page.goForward();
  await page.getByRole('link', { name: 'Compare the other 2' }).click();
  await expect(page).toHaveURL(comparison('union', BOB, ALICE));
});

test('C1 edge: a link naming one player opens the form with them in', { tag: '@any-width' }, async ({ page }) => {
  await asPlayer(page, ALICE);
  await page.goto('/lists/compare?u=bob');
  await expect(page.locator('.compare-token')).toHaveText(['bob']);
  await expect(page.locator('.compare-form-actions').getByText('Add a second player')).toBeVisible();
});

for (const [when, url] of [
  ['its players resolve', '/lists/compare?u=alice&u=bob'],
  ['its list loads', comparison('union', ALICE, FRANK)],
])
  test(`C1 edge: leaving a comparison while ${when} is not undone once they answer`, async ({ page }) => {
    await asPlayer(page, ALICE);
    const players = await gate(page, '**/api/common-games');
    await page.goto(url);
    await players.requested;
    await page.getByRole('navigation', { name: 'Main', exact: true }).getByRole('link', { name: 'Bundles' }).click();
    await expect(page).toHaveURL('/bundles');
    let answers = 0;
    page.on('requestfinished', (req) => void (req.url().endsWith('/api/common-games') && answers++));
    players.release();
    await expect.poll(() => answers === players.count).toBe(true); // Bundles asks for my library too
    await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
    await expect(page.getByRole('heading', { level: 1, name: /undles/ })).toBeVisible();
    await expect(page).toHaveURL('/bundles');
  });

test('C3 edge: a comparison link in a fresh browser names its players, and so does the list saved from it', async ({
  page,
}) => {
  await page.goto(comparison('group-by-membership', ERIN, DAVE));
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Erin vs. Dave');
  await expect(page.locator('.list-formula-source').first()).toHaveText(/^Erin\s*\d+$/);
  await unfoldHeroActions(page);
  await page.getByRole('button', { name: 'Save as a list' }).click();
  await expect(page).toHaveURL(/\/lists\/[0-9a-f-]{36}$/);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Erin vs. Dave');
  await expect(page.locator('.list-formula')).toContainText('Dave — Owned');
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

// Refuses the second /api/prices request; `refused` settles on that answer, so the load of 1,200 rows isn't
// timed by the next assertion. Their details, which these tests don't read, stay out.
async function refuseSecondPrices(page: Page) {
  await page.route('**/api/game-details/stream', (route) =>
    route.fulfill({ contentType: 'text/event-stream', body: 'data: {"done":true}\n\n' }),
  );
  let answered = 0;
  await page.route('**/api/prices**', (route) =>
    answered++ === 1 ? route.fulfill({ status: 429, json: { error: LIMITED } }) : route.fallback(),
  );
  return { refused: page.waitForResponse((res) => res.url().includes('/api/prices') && res.status() === 429) };
}

test('C2 edge: a refused price request asks no further one; Refresh prices asks them all', async ({ page }) => {
  await mockApi(page, { states: ['big-library'] });
  await asPlayer(page, ALICE);
  const asked = pricesAsked(page);
  const { refused } = await refuseSecondPrices(page);
  // Alice's library and Wishlist: 1,210 games, 3 requests' worth.
  await page.goto(`/lists/shared?f=${encodeURIComponent(`union:(o:${ALICE.steamid};w:${ALICE.steamid})`)}`);
  await refused;
  const line = page.locator('.price-status');
  await expect(line).toContainText(LIMITED);
  expect(asked.map((appids) => appids.length)).toEqual([500, 500]);
  await page.unroute('**/api/prices**');
  await page.getByTitle(/^Re-fetch current prices/).click();
  await expect.poll(() => asked.slice(2).map((appids) => appids.length)).toEqual([500, 500, 210]);
  await expect(line).not.toContainText(LIMITED);
});

test("C2 edge: on a comparison, a refused price request asks no further one; Refresh prices asks what's lacked", async ({
  page,
}) => {
  await mockApi(page, { states: ['big-library'] });
  await asPlayer(page, ALICE, { lists: [savedOver('pair', 'union', ALICE, BOB)] });
  // Only Alice owns the 1,200 synthetic games, so of 1,208 games 1,206 are lacked (both own 2): 3 requests' worth.
  await patchJson(
    page,
    '**/api/common-games',
    (body, req) => {
      if (req.postDataJSON().members?.join() === BOB.steamid)
        body.games = body.games.filter((g: { appid: number }) => BOB.owned.includes(g.appid));
    },
    ['big-library'],
  );
  const asked = pricesAsked(page);
  const { refused } = await refuseSecondPrices(page);
  await page.goto('/lists/pair');
  await refused;
  const line = page.locator('.price-status');
  await expect(line).toContainText(LIMITED);
  expect(asked.map((appids) => appids.length)).toEqual([500, 500]);
  await page.unroute('**/api/prices**');
  await page.getByTitle(/^Re-fetch current prices/).click();
  await expect.poll(() => asked.slice(2).map((appids) => appids.length)).toEqual([500, 500, 206]);
  await expect(line).not.toContainText(LIMITED);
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
  await page.getByRole('button', { name: 'Compare libraries' }).click();
  await expect(page).toHaveURL(comparison('group-by-membership', ALICE, CAROL)); // the title shows while still resolving
  await expect(page.getByRole('heading', { name: 'Alice vs. Carol' })).toBeVisible();
  await unfoldHeroActions(page);
  // Every text the chips take from the click on: named from the first render, never by Steam ID.
  await page.evaluate(() => {
    const seen = ((window as unknown as { chips: string[] }).chips = [] as string[]);
    new MutationObserver(() => {
      for (const chip of document.querySelectorAll('.compare-token')) seen.push(chip.textContent!);
    }).observe(document.body, { childList: true, characterData: true, subtree: true });
  });
  await page.getByRole('button', { name: 'Edit players' }).click();
  await expect(page.locator('.compare-token')).toHaveText(['Alice', 'Carol']);
  const seen = await page.evaluate(() => (window as unknown as { chips: string[] }).chips);
  expect([...new Set(seen)]).toEqual(['Alice', 'Carol']);
  expect(extraRequests()).toBe(0);

  await page.goto('/lists/compare'); // a fresh load has fetched no friends: none suggested, none fetched
  await page.locator('.compare-form').getByRole('combobox').nth(1).focus();
  await expect(page.getByRole('option')).toHaveText([/Erin/]);
  expect(extraRequests()).toBe(0);
});

test('C1 edge: a pick closes the suggestions, the focus staying in the box to open them again', async ({
  page,
}, testInfo) => {
  await compareAfterHomeFriends(page); // Erin, Bob, Carol and Dave suggested
  const box = page.locator('.compare-form').getByRole('combobox').nth(1);
  const options = page.getByRole('option');
  const chips = page.locator('.compare-token');
  const expectClosed = async (names: string[]) => {
    await expect(chips).toHaveText(names);
    await expect(options).toHaveCount(0);
    await expect(box).toBeFocused();
    await expect(box).toHaveAttribute('aria-expanded', 'false');
    await expect(box).toHaveValue('');
  };
  const touch = testInfo.project.name === 'phone';
  const press = (target: Locator) => (touch ? target.tap() : target.click());

  await press(box);
  await expect(options).toHaveCount(4);
  await press(options.filter({ hasText: 'Erin' }));
  await expectClosed(['Alice', 'Erin']);
  // Trial: each checks that nothing covers the button, without pressing it.
  await page.getByRole('button', { name: 'Add player' }).click({ trial: true });
  await page.getByRole('button', { name: 'Compare libraries' }).click({ trial: true });

  // The list opens under the mouse the pick left there, which points at nothing until it moves.
  await box.press('ArrowDown');
  await expect(options).toHaveCount(3);
  await expect(options.nth(0)).toHaveAttribute('aria-selected', 'true');
  await box.press('Enter');
  await expectClosed(['Alice', 'Erin', 'Bob']);

  await box.press('ArrowUp');
  await expect(options).toHaveText([/Carol/, /Dave/]);
  await expect(options.nth(1)).toHaveAttribute('aria-selected', 'true');
  await box.press('Escape');

  await box.pressSequentially('car');
  await expect(options).toHaveText([/Carol/]);
  await box.press('Enter');
  await expectClosed(['Alice', 'Erin', 'Bob', 'Carol']);

  await press(box);
  await expect(options).toHaveText([/Dave/]);
  await box.fill('frank');
  await box.press('Enter'); // typed, not suggested: a pick too
  await expectClosed(['Alice', 'Erin', 'Bob', 'Carol', 'frank']);
});

test('C1 edge: a friend typed by profile URL is in, so not suggested again', async ({ page }) => {
  await compareAfterHomeFriends(page);
  const boxes = page.locator('.compare-form').getByRole('combobox');
  await boxes.nth(1).fill('https://steamcommunity.com/id/carol/');
  await boxes.nth(1).press('Enter');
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

test(
  'C1 edge: more players than the server allows searches a minute are refused, in the form, before any is sent',
  { tag: '@any-width' },
  async ({ page }) => {
    await allowSearches(page, 2);
    const searches = searchRequests(page);
    const refusal =
      'This comparison has 3 players, but only 2 can be loaded per minute. Remove at least 1 below, then press Compare.';
    // A comparison's own link, then the Compare form's.
    for (const url of [comparison('union', ALICE, BOB, CAROL), '/lists/compare?u=alice&u=bob&u=carol&u=alice']) {
      await page.goto(url);
      await expect(page.getByRole('alert')).toHaveText(refusal);
      await expect(page.locator('.compare-form')).toBeVisible();
      // The form is the way out: nothing closes it.
      await expect(page.getByRole('button', { name: /^(Cancel|Edit players)$/ })).toHaveCount(0);
      await page.getByRole('button', { name: 'Compare', exact: true }).click(); // unchanged: still refused
      await expect(page.locator('.compare-form')).toBeVisible();
    }
    expect(searches).toEqual([]);

    await page.getByRole('button', { name: 'Remove this player' }).last().click();
    await page.getByRole('button', { name: 'Remove this player' }).last().click();
    await page.getByRole('button', { name: 'Compare', exact: true }).click();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Alice vs. Bob');
    await expect(groupRows(page)).toHaveCount(3);
    await expect(page.getByRole('alert')).toHaveCount(0);
  },
);

test(
  'C1 edge: a refused comparison keeps its order once players are removed, so a Subtract means the same',
  { tag: '@any-width' },
  async ({ page }) => {
    await asPlayer(page, ALICE); // whom a comparison typed here would put first
    await allowSearches(page, 2);
    await page.goto(comparison('subtract', BOB, ALICE, CAROL));
    await expect(page.getByRole('alert')).toContainText('Remove at least 1');
    await page.getByRole('button', { name: 'Remove this player' }).last().click();
    await page.getByRole('button', { name: 'Compare', exact: true }).click();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Bob − Alice');
  },
);

test('C1 edge: the bare Compare link after an unknown player starts clean', { tag: '@any-width' }, async ({ page }) => {
  await page.goto('/lists/compare?u=alice&u=nobody-here');
  await page.getByRole('alert').getByRole('button', { name: 'Edit players' }).click();
  await expect(page.locator('.compare-token.is-invalid')).toHaveText(/nobody-here/);
  await page.getByRole('navigation', { name: 'Main', exact: true }).getByRole('link', { name: 'Compare' }).click();
  await expect(page.locator('.compare-form')).toBeVisible();
  await expect(page.getByRole('alert')).toHaveCount(0);
  await expect(page.locator('.compare-token')).toHaveCount(0);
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
  // Carol's held: the comparison can't load meanwhile.
  const carols = await gate(page, '**/api/common-games', (req) => !!req.postData()?.includes(CAROL.steamid));
  const alicesLibrary = page.waitForResponse(
    (res) => res.url().endsWith('/api/common-games') && !!res.request().postData()?.includes(ALICE.steamid),
  );
  await page.goto(comparison('group-by-membership', BOB, CAROL));
  await page.keyboard.press('/');
  await page.keyboard.type('hollow');
  await page.getByRole('option', { name: /Hollow Knight/ }).click();
  await expect(page.locator('#panel-title')).toHaveText('Hollow Knight');
  await alicesLibrary; // what the account's owners would come from
  await expect(cardButton(page, 'Owned by')).toHaveAccessibleName('Owned by, loading');
  carols.release();
  await expect(cardButton(page, 'Owned by')).toHaveAccessibleName('Owned by, 0 / 2, not owned');
});

test("C1 edge: a comparison keeps its players' names while it refreshes, and when that fails", async ({ page }) => {
  await asPlayer(page, ALICE);
  await page.goto(comparison('group-by-membership', BOB, CAROL));
  const title = page.getByRole('heading', { level: 1 });
  await expect(title).toHaveText('Bob vs. Carol');
  await expect(groupRows(page).first()).toBeVisible();
  const refresh = /\/api\/common-games\?refresh=1$/;
  await page.route(refresh, (route) => route.fulfill({ status: 502, json: { error: 'Steam request failed' } }));
  const held = await gate(page, refresh);
  await page.getByRole('button', { name: /^Updated\b/ }).click();
  await held.requested;
  expect(await title.textContent()).toBe('Bob vs. Carol');
  held.release();
  await expect(page.getByRole('main')).toContainText('Steam request failed');
  await expect(title).toHaveText('Bob vs. Carol');
  await unfoldHeroActions(page);
  await page.getByRole('button', { name: 'Save as a list' }).click();
  await expect(page).toHaveURL(/\/lists\/[0-9a-f-]{36}$/);
  await expect(title).toHaveText('Bob vs. Carol');
});

test("C4 edge: saving a comparison's sources shows an open game's Owned by loading, never the account's owners", async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name === 'phone', 'the open panel covers Edit sources on a phone');
  await asPlayer(page, ALICE, {
    lists: [savedOver('pair', 'union', ALICE, BOB), { ...savedOver('carol', 'union', CAROL), name: 'Hers' }],
  });
  await page.goto('/lists/pair?game=620');
  await expect(cardButton(page, 'Owned by')).toHaveAccessibleName(/^Owned by, 2 \/ 2/);
  const held = await gate(page, '**/api/common-games');
  await page.getByRole('button', { name: 'Edit sources' }).click();
  await page.locator('.combine-sources label', { hasText: 'Hers' }).getByRole('checkbox').check();
  await page.getByRole('button', { name: 'Save sources' }).click();
  await held.requested;
  await expect(cardButton(page, 'Owned by')).toHaveAccessibleName('Owned by, loading');
  held.release();
  await expect(cardButton(page, 'Owned by')).toHaveAccessibleName(/^Owned by, 2 \/ 2/);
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
