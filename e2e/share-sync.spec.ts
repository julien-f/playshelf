// Links and sync (journeys S1-S3, Y1-Y3).
import type { Page } from '@playwright/test';
import { test, expect } from './test.ts';
import { mockApi } from './mockApi.ts';
import { allowSearches, asPlayer, cardButton, gate, picksList, searchRequests, sharedUrl } from './state.ts';
import { filterColumn, row, rows, rankChosen } from './rows.ts';
import { ALICE, BOB, CAROL, SIGNED_IN, SYNCED_LIST } from './fixtures.ts';

test('S3 edge: an unknown path says so and links Home', { tag: '@any-width' }, async ({ page }) => {
  await page.goto('/compare');
  await expect(page.getByRole('heading', { name: 'Page not found' })).toBeVisible();
  await page.getByRole('link', { name: 'Go to Home' }).click();
  await expect(page).toHaveURL('/');
});

test(
  'S3 edge: a malformed game or bundle id, or a fixed list as a user list, is Page not found',
  { tag: '@any-width' },
  async ({ page }) => {
    for (const path of ['/game/abc', '/lists/bundle/abc', '/lists/owned/rank', '/lists/Owned/rank', '/lists/BUNDLE']) {
      await page.goto(path);
      await expect(page.getByRole('heading', { name: 'Page not found' }), path).toBeVisible();
    }
  },
);

test(
  'S3 edge: the page carries its own icon, so the browser asks for no favicon.ico',
  { tag: '@any-width' },
  async ({ page }) => {
    await page.goto('/about');
    await expect(page.locator('link[rel="icon"]').first()).toHaveAttribute('href', '/favicon.svg');
    const icon = await page.request.get('/favicon.svg');
    expect(icon.status()).toBe(200);
    expect(icon.headers()['content-type']).toContain('image/svg+xml');
  },
);

test('S3 edge: About names every data source, ProtonDB included', { tag: '@any-width' }, async ({ page }) => {
  await page.goto('/about');
  const sources = page.locator('section', { hasText: 'Data sources' });
  for (const name of [
    'Steam Web API',
    'Steam Store',
    'Steam sign-in',
    'HowLongToBeat',
    'ProtonDB',
    'IsThereAnyDeal',
    'Fanatical',
    'Microsoft',
  ])
    await expect(sources.getByText(name, { exact: true })).toBeVisible();
  const stored = page.locator('#privacy');
  await expect(stored).toContainText('If you Sign in with Steam');
  await expect(stored).not.toContainText('no accounts');
});

test(
  'S3 edge: a first game link in a fresh browser lists that game under Recently Looked Up',
  { tag: '@any-width' },
  async ({ page }) => {
    await page.goto('/game/620');
    await expect(rows(page)).toHaveCount(1);
    await expect(row(page, 'Portal 2')).toBeVisible();
    await expect(page.getByText('No games in this list.')).toHaveCount(0);
  },
);

test('S3 edge: a fresh browser shows the deal link, the Price card open', { tag: '@any-width' }, async ({ page }) => {
  await page.goto('/game/1145360');
  const price = cardButton(page, 'Price');
  await expect(price).toHaveAccessibleName(/^Price, €\d+\.\d\d/);
  await expect(price).toHaveAttribute('aria-expanded', 'true');
  const deal = page.locator(`[id="${await price.getAttribute('aria-controls')}"] .panel-price-line--link`);
  await expect(deal).toHaveAttribute('href', /^https:/);
});

test('S3 edge: a shared layout with a wrongly typed field still applies the rest of it', async ({ page }) => {
  await asPlayer(page, ALICE);
  // An older or hand-edited link: `filters.name` should be a list of values.
  const tv = JSON.stringify({ sorts: [{ key: 'name', dir: 'desc' }], filters: { name: 5 } });
  await page.goto(`/lists/owned?tv=${encodeURIComponent(tv)}`);
  await expect(rows(page)).toHaveCount(6);
  await expect(rows(page).first()).toContainText('Valheim');
});

test("S3 edge: editing a shared layout warns it's lost on reload unless kept", async ({ page }) => {
  const tv = JSON.stringify({ sorts: [{ key: 'name', dir: 'desc' }] });
  await page.goto(`/lists/compare?u=alice&u=bob&tv=${encodeURIComponent(tv)}`);
  const banner = page.getByRole('status').filter({ hasText: 'shared' });
  await expect(banner).toContainText('for this visit only');
  await expect(rows(page).first()).toBeVisible();
  const toggle = page.locator('.dt-group-row').first().locator('.dt-group-colname');
  await toggle.click(); // collapse a group
  await expect(banner).toContainText("You've changed this shared layout — it's lost on reload unless you keep it");
  await expect(banner.getByRole('button', { name: 'Keep as my layout' })).toBeVisible();
  await expect(page.getByText('Unsaved changes to')).toHaveCount(0); // one banner at a time
  // Back to the link's own layout: nothing of the viewer's is left to lose.
  await toggle.click();
  await expect(banner).toContainText('for this visit only');
  await banner.getByRole('button', { name: 'Keep as my layout' }).focus();
  await page.keyboard.press('Enter');
  await expect(banner).toHaveCount(0);
  await expect(page.getByText('Unsaved changes to')).toHaveCount(0); // kept is saved
  await expect(page.getByRole('button', { name: 'Share layout' })).toBeFocused(); // not dropped to <body>
});

test(
  "S3 edge: a link's account is said to leave mine unchanged only when I have one",
  { tag: '@any-width' },
  async ({ page, browser, pageErrors }) => {
    const says = async (p: Page, text: string) => {
      await p.goto('/?u=alice');
      await expect(p.locator('.account-override')).toContainText(`Exploring Alice — ${text}.`);
      await p.getByRole('button', { name: /^Account: Alice/ }).click();
      await expect(p.locator('.account-chip-note')).toContainText(`Exploring Alice from a link — ${text}.`);
    };
    await says(page, 'you have no account yet');

    const mine = await (await browser.newContext()).newPage();
    mine.on('pageerror', (err) => pageErrors.push(err.message));
    await mockApi(mine);
    await asPlayer(mine, BOB);
    await says(mine, 'your own account is unchanged');
  },
);

test('S3 edge: a shared layout offers Use my own only over a layout of mine', async ({ page }) => {
  const tv = encodeURIComponent(JSON.stringify({ sorts: [{ key: 'name', dir: 'desc' }] }));
  const banner = page.getByRole('status').filter({ hasText: 'shared link' });
  await page.goto(`/lists/owned?u=alice&tv=${tv}`);
  await expect(rows(page).first()).toContainText('Valheim');
  await expect(banner.getByRole('button')).toHaveText(['Keep as my layout']);
  // Reset layout is the way out without keeping it.
  await page.getByRole('button', { name: 'Reset layout' }).click();
  await expect(page.locator('.pref-unsaved-banner')).toHaveCount(0);
  await expect(rows(page).first()).not.toContainText('Valheim');

  await page.goto(`/lists/owned?u=alice&tv=${tv}`);
  await banner.getByRole('button', { name: 'Keep as my layout' }).click();
  await expect(banner).toHaveCount(0);

  // Now one of mine: the next link's can be left for it.
  const other = encodeURIComponent(JSON.stringify({ pageSize: 25 }));
  await page.goto(`/lists/owned?u=alice&tv=${other}`);
  await expect(banner.getByRole('button')).toHaveText(['Keep as my layout', 'Use my own']);
  await banner.getByRole('button', { name: 'Use my own' }).click();
  await expect(banner).toHaveCount(0);
  await expect(rows(page).first()).toContainText('Valheim');
});

test("S3 edge: a tag filter or a similarity sort come and gone isn't a change to a shared layout", async ({ page }) => {
  await asPlayer(page, ALICE, { openCards: ['similar'] });
  const banner = page.locator('.pref-unsaved-banner');
  const own = 'for this visit only';
  const edited = "You've changed this shared layout";
  const open = (view: object) => page.goto(`/lists/owned?tv=${encodeURIComponent(JSON.stringify(view))}`);

  await open({ columnOrder: ['tags', 'genres', 'name', 'capsule', 'rating'] });
  await expect(rows(page)).toHaveCount(6);
  await expect(banner).toContainText(own);
  await filterColumn(page, 'Tags', 'tags');
  await page.getByRole('checkbox', { name: 'Co-op', exact: true }).click();
  await page.keyboard.press('Escape');
  await expect(banner).toContainText(edited);
  await page.locator('.dt-chip--filter', { hasText: 'Tags' }).getByRole('button').last().click();
  await expect(page.getByRole('columnheader', { name: /Tag Match/ })).toHaveCount(0);
  await expect(banner).toContainText(own);

  await open({ pageSize: 25 });
  await expect(rows(page)).toHaveCount(6);
  await row(page, 'Valheim').getByText('Valheim').click();
  await page.getByRole('button', { name: 'Sort list by similarity' }).click();
  await expect(page.getByRole('columnheader', { name: /Similarity/ })).toBeVisible();
  await page.getByRole('button', { name: 'Stop sorting by similarity' }).click();
  await expect(page.getByRole('columnheader', { name: /Similarity/ })).toHaveCount(0);
  await expect(banner).toContainText(own);
});

test(
  "S3 edge: another browser's list link says how lists reach this one, under its own heading, and links Home",
  {
    tag: '@any-width',
  },
  async ({ page }) => {
    await page.goto('/lists/not-in-this-browser');
    await expect(page.getByRole('heading', { level: 1, name: 'List not found' })).toBeVisible();
    const why = page.getByText("This list isn't in this browser");
    await expect(why).toContainText('Your own lists sync once you sign in with Steam in both browsers');
    await expect(why).toContainText('Share list');
    await page.getByRole('link', { name: 'Go to Home' }).click();
    await expect(page).toHaveURL('/');

    // No sign-in on this server: no sync to suggest.
    await session(page, null, {}, false);
    await page.goto('/lists/not-in-this-browser');
    await expect(why).toContainText('Share list');
    await expect(why).not.toContainText('sign in with Steam');
  },
);

test('Y1 edge: signed in, a saved table layout syncs, without page or search, and only on Save', async ({ page }) => {
  await mockApi(page, { states: ['signed-in'] });
  // An account with no prefs: nothing to adopt, so no reload under the typing.
  await page.route('**/api/me', (route) => route.fulfill({ json: { steamid: SIGNED_IN.steamid, prefs: {} } }));
  const pushed: unknown[] = [];
  await page.route('**/api/me/prefs/bundlesBrowseView', async (route) => {
    pushed.push(route.request().postDataJSON().value);
    await route.fulfill({ json: { ok: true } });
  });
  await page.goto('/bundles');
  await page.locator('.dt-search-input').fill('humble');
  await page.locator('.list-stat-btn[aria-pressed="false"]').first().click();
  const banner = page.locator('.pref-unsaved-banner');
  await expect(banner).toContainText('Unsaved changes to your bundles layout');
  expect(pushed).toEqual([]);
  await banner.getByRole('button', { name: 'Save' }).click();
  await expect.poll(() => pushed.length).toBe(1);
  expect(pushed[0]).not.toHaveProperty('searchQuery');
  expect(pushed[0]).not.toHaveProperty('page');
});

test("S1: share my wishlist's view; a fresh browser sees my games with my layout", async ({
  page,
  browser,
  pageErrors,
}) => {
  await asPlayer(page, ALICE);
  await page.goto('/lists/wishlist');
  await expect(rows(page)).toHaveCount(4);
  await page.locator('thead th').filter({ hasText: /^Name/ }).click();
  await page.evaluate(() => {
    (window as unknown as { copied: string[] }).copied = [];
    navigator.clipboard.writeText = async (text) => void (window as unknown as { copied: string[] }).copied.push(text);
  });
  await page.getByRole('button', { name: /Share layout/ }).click();
  const link = await page.evaluate(() => (window as unknown as { copied: string[] }).copied[0]);
  expect(new URL(link).searchParams.get('u')).toBe(ALICE.steamid);

  const friend = await (await browser.newContext()).newPage();
  friend.on('pageerror', (err) => pageErrors.push(err.message));
  await mockApi(friend);
  await friend.goto(link);
  await expect(friend.getByRole('heading', { name: "Alice's Wishlist" })).toBeVisible();
  await expect(friend.getByText('This table uses a layout from a shared link')).toBeVisible();
  await expect(rows(friend)).toHaveCount(4);
});

test('S1 edge: sharing an unchanged layout sends no layout, so no shared-layout banner', async ({ page }) => {
  await asPlayer(page, ALICE);
  await page.goto('/lists/wishlist');
  await expect(rows(page)).toHaveCount(4);
  await page.evaluate(() => {
    (window as unknown as { copied: string[] }).copied = [];
    navigator.clipboard.writeText = async (text) => void (window as unknown as { copied: string[] }).copied.push(text);
  });
  await page.getByRole('button', { name: /Share layout/ }).click();
  const link = await page.evaluate(() => (window as unknown as { copied: string[] }).copied[0]);
  expect(new URL(link).searchParams.has('tv')).toBe(false);
});

test("S1 edge: a comparison's shared layout survives the link's rewrite to resolved players", async ({ page }) => {
  const tv = JSON.stringify({ sorts: [{ key: 'name', dir: 'desc' }] });
  await page.goto(`/lists/compare?u=alice&u=bob&tv=${encodeURIComponent(tv)}`);
  await expect(page.getByText('This table uses a layout from a shared link')).toBeVisible();
  await expect(page).not.toHaveURL(/[?&]u=alice/);
});

test("S2 edge: copying a game's link is announced, not only shown as ✓", async ({ page }) => {
  await asPlayer(page, ALICE);
  await page.goto('/lists/owned?game=1145360');
  await page.evaluate(() => {
    navigator.clipboard.writeText = async () => {};
  });
  await page.getByRole('button', { name: 'More actions' }).click();
  await page.getByRole('button', { name: 'Copy link to this game' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Copied to clipboard' })).toHaveCount(1);
});

test("Y1.1,3: signed in on a new device, the account's lists win over this browser's newer ones", async ({ page }) => {
  await asPlayer(page, BOB, { updatedAt: Date.now() }); // newer than the account's prefs, still not trusted
  await mockApi(page, { states: ['signed-in'] });
  const pushed: Record<string, string> = {}; // key → every body pushed for it
  page.on('request', (req) => {
    const key = new URL(req.url()).pathname.split('/').pop()!;
    if (req.method() === 'PUT') pushed[key] = (pushed[key] ?? '') + req.postData();
  });
  await page.goto('/');

  await expect(page.getByRole('main')).toContainText(SYNCED_LIST); // adopted, then reloaded
  await expect(page.getByRole('banner')).toContainText('Alice');
  expect(pushed.recentAccounts).toContain(BOB.steamid); // a key the account lacks still goes up
  // Home may refresh Alice's slot (its vanity) and push that; never this browser's Bob.
  expect(pushed.myAccount ?? '').not.toContain(BOB.steamid);
  expect(pushed.currentAccount ?? '').not.toContain(BOB.steamid);

  await page.getByRole('banner').getByText('Alice', { exact: true }).click();
  await expect(page.getByText('Signed in — your accounts/lists/settings sync')).toBeVisible();
});

test("Y1 edge: Owned takes the account's newer layout and lists without a reload; an open saved list reloads for them", async ({
  page,
}) => {
  await asPlayer(page, ALICE, { lists: [picksList([620])] });
  await page.addInitScript((steamid) => {
    const key = 'steam.isonoe.net:prefs';
    const blob = JSON.parse(localStorage.getItem(key)!);
    blob.prefsOwner ??= { value: steamid, updatedAt: 1 }; // signed in here before
    localStorage.setItem(key, JSON.stringify(blob));
  }, ALICE.steamid);
  await page.route('**/api/me/prefs/**', (route) => route.fulfill({ json: { ok: true } }));
  const prefs: Record<string, object> = {
    ownedListView: { value: { sorts: [{ key: 'name', dir: 'asc' }] }, updatedAt: 1000 },
    lists: { value: [{ ...picksList([620, 1145360]), name: 'From my desktop' }], updatedAt: 1000 },
  };
  await page.route('**/api/me', (route) => route.fulfill({ json: { steamid: ALICE.steamid, prefs } }));
  let signIn = await gate(page, '**/api/me');
  const mark = () => page.evaluate(() => void ((window as { kept?: boolean }).kept = true));
  const kept = () => page.evaluate(() => (window as { kept?: boolean }).kept ?? false).catch(() => null);

  await page.goto('/lists/owned');
  await expect(rows(page)).toHaveCount(ALICE.owned.length);
  await mark();
  signIn.release();
  await expect(page.locator('.dt-th[data-col-key="name"]')).toHaveAttribute('aria-sort', 'ascending');
  await expect(page.locator('.pref-unsaved-banner')).toHaveCount(0);
  expect(await kept()).toBe(true);

  // A view made on another device, opened from its link: there once the merge brings it, still without a reload.
  const view = {
    id: 'v',
    name: 'Mine',
    tableView: { sorts: [{ key: 'name', dir: 'desc' }], filters: { tags: ['Indie'] } },
  };
  prefs.listViews = { value: { owned: [view] }, updatedAt: 1000 };
  signIn = await gate(page, '**/api/me');
  await page.goto('/lists/owned?view=v');
  await expect(page.getByText("This view isn't in this browser")).toBeVisible();
  await expect(rows(page)).toHaveCount(ALICE.owned.length);
  await mark();
  signIn.release();
  await expect(page.locator('.dt-th[data-col-key="name"]')).toHaveAttribute('aria-sort', 'descending');
  await expect(page.locator('.dt-th[data-col-key="tagMatch"]')).toHaveCount(0); // its own sort, not Tag Match
  await expect(page.getByText("This view isn't in this browser")).toHaveCount(0);
  expect(await kept()).toBe(true);

  prefs.lists = { value: [{ ...picksList([620, 1145360, 105600]), name: 'Renamed' }], updatedAt: Date.now() };
  signIn = await gate(page, '**/api/me');
  await page.goto('/lists/picks');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('From my desktop');
  await mark();
  signIn.release();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Renamed');
  await expect(rows(page)).toHaveCount(3);
  expect(await kept()).toBe(false);
});

test("Y3 edge: a game's lists edited in one tab show in the other without a reload", async ({ page, pageErrors }) => {
  await asPlayer(page, ALICE, { lists: [picksList([620])] });
  await page.goto('/game/1145360');
  const other = await page.context().newPage(); // same context: the tabs share localStorage
  other.on('pageerror', (err) => pageErrors.push(err.message));
  await other.goto('/game/1145360');
  const panel = page.locator('#game-panel');
  const otherPanel = other.locator('#game-panel');

  await panel.getByRole('button', { name: 'Add to list' }).click();
  await panel.getByRole('checkbox', { name: 'Picks' }).check();
  await expect(otherPanel.getByRole('button', { name: 'In 1 list: add or remove' })).toBeVisible();

  await otherPanel.getByRole('button', { name: 'In 1 list: add or remove' }).click();
  await otherPanel.getByRole('checkbox', { name: 'Picks' }).uncheck();
  await expect(panel.getByRole('button', { name: 'Add to list' })).toBeVisible();
});

test("Y3 edge: ranking one list in two tabs keeps both tabs' answers", async ({ page, pageErrors }, testInfo) => {
  test.skip(testInfo.project.name === 'phone', 'a keyboard path');
  await asPlayer(page, ALICE);
  await page.goto('/lists/owned');
  await rankChosen(page, ['Portal 2', 'Terraria', 'Hades', 'Valheim']);
  await expect(page.locator('.rank-card-pick')).toHaveCount(2);
  const other = await page.context().newPage(); // same context: the tabs share localStorage
  other.on('pageerror', (err) => pageErrors.push(err.message));
  await other.goto(page.url());
  await expect(other.locator('.rank-card-pick')).toHaveCount(2);
  const excluded = () =>
    page.evaluate(() => {
      const blob = JSON.parse(localStorage.getItem('steam.isonoe.net:prefs')!);
      const key = Object.keys(blob).find((k) => k.startsWith('ranking:'))!;
      return (blob[key].value.excluded as number[]).length;
    });

  // The other tab shows the details of the game both tabs ask about (Portal 2, on the right), which this tab excludes.
  const right = (p: Page) => p.locator('.rank-card').nth(1);
  await expect(right(page)).toContainText('Portal 2');
  await expect(right(other)).toContainText('Portal 2');
  await other.bringToFront();
  await other.keyboard.press('i');
  await other.keyboard.press('ArrowRight');
  await expect(other.locator('#panel-title')).toHaveText('Portal 2');
  await page.bringToFront();
  await page.keyboard.press('x');
  await page.keyboard.press('ArrowRight');
  await expect.poll(excluded).toBe(1);
  // It follows: a new pair, and the panel on the game gone from it closes.
  await expect(right(other)).not.toContainText('Portal 2');
  await expect(other.locator('#panel-title')).toBeHidden();
  // Its undo stack is dropped, whatever it answered before.
  await expect(other.getByRole('button', { name: /^Undo/ })).toHaveAccessibleDescription(
    "This ranking changed in another tab: earlier answers can't be undone here.",
  );

  // A pick holding focus there keeps it as the pair changes under it.
  await other.locator('.rank-card-pick').first().focus();
  await page.keyboard.press('x');
  await page.keyboard.press('ArrowLeft');
  await expect.poll(excluded).toBe(2);
  await expect.poll(() => other.evaluate(() => document.activeElement?.className)).toContain('rank-card-pick');
  await other.bringToFront();
  await other.keyboard.press('x');
  await other.keyboard.press('ArrowLeft');
  await expect.poll(excluded).toBe(3);
});

test('Y1 edge: signing out switches the account menu back to signing in', async ({ page }) => {
  await mockApi(page, { states: ['signed-in'] });
  await page.route('**/auth/logout', (route) => route.fulfill({ json: { ok: true } }));
  await page.goto('/about');
  await page.getByRole('banner').getByText('Alice', { exact: true }).click();
  await page.getByRole('button', { name: 'Sign out' }).click();
  await expect(page.getByRole('link', { name: 'Sign in with Steam' })).toBeVisible();
  await expect(page.getByText('Signed in — your accounts/lists/settings sync')).toHaveCount(0);
});

test('Y1 edge: deleting the synced copy asks first, then signs out with no expired notice', async ({ page }) => {
  await mockApi(page, { states: ['signed-in'] });
  const deletes: string[] = [];
  page.on('request', (r) => {
    if (r.method() === 'DELETE') deletes.push(new URL(r.url()).pathname);
  });
  await page.goto('/about');
  await page.getByRole('banner').getByText('Alice', { exact: true }).click();
  const deleteButton = page.getByRole('button', { name: 'Delete synced copy…' });

  page.once('dialog', (dialog) => void dialog.dismiss());
  await deleteButton.click();
  await expect(page.getByText('Signed in — your accounts/lists/settings sync')).toBeVisible();

  page.once('dialog', (dialog) => {
    expect(dialog.message()).toContain('Every device gets signed out');
    void dialog.accept();
  });
  await deleteButton.click();
  await expect(page.getByRole('link', { name: 'Sign in with Steam' })).toBeFocused();
  await expect(page.getByRole('status').filter({ hasText: 'Synced copy deleted.' })).toHaveCount(1);
  await expect(page.getByText('Your Steam sign-in expired')).toHaveCount(0);
  // Only the confirmed click sent one: the dismissed one sent nothing.
  expect(deletes).toEqual(['/api/me']);
});

test(
  'Y1 edge: a Steam sign-in that expired shows on the account chip until signing in again or staying signed out',
  { tag: '@any-width' },
  async ({ page }) => {
    await asPlayer(page, ALICE);
    // Signed in on this browser before: once, so Stay signed out survives the reload below.
    await page.addInitScript((steamid) => {
      if (sessionStorage.getItem('seeded')) return;
      sessionStorage.setItem('seeded', '1');
      localStorage.setItem('steam.isonoe.net:signed-in-as', steamid);
    }, ALICE.steamid);
    await mockApi(page);
    await page.goto('/about');

    const chip = page.getByRole('button', { name: /^Account: Alice — Steam sign-in expired/ });
    await expect(chip).toBeVisible();
    await chip.click();
    await expect(page.getByText('Your Steam sign-in expired')).toBeVisible();
    await expect(page.getByRole('link', { name: 'Sign in again' })).toHaveAttribute('href', '/auth/steam/login');
    await expect(page.getByRole('link', { name: 'Sign in with Steam' })).toHaveCount(0);

    await page.getByRole('button', { name: 'Stay signed out' }).click();
    await expect(page.getByText('Your Steam sign-in expired')).toHaveCount(0);
    await expect(page.getByRole('link', { name: 'Sign in with Steam' })).toBeVisible();
    await page.reload();
    await expect(page.getByRole('button', { name: 'Account: Alice', exact: true })).toBeVisible();
  },
);

// ── Several people on one browser ────────────────────────────────────────────

const savedList = (name: string) => ({
  id: `list-${name}`,
  name,
  parentId: null,
  order: 0,
  createdAt: 1,
  updatedAt: 1,
  kind: 'manual',
  appids: [620],
});
const ASIDE_NOTE = 'Lists from another Steam account were set aside.';
const ASIDE_RETURNS = 'They come back when it signs in here.';
const LOCAL_NOTE = 'Your lists are kept in this browser only.';
const SIGNED_OUT_NOTE = 'Changes made since you signed out stay in this browser.';
const slotOf = ({ steamid }: { steamid: string }) => ({ id: steamid, members: [steamid], rawInputs: [steamid] });

// This page's /api/me answers for `session`, whose synced prefs are `prefs`.
async function session(page: Page, steamid: string | null, prefs: object = {}, signInConfigured = true) {
  await page.route('**/api/me', (route) => route.fulfill({ json: { steamid, prefs, signInConfigured } }));
  await page.route('**/api/me/prefs/**', (route) => route.fulfill({ json: { ok: true } }));
}
// Stored once, so what the page does with it survives reloads.
async function seed(page: Page, prefs: Record<string, unknown>, flags: Record<string, string> = {}) {
  const entries = Object.fromEntries(Object.entries(prefs).map(([key, value]) => [key, { value, updatedAt: 1 }]));
  await page.addInitScript(
    ({ blob, flags }) => {
      if (sessionStorage.getItem('seeded')) return;
      sessionStorage.setItem('seeded', '1');
      localStorage.setItem('steam.isonoe.net:prefs', blob);
      for (const [key, value] of Object.entries(flags)) localStorage.setItem(`steam.isonoe.net:${key}`, value);
    },
    { blob: JSON.stringify({ schemaVersion: 3, ...entries }), flags },
  );
}

test(
  "Y1 edge: someone else signing in sees none of the previous account's lists, and is told once",
  { tag: '@any-width' },
  async ({ page }) => {
    await seed(page, { prefsOwner: ALICE.steamid, lists: [savedList("Alice's")] });
    await session(page, BOB.steamid, { currentAccount: { value: slotOf(BOB), updatedAt: 2 } });
    await page.goto('/');
    const note = page.getByText(ASIDE_NOTE);
    await expect(note).toHaveText(`${ASIDE_NOTE} ${ASIDE_RETURNS}`);
    await expect(page.getByText('No lists yet')).toBeVisible();
    await expect(page.getByRole('link', { name: "Alice's" })).toHaveCount(0);

    await page.getByRole('button', { name: 'Dismiss' }).click();
    await expect(note).toHaveCount(0);
    await expect(page.getByRole('heading', { name: 'Your lists' })).toBeFocused();
    await page.reload();
    await expect(page.getByText('No lists yet')).toBeVisible();
    await expect(note).toHaveCount(0);

    await session(page, ALICE.steamid);
    await page.reload();
    await expect(page.getByRole('link', { name: "Alice's" })).toBeVisible();
    await expect(note).toHaveCount(0);
  },
);

test('Y1 edge: lists of an unknown account are set aside without a promise to come back', async ({ page }) => {
  const synced = { [`prefs-synced:${ALICE.steamid}`]: '1', [`prefs-synced:${BOB.steamid}`]: '1' };
  await seed(page, { lists: [savedList('Old')] }, synced);
  await session(page, null);
  await page.goto('/');
  await expect(page.getByRole('link', { name: 'Old' })).toBeVisible();
  await expect(page.getByText(/in this browser/)).toHaveCount(0); // a sign-in wouldn't sync these

  await session(page, BOB.steamid);
  await page.reload();
  await expect(page.getByText(ASIDE_NOTE)).toHaveText(ASIDE_NOTE);
});

test("Y3 edge: a tab open as Alice reloads into Bob's once he signs in from another, keeping her note draft", async ({
  page,
  context,
}) => {
  await seed(page, { prefsOwner: ALICE.steamid, currentAccount: slotOf(ALICE), lists: [savedList("Alice's")] });
  await session(page, ALICE.steamid);
  await page.goto('/game/620');
  await page.getByRole('button', { name: 'Add a note' }).click();
  await page.getByRole('textbox', { name: 'My note' }).fill("Alice's draft");

  await session(page, BOB.steamid); // one cookie for both tabs
  const other = await context.newPage();
  await mockApi(other);
  await session(other, BOB.steamid);
  await other.goto('/');
  await expect(other.getByText(ASIDE_NOTE)).toBeVisible();

  await expect(page.getByRole('button', { name: 'Add a note' })).toBeVisible();
  await expect(page.getByText("Alice's draft")).toHaveCount(0);
  const notes = await other.evaluate(() =>
    Object.entries(JSON.parse(localStorage.getItem('steam.isonoe.net:prefs')!) as Record<string, { value: unknown }>)
      .filter(([key]) => key.startsWith('note:'))
      .map(([key, { value }]) => [key, (value as { text: string }).text]),
  );
  expect(notes).toEqual([[`note:${ALICE.steamid}:620`, "Alice's draft"]]);
});

test(
  'Y2 edge: once there is a list, Home says it is kept in this browser only, until dismissed',
  { tag: '@any-width' },
  async ({ page }) => {
    await seed(page, {});
    const me = await gate(page, '**/api/me');
    await page.goto('/');
    await expect(page.getByText('No lists yet')).toBeVisible();
    await page.getByRole('button', { name: 'New list' }).click();
    await page.keyboard.type('Mine');
    await page.keyboard.press('Enter');
    await expect(page.getByRole('link', { name: 'Mine' })).toBeVisible();
    const note = page.getByText(LOCAL_NOTE);
    await expect(note, 'not before knowing who is signed in').toBeHidden();
    me.release();
    await expect(note).toHaveText(`${LOCAL_NOTE} Sign in with Steam to sync them.`);
    await expect(note.getByRole('link', { name: 'Sign in with Steam' })).toHaveAttribute('href', '/auth/steam/login');

    await page.getByRole('button', { name: 'Dismiss' }).click();
    await expect(page.getByRole('heading', { name: 'Your lists' })).toBeFocused();
    const answered = page.waitForResponse('**/api/me');
    await page.reload();
    await answered;
    await expect(page.getByRole('link', { name: 'Mine' })).toBeVisible();
    await expect(note).toHaveCount(0);
  },
);

test("Y2 edge: Home's line about where lists live moves nothing when who is signed in is known", async ({ page }) => {
  await seed(page, { currentAccount: slotOf(ALICE), lists: [savedList('Mine')] });
  const me = await gate(page, '**/api/me');
  await page.goto('/');
  const list = page.getByRole('link', { name: 'Mine' });
  const explore = page.getByRole('heading', { name: 'Explore' });
  await expect(page.getByText('Owned: 6')).toBeVisible();
  const tops = async () => [(await list.boundingBox())!.y, (await explore.boundingBox())!.y];
  const before = await tops();
  me.release();
  await expect(page.getByText(LOCAL_NOTE)).toBeVisible();
  expect(await tops()).toEqual(before);
});

test('Y2 edge: signing out says what later changes need, without a reload', async ({ page }) => {
  await seed(page, { prefsOwner: ALICE.steamid, currentAccount: slotOf(ALICE), lists: [savedList('Mine')] });
  await session(page, ALICE.steamid);
  await page.route('**/auth/logout', (route) => route.fulfill({ json: { ok: true } }));
  await page.goto('/');
  await page.getByRole('button', { name: /^Account:/ }).click();
  await expect(page.getByText('Signed in — your accounts/lists/settings sync')).toBeVisible();
  await expect(page.getByText(/in this browser/)).toHaveCount(0);
  await page.getByRole('button', { name: 'Sign out' }).click();
  await expect(page.getByText(SIGNED_OUT_NOTE)).toHaveText(
    `${SIGNED_OUT_NOTE} Sign in with the same Steam account to sync them.`,
  );
});

for (const [name, setUp] of Object.entries({
  'only deleted lists': async (page: Page) => {
    await seed(page, { lists: [{ ...savedList('Gone'), deletedAt: 2 }] });
    await session(page, null);
  },
  'an expired sign-in': async (page: Page) => {
    await seed(page, { lists: [savedList('Mine')] }, { 'signed-in-as': ALICE.steamid });
    await session(page, null);
  },
  'no answer about who is signed in': async (page: Page) => {
    await seed(page, { lists: [savedList('Mine')] });
    await page.route('**/api/me', (route) => route.fulfill({ status: 500, json: { error: 'Internal error' } }));
  },
}))
  test(`Y2 edge: ${name}: Home doesn't offer to sync the lists`, async ({ page }) => {
    await setUp(page);
    const answered = page.waitForResponse('**/api/me');
    await page.goto('/');
    await answered;
    await expect(page.getByRole('heading', { name: 'Your lists' })).toBeVisible();
    await expect(page.locator('.list-storage-note')).toHaveCount(0);
  });

test(
  'Y1 edge: a server without Steam sign-in says so instead of linking to it, expired or not',
  { tag: '@any-width' },
  async ({ page }) => {
    const off = "Steam sign-in isn't set up on this server";
    await seed(page, { currentAccount: slotOf(ALICE), lists: [savedList('Mine')] }, { 'signed-in-as': ALICE.steamid });
    await session(page, null, {}, false);
    await page.goto('/');
    await page.getByRole('button', { name: /^Account:/ }).click();
    await expect(page.getByText(off)).toBeVisible();
    await expect(page.getByRole('link', { name: /Sign in/ })).toHaveCount(0);
    await page.getByRole('button', { name: 'Stay signed out' }).click();
    await expect(page.getByText(off)).toBeVisible();
    await expect(page.getByRole('link', { name: /Sign in/ })).toHaveCount(0);
    await expect(page.locator('.list-storage-note')).toHaveCount(0);

    // No answer isn't a no.
    await page.route('**/api/me', (route) => route.fulfill({ status: 500, json: { error: 'Internal error' } }));
    await page.reload();
    await page.getByRole('button', { name: /^Account:/ }).click();
    await expect(page.getByRole('link', { name: 'Sign in with Steam' })).toBeVisible();
  },
);

test(
  'S3 edge: a publisher\'s list link opens in a fresh browser, "/" in its name included',
  { tag: '@any-width' },
  async ({ page }) => {
    await page.goto(`/lists/publisher?name=${encodeURIComponent('Feral Interactive (Mac/Linux)')}`);
    await expect(page.locator('.list-hero-title')).toHaveText('Published by Feral Interactive (Mac/Linux)');
    await expect(rows(page)).toHaveCount(1);
  },
);

test(
  'S3 edge: a shared link needing more searches than the server allows a minute is refused before any is sent',
  { tag: '@any-width' },
  async ({ page }) => {
    await allowSearches(page, 3);
    const searches = searchRequests(page);
    const [a, b, c] = [ALICE, BOB, CAROL].map((p) => p.steamid);
    await page.goto(sharedUrl(`union:(o:${a};w:${a};g:union:(o:${b};o:${a});g:intersect:(w:${c};o:${b}))`));
    await expect(page.locator('.list-status')).toHaveText(
      'This link combines 4 Owned and Wishlist lists, but only 3 can be loaded per minute. Ask for a link that combines fewer.',
    );
    await expect(page.getByRole('button', { name: 'Save as a list' })).toHaveCount(0);
    expect(searches).toEqual([]);

    // The same lists named twice count once.
    await page.goto(sharedUrl(`union:(o:${a};w:${a};g:union:(o:${b};o:${a}))`));
    await expect(rows(page)).not.toHaveCount(0);
    expect(searches).toHaveLength(3);
  },
);

const FERAL = 'p:Feral%20Interactive%20%28Mac%2FLinux%29'; // as encodeListFormula escapes it

test(
  'S3 edge: a shared list with a publisher\'s name holding parens and "/" opens',
  { tag: '@any-width' },
  async ({ page }) => {
    await page.goto(sharedUrl(`union:(${FERAL};r)`));
    await expect(page.locator('.list-hero-title')).toHaveText(
      'Published by Feral Interactive (Mac/Linux) ∪ Recently Looked Up',
    );
    await expect(rows(page)).toHaveCount(1);
  },
);
