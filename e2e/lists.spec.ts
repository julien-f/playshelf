// Lists, their table and views (journeys L1-L6).
import type { Locator, Page } from '@playwright/test';
import { test, expect } from './test.ts';
import { mockApi, respond, patchJson, patchReply } from './mockApi.ts';
import { asPlayer, cardButton, closeSteppingBack, gate, openCard, rowMenu, picksList, sharedUrl } from './state.ts';
import { filterColumn, row, rows } from './rows.ts';
import { ALICE, BOB, BUNDLE, CAROL, CATALOG, DAVE, ERIN, type Player } from './fixtures.ts';

test(
  "L2 edge: a combined list's panel says which of its sources hold the game",
  { tag: '@any-width' },
  async ({ page }) => {
    await asPlayer(page, ALICE, { current: BOB });
    await page.goto(sharedUrl(`union:(w:${BOB.steamid};o:${ALICE.steamid})`));
    const line = page.locator('.panel-sources');
    const open = async (name: string) => {
      await row(page, name).getByText(name).first().click();
      await expect(page.locator('#panel-title')).toHaveText(name);
    };
    await open('Hades');
    await expect(line).toHaveText('In: Bob — Wishlist, Alice — Owned');
    await page.keyboard.press('Escape');
    await open('Portal 2');
    await expect(line).toHaveText('In: Alice — Owned');
    // A game looked up from here that no source holds has no line.
    await page.goto(`${sharedUrl(`union:(w:${BOB.steamid};o:${ALICE.steamid})`)}&game=1426210`);
    await expect(page.locator('#panel-title')).toHaveText('It Takes Two');
    await expect(rows(page).first()).toBeVisible();
    await expect(line).toHaveCount(0);
    // Players' libraries alone: Owned by already names who has it.
    await page.goto(`${sharedUrl(`union:(o:${BOB.steamid};o:${ALICE.steamid})`)}&game=620`);
    await expect(page.locator('#panel-title')).toHaveText('Portal 2');
    await expect(page.getByRole('button', { name: /^Owned by, 2 \/ 2/ })).toBeVisible();
    await expect(line).toHaveCount(0);
  },
);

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

// Keeps what the page copies; returns how to read the first one.
async function holdClipboard(page: Page): Promise<() => Promise<string>> {
  await page.evaluate(() => {
    (window as unknown as { copied: string[] }).copied = [];
    navigator.clipboard.writeText = async (text) => void (window as unknown as { copied: string[] }).copied.push(text);
  });
  return () => page.evaluate(() => (window as unknown as { copied: string[] }).copied[0]);
}

// Shows My lists, or another Classification column, from the Columns menu.
async function showMyLists(page: Page, name = 'My lists') {
  await page.getByRole('button', { name: 'Columns', exact: true }).click();
  const picker = page.locator('.dt-dd');
  await picker.getByRole('button', { name: /^Classification/ }).click();
  await picker.getByRole('button', { name, exact: true }).click();
  await page.keyboard.press('Escape');
}

test('L1.6: My lists shows and filters by the lists ticked in the panel; Share layout names none', async ({ page }) => {
  await asPlayer(page, ALICE, { lists: [{ ...picksList([105600]), name: 'Gift for Bob' }] });
  await page.goto('/lists/owned');
  await expect(rows(page)).toHaveCount(ALICE.owned.length);
  const header = page.locator('.dt-th[data-col-key="myLists"]');
  await expect(header).toHaveCount(0); // hidden by default
  await showMyLists(page);
  await expect(header).toBeVisible();
  await expect(row(page, 'Terraria')).toContainText('Gift for Bob');
  await expect(row(page, 'Portal 2')).not.toContainText('Gift for Bob');

  await row(page, 'Portal 2').getByRole('link', { name: 'Portal 2' }).click();
  const panel = page.locator('#game-panel');
  await panel.getByRole('button', { name: 'Add to list' }).click();
  await panel.getByRole('checkbox', { name: 'Gift for Bob' }).check();
  await expect(row(page, 'Portal 2')).toContainText('Gift for Bob'); // live, no reload
  await page.keyboard.press('Escape'); // the menu
  await page.keyboard.press('Escape'); // the panel
  await expect(panel).toBeHidden();

  await filterColumn(page, 'My lists', 'myLists');
  await page.locator('.dt-dd').getByText('Gift for Bob').click();
  await page.keyboard.press('Escape');
  await expect(rows(page)).toHaveCount(2);

  const copiedLink = await holdClipboard(page);
  const share = page.getByRole('button', { name: 'Share layout' });
  await share.click();
  await expect(share).toHaveText('Copied, without My lists');
  await expect(page.getByRole('status').filter({ hasText: 'Copied, without My lists' })).toHaveCount(1);
  const link = await copiedLink();
  expect(new URL(link).searchParams.has('tv')).toBe(false); // nothing else was changed
  expect(link).not.toMatch(/Gift|myLists/);
});

test('F5.4: My note shows as a column and is searched; Share layout carries neither it nor such a search', async ({
  page,
}) => {
  await asPlayer(page, ALICE, { notes: [{ appid: 620, text: 'Idée cadeau for Bob' }] });
  await page.goto('/lists/owned');
  await expect(rows(page)).toHaveCount(ALICE.owned.length);
  await showMyLists(page, 'My note');
  await expect(row(page, 'Portal 2').locator('.note-cell')).toHaveText('Idée cadeau for Bob');
  await page.locator('.dt-search-input').fill('idee cadeau'); // the table's search ignores accents
  await expect(rows(page)).toHaveCount(1);

  const copiedLink = await holdClipboard(page);
  const share = page.getByRole('button', { name: 'Share layout' });
  await share.click();
  await expect(share).toHaveText('Copied, without My note and the search');
  const link = await copiedLink();
  expect(link).not.toMatch(/cadeau|note/i);
});

test("L1 edge: a bundle's games show My lists too", async ({ page }) => {
  await asPlayer(page, ALICE, { lists: [picksList(CATALOG.map((g) => g.appid))] });
  await page.goto(`/lists/bundle/${BUNDLE.id}`);
  await expect(rows(page).first()).toBeVisible();
  await showMyLists(page);
  await expect(rows(page).filter({ hasText: 'Picks' }).first()).toBeVisible();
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

test("L1 edge: a combined list follows its source list, edited from a game's panel", async ({ page }) => {
  await asPlayer(page, ALICE, { lists: [picksList([620]), mix([wishlist(BOB), picks])] });
  await page.goto('/lists/mix?game=1145360');
  await expect(rows(page)).toHaveCount(3);
  const line = page.locator('.panel-sources');
  await expect(line).toHaveText(/^In: \S+ — Wishlist$/);
  await page.locator('#game-panel').getByRole('button', { name: 'Add to list' }).click();
  await page.locator('#game-panel').getByRole('checkbox', { name: 'Picks' }).click();
  await expect(line).toHaveText(/ — Wishlist, Picks$/);
  await expect(page.locator('#panel-title')).toHaveText('Hades');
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

test('L1 edge: deleting a folder moves its lists up in its place, and says so, without a dialog', async ({ page }) => {
  page.on('dialog', (d) => {
    throw new Error(`unexpected ${d.type()} dialog`);
  });
  const list = (id: string, parentId: string | null, order: number) => ({
    ...picksList([]),
    id,
    name: id,
    parentId,
    order,
  });
  await asPlayer(page, ALICE, {
    // 'Lost' names a folder that no longer exists.
    lists: [
      list('First', null, 0),
      list('One', 'f', 0),
      list('Two', 'f', 1),
      list('End', null, 2),
      list('Lost', 'x', 3),
    ],
    folders: [
      { id: 'f', name: 'Weekend', parentId: null, order: 1 },
      { id: 'sub', name: 'Later', parentId: 'f', order: 2 },
    ],
  });
  await page.goto('/');
  const names = page.locator('.list-tree .tree-name');
  await expect(names).toHaveText(['First', 'Weekend', 'One', 'Two', 'Later', 'End', 'Lost']);
  await rowMenu(page, 'Weekend').click();
  await page.getByRole('button', { name: 'Delete Weekend' }).click();
  await expect(names).toHaveText(['First', 'One', 'Two', 'Later', 'End', 'Lost']);
  const note = page.locator('.home-tree').getByRole('status');
  await expect(note).toHaveText('Deleted "Weekend". Moved 2 lists and 1 folder to the top level.');
  await expect(rowMenu(page, 'One')).toBeFocused();

  // An empty folder has nothing to report.
  await rowMenu(page, 'Later').click();
  await page.getByRole('button', { name: 'Delete Later' }).click();
  await expect(names).toHaveText(['First', 'One', 'Two', 'End', 'Lost']);
  await expect(note).toHaveCount(0);
});

const PREFS = 'steam.isonoe.net:prefs';

// A second tab, sharing the page's localStorage.
async function otherTab(page: Page, pageErrors: string[]): Promise<Page> {
  const other = await page.context().newPage();
  other.on('pageerror', (err) => pageErrors.push(err.message));
  await mockApi(other);
  await other.goto('/about');
  return other;
}
const writePref = (tab: Page, pref: string, value: unknown) =>
  tab.evaluate(
    ([key, pref, value]) => {
      const blob = JSON.parse(localStorage.getItem(key)!);
      blob[pref] = { value: JSON.parse(value), updatedAt: Date.now() };
      localStorage.setItem(key, JSON.stringify(blob));
    },
    [PREFS, pref, JSON.stringify(value)],
  );
const writeLists = (tab: Page, lists: object[]) => writePref(tab, 'lists', lists);
const header = (page: Page, col: string) => page.locator(`.dt-th[data-col-key="${col}"]`);
const BY_NAME = { sorts: [{ key: 'name', dir: 'asc' }] };

// The appids each details stream and price lookup asks for from now on.
function lookups(page: Page) {
  const sent = { details: [] as number[], prices: [] as number[] };
  page.on('request', (req) => {
    const { pathname } = new URL(req.url());
    if (pathname === '/api/game-details/stream')
      sent.details.push(...req.postDataJSON().games.map((g: { appid: number }) => g.appid));
    if (pathname === '/api/prices') sent.prices.push(...req.postDataJSON().appids);
  });
  return sent;
}

test("Y3 edge: an open list follows another tab's games, its scroll, selection, panel and unsaved layout kept", async ({
  page,
  pageErrors,
}) => {
  const all = CATALOG.map((g) => g.appid).filter((appid) => appid !== 620);
  await page.setViewportSize({ width: page.viewportSize()!.width, height: 500 });
  await asPlayer(page, ALICE, { lists: [picksList(all)] });
  await page.goto('/lists/picks');
  await expect(rows(page)).toHaveCount(all.length);
  const other = await otherTab(page, pageErrors);
  const write = (lists: object[]) => writeLists(other, lists);
  await page.locator('.dt-th[data-col-key="releaseDate"] .dt-th-sort').click();
  const banner = page.locator('.pref-unsaved-banner');
  await expect(banner).toContainText('Unsaved changes');
  await row(page, 'Hades').getByRole('checkbox').check();
  await row(page, 'Celeste').getByRole('checkbox').check();
  const title = page.locator('#panel-title');
  const phone = page.viewportSize()!.width < 768; // the panel covers the list there
  if (!phone) {
    await row(page, 'Terraria').locator('td').nth(2).click();
    await expect(title).toHaveText('Terraria');
  }
  const scroller = page.locator(phone ? 'html' : '.app-scroll');
  await scroller.evaluate((el) => (el.scrollTop = 300));
  await expect.poll(() => scroller.evaluate((el) => el.scrollTop)).toBe(300);
  const sent = lookups(page);

  await write([picksList([...all.filter((appid) => appid !== 504230), 620])]);
  await expect(row(page, 'Portal 2')).toHaveCount(1);
  await expect(row(page, 'Celeste')).toHaveCount(0);
  await expect(rows(page)).toHaveCount(all.length);
  expect(sent.details).toEqual([620]);
  expect(await scroller.evaluate((el) => el.scrollTop)).toBe(300);
  await expect(page.locator('.dt-th[data-col-key="releaseDate"]')).toHaveAttribute('aria-sort', /ascending|descending/);
  await expect(banner).toContainText('Unsaved changes');
  await expect(row(page, 'Hades').getByRole('checkbox')).toBeChecked();
  await expect(rows(page).getByRole('checkbox', { checked: true })).toHaveCount(1);
  if (!phone) await expect(title).toHaveText('Terraria');
});

test("Y3 edge: an open list's table takes another tab's layout, its rows not loaded again", async ({
  page,
  pageErrors,
}) => {
  await asPlayer(page, ALICE, { lists: [picksList([620, 105600])] });
  await page.goto('/lists/picks');
  await expect(rows(page)).toHaveCount(2);
  const other = await otherTab(page, pageErrors);
  const write = (lists: object[]) => writeLists(other, lists);
  const first = rows(page).first();
  await first.evaluate((el) => el.setAttribute('data-kept', ''));
  const added = { ...picksList([1145360]), id: 'other', name: 'Other', order: 1 };
  await write([{ ...picksList([620, 105600]), name: 'Elsewhere', tableView: BY_NAME }, added]);
  await expect(header(page, 'name')).toHaveAttribute('aria-sort', 'ascending');
  await expect(page.locator('.pref-unsaved-banner')).toHaveCount(0);
  // The other tab's list is offered here: this one has seen the write.
  await rows(page).first().getByRole('checkbox').check();
  await expect(page.getByRole('option', { name: 'Other' })).toHaveCount(1);
  await expect(page.locator('[data-kept]')).toHaveCount(1);
});

test('Y3 edge: Owned takes the layout another tab saves, keeping New, the selection and the focused row', async ({
  page,
  pageErrors,
}) => {
  await asPlayer(page, ALICE);
  await page.addInitScript(
    (prefs) => {
      const blob = JSON.parse(localStorage.getItem(prefs.key)!);
      blob[prefs.seen] ??= { value: { at: prefs.at }, updatedAt: 1 };
      localStorage.setItem(prefs.key, JSON.stringify(blob));
    },
    {
      key: PREFS,
      seen: `arrivals-seen:account-owned:${ALICE.steamid}`,
      at: new Date(Date.now() - 10 * 86400_000).toISOString(),
    },
  );
  await page.goto('/lists/owned');
  await newTile(page)
    .getByRole('button')
    .or(newTile(page).and(page.locator('button')))
    .first()
    .click();
  await expect(rows(page)).toHaveCount(2);
  const appid = await rows(page).last().getAttribute('data-row-key');
  const kept = page.locator(`tr[data-row-key="${appid}"]`);
  await kept.getByRole('checkbox').check();
  const other = await otherTab(page, pageErrors);
  await writePref(other, 'ownedListView', { sorts: [{ key: 'name', dir: 'desc' }], filters: { tags: ['Indie'] } });

  await expect(header(page, 'name')).toHaveAttribute('aria-sort', 'descending');
  await expect(header(page, 'tagMatch')).toHaveCount(0); // the saved sort stands
  await expect(header(page, 'arrived')).toHaveCount(1);
  await expect(page.locator('.pref-unsaved-banner')).toHaveCount(0);
  // Off the table once the saved tag filter hid its row: focused again.
  await writePref(other, 'ownedListView', { sorts: [{ key: 'name', dir: 'desc' }] });
  await expect(rows(page)).toHaveCount(2);
  await kept.getByRole('checkbox').focus();
  await writePref(other, 'ownedListView', BY_NAME);
  await expect(header(page, 'name')).toHaveAttribute('aria-sort', 'ascending');
  await expect(rows(page)).toHaveCount(2);
  await expect(kept.getByRole('checkbox')).toBeChecked();
  await expect(kept.getByRole('checkbox')).toBeFocused();
});

test('Y3 edge: unsaved changes stay over a layout another tab saves, and the banner says Save replaces it', async ({
  page,
  pageErrors,
}) => {
  await asPlayer(page, ALICE);
  await page.goto('/lists/owned');
  await header(page, 'releaseDate').locator('.dt-th-sort').click();
  const banner = page.locator('.pref-unsaved-banner');
  await expect(banner).toContainText('kept in this tab');
  const other = await otherTab(page, pageErrors);
  await writePref(other, 'ownedListView', BY_NAME);
  await expect(banner).toContainText('also saved elsewhere');
  await expect(header(page, 'releaseDate')).toHaveAttribute('aria-sort', /ascending|descending/);
  await banner.getByRole('button', { name: 'Discard' }).click();
  await expect(header(page, 'name')).toHaveAttribute('aria-sort', 'ascending');
  await expect(banner).toHaveCount(0);
});

for (const edited of [false, true])
  test(`Y3 edge: a view saved, then deleted in another tab, ${edited ? 'with' : 'without'} unsaved changes here`, async ({
    page,
    pageErrors,
  }) => {
    const view = (tableView: object) => ({ owned: [{ id: 'v', name: 'Mine', tableView }] });
    await asPlayer(page, ALICE, { listViews: view({}) });
    await page.goto('/lists/owned?view=v');
    await expect(rows(page)).toHaveCount(6);
    const other = await otherTab(page, pageErrors);
    await writePref(other, 'listViews', view(BY_NAME));
    await expect(header(page, 'name')).toHaveAttribute('aria-sort', 'ascending');
    if (edited) {
      await header(page, 'releaseDate').locator('.dt-th-sort').click();
      await writePref(other, 'listViews', view({ sorts: [{ key: 'name', dir: 'desc' }] }));
      await expect(page.locator('.pref-unsaved-banner')).toContainText('also saved elsewhere');
    }
    await writePref(other, 'listViews', { owned: [] });
    await expect(page.getByText(edited ? 'This view was deleted elsewhere' : 'Showing the whole list')).toBeVisible();
    await expect(page.locator('.pref-unsaved-banner')).toHaveCount(0);
    const sorted = header(page, edited ? 'releaseDate' : 'name');
    if (edited) {
      await page.reload(); // the table built again
      await expect(page.getByText('This view was deleted elsewhere')).toBeVisible();
      await expect(sorted).toHaveAttribute('aria-sort', /ascending|descending/);
    } else await expect(sorted).not.toHaveAttribute('aria-sort', /ascending|descending/);
  });

test("Y3 edge: the old region's prices, still on their way when another tab changes it, don't land over the new one's", async ({
  page,
  pageErrors,
}) => {
  await asPlayer(page, ALICE);
  await page.goto('/about');
  await writePref(page, 'region', 'DE');
  await patchJson(page, /\/api\/prices\?/, (body, req) => {
    const price = req.url().includes('country=DE') ? 11 : 22;
    for (const { bestDeal } of Object.values<any>(body.prices)) bestDeal.price = { ...bestDeal.price, amount: price };
  });
  const old = await gate(page, /\/api\/prices\?/, (req) => req.url().includes('country=DE'));
  const answered = page.waitForResponse((res) => res.url().includes('prices?country=DE'));
  await page.goto('/lists/wishlist');
  await old.requested;
  const other = await otherTab(page, pageErrors);
  await writePref(other, 'region', 'GB');
  await expect(page.locator('.table-container')).toContainText(/22[.,]00|22 €|€22/);
  old.release();
  await (await answered).finished();
  await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => setTimeout(resolve))));
  await expect(page.locator('.table-container')).not.toContainText(/11[.,]00|€11/);
});

test('Y3 edge: the bundles table takes the layout another tab saves', async ({ page, pageErrors }) => {
  await asPlayer(page, ALICE);
  await page.goto('/bundles');
  await expect(rows(page).first()).toBeVisible();
  const other = await otherTab(page, pageErrors);
  await writePref(other, 'bundlesBrowseView', { sorts: [{ key: 'title', dir: 'desc' }] });
  await expect(header(page, 'title')).toHaveAttribute('aria-sort', 'descending');
  await expect(page.locator('.pref-unsaved-banner')).toHaveCount(0);
});

const ownedBy = (p: { steamid: string }) => ({ kind: 'account-owned', accountId: p.steamid });
const wishlist = (p: { steamid: string }) => ({ kind: 'account-wishlist', accountId: p.steamid });
const picks = { kind: 'user', listId: 'picks' };
const mix = (sources: object[], rest: object = {}) => ({
  id: 'mix',
  name: 'Mix',
  kind: 'dynamic',
  op: 'union',
  sources,
  parentId: null,
  order: 1,
  createdAt: 0,
  updatedAt: 0,
  ...rest,
});

test("Y3 edge: an open combined list follows another tab's formula, and its source list's games", async ({
  page,
  pageErrors,
}) => {
  await asPlayer(page, ALICE, { lists: [picksList([620]), mix([wishlist(ALICE), picks])] });
  await page.goto('/lists/mix');
  await expect(rows(page)).toHaveCount(5);
  const other = await otherTab(page, pageErrors);
  const write = (lists: object[]) => writeLists(other, lists);
  await expect(page.locator('.dt-td[data-col-key="bestDealPrice"]', { hasText: '…' })).toHaveCount(0);
  const sent = lookups(page);

  await write([picksList([620, 367520]), mix([wishlist(ALICE), picks])]);
  await expect(row(page, 'Hollow Knight')).toHaveCount(1);
  await expect.poll(() => sent).toEqual({ details: [367520], prices: [367520] });

  await write([picksList([620, 367520]), mix([wishlist(BOB), picks])]); // Stardew Valley and Hades
  await expect(row(page, 'Hades')).toHaveCount(1);
  await expect(rows(page)).toHaveCount(4);
  await expect.poll(() => sent.prices).toEqual([367520, 413150, 1145360]);
  expect(sent.details).toEqual([367520, 413150, 1145360]);
});

test("Y3 edge: another tab's edit during a price refresh asks every price again, still fresh", async ({
  page,
  pageErrors,
}) => {
  const sources = [wishlist(ALICE), picks];
  await asPlayer(page, ALICE, { lists: [picksList([620]), mix(sources)] });
  await page.goto('/lists/mix');
  await expect(rows(page)).toHaveCount(5);
  const other = await otherTab(page, pageErrors);
  await expect(page.locator('.dt-td[data-col-key="bestDealPrice"]', { hasText: '…' })).toHaveCount(0);
  const held = await gate(page, '**/api/prices**');
  await page
    .locator('.list-stat', { hasText: /^Prices/ })
    .getByRole('button')
    .last()
    .click();
  await held.requested;
  const again = page.waitForRequest((req) => req.url().includes('/api/prices'));
  await writeLists(other, [picksList([620, 367520]), mix(sources)]);
  const req = await again;
  expect(req.postDataJSON().appids).toHaveLength(6);
  expect(new URL(req.url()).searchParams.get('refresh')).toBe('1');
  held.release();
});

test('Y3 edge: a priced source added in another tab prices the games every player owns', async ({
  page,
  pageErrors,
}) => {
  const visibleCols = ['name', 'bestDealPrice'];
  const both = [ownedBy(ALICE), ownedBy(BOB)];
  await asPlayer(page, ALICE, { lists: [picksList([]), mix(both, { tableView: { visibleCols } })] });
  await page.goto('/lists/mix');
  const price = row(page, 'Portal 2').locator('.dt-td[data-col-key="bestDealPrice"]');
  await expect(price.getByTitle('Everyone here owns it')).toHaveCount(1);
  const other = await otherTab(page, pageErrors);
  await writeLists(other, [picksList([]), mix([...both, wishlist(ALICE)], { tableView: { visibleCols } })]);
  await expect(price).toContainText(/\d/);
  // Priced now: the next edit asks only for the game it adds.
  const sent = lookups(page);
  await writeLists(other, [
    picksList([504230]),
    mix([...both, wishlist(ALICE), picks], { tableView: { visibleCols } }),
  ]);
  await expect(row(page, 'Celeste')).toHaveCount(1);
  await expect.poll(() => sent.prices).toEqual([504230]);
});

test("Y3 edge: another tab's edit keeps a sort by similarity, and the search being typed", async ({
  page,
  pageErrors,
}) => {
  await asPlayer(page, ALICE, { lists: [picksList([620, 105600, 1145360])], openCards: ['similar'] });
  await page.goto('/lists/picks');
  await expect(rows(page)).toHaveCount(3);
  const other = await otherTab(page, pageErrors);
  await row(page, 'Portal 2').locator('td').nth(2).click();
  await page.getByRole('button', { name: 'Sort list by similarity' }).click();
  await page.keyboard.press('Escape');
  const similarity = page.locator('.dt-th[data-col-key="similarity"]');
  await expect(similarity).toHaveAttribute('aria-sort', 'descending');
  await writeLists(other, [picksList([620, 105600, 1145360, 413150])]);
  await expect(rows(page)).toHaveCount(4);
  await expect(similarity).toHaveAttribute('aria-sort', 'descending');

  const search = page.locator('.dt-search-input');
  await search.fill('Hoow');
  await search.press('ArrowLeft');
  await search.press('ArrowLeft');
  await writeLists(other, [picksList([620, 105600, 1145360, 413150, 367520])]);
  await expect(page.locator('.list-stat', { hasText: /^Games/ })).toContainText('5');
  await expect(search).toBeFocused();
  await page.keyboard.type('ll'); // where the caret was: Ho|ow
  await expect(search).toHaveValue('Hollow');
  await expect(rows(page)).toHaveCount(1);
});

test("Y3 edge: another tab's edit that fails to load is tried again, the prices it cut off asked", async ({
  page,
  pageErrors,
}) => {
  await asPlayer(page, ALICE, { lists: [picksList([620]), mix([wishlist(ALICE), picks])] });
  const prices = await gate(page, '**/api/prices**');
  await page.goto('/lists/mix');
  await expect(rows(page)).toHaveCount(5);
  await prices.requested;
  const other = await otherTab(page, pageErrors);
  let down = true;
  await page.route('**/api/wishlist**', (route) =>
    down ? route.fulfill({ status: 502, json: { error: 'Steam is down' } }) : route.fallback(),
  );
  const edited = [picksList([620]), mix([wishlist(BOB), picks])];
  await writeLists(other, edited);
  await expect(page.getByText(/Steam is down/)).toBeVisible();
  prices.release();
  await expect(rows(page)).toHaveCount(5);
  await expect(page.locator('.dt-td[data-col-key="bestDealPrice"]', { hasText: '…' })).toHaveCount(0);

  down = false;
  await writeLists(other, [{ ...edited[0], name: 'Renamed' }, edited[1]]);
  await expect(row(page, 'Hades')).toHaveCount(1);
});

test('Y3 edge: the open game stays usable once another tab takes it off the list', async ({ page, pageErrors }) => {
  await asPlayer(page, ALICE, { lists: [picksList([620, 105600])] });
  await page.goto('/lists/picks?game=105600');
  const title = page.locator('#panel-title');
  await expect(title).toHaveText('Terraria');
  const other = await otherTab(page, pageErrors);
  await writeLists(other, [picksList([620])]);
  await expect(page.locator('tbody tr[data-row-key="105600"]')).toHaveCount(0);
  await expect(title).toHaveText('Terraria');
  await patchJson(page, /\/api\/game-details\/105600\?refresh=1$/, (reply) => void (reply.hltb.main = 777));
  await page.getByRole('button', { name: 'Refresh details' }).click();
  await expect(page.locator('#panel-body')).toContainText('777');
});

test("Y3 edge: Updated reads Refreshing until the refresh another tab's edit took over ends", async ({
  page,
  pageErrors,
}) => {
  await asPlayer(page, ALICE, { lists: [picksList([620]), mix([wishlist(ALICE), picks])] });
  await page.goto('/lists/mix');
  await expect(rows(page)).toHaveCount(5);
  const other = await otherTab(page, pageErrors);
  const held: (() => void)[] = [];
  await page.route('**/api/wishlist**', async (route) => {
    await new Promise<void>((resolve) => held.push(resolve));
    await route.fallback();
  });
  const updated = page.locator('.list-stat', { hasText: /^Updated/ });
  await updated.getByRole('button').click();
  await expect.poll(() => held.length).toBe(1);
  await writeLists(other, [picksList([620, 367520]), mix([wishlist(ALICE), picks])]);
  await expect.poll(() => held.length).toBe(2);
  const first = page.waitForResponse('**/api/wishlist**');
  held[0]();
  await (await first).finished();
  await page.evaluate(() => new Promise((resolve) => setTimeout(resolve))); // the superseded load's own end
  await expect(updated).toContainText('Refreshing');
  held[1]();
  await expect(rows(page)).toHaveCount(6);
  await expect(updated).not.toContainText('Refreshing');
});

const playersMix = (...players: Player[]) =>
  mix(players.map(ownedBy), { tableView: { visibleCols: ['name', 'groupFit'] } });

test("Y3 edge: Group Fit follows another tab's change of players: one removed, replaced, added", async ({
  page,
  pageErrors,
}) => {
  await asPlayer(page, DAVE, { lists: [playersMix(ALICE, DAVE, ERIN)] });
  await page.goto('/lists/mix');
  const fit = row(page, 'Portal 2').locator('.dt-td[data-col-key="groupFit"] span');
  await expect(fit).toHaveAttribute('title', /^Alice: too few .* · Dave \d+% · Erin \d+%$/);
  const other = await otherTab(page, pageErrors);
  await writeLists(other, [playersMix(DAVE, ERIN)]);
  await expect(fit).toHaveAttribute('title', /^Dave \d+% · Erin \d+%$/);
  await writeLists(other, [playersMix(DAVE, ALICE)]);
  await expect(fit).toHaveAttribute('title', /^Dave \d+% · Alice: too few games played to tell$/);
  await writeLists(other, [playersMix(DAVE, ALICE, ERIN)]);
  await expect(fit).toHaveAttribute('title', /^Dave \d+% · Alice: too few .* · Erin \d+%$/);
});

test("Y3 edge: Suggest to keeps its player through another tab's change of players, until they are gone", async ({
  page,
  pageErrors,
}) => {
  await asPlayer(page, ALICE, { lists: [playersMix(ALICE, DAVE, ERIN)] });
  await page.goto('/lists/mix');
  const players = page.locator('.list-players');
  await expect(players.locator('summary')).toHaveText('Players (3)');
  if (!(await players.evaluate((d: HTMLDetailsElement) => d.open))) await players.locator('summary').click();
  const to = players.getByLabel('Suggest to');
  const chosen = to.locator('option:checked');
  await expect(chosen).toHaveText('Dave');
  await to.selectOption({ label: 'Erin' });
  const other = await otherTab(page, pageErrors);
  await writeLists(other, [playersMix(DAVE, ERIN)]); // one before her removed
  await expect(players.locator('summary')).toContainText('Dave & Erin');
  await expect(chosen).toHaveText('Erin');
  await writeLists(other, [playersMix(DAVE, BOB)]); // she's replaced
  await expect(players.getByText('Bob', { exact: true }).first()).toBeVisible();
  await expect(chosen).toHaveText('Dave');
  await writeLists(other, [playersMix(ALICE, BOB, DAVE)]); // one added
  await expect(players.locator('summary')).toHaveText('Players (3)');
  await expect(chosen).toHaveText('Dave');
  await expect(players.locator('.list-players-suggestions')).toBeVisible();
});

test('Y3 edge: the open game taken off the list by another tab leaves the note being typed, the scroll and the way back', async ({
  page,
  pageErrors,
}) => {
  const dlc = 900001;
  await asPlayer(page, ALICE, { lists: [picksList([620, 1145360, dlc])] });
  await page.goto('/lists/picks?game=1145360');
  const card = await openCard(page, 'DLC');
  await card.getByRole('link', { name: 'Expansion 1', exact: true }).click();
  const back = page.getByRole('button', { name: 'Back to Hades', exact: true });
  await expect(back).toBeVisible();
  await page.getByRole('button', { name: 'Add a note' }).click();
  const note = page.locator('#game-panel textarea');
  await note.fill('Half a');
  await page.setViewportSize({ width: page.viewportSize()!.width, height: 400 });
  const body = page.locator('#panel-body');
  await body.evaluate((el) => (el.scrollTop = 60));
  await expect.poll(() => body.evaluate((el) => el.scrollTop)).toBe(60);
  const other = await otherTab(page, pageErrors);
  await expect(page.locator('#panel-nav button')).toHaveCount(1);
  await writeLists(other, [picksList([620, 1145360])]);
  await expect(page.locator('#panel-nav button')).toHaveCount(0); // no longer a row to step from
  await expect(note).toBeFocused();
  await expect(note).toHaveValue('Half a');
  expect(await body.evaluate((el) => el.scrollTop)).toBe(60);
  await expect(back).toBeVisible();
});

test('Y3 edge: the open game taken off the list before its details are in gets them, the focus left alone', async ({
  page,
  pageErrors,
}) => {
  await asPlayer(page, ALICE, { lists: [picksList([620, 105600])] });
  const stream = await gate(page, '**/api/game-details/stream');
  await page.goto('/lists/picks?game=105600');
  await stream.requested;
  await expect(page.locator('#panel-title')).toBeFocused();
  const close = page.locator('#panel-close');
  await close.focus();
  const other = await otherTab(page, pageErrors);
  await writeLists(other, [picksList([620])]);
  await expect(page.locator('#panel-title')).toHaveText('Terraria');
  await expect(cardButton(page, 'To beat')).toContainText('63.6');
  await expect(close).toBeFocused();
  stream.release();
});

test('Y3 edge: another tab taking off the game a similarity sort ranks against ends the sort', async ({
  page,
  pageErrors,
}) => {
  await asPlayer(page, ALICE, { lists: [picksList([620, 105600, 1145360])], openCards: ['similar'] });
  await page.goto('/lists/picks');
  await row(page, 'Portal 2').locator('td').nth(2).click();
  await page.getByRole('button', { name: 'Sort list by similarity' }).click();
  await page.keyboard.press('Escape');
  const similarity = page.locator('.dt-th[data-col-key="similarity"]');
  await expect(similarity).toHaveAttribute('aria-sort', 'descending');
  const other = await otherTab(page, pageErrors);
  await writeLists(other, [picksList([105600, 1145360])]);
  await expect(rows(page)).toHaveCount(2);
  await expect(similarity).toHaveCount(0);
  await expect(page.locator('.dt-th[data-col-key="steamdbRating"]')).toHaveAttribute('aria-sort', 'descending');
});

test("Y3 edge: another tab's edit keeps Free now and Show only these on", async ({ page, pageErrors }) => {
  await mockApi(page, { states: ['giveaway', 'hltb-two-down'] });
  const tableView = { visibleCols: ['name', 'bestDealPrice'] };
  await asPlayer(page, ALICE, { lists: [picksList([620]), mix([wishlist(ALICE), picks], { tableView })] });
  await page.goto('/lists/mix');
  await expect(rows(page)).toHaveCount(5);
  const other = await otherTab(page, pageErrors);
  const games = page.locator('.list-stat', { hasText: /^Games/ });
  const free = page.getByRole('button', { name: /^Free now/ });
  await free.click();
  await expect(rows(page)).toHaveCount(1);
  await writeLists(other, [picksList([620, 367520]), mix([wishlist(ALICE), picks], { tableView })]);
  await expect(games).toContainText('6');
  await expect(free).toHaveAttribute('aria-pressed', 'true');
  await expect(rows(page)).toHaveCount(1);
  await free.click();

  const failed = page.locator('.list-failed').getByRole('button', { name: 'Show only these' });
  await failed.click();
  await expect(rows(page)).toHaveCount(1); // Portal 2
  await writeLists(other, [picksList([620, 367520, 105600]), mix([wishlist(ALICE), picks], { tableView })]);
  await expect(games).toContainText('7');
  await expect(failed).toHaveAttribute('aria-pressed', 'true');
  await expect(rows(page)).toHaveCount(1);
  const hltb = page.getByRole('columnheader', { name: /^HLTB \(h\)/ });
  await expect(hltb).not.toHaveCount(0);
  await failed.click(); // and it still takes back the column it showed
  await expect(rows(page)).toHaveCount(7);
  await expect(hltb).toHaveCount(0);
});

test("Y3 edge: another tab's edit that failed to load isn't asked again for a write that changes no list", async ({
  page,
  pageErrors,
}) => {
  await asPlayer(page, ALICE, { lists: [mix([wishlist(ALICE)])] });
  await page.goto('/lists/mix');
  await expect(rows(page)).toHaveCount(4);
  const other = await otherTab(page, pageErrors);
  let asked = 0;
  await page.route('**/api/wishlist**', (route) => {
    asked++;
    return route.fulfill({ status: 502, json: { error: 'Steam is down' } });
  });
  await writeLists(other, [mix([wishlist(BOB)])]);
  await expect(page.getByText(/Steam is down/)).toBeVisible();
  const before = asked;
  // Resolves past the page's own listener, and past the request it would have started.
  await page.evaluate(() => {
    const heard = new Promise((resolve) => addEventListener('storage', () => setTimeout(resolve), { once: true }));
    Object.assign(window, { heard });
  });
  await other.evaluate((key) => {
    const blob = JSON.parse(localStorage.getItem(key)!);
    blob.playersOpen = { value: false, updatedAt: Date.now() };
    localStorage.setItem(key, JSON.stringify(blob));
  }, PREFS);
  await page.evaluate(() => (window as unknown as { heard: Promise<void> }).heard);
  await page.evaluate(() => fetch('/api/health')); // one asked before it is counted by now
  expect(asked).toBe(before);
});

test("Y3 edge: Updated applying another tab's players moves this tab's sort on one of them", async ({
  page,
  pageErrors,
}) => {
  const list = (...players: Player[]) =>
    mix(players.map(ownedBy), { tableView: { visibleCols: ['name', ...players.map((_, i) => `playtime:${i}`)] } });
  await asPlayer(page, ALICE, { lists: [list(ALICE, DAVE, ERIN)] });
  await page.goto('/lists/mix');
  const header = (name: string) => page.locator('.dt-th', { hasText: `Played (h) · ${name}` });
  await header('Erin').locator('.dt-th-sort').click();
  await expect(header('Erin')).toHaveAttribute('aria-sort', 'descending');
  const other = await otherTab(page, pageErrors);
  let down = true;
  await page.route('**/api/common-games**', (route) =>
    down ? route.fulfill({ status: 502, json: { error: 'Steam is down' } }) : route.fallback(),
  );
  await writeLists(other, [list(BOB, ERIN, DAVE)]); // Bob's library, not here yet, fails the load
  await expect(page.getByText(/Steam is down/)).toBeVisible();
  down = false;
  await page
    .locator('.list-stat', { hasText: /^Updated/ })
    .getByRole('button')
    .click();
  await expect(header('Alice')).toHaveCount(0);
  await expect(header('Erin')).toHaveAttribute('aria-sort', 'descending');
  await expect(header('Dave')).not.toHaveAttribute('aria-sort', /ascending|descending/);
});

// As a Home opened in the other tab stores an account's new Steam name.
const renameAccount = (tab: Page, from: string, to: string) =>
  tab.evaluate(
    ([key, from, to]) =>
      localStorage.setItem(key, localStorage.getItem(key)!.replaceAll(`"label":"${from}"`, `"label":"${to}"`)),
    [PREFS, from, to],
  );

test("Y3 edge: an account's new name reaches an open combined list, everywhere it is named, without a reload", async ({
  page,
  pageErrors,
}) => {
  const both = {
    ...picksList([]),
    id: 'both',
    name: undefined,
    kind: 'dynamic',
    op: 'group-by-membership',
    sources: [ownedBy(ALICE), ownedBy(BOB)],
    tableView: { visibleCols: ['name', 'playtime:0', 'recentPlaytime:0', 'tasteFit'] },
  };
  await asPlayer(page, ALICE, { lists: [both] });
  await page.goto('/lists/both');
  await expect(page.locator('.dt-th[data-col-key="playtime:0"]')).toContainText('Alice');
  await rows(page)
    .first()
    .evaluate((el) => el.setAttribute('data-kept', ''));
  await renameAccount(await otherTab(page, pageErrors), 'Alice', 'Alicia');
  await expect(page.locator('h1')).toContainText('Alicia — Owned ∪ Bob — Owned');
  await expect(page).toHaveTitle(/^Alicia — Owned/);
  await expect(page.locator('.list-formula-source').first()).toContainText('Alicia — Owned');
  await expect(page.locator('.dt-th[data-col-key="playtime:0"]')).toContainText('Alicia');
  await expect(page.locator('.dt-th[data-col-key="recentPlaytime:0"]')).toContainText('Alicia');
  await expect(page.locator('.dt-group-row', { hasText: 'Only Alicia' })).toHaveCount(1);
  await expect(page.getByText("Taste Fit needs Alicia's Owned list")).toBeVisible();
  await expect(page.locator('main')).not.toContainText(/\bAlice\b/);
  await expect(page.locator('[data-kept]')).toHaveCount(1);
});

test("Y3 edge: an account's new name reaches its open Owned list", async ({ page, pageErrors }) => {
  await asPlayer(page, ALICE);
  await page.goto('/lists/owned');
  await expect(rows(page)).toHaveCount(6);
  await renameAccount(await otherTab(page, pageErrors), 'Alice', 'Alicia');
  await expect(page.locator('h1')).toHaveText("Alicia's Owned games");
  await expect(page).toHaveTitle("Alicia's Owned games — Playshelf");
  await expect(page.locator('.list-hero-account')).toContainText('Alicia');
});

test("Y3: Home's tree follows another tab's edits, leaving a rename and an open menu alone", async ({
  page,
  pageErrors,
}) => {
  const list = (id: string, order: number, rest: object = {}) => ({ ...picksList([]), id, name: id, order, ...rest });
  await asPlayer(page, ALICE, { lists: [list('Picks', 0), list('Later', 1)] });
  await page.goto('/');
  const other = await otherTab(page, pageErrors);
  const write = (lists: object[]) => writeLists(other, lists);
  const stored = () =>
    page.evaluate((key) => JSON.parse(localStorage.getItem(key)!).lists.value as { id: string; name: string }[], PREFS);
  const names = page.locator('.list-tree .tree-name');
  const field = page.getByRole('textbox', { name: 'List name' });
  const renamePicks = async (now: string) => {
    await rowMenu(page, now).click();
    await page.getByRole('button', { name: `Rename ${now}` }).click();
    await expect(field).toBeFocused();
  };

  // A rename in progress, while the list's layout and its name change elsewhere.
  await renamePicks('Picks');
  await field.fill('Half-ty');
  await write([
    list('Picks', 0, { name: 'Elsewhere', tableView: { hidden: ['name'] } }),
    list('Later', 1, { name: 'Soon' }),
  ]);
  await expect(names).toHaveText(['Soon']); // Picks shows its field
  await expect(field).toBeFocused();
  await expect(field).toHaveValue('Half-ty');
  await page.keyboard.press('Enter');
  await expect(names).toHaveText(['Half-ty', 'Soon']);
  expect(await stored()).toMatchObject([{ name: 'Half-ty', tableView: { hidden: ['name'] } }, { name: 'Soon' }]);

  // A field left untouched doesn't undo the other tab's rename.
  await renamePicks('Half-ty');
  await write([list('Picks', 0, { name: 'Elsewhere' }), list('Later', 1)]);
  await expect(names).toHaveText(['Later']);
  await page.keyboard.press('Enter');
  await expect(names).toHaveText(['Elsewhere', 'Later']);

  // An open menu, during a layout write.
  await rowMenu(page, 'Elsewhere').click();
  const rename = page.getByRole('button', { name: 'Rename Elsewhere' });
  await rename.focus();
  await write([list('Picks', 0, { name: 'Elsewhere', tableView: { hidden: [] } }), list('Later', 1, { name: 'Soon' })]);
  await expect(names).toHaveText(['Elsewhere', 'Soon']);
  await expect(rename).toBeFocused();
  await page.keyboard.press('Escape');

  // The row being renamed is deleted elsewhere: it goes, and isn't brought back.
  await renamePicks('Elsewhere');
  await field.fill('Half-ty');
  await write([list('Later', 1)]);
  await expect(names).toHaveText(['Later']);
  await expect(field).toHaveCount(0);
  expect(await stored()).toMatchObject([{ id: 'Later', name: 'Later' }]);

  // The first list arrives in an empty tree, beside the one being named.
  await write([]);
  await expect(page.getByText('No lists yet')).toBeVisible();
  await page.getByRole('button', { name: 'New list' }).click();
  await field.fill('Mine');
  await write([list('First', 0)]);
  await expect(names).toHaveText(['First']);
  await expect(field).toHaveValue('Mine');
  await page.keyboard.press('Enter');
  await expect(names).toHaveText(['First', 'Mine']);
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

test('L5 edge: Bargains keeps the games given away', { tag: '@any-width' }, async ({ page }) => {
  await asPlayer(page, ALICE);
  await mockApi(page, { states: ['giveaway'] });
  await page.goto('/lists/wishlist');
  const menu = await newView(page);
  await menu.getByRole('button', { name: 'Bargains' }).click();
  await expect(row(page, 'It Takes Two').locator('[data-col-key="priceStatus"]')).toHaveText('Free 🎁');
  await expect(row(page, 'Apex Legends')).toHaveCount(0); // always free: no bargain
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
  await expect(page.getByRole('heading', { name: "Bob's Owned games" })).toBeVisible();
  await expect(page.getByRole('navigation', { name: 'Views' }).getByRole('link', { name: 'Short' })).toHaveAttribute(
    'aria-current',
    'page',
  );
  await expect(rows(page)).toHaveCount(4); // Bob never played his: every game is under 2 h
});

test(
  "L5 edge: a link to a view this browser doesn't have shows the whole list, and says so",
  {
    tag: '@any-width',
  },
  async ({ page }) => {
    await asPlayer(page, ALICE);
    await page.goto('/lists/owned?view=gone');
    await expect(rows(page)).toHaveCount(6);
    await expect(
      page.getByText(
        "This view isn't in this browser: it was deleted, or it was made in another one. Showing the whole list.",
      ),
    ).toBeVisible();
  },
);

test('L4 edge: Recently Looked Up lists the latest lookup first, and says it keeps 500', async ({ page }) => {
  await asPlayer(page, ALICE);
  await page.goto('/lists/owned');
  await expect(rows(page)).toHaveCount(6);
  // Portal 2 rates higher than Valheim, so a rating sort would put it first.
  for (const name of ['Portal 2', 'Valheim']) {
    await page.getByPlaceholder('Look up any game…').fill(name);
    await page.locator('.game-search-result', { hasText: name }).first().click();
    await expect(page.locator('#panel-title')).toHaveText(name);
    await closeSteppingBack(page); // a phone's panel covers the search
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

const NOTES = [
  { appid: 1145360, text: 'Finish the last heat', at: Date.UTC(2026, 9, 1, 8, 5) },
  { appid: 620, text: 'Co-op with Bob', at: Date.UTC(2026, 10, 3, 9) },
  { appid: 105600, text: 'Wait for the update', at: Date.UTC(2026, 8, 2, 9) },
];

test('L7.1-2: Home links to the games with notes, latest note first', async ({ page }) => {
  await asPlayer(page, ALICE, { notes: NOTES });
  await page.goto('/');
  await page.getByRole('link', { name: 'Games with notes', exact: true }).click();
  await expect(page).toHaveURL(/\/lists\/notes$/);
  await expect(rows(page).locator('.game-name-cell')).toHaveText([/Portal 2/, /Hades/, /Terraria/]);
  await expect(page.locator('.list-stat', { hasText: 'Games' })).toContainText('3');
  await expect(page.locator('.pref-unsaved-banner')).toHaveCount(0);
  await expect(row(page, 'Hades').locator('.note-cell')).toHaveText('Finish the last heat');
  await row(page, 'Hades').getByRole('checkbox').check();
  await expect(page.locator('.selection-toolbar')).toContainText('1 selected');
});

test('L7 edge: games with notes are named before their details load', { tag: '@any-width' }, async ({ page }) => {
  await asPlayer(page, ALICE, { notes: NOTES });
  const details = await gate(page, '**/api/game-details/stream');
  await page.goto('/lists/notes');
  await details.requested;
  await expect(rows(page).locator('.game-name-cell')).toHaveText([/Portal 2/, /Hades/, /Terraria/]);
  const rating = row(page, 'Hades').locator('.dt-td[data-col-key="steamdbRating"]');
  await expect(rating).toHaveText('…');
  details.release();
  await expect(rating).toHaveText(/^\d+$/);
});

test(
  "L1 edge: a list whose games aren't in yet shows its progress from 0 and says Loading…, not No rows",
  { tag: '@any-width' },
  async ({ page }) => {
    await asPlayer(page, ALICE);
    const details = await gate(page, '**/api/game-details/stream');
    await page.goto('/lists/owned');
    await expect(page.locator('.list-status')).toContainText('0 / 6 games loaded');
    await expect(page.getByRole('progressbar', { name: 'Loading game details' })).toHaveJSProperty('value', 0);
    const table = page.locator('.table-container');
    await expect(table).toContainText('Loading…');
    await expect(table).not.toContainText('No rows');
    details.release();
    await expect(rows(page)).toHaveCount(6);
    await expect(table).not.toContainText('Loading…');
    await expect(page.getByRole('progressbar', { name: 'Loading game details' })).toHaveCount(0);
    await page.locator('.dt-search-input').fill('no such game');
    await expect(table).toContainText('No matching rows');
  },
);

test(
  "L1 edge: a search matching none of the games in so far says so, though others still load; an empty list isn't Loading…",
  { tag: '@any-width' },
  async ({ page }) => {
    await asPlayer(page, ALICE, { lists: [picksList([])] });
    await page.addInitScript(
      (body) => {
        const { fetch } = window;
        window.fetch = (input, init) =>
          input === '/api/game-details/stream'
            ? Promise.resolve(
                new Response(new ReadableStream({ start: (c) => c.enqueue(new TextEncoder().encode(body)) })),
              )
            : fetch(input, init);
      },
      `data: ${respond('GET', new URL('http://localhost/api/game-details/1145360'), null).body.replace(/^\{/, '{"appid":1145360,')}\n\n`,
    );
    await page.goto('/lists/owned');
    await expect(rows(page)).toHaveCount(1);
    await expect(page.locator('.list-status')).toContainText('1 / 6 games loaded');
    await page.locator('.dt-search-input').fill('no such game');
    await expect(page.locator('.table-container')).toContainText('No matching rows');
    await expect(page.locator('.table-container')).not.toContainText('Loading…');
    await page.goto('/lists/picks');
    await expect(page.locator('.list-empty')).toBeVisible();
    await expect(page.getByRole('main')).not.toContainText('Loading…');
  },
);

test('L7 edge: a first note, on a game in no list, brings the Home card; deleting it there empties the list', async ({
  page,
}) => {
  await asPlayer(page, ALICE);
  await page.goto('/');
  const card = page.getByRole('link', { name: 'Games with notes', exact: true });
  await expect(page.getByRole('link', { name: 'Recently Looked Up', exact: true })).toBeVisible();
  await expect(card).toHaveCount(0);
  await page.goto('/game/105600');
  await page.getByRole('button', { name: 'Add a note' }).click();
  await page.getByRole('textbox', { name: 'My note' }).fill('Wait for the update');
  await page.keyboard.press('Control+Enter');
  await closeSteppingBack(page);
  await page.goto('/');
  await card.click();
  await expect(row(page, 'Terraria').locator('.note-cell')).toHaveText('Wait for the update');

  await row(page, 'Terraria').getByRole('link').first().click();
  await page.getByRole('button', { name: 'Edit note' }).click();
  await page.getByRole('textbox', { name: 'My note' }).fill('');
  await page.getByRole('button', { name: 'Delete note' }).click();
  await expect(page.locator('.list-empty')).toContainText('Add a note');
  await expect(page.locator('#panel-title')).toHaveText('Terraria');
  await expect(page.getByRole('button', { name: 'Add a note' })).toBeFocused();
  await page.goto('/');
  await expect(page.getByRole('link', { name: 'Recently Looked Up', exact: true })).toBeVisible();
  await expect(card).toHaveCount(0);
});

test('L7.2: the notes are in view without scrolling the table sideways', async ({ page }) => {
  await asPlayer(page, ALICE, { notes: NOTES });
  await page.goto('/lists/notes');
  await expect(rows(page).first().locator('.note-cell')).toBeInViewport({ ratio: 0.9 });
});

test("L7 edge: Share layout says why notes can't be shared", { tag: '@any-width' }, async ({ page }) => {
  await asPlayer(page, ALICE, { notes: NOTES });
  await page.goto('/lists/notes');
  await expect(rows(page)).toHaveCount(NOTES.length);
  await expect(page.getByRole('button', { name: 'Share layout' })).toHaveAccessibleDescription(/can't be shared/);
});

test('L7 edge: a note deleted elsewhere drops its row, leaving its open panel alone', async ({ page, context }) => {
  await asPlayer(page, ALICE, { notes: NOTES });
  await page.goto('/lists/notes?game=1145360');
  await expect(rows(page)).toHaveCount(3);
  await expect(page.locator('#panel-title')).toHaveText('Hades');
  const other = await context.newPage();
  await mockApi(other);
  await other.goto('/about');
  await other.evaluate(() => {
    const key = 'steam.isonoe.net:prefs';
    const blob = JSON.parse(localStorage.getItem(key)!);
    delete blob['note:1145360'];
    localStorage.setItem(key, JSON.stringify(blob));
  });
  await expect(rows(page)).toHaveCount(2);
  await expect(page.locator('.list-stat', { hasText: 'Games' })).toContainText('2');
  await expect(page.locator('#panel-title')).toHaveText('Hades');
  await page.getByRole('button', { name: 'Close', exact: true }).click();
  await expect(page.locator('#game-panel')).toBeHidden();
});

test('L7 edge: with no notes, Home has no card for them and the list says how to add one', async ({ page }) => {
  await asPlayer(page, ALICE);
  await page.goto('/');
  await expect(page.getByRole('link', { name: 'Recently Looked Up', exact: true })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Games with notes' })).toHaveCount(0);
  await page.goto('/lists/notes');
  await expect(page.locator('.list-empty')).toContainText('Add a note');
});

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

test.describe('with motion on', () => {
  test.use({ reducedMotion: 'no-preference' });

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
});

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
  await patchJson(page, /\/api\/common-games(\?refresh=1)?$/, (body) => {
    body.arrivals = { since: firstRead, at: {} };
    if (bought.at) {
      body.games.push({ appid: 413150, name: 'Stardew Valley' });
      body.playtime[413150] = { [body.players[0].steamid]: 0 };
      body.arrivals.at[413150] = [bought.at, firstRead];
    }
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
  await page.route('**/api/me', (route) =>
    route.fulfill({
      json: { steamid: ALICE.steamid, prefs: { [key]: { value: seen, updatedAt: Date.now() - 86400_000 } } },
    }),
  );
  const signIn = await gate(page, '**/api/me');
  await page.route('**/api/me/prefs/**', (route) => route.fulfill({ json: { ok: true } }));
  await page.goto('/lists/owned');
  await expect(rows(page)).toHaveCount(ALICE.owned.length);
  await expect(newTile(page)).toHaveCount(0);
  expect(await seenPrefs(page)).toEqual({});
  signIn.release();
  await expect(newTile(page)).toContainText('2');
  // Polled: adopting the account's prefs reloads the page.
  await expect.poll(() => seenPrefs(page).catch(() => null)).toEqual({ [key]: seen });
  await expect(newTile(page)).toContainText('2');
});

test('L6 edge: a shared link filtered on Arrived shows its recipient the same rows', async ({
  page,
  browser,
  pageErrors,
}) => {
  await asPlayer(page, ALICE);
  const library = respond('POST', new URL('/api/common-games', 'http://localhost'), '{"members":["alice"]}');
  const [arrived] = JSON.parse(library.body).arrivals.at[367520];
  const filters = { arrived: [arrived] };
  await page.goto(`/lists/owned?tv=${encodeURIComponent(JSON.stringify({ filters }))}`);
  await expect(rows(page)).toHaveCount(1);
  await expect(row(page, 'Hollow Knight')).toBeVisible();

  const copiedLink = await holdClipboard(page);
  await page.getByRole('button', { name: 'Share layout' }).click();
  await expect(page.getByRole('button', { name: 'Share layout' })).not.toHaveText(/without/);
  const link = await copiedLink();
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
  await patchJson(page, /\/api\/wishlist(\?refresh=1)?$/, (body) => {
    // Steam dates a wishlisted game by its UTC day only: one there at my first look, one added after it.
    body.items.push({ appid: 892970, priority: 0, dateAdded: '2026-11-03' });
    if (added) body.items.push({ appid: 105600, priority: 0, dateAdded: '2026-11-03' });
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
  await patchJson(page, /\/api\/wishlist(\?refresh=1)?$/, (body) => {
    if (added) body.items.push({ appid: 105600, priority: 0, dateAdded: '2026-11-04' });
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

// The account requests' members, by path, in order.
function accountRequests(page: Page): string[] {
  const asked: string[] = [];
  page.on('request', (req) => {
    const { pathname } = new URL(req.url());
    if (/^\/api\/(common-games|wishlist)$/.test(pathname)) asked.push(`${pathname} ${req.postDataJSON().members}`);
  });
  return asked;
}
const LIST_ROUTE_CHUNK = /\/assets\/ListRoute-[^/]*\.js$/;

for (const [path, request, count] of [
  ['/lists/owned', `/api/common-games ${ALICE.steamid}`, 6],
  ['/lists/wishlist', `/api/wishlist ${ALICE.steamid}`, ALICE.wishlist!.length],
] as const)
  test(`L1 edge: ${path} asks for its games before the table's code is in, once`, async ({ page }) => {
    await asPlayer(page, ALICE);
    const asked = accountRequests(page);
    const chunk = await gate(page, LIST_ROUTE_CHUNK);
    await page.goto(path, { waitUntil: 'commit' });
    await chunk.requested;
    await expect.poll(() => asked).toEqual([request]);
    chunk.release();
    await expect(rows(page)).toHaveCount(count);
    expect(asked.filter((r) => r === request)).toHaveLength(1);
  });

test("L1 edge: a library that failed before the table's code is in is told without asking again", async ({ page }) => {
  await asPlayer(page, ALICE);
  let asked = 0;
  await page.route('**/api/common-games', (route) => {
    asked++;
    return route.fulfill({ status: 429, json: { error: 'Too many searches. Wait a minute.' } });
  });
  const chunk = await gate(page, LIST_ROUTE_CHUNK);
  const failed = page.waitForResponse('**/api/common-games');
  await page.goto('/lists/owned', { waitUntil: 'commit' });
  await (await failed).finished();
  chunk.release();
  await expect(page.locator('.list-status')).toContainText('Too many searches');
  expect(asked).toBe(1);
});

test("L1 edge: a page left before the table's code is in leaves its early failure behind", async ({ page }) => {
  await asPlayer(page, ALICE);
  let down = true;
  await page.route('**/api/common-games', (route) =>
    down ? route.fulfill({ status: 502, json: { error: 'Steam API error 503' } }) : route.fallback(),
  );
  const chunk = await gate(page, LIST_ROUTE_CHUNK);
  const failed = page.waitForResponse('**/api/common-games');
  await page.goto('/lists/owned', { waitUntil: 'commit' });
  await (await failed).finished();
  down = false;
  await page.getByRole('link', { name: 'Home', exact: true }).click();
  await expect(page).toHaveURL('/');
  chunk.release();
  await goInApp(page, '/lists/owned');
  await expect(rows(page)).toHaveCount(6);
});

test("L1 edge: the early request is the shown account's only: a `?u=` link's, or none without one", async ({
  page,
}) => {
  const asked = accountRequests(page);
  const chunk = await gate(page, LIST_ROUTE_CHUNK);
  await page.goto('/lists/owned', { waitUntil: 'commit' });
  await chunk.requested;
  chunk.release();
  await expect(page.locator('main')).toContainText(/account/i);
  expect(asked).toEqual([]);
  await asPlayer(page, ALICE);
  await page.goto('/lists/owned?u=bob');
  await expect(rows(page).first()).toBeVisible();
  expect(asked.filter((r) => r.startsWith('/api/common-games'))).toEqual(['/api/common-games bob']);
});

// The appids of each details stream asked for from now on.
function streamedAppids(page: Page): number[][] {
  const streams: number[][] = [];
  page.on('request', (req) => {
    if (new URL(req.url()).pathname === '/api/game-details/stream')
      streams.push(req.postDataJSON().games.map((g: { appid: number }) => g.appid));
  });
  return streams;
}
// Navigates inside the app, as a link does; the router follows popstate.
const goInApp = (page: Page, url: string) =>
  page.evaluate((to) => {
    history.pushState(null, '', to);
    dispatchEvent(new PopStateEvent('popstate'));
  }, url);
async function leaveForHome(page: Page): Promise<void> {
  await goInApp(page, '/');
  await expect(page.locator('.table-container')).toHaveCount(0);
}
const ratings = (page: Page) => rows(page).locator('.dt-td[data-col-key="steamdbRating"]').allTextContents();
const progress = (page: Page) => page.getByRole('progressbar', { name: 'Loading game details' });

test("L1 edge: a list opened again streams none of its games' details, nor does another list with them", async ({
  page,
}) => {
  await asPlayer(page, ALICE);
  const streams = streamedAppids(page);
  await page.goto('/lists/owned');
  await expect(rows(page)).toHaveCount(6);
  await expect(progress(page)).toHaveCount(0);
  const shown = await ratings(page);
  await leaveForHome(page);
  await goInApp(page, '/lists/owned?game=1145360&shot=s2');
  await expect(rows(page)).toHaveCount(6);
  expect(await ratings(page)).toEqual(shown);
  // Its media aren't remembered: they load, and the link's shot opens, with no stream to wait for.
  await expect(page.locator('#screenshot-lightbox')).toBeVisible();
  await expect(page).toHaveURL(/shot=s2/);
  await page.keyboard.press('Escape');
  await expect(page).not.toHaveURL(/shot=/);
  await closeSteppingBack(page);
  await leaveForHome(page);
  await goInApp(page, '/lists/wishlist?u=bob');
  await expect(rows(page)).toHaveCount(BOB.wishlist!.length);
  await expect(row(page, 'Hades').locator('.dt-td[data-col-key="steamdbRating"]')).toHaveText(/^\d+$/);
  expect(streams).toHaveLength(1);
});

test('L1 edge: leaving a list ends its details stream at once, though it has sent nothing yet', async ({ page }) => {
  await asPlayer(page, ALICE);
  const held = await gate(page, '**/api/game-details/stream');
  await page.goto('/lists/owned');
  await held.requested;
  const ended = page.waitForEvent('requestfailed', (req) => req.url().endsWith('/api/game-details/stream'));
  await leaveForHome(page);
  await ended;
});

test('L1 edge: a list left before its details were all in streams only the rest', async ({ page }) => {
  await asPlayer(page, ALICE);
  const streams = streamedAppids(page);
  // Cut short: the first two games, and no end.
  await patchReply(page, '**/api/game-details/stream', (body) => body.split('\n\n').slice(0, 2).join('\n\n') + '\n\n');
  await page.goto('/lists/owned');
  await expect(rows(page)).toHaveCount(6);
  await expect(progress(page)).toHaveCount(0);
  await leaveForHome(page);
  await page.unroute('**/api/game-details/stream');
  const rest = await gate(page, '**/api/game-details/stream');
  await goInApp(page, '/lists/owned');
  await expect(page.locator('.list-status')).toContainText('2 / 6 games loaded');
  rest.release();
  await expect(progress(page)).toHaveCount(0);
  expect(streams).toEqual([expect.any(Array), streams[0].slice(2)]);
  await expect(page.locator('.list-failed')).toHaveCount(0);
});

test('L1 edge: a game refreshed from another page is streamed again, not remembered from before', async ({ page }) => {
  await asPlayer(page, ALICE);
  const streams = streamedAppids(page);
  const refresh = await gate(page, /\/api\/game-details\/620\?refresh=1$/);
  await page.goto('/search?q=portal'); // its only match opens by itself
  await page.getByRole('button', { name: 'Refresh details' }).click();
  await refresh.requested;
  // Asked meanwhile, the list gets and remembers the old value.
  await goInApp(page, '/lists/owned');
  await expect(rows(page)).toHaveCount(6);
  await expect(progress(page)).toHaveCount(0);
  const answered = page.waitForResponse(/\/api\/game-details\/620\?refresh=1$/);
  refresh.release();
  await (await answered).finished();
  await leaveForHome(page);
  await goInApp(page, '/lists/owned');
  await expect(rows(page)).toHaveCount(6);
  await expect.poll(() => streams.slice(1)).toEqual([[620]]);
});

test('L7 edge: a nameless recent game another list already loaded still gets its name for good', async ({ page }) => {
  await asPlayer(page, ALICE, { recentGames: [620] });
  await page.addInitScript(() => {
    const key = 'steam.isonoe.net:prefs';
    const prefs = JSON.parse(localStorage.getItem(key)!);
    prefs.recentGames.value[0].name = '';
    localStorage.setItem(key, JSON.stringify(prefs));
  });
  await page.goto('/lists/owned');
  await expect(rows(page)).toHaveCount(6);
  await expect(progress(page)).toHaveCount(0);
  await goInApp(page, '/game');
  await expect(row(page, 'Portal 2')).toBeVisible();
  await expect
    .poll(() =>
      page.evaluate(() => JSON.parse(localStorage.getItem('steam.isonoe.net:prefs')!).recentGames.value[0].name),
    )
    .toBe('Portal 2');
});
