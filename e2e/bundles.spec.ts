// Bundles, prices and running an instance (journeys B1-B5, O1).
import type { Page, Request } from '@playwright/test';
import { test, expect } from './test.ts';
import { LIMITED, mockApi, patchReply, patchJson, playTenHoursEach } from './mockApi.ts';
import { asPlayer, cardButton, gate, shot, visibleBox, unfoldHeroActions, sharedUrl } from './state.ts';
import { row, rows, groupRows } from './rows.ts';
import { ALICE, BOB, BUNDLE, CAROL, PICK_BUNDLE } from './fixtures.ts';

test(
  "B2 edge: the panel lists the account's owned games closest by Steam tags, each opening its own panel",
  { tag: '@any-width' },
  async ({ page }) => {
    await asPlayer(page, ALICE, { openCards: ['similar'] });
    await page.goto('/lists/wishlist');
    await row(page, 'It Takes Two').getByText('It Takes Two').click();
    const similar = page.locator('#panel-section-similar');
    await expect(cardButton(page, 'Similar games')).toHaveAccessibleName("Similar games, needs Alice's Owned list");
    await expect(similar.getByRole('link', { name: /More like this on Steam/ })).toHaveAttribute(
      'href',
      'https://store.steampowered.com/recommended/morelike/app/1426210/',
    );
    await similar.getByRole('link', { name: "Alice's Owned list" }).click();
    await expect(rows(page)).toHaveCount(6);
    // On Owned itself, a row's closest owned games are the list's own similarity sort.
    await row(page, 'Valheim').getByText('Valheim').click();
    await expect(similar.locator('.panel-similar-item')).toHaveCount(0);
    await expect(similar.getByRole('button', { name: 'Sort list by similarity' })).toBeVisible();

    await page.goto('/lists/wishlist');
    await row(page, 'It Takes Two').getByText('It Takes Two').click();
    await expect(similar.locator('.panel-similar-item').first()).toBeVisible();
    const first = (await similar.locator('.panel-similar-name').first().textContent())!;
    await similar.locator('.panel-similar-item').first().click();
    await expect(page.locator('#panel-title')).toHaveText(first);
  },
);

test(
  "B2 edge: Taste Fit scores the wishlist by the account's taste, once Owned has been opened",
  { tag: '@any-width' },
  async ({ page }) => {
    await asPlayer(page, ALICE);
    // 10 h on every game, so Owned has enough played games to learn a taste from.
    await patchJson(page, '**/api/common-games', playTenHoursEach);
    const note = page.locator('.list-score-note');
    await page.goto('/lists/wishlist');
    await expect(rows(page).first()).toBeVisible();
    // No taste on this device yet: no column of "—", and no note about it.
    await expect(page.getByRole('columnheader', { name: /Taste Fit/ })).toHaveCount(0);
    await expect(note).toHaveCount(0);

    await page.goto('/lists/owned');
    await expect(page.locator('.profile')).toBeVisible();
    await page.goto('/lists/wishlist');
    await expect(page.getByRole('columnheader', { name: /Taste Fit/ })).toBeVisible();
    await expect(note).toHaveText(/^Taste Fit: Alice's taste as of \d{4}-\d{2}-\d{2}$/);
    await expect(
      rows(page)
        .first()
        .getByRole('cell', { name: /^\d+%$/ }),
    ).toBeVisible();
  },
);

test(
  'B2 edge: Taste Fit says an opened Owned has too few games played, and stays quiet on a link',
  { tag: '@any-width' },
  async ({ page }) => {
    // Alice's own fixture has too few played games for a profile.
    await asPlayer(page, ALICE);
    const note = page.locator('.list-score-note');
    await page.goto('/lists/owned');
    // Learned once every row's details are in.
    await expect
      .poll(() => page.evaluate(() => Object.keys(localStorage).some((k) => k.startsWith('steam.isonoe.net:taste:'))))
      .toBe(true);
    await page.goto('/lists/wishlist');
    await expect(page.getByRole('columnheader', { name: /Taste Fit/ })).toBeVisible();
    await expect(note).toHaveText('Taste Fit: Alice has too few games played');
    await page.goto('/lists/wishlist?u=alice');
    await expect(rows(page)).toHaveCount(ALICE.wishlist!.length);
    await expect(note).toHaveText('Taste Fit: Alice has too few games played');

    // Someone else's wishlist from a link: nothing for the viewer to open about the sender.
    await page.goto('/lists/wishlist?u=bob');
    await expect(rows(page)).toHaveCount(BOB.wishlist!.length);
    await expect(page.getByRole('columnheader', { name: /Taste Fit/ })).toHaveCount(0);
    await expect(note).toHaveCount(0);

    // Once the viewer has opened that account's Owned here, its taste is on this device.
    await page.goto('/lists/owned?u=bob');
    await expect(rows(page)).toHaveCount(BOB.owned.length);
    await expect
      .poll(() => page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('steam.isonoe.net:taste:'))))
      .toHaveLength(2);
    await page.goto('/lists/wishlist?u=bob');
    await expect(rows(page)).toHaveCount(BOB.wishlist!.length);
    await expect(note).toHaveText('Taste Fit: Bob has too few games played');
  },
);

test("B2 edge: a panel Refresh on Owned doesn't relearn its taste", { tag: '@any-width' }, async ({ page }) => {
  await asPlayer(page, ALICE);
  await page.goto('/lists/owned');
  const stored = () =>
    page.evaluate(() => {
      const key = Object.keys(localStorage).find((k) => k.startsWith('steam.isonoe.net:taste:'));
      return key ? localStorage.getItem(key) : null;
    });
  await expect.poll(stored).not.toBeNull();
  const learned = await stored();

  await row(page, 'Hades').getByText('Hades').click();
  const refetch = page.waitForResponse((res) => /\/api\/game-details\/\d+\?refresh=1$/.test(res.url()));
  await page.getByRole('button', { name: 'Refresh details' }).click();
  await refetch;
  await expect(page.getByRole('button', { name: 'Refresh details' })).toBeEnabled();
  expect(await stored()).toBe(learned);
});

test(
  "B2 edge: a link to my own ★ account still says to open its Owned, whoever's current",
  { tag: '@any-width' },
  async ({ page }) => {
    await asPlayer(page, ALICE);
    // No current account: only the ★ one says the link is the viewer's own.
    await page.addInitScript(() => {
      const prefs = JSON.parse(localStorage.getItem('steam.isonoe.net:prefs')!);
      delete prefs.currentAccount;
      localStorage.setItem('steam.isonoe.net:prefs', JSON.stringify(prefs));
    });
    await page.goto('/lists/wishlist?u=alice');
    await expect(rows(page)).toHaveCount(ALICE.wishlist!.length);
    // Hidden with no taste here; shown from Columns, it says what to open.
    await expect(page.getByRole('columnheader', { name: /Taste Fit/ })).toHaveCount(0);
    await page.getByRole('button', { name: 'Columns', exact: true }).click();
    await page
      .locator('.dt-dd')
      .getByRole('button', { name: /^Classification/ })
      .click();
    await page.locator('.dt-dd').getByRole('button', { name: 'Taste Fit' }).click();
    await page.keyboard.press('Escape');
    await expect(page.locator('.list-score-note')).toHaveText(
      "Taste Fit needs Alice's Owned list opened on this device",
    );
  },
);

test('B1.1,3-4: a bundle, then what it adds to my library', async ({ page }) => {
  await asPlayer(page, ALICE);
  await page.goto('/bundles');
  await page.getByRole('cell', { name: 'Test Co-op Pack' }).click();
  await expect(page.getByRole('heading', { name: 'Test Co-op Pack' })).toBeVisible();
  await expect(rows(page)).toHaveCount(4);
  // Alice owns two of the four: what the bundle adds, and at what price.
  await expect(page.locator('.list-hero')).toContainText(/New to you\s*2 of 4\s*≈ .+ at best deals/i);
  // A game with no Steam listing is listed apart, not dropped.
  await page.getByRole('button', { name: /1 more in this bundle, not on Steam/ }).click();
  await expect(page.getByText('Test Soundtrack')).toBeVisible();

  // The answer opens right away, unsaved; keeping it is one more click.
  await page.getByRole('link', { name: 'What does this add?' }).click();
  await expect(page).toHaveURL(/\/lists\/shared\?f=/);
  await expect(rows(page)).toHaveCount(2);
  await expect(row(page, 'Overcooked! 2')).toHaveCount(1);
  await expect(row(page, 'It Takes Two')).toHaveCount(1);
  await page.getByRole('button', { name: 'Save as a list' }).click();
  await expect(page.getByRole('heading', { name: 'Test Co-op Pack − Alice — Owned' })).toBeVisible();
  await expect(rows(page)).toHaveCount(2);
});

const markStatus = async (page: Page, name: string, label: string) => {
  await row(page, name).getByText(name).first().click();
  await expect(page.locator('#panel-title')).toHaveText(name);
  await page.locator('.game-panel').getByRole('combobox', { name: 'Status' }).selectOption(label);
  await page.keyboard.press('Escape');
};

test(
  'B1 edge: a game finished elsewhere, marked from the bundle, is no longer new to me there nor on /bundles',
  { tag: '@any-width' },
  async ({ page }) => {
    await asPlayer(page, ALICE);
    await page.goto(`/lists/bundle/${BUNDLE.id}`);
    const hero = page.locator('.list-hero');
    await expect(hero).toContainText(/New to you\s*2 of 4/i);
    await expect(hero).not.toContainText('left out');
    await markStatus(page, 'It Takes Two', 'Finished');
    // Overcooked! 2 alone is left, in the tile, its saving and its tier's header.
    await expect(hero).toContainText(/New to you\s*1 of 4/i);
    await expect(hero.locator('.new-left-out')).toHaveText('1 finished or abandoned left out');
    await expect(hero.locator('.bundle-tier-saving')).toHaveText('€2.00 more for the whole €12.00 tier');
    await expect(groupRows(page).nth(1)).toHaveText(/this step saves €3\.00 · \+€7\.00 for 1 new worth €10\.00/);
    // The tier without a marked game leaves none out.
    const five = hero.getByRole('button', { name: /5\.00.* tier$/ });
    await five.click();
    await expect(hero.locator('.new-left-out')).toHaveCount(0);
    await five.click();
    await markStatus(page, 'Overcooked! 2', 'Abandoned');
    await expect(hero).toContainText(/New to you\s*0 of 4\s*2 finished or abandoned left out/i);
    await expect(groupRows(page).nth(1)).toHaveText(/nothing new/);
    // What the bundle adds to the library is another question: both are still not in it.
    await expect(rows(page)).toHaveCount(4);
    await page.goto('/bundles');
    await expect(
      row(page, BUNDLE.title).getByTitle('0 of 4 Steam games not owned · 2 finished or abandoned left out'),
    ).toHaveText('0');
    await page.goto(sharedUrl(`subtract:(b:${BUNDLE.id};o:${ALICE.steamid})`));
    await expect(rows(page)).toHaveCount(2);
    // On someone else's account my marks count for nothing.
    await page.goto(`/lists/bundle/${BUNDLE.id}?u=${CAROL.steamid}`);
    await expect(hero).toContainText(/New to you\s*\d of 4/i);
    await expect(hero).not.toContainText('left out');
  },
);

test('B1 edge: a bundle whose new games lack a best deal claims no saving once another is marked Finished', async ({
  page,
}) => {
  await asPlayer(page, ALICE);
  await patchJson(page, `**/api/bundles/${BUNDLE.id}*`, (body) => {
    body.bundle.tiers.push({
      price: { amount: 2, amountInt: 200, currency: 'EUR' },
      addon: true,
      games: [{ id: 'gid-apex', slug: 'gid-apex', title: 'Apex Legends', type: 'game', assets: {} }],
    });
  });
  await patchJson(page, '**/api/bundles/resolve', (body) => {
    body.appids['gid-apex'] = 1172470;
  });
  await patchJson(page, '**/api/prices*', (body) => {
    delete body.prices['gid-apex'];
  });
  await page.goto(`/lists/bundle/${BUNDLE.id}`);
  const hero = page.locator('.list-hero');
  await expect(hero).toContainText(/New to you\s*3 of 5/i);
  await markStatus(page, 'It Takes Two', 'Finished');
  await expect(hero.locator('.new-left-out')).toHaveText('1 finished or abandoned left out');
  await expect(groupRows(page).nth(1)).toHaveText(/this step saves/); // the prices are in
  await expect(hero.locator('.bundle-tier-saving')).toHaveCount(0);
});

test(
  'B2 edge: a wishlisted game takes a Status, shown in a column hidden until asked for',
  { tag: '@any-width' },
  async ({ page }) => {
    await asPlayer(page, ALICE);
    await page.goto('/lists/wishlist');
    await markStatus(page, 'It Takes Two', 'Finished');
    await expect(page.locator('thead th[data-col-key="status"]')).toHaveCount(0);
    await page.getByRole('button', { name: 'Columns', exact: true }).click();
    await page
      .locator('.dt-dd')
      .getByRole('button', { name: /^Play Time & Dates/ })
      .click();
    await page.locator('.dt-dd').getByRole('button', { name: 'Status', exact: true }).click();
    await page.keyboard.press('Escape');
    await expect(row(page, 'It Takes Two').locator('[data-col-key="status"]')).toHaveText('Finished');
    await expect(row(page, 'Overcooked! 2').locator('[data-col-key="status"]')).toHaveText('—');
  },
);

test("B1 edge: a bundle's title on /bundles is a link to it: a plain click stays in the app, a modified one opens a tab", async ({
  page,
}) => {
  await asPlayer(page, ALICE);
  await page.goto('/bundles?u=bob');
  const link = row(page, BUNDLE.title).getByRole('link', { name: BUNDLE.title });
  await expect(link).toHaveAttribute('href', `/lists/bundle/${BUNDLE.id}?u=bob`);
  const opened = page.context().waitForEvent('page');
  await link.click({ modifiers: ['ControlOrMeta'] });
  expect((await opened).url()).toContain(`/lists/bundle/${BUNDLE.id}?u=bob`);
  await expect(page).toHaveURL(/\/bundles\?u=bob$/);
  await page.evaluate(() => ((window as unknown as { e2eSamePage: boolean }).e2eSamePage = true));
  await link.click();
  await expect(page.getByRole('heading', { name: BUNDLE.title })).toBeVisible();
  await expect(page).toHaveURL(new RegExp(`/lists/bundle/${BUNDLE.id}\\?u=bob$`));
  expect(await page.evaluate(() => (window as unknown as { e2eSamePage?: boolean }).e2eSamePage)).toBe(true);
});

test(
  "B1 edge: a bundle's title link follows the account explored as the URL changes",
  { tag: '@any-width' },
  async ({ page }) => {
    await asPlayer(page, ALICE);
    await page.goto('/bundles');
    const link = row(page, BUNDLE.title).getByRole('link', { name: BUNDLE.title });
    await expect(link).toHaveAttribute('href', `/lists/bundle/${BUNDLE.id}`);
    // An in-app move to the same route: the rows stay, the URL's account changes.
    await page.evaluate(() => {
      history.pushState(null, '', '/bundles?u=bob');
      dispatchEvent(new PopStateEvent('popstate'));
    });
    await expect(link).toHaveAttribute('href', `/lists/bundle/${BUNDLE.id}?u=bob`);
  },
);

test('B1.4: a tier shows what paying it gets, and what of that is new to me', async ({ page }) => {
  await asPlayer(page, ALICE);
  await page.goto('/bundles');
  await page.getByRole('cell', { name: BUNDLE.title }).click();
  await expect(rows(page)).toHaveCount(4);
  const hero = page.locator('.list-hero');
  // The tile names the pricing model and its rule, readable without hovering.
  await expect(hero).toContainText('each includes the cheaper ones');
  // Grouped by tier, each header saying what its step over the one below buys Alice: she owns the €5 games.
  await expect(groupRows(page)).toHaveText([
    /€5\.00 tier · nothing new/,
    /€12\.00 tier · this step saves €10\.00 · \+€7\.00 for 2 new worth €17\.00/,
  ]);
  // Alice's two new games (€7 + €10 at best deals) are both in the €12 tier.
  await expect(hero.locator('.bundle-tier-saving')).toHaveText('saves €5.00 on the whole €12.00 tier');
  const five = hero.getByRole('button', { name: /5\.00.* tier$/ });
  await five.focus();
  await five.press('Enter');
  // Its own games only: a pricier tier's would include these too. Alice owns both.
  await expect(rows(page)).toHaveCount(2);
  await expect(five).toHaveAttribute('aria-pressed', 'true');
  await expect(five).toBeFocused();
  await expect(page.locator('.dt-chip--filter .dt-chip-body')).toHaveText(/^Tier Price: ≤ €5\.00$/);
  await expect(hero).toContainText(/New at .*5\.00.*0 of 2/i);
  await expect(hero.locator('.bundle-tier-saving')).toHaveCount(0); // nothing new to save on
  const twelve = hero.getByRole('button', { name: /12\.00.* tier$/ });
  await twelve.click();
  await expect(rows(page)).toHaveCount(4);
  await expect(five).toHaveAttribute('aria-pressed', 'false');
  await expect(hero).toContainText(/New at .*12\.00.*2 of 4\s*≈ .+ at best deals/i);
  await expect(hero.locator('.bundle-tier-saving')).toHaveText('saves €5.00 on the whole €12.00 tier');
  await twelve.click();
  await expect(twelve).toHaveAttribute('aria-pressed', 'false');
  await expect(hero).toContainText(/New to you\s*2 of 4/i);

  // The table's own Clear filters unpresses it.
  await five.click();
  await expect(rows(page)).toHaveCount(2);
  await page.getByRole('button', { name: 'Clear filters' }).click();
  await expect(rows(page)).toHaveCount(4);
  await expect(five).toHaveAttribute('aria-pressed', 'false');

  // A tier filter stays with its bundle; a pick-and-mix's tiers aren't filters.
  await five.click();
  await page.getByRole('link', { name: 'Next bundle' }).click();
  await expect(page.getByRole('heading', { name: PICK_BUNDLE.title })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Clear filters' })).toHaveCount(0);
  await expect(hero.locator(':is(.chip--label-tier, .chip--filter-tier)')).toHaveCount(2);
  await expect(hero.locator('button.chip--filter-tier')).toHaveCount(0);
  await expect(hero).toContainText('Pick & mix');
  await expect(hero).toContainText('the more you pick, the less each');
});

test("B1 edge: a tier priced in another currency names it with its estimate in the hero's saving", async ({ page }) => {
  await asPlayer(page, ALICE);
  await patchJson(page, /\/api\/bundles\/\d+/, (body) => {
    for (const tier of body.bundle.tiers) tier.price.currency = 'USD';
  });
  await page.goto(`/lists/bundle/${BUNDLE.id}`);
  await expect(page.locator('.list-hero .bundle-tier-saving')).toHaveText(
    /^saves \$[\d.]+ \(≈ €[\d.]+\) on the whole \$12\.00 \(≈ €[\d.]+\) tier$/,
  );
});

test(
  'B1 edge: an add-on tier is bought apart: grouped after the tiers, never in what a tier gets',
  { tag: '@any-width' },
  async ({ page }) => {
    await asPlayer(page, ALICE);
    await patchJson(page, `**/api/bundles/${BUNDLE.id}*`, (body) => {
      // Terraria (a game the mock resolves) as a €2 add-on, cheaper than every tier.
      body.bundle.tiers.push({
        price: { amount: 2, amountInt: 200, currency: 'EUR' },
        addon: true,
        games: [{ id: 'pnm-terraria', slug: 'pnm-terraria', title: 'Terraria', type: 'game', assets: {} }],
      });
    });
    await page.goto(`/lists/bundle/${BUNDLE.id}`);
    await expect(rows(page)).toHaveCount(5);
    await expect(groupRows(page)).toHaveText([/€5\.00 tier\b/, /€12\.00 tier/, /€2\.00 add-on/]);
    await page
      .locator('.list-hero')
      .getByRole('button', { name: /5\.00.* tier$/ })
      .click();
    await expect(rows(page)).toHaveCount(2);
    await expect(row(page, 'Terraria')).toHaveCount(0);
  },
);

// The Co-op Pack with Overcooked! 2 at €5 and Apex Legends at €12, both wishlisted by Alice; Carol owns
// It Takes Two, so as their Family it isn't wanted. Their 1-year lows (€9, €4) differ from their best deals.
async function wishlistLowsBundle(page: Page, lows: Record<string, number | null> = {}): Promise<void> {
  const low = { 'gid-overcooked-2': 9, 'gid-apex': 4, ...lows };
  await patchJson(page, `**/api/bundles/${BUNDLE.id}*`, (body) => {
    const [five, twelve] = body.bundle.tiers;
    const overcooked = twelve.games.find((g: { id: string }) => g.id === 'gid-overcooked-2');
    five.games.push(overcooked);
    twelve.games = twelve.games.filter((g: { id: string }) => g !== overcooked);
    twelve.games.push({ id: 'gid-apex', slug: 'gid-apex', title: 'Apex Legends', type: 'game', assets: {} });
  });
  await patchJson(page, '**/api/bundles/resolve', (body) => {
    body.appids['gid-apex'] = 1172470;
  });
  await patchJson(page, '**/api/prices*', (body, req) => {
    for (const gid of JSON.parse(req.postData() ?? '{}').gids ?? []) {
      if (!(gid in low)) continue;
      const amount = low[gid as keyof typeof low];
      body.prices[gid] = {
        ...(body.prices[gid] ?? priceOf(10)),
        lowY1: amount == null ? null : { amount, amountInt: amount * 100, currency: 'EUR' },
      };
    }
  });
}

const priceOf = (amount: number) => ({
  steamRegular: { amount: 20, amountInt: 2000, currency: 'EUR' },
  bestDeal: { price: { amount, amountInt: amount * 100, currency: 'EUR' }, shop: 'Test Shop', url: null },
});

test("B1 edge: Wishlist tile compares the best tier with the wishlisted games' 1-year lows", async ({ page }) => {
  await asPlayer(page, ALICE);
  await wishlistLowsBundle(page);
  await page.goto(`/lists/bundle/${BUNDLE.id}?u=alice,carol`);
  await expect(rows(page)).toHaveCount(5);
  const tile = page.locator('.list-hero .list-stat').filter({ hasText: /^Wishlist/i });
  // €5 tier: €9 − €5 = €4 under; €12 tier: €13 − €12 = €1 under. The €5 one wins, holding 1 of the 2.
  await expect(tile).toHaveText(/^Wishlist\s*1 of 2\s*€5\.00 tier vs €9\.00 at 1-year lows\s*€4\.00 under$/i);
  await expect(tile.locator('.tone-good')).toHaveText('€4.00 under');

  // A pressed tier doesn't scope it.
  await page
    .locator('.list-hero')
    .getByRole('button', { name: /12\.00.* tier$/ })
    .click();
  await expect(tile).toContainText(/whole bundle/i);
  await expect(tile).toContainText('€5.00 tier vs €9.00 at 1-year lows');
});

test('B1 edge: the Wishlist tile says which game has no 1-year low', async ({ page }) => {
  await asPlayer(page, ALICE);
  await wishlistLowsBundle(page, { 'gid-apex': null });
  await page.goto(`/lists/bundle/${BUNDLE.id}?u=alice,carol`);
  const tile = page.locator('.list-hero .list-stat').filter({ hasText: /^Wishlist/i });
  // Still what the best tier holds of the wanted games, without a verdict.
  await expect(tile).toHaveText(/^Wishlist\s*1 of 2\s*1 without a 1-year low$/i);
});

test('B1 edge: no Wishlist tile without an account or with nothing wishlisted', async ({ page }) => {
  const tile = page.locator('.list-hero .list-stat').filter({ hasText: /^Wishlist/i });
  await page.goto(`/lists/bundle/${BUNDLE.id}`);
  await expect(rows(page)).toHaveCount(4);
  await expect(tile).toHaveCount(0);
  // Carol wishlists nothing.
  await asPlayer(page, CAROL);
  await page.goto(`/lists/bundle/${BUNDLE.id}`);
  await expect(page.locator('.list-hero .list-stat').filter({ hasText: /^New to you/i })).toHaveCount(1);
  await expect(tile).toHaveCount(0);
});

test('B1 edge: the Wishlist tile waits for the wishlist, and says when a game failed to resolve', async ({ page }) => {
  await asPlayer(page, ALICE);
  const tile = page.locator('.list-hero .list-stat').filter({ hasText: /^Wishlist/i });
  const wishlist = await gate(page, '**/api/wishlist*');
  await page.goto(`/lists/bundle/${BUNDLE.id}`);
  await wishlist.requested;
  await expect(tile).toHaveText(/^Wishlist\s*…\s*loading the wishlist$/i);
  wishlist.release();
  await expect(tile).toContainText('at 1-year lows');

  await mockApi(page, { states: ['resolve-failed'] }); // registered last, so it answers first
  await page.goto(`/lists/bundle/${BUNDLE.id}`);
  await expect(tile).toHaveText(/^Wishlist\s*—\s*Steam didn't answer for some of this bundle's games$/i);
});

test('B1 edge: past its share, the Wishlist tile says the 1-year lows were not looked up', async ({ page }) => {
  await asPlayer(page, ALICE);
  await wishlistLowsBundle(page);
  await page.route('**/api/prices*', (route) => route.fulfill({ status: 429, json: { error: LIMITED } }));
  await page.goto(`/lists/bundle/${BUNDLE.id}?u=alice,carol`);
  const tile = page.locator('.list-hero .list-stat').filter({ hasText: /^Wishlist/i });
  await expect(tile).toHaveText(/^Wishlist\s*—\s*1-year lows not looked up$/i);
  await expect(tile.getByRole('button')).toHaveCount(0);
});

test("B1 edge: the Wishlist tile says when IsThereAnyDeal didn't answer, and retries", async ({ page }) => {
  await asPlayer(page, ALICE);
  await wishlistLowsBundle(page);
  let down = true;
  await page.route('**/api/prices*', (route) =>
    down ? route.fulfill({ status: 502, json: { error: 'mock: down' } }) : route.fallback(),
  );
  await page.goto(`/lists/bundle/${BUNDLE.id}?u=alice,carol`);
  const tile = page.locator('.list-hero .list-stat').filter({ hasText: /^Wishlist/i });
  await expect(tile).toContainText("⚠IsThereAnyDeal didn't answer");
  down = false;
  await tile.getByRole('button').click();
  await expect(tile).toContainText('€4.00 under');
});

test('B1 edge: a Pick & mix Wishlist tile costs the best number of picks', async ({ page }) => {
  // Bob wishlists Hades and doesn't own it.
  await asPlayer(page, BOB);
  await page.goto(`/lists/bundle/${PICK_BUNDLE.id}`);
  const tile = page.locator('.list-hero .list-stat').filter({ hasText: /^Wishlist/i });
  await expect(tile).toHaveText(
    /^Wishlist\s*1 of 1\s*≈ €1\.71 for 1 pick vs ≈ €11\.00 at 1-year lows\s*≈ €9\.29 under$/i,
  );
});

test("B1 edge: a pressed tier is this bundle's view, not the layout every bundle shares", async ({ page }) => {
  await asPlayer(page, ALICE);
  await page.goto(`/lists/bundle/${BUNDLE.id}`);
  await expect(rows(page)).toHaveCount(4);
  await page
    .locator('.list-hero')
    .getByRole('button', { name: /5\.00.* tier$/ })
    .click();
  await expect(rows(page)).toHaveCount(2);
  await expect(page.getByText(/Unsaved changes/)).toHaveCount(0);
  // Not kept as a draft either: the next bundle, or this one again, opens whole.
  await page.reload();
  await expect(rows(page)).toHaveCount(4);
  await expect(page.locator('.list-hero button.chip--filter-tier[aria-pressed="true"]')).toHaveCount(0);
});

test(
  'B1 edge: a dead bundle link says so under its own heading, without an error, and leads to All bundles',
  {
    tag: '@any-width',
  },
  async ({ page }) => {
    await page.goto('/lists/bundle/999999');
    await expect(page.getByRole('heading', { level: 1, name: 'Bundle not found' })).toBeVisible();
    await expect(page.getByText('already fully expired')).toBeVisible();
    await expect(page.getByText('Error:')).toHaveCount(0);
    await page.getByRole('link', { name: 'All bundles' }).click();
    await expect(page).toHaveURL('/bundles');
  },
);

test(
  "B1 edge: a bundle's All bundles link keeps the account being explored, without reloading",
  { tag: '@any-width' },
  async ({ page }) => {
    await asPlayer(page, ALICE);
    await page.goto(`/lists/bundle/${BUNDLE.id}?u=bob`);
    await expect(rows(page)).toHaveCount(4);
    await page.evaluate(() => ((window as unknown as { e2eSamePage: boolean }).e2eSamePage = true));
    await page.locator('.list-hero-titlebar').getByRole('link', { name: 'All bundles' }).click();
    await expect(page).toHaveURL(/\/bundles\?u=bob$/);
    expect(await page.evaluate(() => (window as unknown as { e2eSamePage?: boolean }).e2eSamePage)).toBe(true);
  },
);

test("B3 edge: what a bundle adds keeps the bundle's prices and links back to it", async ({ page }) => {
  await asPlayer(page, ALICE);
  await page.goto(`/lists/bundle/${BUNDLE.id}`);
  await expect(rows(page)).toHaveCount(4);
  await unfoldHeroActions(page);
  await page.getByRole('link', { name: 'What does this add?' }).click();
  await expect(rows(page)).toHaveCount(2);
  await expect(page.locator('.list-formula')).toContainText('1 not on Steam');
  await expect(page.locator('thead th').filter({ hasText: /^Tier Price/ })).toHaveCount(1);
  await expect(page.locator('thead th').filter({ hasText: /^Best Deal/ })).toHaveCount(1);
  await expect(row(page, 'Overcooked! 2')).toContainText('12.00');
  await page.locator('.list-hero-actions').getByRole('link', { name: BUNDLE.title }).click();
  await expect(page).toHaveURL(new RegExp(`/lists/bundle/${BUNDLE.id}`));
  await expect(page.getByRole('heading', { name: BUNDLE.title })).toBeVisible();
});

const inUs = (req: Request) => new URL(req.url()).searchParams.get('country') === 'US';

// The mock only prices in EUR; answers a US request in USD, as ITAD does.
const priceBundlesByCountry = (page: Page) =>
  patchReply(page, /\/api\/bundles\/\d+\?/, (body, req) => (inUs(req) ? body.replaceAll('"EUR"', '"USD"') : body));

const saveWhatBundleAdds = async (page: Page) => {
  await priceBundlesByCountry(page);
  await page.goto(sharedUrl(`subtract:(b:${BUNDLE.id};o:${ALICE.steamid})`));
  await expect(rows(page)).toHaveCount(2);
  await unfoldHeroActions(page);
  await page.getByRole('button', { name: 'Save as a list' }).click();
  await expect(page).toHaveURL(/\/lists\/(?!shared)/);
  await expect(row(page, 'Overcooked! 2')).toContainText('€12.00');
};

test(
  "B3 edge: what a bundle adds, once saved, keeps the bundle's Tier Price, in a newly picked region too",
  { tag: '@any-width' },
  async ({ page }) => {
    await asPlayer(page, ALICE);
    await saveWhatBundleAdds(page);
    await expect(page.locator('thead th').filter({ hasText: /^Tier Price/ })).toHaveCount(1);
    await page.getByTitle('Preferences').click();
    await page.locator('#nav-region-select').selectOption({ label: 'United States (USD)' });
    await expect(row(page, 'Overcooked! 2')).toContainText('$12.00');
  },
);

test(
  "B3 edge: a region picked while a saved list's bundle is still loading prices its Tier Price there",
  { tag: '@any-width' },
  async ({ page }) => {
    await asPlayer(page, ALICE);
    await saveWhatBundleAdds(page);
    const held = await gate(page, /\/api\/bundles\/\d+\?(?!.*country=US)/);
    const asked = page.waitForRequest(/\/api\/bundles\/\d+\?/);
    await page.reload();
    await asked;
    await page.getByTitle('Preferences').click();
    await page.locator('#nav-region-select').selectOption({ label: 'United States (USD)' });
    held.release();
    await expect(row(page, 'Overcooked! 2')).toContainText('$12.00');
  },
);

// Picks another region, waits for its prices and returns the bundle requests that sent.
async function bundleAsksOnNewRegion(page: Page): Promise<string[]> {
  const bundleAsks: string[] = [];
  page.on('request', (req) => {
    if (/\/api\/bundles\/\d+/.test(req.url())) bundleAsks.push(req.url());
  });
  await page.getByTitle('Preferences').click();
  const repriced = page.waitForResponse(/\/api\/prices\?country=US/);
  await page.locator('#nav-region-select').selectOption({ label: 'United States (USD)' });
  await repriced;
  return bundleAsks;
}

test(
  "B3 edge: a ranking of a list with a bundle source only re-prices on a new region, it doesn't reload",
  { tag: '@any-width' },
  async ({ page }) => {
    await asPlayer(page, ALICE);
    await saveWhatBundleAdds(page);
    await page.getByRole('button', { name: /Rank this list/ }).click();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('heading', { name: /^Ranking of/ })).toBeVisible();
    await expect(rows(page)).toHaveCount(2);
    expect(await bundleAsksOnNewRegion(page)).toEqual([]);
  },
);

test(
  "B3 edge: a saved list whose bundle didn't answer only re-prices on a new region, it doesn't reload",
  { tag: '@any-width' },
  async ({ page }) => {
    await asPlayer(page, ALICE);
    await saveWhatBundleAdds(page);
    await page.route(/\/api\/bundles\/\d+\?/, (route) =>
      route.fulfill({ status: 502, json: { error: 'Bad gateway' } }),
    );
    await page.reload();
    await expect(rows(page)).toHaveCount(2); // from the bundle's last good load, with no Tier Price
    await expect(page.locator('thead th').filter({ hasText: /^Tier Price/ })).toHaveCount(0);
    expect(await bundleAsksOnNewRegion(page)).toEqual([]);
  },
);

test(
  "B3 edge: what a bundle adds shows the bundle's prices in a newly picked region",
  { tag: '@any-width' },
  async ({ page }) => {
    await asPlayer(page, ALICE);
    await priceBundlesByCountry(page);
    await page.goto(sharedUrl(`subtract:(b:${BUNDLE.id};o:${ALICE.steamid})`));
    await expect(row(page, 'Overcooked! 2')).toContainText('€12.00');
    await page.getByTitle('Preferences').click();
    await page.locator('#nav-region-select').selectOption({ label: 'United States (USD)' });
    await expect(row(page, 'Overcooked! 2')).toContainText('$12.00');
  },
);

test(
  "B3 edge: a shared list left before its bundle answers doesn't link the next one to it",
  { tag: '@any-width' },
  async ({ page }) => {
    await asPlayer(page, ALICE);
    const held = await gate(page, /\/api\/bundles\/\d+/);
    await page.clock.install();
    await page.goto(sharedUrl(`subtract:(o:${ALICE.steamid};w:${ALICE.steamid})`));
    await expect(rows(page)).toHaveCount(6);
    const bundleAsked = page.waitForRequest(/\/api\/bundles\/\d+/);
    await page.evaluate(
      (url) => {
        history.pushState(null, '', url);
        dispatchEvent(new PopStateEvent('popstate'));
      },
      sharedUrl(`subtract:(b:${BUNDLE.id};o:${ALICE.steamid})`),
    );
    await bundleAsked;
    await page.goBack();
    await expect(rows(page)).toHaveCount(6);
    held.release();
    await page.waitForResponse(/\/api\/bundles\/\d+/);
    await page.clock.runFor(200); // let the late answer land, if it would
    await expect(page.locator('.list-hero-actions').getByRole('link', { name: BUNDLE.title })).toHaveCount(0);
  },
);

test(
  'B3 edge: a list left with none of its bundle source has no Tier Price, but still links back',
  { tag: '@any-width' },
  async ({ page }) => {
    await asPlayer(page, ALICE);
    await page.goto(sharedUrl(`subtract:(o:${ALICE.steamid};b:${BUNDLE.id})`));
    await expect(rows(page)).toHaveCount(4);
    await expect(page.locator('thead th').filter({ hasText: /^Best Deal/ })).toHaveCount(1);
    await expect(page.locator('thead th').filter({ hasText: /^Tier Price/ })).toHaveCount(0);
    await expect(page.locator('.list-hero-actions').getByRole('link', { name: BUNDLE.title })).toBeVisible();
  },
);

test(
  "B3 edge: what a pick-and-mix bundle adds, saved or not, claims no per-game rate it can't know",
  { tag: '@any-width' },
  async ({ page }) => {
    await asPlayer(page, ALICE);
    // Alice owns the package's lead game (Hollow Knight), so its mate is left on its own.
    await page.goto(sharedUrl(`subtract:(b:90002;o:${ALICE.steamid})`));
    await expect(rows(page)).toHaveCount(1);
    await expect(row(page, "Don't Starve Together")).not.toContainText('included');
    await expect(row(page, "Don't Starve Together")).toContainText('Varies');
    // Bob owns neither Hades nor Hollow Knight: no entry rate passed off as theirs.
    await page.goto(sharedUrl(`subtract:(b:90002;o:${BOB.steamid})`));
    await expect(row(page, 'Hades')).toContainText('Varies');
    await expect(rows(page).filter({ hasText: '/game' })).toHaveCount(0);
    await unfoldHeroActions(page);
    await page.getByRole('button', { name: 'Save as a list' }).click();
    await expect(page).toHaveURL(/\/lists\/(?!shared)/);
    await expect(row(page, 'Hades')).toContainText('Varies');
    await expect(rows(page).filter({ hasText: '/game' })).toHaveCount(0);
  },
);

test("B3 edge: the link back to a bundle keeps the link's account", { tag: '@any-width' }, async ({ page }) => {
  await asPlayer(page, ALICE);
  await page.goto(`${sharedUrl(`subtract:(b:${BUNDLE.id};o:${BOB.steamid})`)}&u=bob`);
  await expect(page.locator('.list-hero-actions').getByRole('link', { name: BUNDLE.title })).toHaveAttribute(
    'href',
    /[?&]u=bob/,
  );
});

test("B1: /bundles counts each bundle's wishlisted and new games, and filters to the wishlisted ones", async ({
  page,
}) => {
  await asPlayer(page, ALICE);
  const lookup = await gate(page, '**/api/bundles/resolve');
  await page.goto('/bundles');
  await expect(row(page, BUNDLE.title)).toContainText('…');
  lookup.release();
  // Co-op Pack: 4 Steam games, Portal 2 and Hades owned, Overcooked! 2 and It Takes Two wishlisted.
  await expect(row(page, BUNDLE.title).getByTitle('2 of 4 Steam games on the wishlist')).toHaveText('2');
  await expect(
    row(page, BUNDLE.title).getByTitle('2 of 4 Steam games on the wishlist').locator('.wishlist-heart'),
  ).toBeVisible();
  // A shop is a neutral label: no hue of its own to land on amber.
  await expect(row(page, BUNDLE.title).locator('.chip--label-shop')).toHaveCSS('background-color', 'rgb(34, 44, 61)'); // --line
  await expect(row(page, BUNDLE.title).getByTitle('2 of 4 Steam games not owned')).toHaveText('2');
  // The pick-and-mix's Steam package counts per game in it, as the bundle's own New to you does.
  await expect(row(page, PICK_BUNDLE.title).getByTitle('1 of 5 Steam games not owned')).toBeVisible();
  await page.locator('.list-stat', { hasText: 'Wishlist' }).locator('.list-stat-btn').click();
  await expect(rows(page)).toHaveCount(1);
  await expect(rows(page)).toContainText(BUNDLE.title);
});

// Bob wishlists Hades, in the Co-op Pack's €5 tier and the Pick & mix bundle; its 1-year low is €11.
const lowsCell = (page: Page, title: string) => row(page, title).locator('[data-col-key="wishlistLows"]');

const pricedGids = (page: Page) => {
  const asked: string[][] = [];
  page.on('request', (req) => {
    if (req.url().includes('/api/prices')) asked.push([...(JSON.parse(req.postData() ?? '{}').gids ?? [])].sort());
  });
  return asked;
};

test('B1 edge: /bundles ranks bundles by their wishlisted games against 1-year lows', async ({ page }) => {
  await asPlayer(page, BOB);
  const asked = pricedGids(page);
  await page.goto('/bundles');
  // €11 − €5 = €6 under; one pick at $2 against €11 (≈ $12.87) is $10.87 under, ≈ €9.29.
  await expect(lowsCell(page, BUNDLE.title)).toHaveText('€6.00 under 1-year lows');
  await expect(lowsCell(page, BUNDLE.title).getByTitle(/€5\.00 tier vs €11\.00 at 1-year lows/)).toHaveCount(1);
  await expect(lowsCell(page, PICK_BUNDLE.title)).toHaveText('≈ €9.29 under 1-year lows');
  await page.locator('.dt-th[data-col-key="wishlistLows"] .dt-th-sort').click();
  await expect(rows(page)).toHaveText([new RegExp(PICK_BUNDLE.title), new RegExp(BUNDLE.title)]);
  // One request, for the wanted games only.
  expect(asked).toEqual([['gid-hades', 'pnm-hades']]);
  // Grouped by verdict, not by amount: two different savings are one group.
  await page.getByRole('button', { name: /^Wishlist vs Lows options/ }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Group by this column' }).click();
  await expect(groupRows(page)).toHaveCount(1);
  await expect(groupRows(page)).toContainText('Under 1-year lows');
});

test('B1 edge: on /bundles, a bundle with a wishlisted game without a 1-year low says so and sorts last', async ({
  page,
}) => {
  await asPlayer(page, BOB);
  await patchJson(page, '**/api/prices*', (body) => {
    if (body.prices['gid-hades']) body.prices['gid-hades'].lowY1 = null;
  });
  await page.goto('/bundles');
  await expect(lowsCell(page, BUNDLE.title)).toHaveText('1 without a 1-year low');
  for (const dir of ['descending', 'ascending']) {
    await page.locator('.dt-th[data-col-key="wishlistLows"] .dt-th-sort').click();
    await expect(page.locator('.dt-th[data-col-key="wishlistLows"]')).toHaveAttribute('aria-sort', dir);
    await expect(rows(page)).toHaveText([new RegExp(PICK_BUNDLE.title), new RegExp(BUNDLE.title)]);
  }
});

test('B1 edge: /bundles asks for no prices without an account, an answered ownership or a wanted game', async ({
  page,
}) => {
  const asked = pricedGids(page);
  await page.goto('/bundles');
  await expect(rows(page)).toHaveCount(2);
  await expect(lowsCell(page, BUNDLE.title)).toHaveText('—');
  // Carol has no wishlist: nothing to price.
  await asPlayer(page, CAROL);
  await page.goto('/bundles');
  await expect(row(page, BUNDLE.title).getByTitle(/Steam games not owned/)).toHaveCount(1);
  await expect(lowsCell(page, BUNDLE.title)).toHaveText('');
  expect(asked).toEqual([]);
});

test('B1 edge: /bundles waits for the wishlist before asking for 1-year lows', async ({ page }) => {
  await asPlayer(page, BOB);
  const asked = pricedGids(page);
  const wishlist = await gate(page, '**/api/wishlist*');
  await page.goto('/bundles');
  await wishlist.requested;
  await expect(lowsCell(page, BUNDLE.title)).toHaveText('…');
  expect(asked).toEqual([]);
  wishlist.release();
  await expect(lowsCell(page, BUNDLE.title)).toHaveText('€6.00 under 1-year lows');
  expect(asked).toHaveLength(1);
});

test("B1 edge: an expired bundle's Wishlist vs Lows reads —", async ({ page }) => {
  // Bob wishlists Hades, so an active Co-op Pack would have a verdict.
  await asPlayer(page, BOB);
  await patchJson(page, '**/api/bundles?*', (body) => {
    const bundle = body.bundles.find((b: { id: number }) => b.id === BUNDLE.id);
    bundle.expiry = new Date(Date.now() - 86400_000).toISOString();
  });
  await page.goto('/bundles');
  await page.getByLabel('Include expired').check();
  await expect(row(page, BUNDLE.title)).toHaveClass(/bundle-row--expired/);
  await expect(lowsCell(page, BUNDLE.title)).toHaveText('—');
});

test("B1 edge: /bundles says when IsThereAnyDeal didn't answer for 1-year lows, and retries", async ({ page }) => {
  await asPlayer(page, BOB);
  let down = true;
  await page.route('**/api/prices*', (route) =>
    down ? route.fulfill({ status: 502, json: { error: 'mock: down' } }) : route.fallback(),
  );
  await page.goto('/bundles');
  await expect(lowsCell(page, BUNDLE.title)).toHaveText('⚠');
  await expect(lowsCell(page, BUNDLE.title).getByTitle(/IsThereAnyDeal didn't answer/)).toHaveCount(1);
  down = false;
  await page.getByRole('button', { name: 'Retry 1-year lows' }).click();
  await expect(lowsCell(page, BUNDLE.title)).toHaveText('€6.00 under 1-year lows');
  await expect(page.getByRole('button', { name: 'Retry 1-year lows' })).toHaveCount(0);
});

test("B1 edge: a region picked while /bundles' 1-year lows load drops the old region's answer", async ({ page }) => {
  await asPlayer(page, BOB);
  await patchJson(page, '**/api/prices*', (body, req) => {
    if (!inUs(req))
      for (const info of Object.values<{ lowY1: { amount: number } }>(body.prices)) info.lowY1.amount = 99;
  });
  const euros = await gate(page, '**/api/prices*', (req) => !inUs(req));
  await page.goto('/bundles');
  await expect(lowsCell(page, BUNDLE.title)).toHaveText('…');
  await page.getByLabel('Preferences').click();
  await page.locator('#nav-region-select').selectOption({ label: 'United States (USD)' });
  // €6 under, in dollars.
  await expect(lowsCell(page, BUNDLE.title)).toHaveText('≈ $7.02 under 1-year lows');
  const stale = page.waitForEvent('requestfinished', (req) => /\/api\/prices\?country=(?!US)/.test(req.url()));
  euros.release();
  await stale;
  // A page-side round trip after the old answer arrived, so it has been handled.
  await page.evaluate(() => new Promise((resolve) => setTimeout(resolve)));
  await expect(lowsCell(page, BUNDLE.title)).toHaveText('≈ $7.02 under 1-year lows');
});

test(
  'B1 edge: /bundles without an account says what the counts need instead of showing zeros',
  { tag: '@any-width' },
  async ({ page }) => {
    await page.goto('/bundles');
    await expect(page.getByText('Pick an account on Home to see which bundles hold')).toBeVisible();
    await expect(row(page, BUNDLE.title).getByTitle(/Steam games/)).toHaveCount(0);
    await expect(page.locator('.list-stat', { hasText: 'Wishlist' })).toHaveCount(0);
  },
);

test(
  'B1 edge: on /bundles, a bundle whose game failed to resolve reads — rather than a partial count',
  { tag: '@any-width' },
  async ({ page }) => {
    await asPlayer(page, ALICE);
    await mockApi(page, { states: ['resolve-failed'] }); // registered last, so it answers first
    await page.goto('/bundles');
    await expect(page.getByText("Steam didn't answer for some bundles' games")).toBeVisible();
    await expect(row(page, PICK_BUNDLE.title).getByTitle('1 of 5 Steam games not owned')).toBeVisible();
    await expect(row(page, BUNDLE.title).getByTitle(/Steam games/)).toHaveCount(0);
  },
);

test(
  'B1 edge: a bundle game whose Steam lookup failed says so, rather than reading as not on Steam',
  { tag: '@any-width' },
  async ({ page }) => {
    await asPlayer(page, ALICE);
    await mockApi(page, { states: ['resolve-failed'] }); // registered last, so it answers first
    await page.goto(`/lists/bundle/${BUNDLE.id}`);
    await expect(rows(page)).toHaveCount(3);
    await expect(page.getByText("Steam didn't answer for 1 of this bundle's games")).toBeVisible();
    await expect(page.getByRole('button', { name: /1 more in this bundle, not on Steam/ })).toBeVisible();
  },
);

test("B1 edge: on a phone, a bundle's Best Deal is in view beside the game's name and image", async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== 'phone', 'phone layout only');
  await asPlayer(page, ALICE);
  for (const id of [BUNDLE.id, PICK_BUNDLE.id]) {
    await page.goto(`/lists/bundle/${id}`);
    await expect(rows(page).first()).toBeVisible();
    const head = page.locator('thead th').filter({ hasText: /^Best Deal/ });
    const box = await visibleBox(head);
    expect(box.x + box.width, String(id)).toBeLessThanOrEqual(page.viewportSize()!.width);
    await expect(page.locator('thead th').filter({ hasText: /^Image/ })).toBeVisible(); // kept, only smaller
  }
});

test("B1 edge: on a phone, every game's name stays in view while the table scrolls sideways", async ({
  page,
}, testInfo) => {
  await asPlayer(page, ALICE);
  await page.goto('/lists/bundle/90002'); // owned, wishlisted and unowned games
  await expect(rows(page)).toHaveCount(5);
  if (testInfo.project.name !== 'phone') {
    // A desktop table has room for the figures: the name scrolls with them.
    await expect(row(page, 'Hades').locator('td', { hasText: 'Hades' }).first()).toHaveCSS('position', 'static');
    // Pinned or not, the name cell is unstriped like the rest of its row.
    const backgrounds = await page
      .locator('.dt-td.dt-pinned')
      .evaluateAll((cells) => cells.map((c) => getComputedStyle(c).backgroundColor));
    expect(new Set(backgrounds).size).toBe(1);
    return;
  }
  const wrap = page.locator('.dt-table-wrap');
  await wrap.evaluate((el) => (el.scrollLeft = 400));
  const wrapLeft = (await visibleBox(wrap)).x;
  for (const name of ['Hades', "Don't Starve Together"]) {
    const cell = row(page, name).locator('td', { hasText: name }).first();
    expect(Math.round((await visibleBox(cell)).x), name).toBe(Math.round(wrapLeft));
  }
});

test('B1 edge: a pick-and-mix bundle prices the selected games', { tag: '@any-width' }, async ({ page }) => {
  await asPlayer(page, ALICE);
  await page.goto('/bundles');
  await expect(page.getByRole('cell', { name: '1 for $2.00' })).toBeVisible();
  await page.getByRole('cell', { name: 'Test Build Your Own Bundle' }).click();
  await expect(rows(page)).toHaveCount(5);
  // USD-only on a EUR region, so each price carries its estimate, as in the bundle list.
  await expect(page.locator(':is(.chip--label-tier, .chip--filter-tier)')).toHaveText([
    /^1 for \$2\.00 \(≈ €[\d.]+\)$/,
    /^3 for \$3\.50 \(≈ €/,
  ]);
  // Grouped by what to pick first, the rate (the same on every row) left to the hero and the selection.
  await expect(page.locator('thead th').filter({ hasText: /^Per pick/ })).toHaveCount(0);
  // Alice owns all but Don't Starve Together (Hades, owned and wishlisted, goes with the owned).
  await expect(groupRows(page)).toHaveText([/Not Owned/, /Owned/]);
  await expect(rows(page).first()).toContainText("Don't Starve Together");

  await row(page, 'Portal 2').getByRole('checkbox').check();
  await expect(page.locator('.selection-pick-total')).toHaveText(/^\$2\.00 \(≈ €[\d.]+\)$/);
  await expect(page.locator('.selection-pick-detail')).toHaveText('1 pick · 1-game tier');
  // Alice owns Portal 2: a pick that saves nothing.
  await expect(page.locator('.selection-pick-savings')).toHaveText(/^.+ more$/);
  await expect(page.locator('.selection-pick-owned')).toHaveText('1 you own · not in the saving');
  // A pick marked Finished adds nothing either; a package counts once every game in it is known.
  await row(page, 'Portal 2').getByRole('checkbox').uncheck();
  await row(page, "Don't Starve Together").getByRole('checkbox').check();
  await expect(page.locator('.selection-pick-owned')).toHaveCount(0);
  await markStatus(page, "Don't Starve Together", 'Finished');
  await expect(page.locator('.selection-pick-owned')).toHaveText('1 finished or abandoned · not in the saving');
  await row(page, 'Portal 2').getByRole('checkbox').check();
  await expect(page.locator('.selection-pick-owned')).toHaveText(
    '1 you own · 1 finished or abandoned · not in the saving',
  );
  await row(page, "Don't Starve Together").getByRole('checkbox').uncheck();
  // Two picks cost what Fanatical charges for two; the 3-game tier, cheaper in all, is only a hint.
  await row(page, 'Hades').getByRole('checkbox').check();
  await expect(page.locator('.selection-pick-total')).toHaveText(/^\$4\.00 \(≈ €/);
  await expect(page.locator('.selection-pick-detail')).toHaveText('2 picks · $2.00/game · 1 more: $3.50 in all');
  await expect(page.locator('.chip--status-tier')).toHaveText(/^1 for \$2\.00/);
  // The saving, in USD like the rate, carries its estimate too.
  await expect(page.locator('.selection-pick-savings')).toHaveText(/\$[\d.]+ \(≈ €[\d.]+\)/);

  // A package's two rows are one pick, ticked and unticked together.
  const pack = rows(page).filter({ hasText: 'package · 2 games' });
  await expect(pack).toHaveText([/Don't Starve Together/, /Hollow Knight/]);
  await pack.nth(0).getByRole('checkbox').check();
  await expect(pack.nth(1).getByRole('checkbox')).toBeChecked();
  await expect(page.locator('.selection-pick-detail')).toHaveText('3 picks · 3-game tier');
  await shot(page, 'pick-and-mix-package-selected');

  // Buying carries the picks, by Fanatical's names, on ITAD's link.
  const buy = page.getByRole('link', { name: 'Buy 3 on Fanatical ↗' });
  const href = new URL((await buy.getAttribute('href')) ?? '');
  expect(href.origin + href.pathname).toBe('https://example.invalid/bundle');
  expect(JSON.parse(href.searchParams.get('scg') ?? '')).toEqual(['Test Survival Pack', 'Portal 2', 'Hades']); // in table order
  await expect(page.getByRole('link', { name: 'Add to Fanatical' })).toHaveAttribute('href', /^javascript:/);
  await row(page, 'Terraria').getByRole('checkbox').check();
  await expect(page.locator('.selection-fanatical-by-hand')).toHaveText('1 to pick by hand');
  await expect(page.getByRole('link', { name: 'Buy 4 on Fanatical ↗' })).toBeVisible();
  await row(page, 'Terraria').getByRole('checkbox').uncheck();

  await pack.nth(1).getByRole('checkbox').uncheck();
  await expect(pack.nth(0).getByRole('checkbox')).not.toBeChecked();

  // A game's panel gives the bundle's best rate rather than "Varies".
  await page.goto('/lists/owned?game=620');
  await expect(page.locator('.panel-bundle').filter({ hasText: 'Test Build Your Own Bundle' })).toContainText(
    /from \$1\.17\/game \(≈ €[\d.]+\)/,
  );
});

test('B1 edge: picking a region reloads Bundles in it', { tag: '@any-width' }, async ({ page }) => {
  await page.goto('/bundles');
  await expect(rows(page).first()).toBeVisible();
  const asked = page.waitForRequest(/\/api\/bundles\?.*country=US/);
  await page.getByLabel('Preferences').click();
  await page.locator('#nav-region-select').selectOption({ label: 'United States (USD)' });
  await asked;
});

test(
  "B3 edge: a link's account, resolving after the bundle loaded, re-marks what it owns",
  { tag: '@any-width' },
  async ({ page }) => {
    await asPlayer(page, ALICE);
    // Bob's resolve lands after the bundle has been marked with Alice's library.
    await page.route('**/api/common-games', async (route) => {
      if (route.request().postData()?.includes('bob')) await new Promise((resolve) => setTimeout(resolve, 800));
      await route.fallback();
    });
    await page.goto(`/lists/bundle/${BUNDLE.id}?u=bob&game=728880`);
    await expect(row(page, 'Overcooked! 2').locator('.status-mark.owned')).toBeVisible();
    await expect(row(page, 'Hades').locator('.status-mark.owned')).toHaveCount(0);
    await expect(page.locator('#game-panel .chip--status-owner.owned')).toBeVisible();
    await expect(page.getByRole('link', { name: 'What does this add?' })).toHaveAttribute(
      'href',
      new RegExp(BOB.steamid),
    );
  },
);

test('B1 edge: with no ITAD key, Bundles says why it is empty', { tag: '@any-width' }, async ({ page }) => {
  await mockApi(page, { states: ['no-itad'] }); // registered last, so it answers first
  await asPlayer(page, ALICE);
  await page.goto('/bundles');
  await expect(page.getByRole('main')).toContainText("Bundles and prices aren't available on this instance");
  await expect(page.getByRole('main')).not.toContainText(/ITAD_API_KEY|Error:/);
});

test(
  'O1 edge: with no ITAD key, Bundles is one card saying how to turn it on, not an empty table',
  { tag: '@any-width' },
  async ({ page }) => {
    await mockApi(page, { states: ['no-itad'] }); // registered last, so it answers first
    await asPlayer(page, ALICE);
    await page.goto('/bundles');
    const card = page.locator('.list-hero');
    await expect(card).toContainText('IsThereAnyDeal API key');
    await expect(card.locator('.list-stat')).toHaveCount(0);
    await expect(page.getByLabel('Include expired')).toHaveCount(0);
    await expect(page.locator('.table-container')).toHaveCount(0);
  },
);

test(
  'O1 edge: once the instance is known to have no ITAD key, Bundles opens on its card without asking ITAD',
  { tag: '@any-width' },
  async ({ page }) => {
    await mockApi(page, { states: ['no-itad'] }); // registered last, so it answers first
    await asPlayer(page, ALICE);
    await page.goto('/lists/wishlist');
    await expect(page.getByRole('main')).toContainText("Prices aren't available on this instance");
    await page.route('**/api/bundles?*', () => {}); // never answers: the card can't wait on its 503
    await page.getByRole('navigation', { name: 'Main', exact: true }).getByRole('link', { name: 'Bundles' }).click();
    await expect(page.locator('.list-hero')).toContainText('IsThereAnyDeal API key');
    await expect(page.getByLabel('Include expired')).toHaveCount(0);
    await expect(page.locator('.table-container')).toHaveCount(0);
  },
);

test(
  'B1 edge: stepping onto the last bundle keeps focus on › Next bundle, marked unavailable',
  { tag: '@any-width' },
  async ({ page }) => {
    await asPlayer(page, ALICE);
    await page.goto('/bundles');
    await page.getByRole('cell', { name: BUNDLE.title }).click();
    const next = page.getByRole('link', { name: 'Next bundle' });
    await expect(next).toHaveAttribute('href', `/lists/bundle/${PICK_BUNDLE.id}`);
    await next.focus();
    await next.press('Enter');
    await expect(page).toHaveURL(new RegExp(`/lists/bundle/${PICK_BUNDLE.id}(\\?|$)`));
    await expect(next).toHaveAttribute('aria-disabled', 'true');
    await expect(next).not.toHaveAttribute('href');
    await expect(next).toBeFocused();
    await next.press('Enter');
    await expect(page).toHaveURL(new RegExp(`/lists/bundle/${PICK_BUNDLE.id}(\\?|$)`));
  },
);

test(
  'B1 edge: a deep-linked bundle with no browsed list around it disables ‹/› outright',
  { tag: '@any-width' },
  async ({ page }) => {
    await asPlayer(page, ALICE);
    await page.goto(`/lists/bundle/${BUNDLE.id}`);
    await expect(page.getByRole('heading', { level: 1, name: BUNDLE.title })).toBeVisible();
    // Out of the Tab order too: no dead Tab stops.
    for (const name of ['Previous bundle', 'Next bundle']) {
      const link = page.getByRole('link', { name });
      await expect(link).toHaveAttribute('aria-disabled', 'true');
      await expect(link).not.toHaveAttribute('href');
      await expect(link).not.toHaveAttribute('tabindex');
    }
  },
);

test(
  "B1 edge: a failed ‹/› step doesn't pull focus back to it on a later load",
  { tag: '@any-width' },
  async ({ page }) => {
    await asPlayer(page, ALICE);
    await page.route(`**/api/bundles/${PICK_BUNDLE.id}*`, (route) =>
      route.fulfill({ status: 502, json: { error: 'ITAD is down' } }),
    );
    await page.goto('/bundles');
    await page.getByRole('cell', { name: BUNDLE.title }).click();
    const hero = page.getByRole('heading', { level: 1, name: BUNDLE.title });
    await expect(hero).toBeVisible();
    const next = page.getByRole('link', { name: 'Next bundle' });
    await next.focus();
    await next.press('Enter');
    await expect(page.getByRole('main')).toContainText('ITAD is down');
    await page.goBack();
    await expect(hero).toBeVisible();
    await expect(next).not.toBeFocused();
  },
);

test(
  'B1 edge: games ITAD lists under the first tier only show the tier range',
  { tag: '@any-width' },
  async ({ page }) => {
    await mockApi(page, { states: ['untiered'] });
    await asPlayer(page, ALICE);
    await page.goto(`/lists/bundle/${BUNDLE.id}`);
    await expect(rows(page)).toHaveCount(4);
    // The pricier tier lists no games, so any of them may sit in it.
    await expect(groupRows(page)).toHaveText([/€5\.00–€12\.00 · which tier isn't listed/]);
    // The side panel's Price card says the same.
    await row(page, 'Overcooked! 2').getByText('Overcooked! 2').click();
    await expect(page.locator('#panel-body').getByTitle(/doesn't say which tier/)).toHaveText('€5.00–€12.00 tier');
  },
);

test(
  "B2 edge: another region's prices state their own age, not the previous region's",
  { tag: '@any-width' },
  async ({ page }) => {
    await asPlayer(page, ALICE);
    const threeDaysAgo = Date.now() - 3 * 86400_000;
    await patchJson(page, /\/api\/prices\?/, (body) => (body.fetchedAt = threeDaysAgo));
    await page.goto('/lists/wishlist');
    const prices = page.locator('.list-stat', { hasText: 'Prices' });
    await expect(prices).toContainText('3 days ago');

    await page.unroute(/\/api\/prices\?/);
    await page.getByTitle('Preferences').click();
    await page.locator('#nav-region-select').selectOption({ label: 'United States (USD)' });
    await expect(prices).toContainText('United States');
    await expect(prices).toContainText('just now');
  },
);

test(
  "B2 edge: a long wishlist's Prices age is its stalest chunk's, whatever the order",
  { tag: '@any-width' },
  async ({ page }) => {
    await asPlayer(page, ALICE);
    // 501 games: two price calls of up to 500, the first served from a 3-day-old cache, the second fresh.
    const items = Array.from({ length: 501 }, (_, i) => ({ appid: 900000 + i, priority: 0, dateAdded: '2026-01-01' }));
    await page.route(/\/api\/wishlist/, (route) => route.fulfill({ json: { items, players: [], fetchedAt: null } }));
    await page.route(/\/api\/game-details\/stream/, (route) =>
      route.fulfill({ contentType: 'text/event-stream', body: 'data: {"done":true}\n\n' }),
    );
    const ages = [Date.now() - 3 * 86400_000, null];
    await page.route(/\/api\/prices/, (route) =>
      route.fulfill({ json: { prices: {}, fetchedAt: ages.shift() ?? null } }),
    );
    let priceCalls = 0;
    const secondChunk = page.waitForResponse((res) => /\/api\/prices/.test(res.url()) && ++priceCalls === 2);
    await page.goto('/lists/wishlist');
    // Only the second chunk can get it wrong, so read the readout once it has landed, not before.
    await secondChunk;
    await page.evaluate(() => new Promise(requestAnimationFrame));
    expect(await page.locator('.list-stat', { hasText: 'Prices' }).textContent()).toContain('3 days ago');
  },
);

test(
  "B4 edge: a friend's empty wishlist says it may be private, where the table would be",
  { tag: '@any-width' },
  async ({ page }) => {
    await asPlayer(page, ALICE);
    await page.goto('/lists/wishlist?u=carol'); // Carol has no wishlist in the fixtures
    const empty = page.getByText("Carol's wishlist is empty, or private on Steam.");
    await expect(empty).toBeVisible();
    await expect(page.locator('.dt-toolbar')).toBeHidden();
  },
);

test('B2 edge: with no ITAD key, the Wishlist hides prices and says why', { tag: '@any-width' }, async ({ page }) => {
  await mockApi(page, { states: ['no-itad'] }); // registered last, so it answers first
  await asPlayer(page, ALICE);
  await page.goto('/lists/wishlist');
  await expect(rows(page)).toHaveCount(4);
  const unavailable = "Prices aren't available on this instance: it isn't connected to IsThereAnyDeal.";
  await expect(page.getByRole('main')).toContainText(unavailable);
  await expect(page.locator('thead th').filter({ hasText: /^Best Deal/ })).toHaveCount(0);
  await expect(page.locator('.list-stat-label').filter({ hasText: 'Prices' })).toHaveCount(0);
  await row(page, 'It Takes Two').getByText('It Takes Two').click();
  await expect(page.locator('#panel-section-price')).toContainText(unavailable);
  await expect(page.locator('.panel-bundles')).toHaveCount(0); // the line above already says why
});

test(
  "B2 edge: a health check that didn't answer doesn't hide the Wishlist's prices",
  { tag: '@any-width' },
  async ({ page }) => {
    await page.route('**/api/health', (route) => route.fulfill({ status: 502, json: { error: 'Bad gateway' } }));
    await asPlayer(page, ALICE);
    await page.goto('/lists/wishlist');
    await expect(rows(page)).toHaveCount(4);
    await expect(page.locator('thead th').filter({ hasText: /^Best Deal/ })).toHaveCount(1);
    await expect(page.getByRole('main')).not.toContainText("Prices aren't available on this instance");
  },
);

test("B1 edge: the Add-on column tells a bundle's add-ons from its base games", async ({ page }) => {
  await patchJson(page, new RegExp(`/api/bundles/${BUNDLE.id}(\\?|$)`), (body) => {
    body.bundle.tiers.at(-1).addon = true;
  });
  await asPlayer(page, ALICE);
  await page.goto(`/lists/bundle/${BUNDLE.id}`);
  await expect(rows(page)).toHaveCount(4);
  await page.getByRole('button', { name: 'Columns', exact: true }).click();
  await page
    .locator('.dt-dd')
    .getByRole('button', { name: /^Classification/ })
    .click();
  await page.locator('.dt-dd').getByRole('button', { name: 'Add-on' }).click();
  await page.keyboard.press('Escape');
  const pill = (name: string) => row(page, name).locator('.chip--label-neutral');
  await expect(pill('Overcooked! 2')).toHaveText('Add-on');
  await expect(pill('Portal 2')).toHaveText('Base');
});

test(
  'B2 edge: a game given away reads Free, and Free now narrows the wishlist to it while there is one',
  { tag: '@any-width' },
  async ({ page }) => {
    await asPlayer(page, ALICE);
    await mockApi(page, { states: ['giveaway'] });
    await page.goto('/lists/wishlist');
    const deal = (name: string) => row(page, name).locator('[data-col-key="bestDealPrice"]');
    await expect(deal('It Takes Two')).toHaveText('Free 🎁');
    await expect(deal('Apex Legends')).toHaveText('Free');
    const all = await rows(page).count();
    const tile = page.getByRole('button', { name: /^Free now/ });
    await expect(tile).toHaveAccessibleName(/^Free now 1\b/);
    await tile.click();
    await expect(tile).toHaveAttribute('aria-pressed', 'true');
    await expect(rows(page)).toHaveCount(1);
    await expect(rows(page)).toContainText('It Takes Two');
    // A look, not a layout: nothing to save.
    await expect(page.getByText('kept in this tab until you save or discard')).toHaveCount(0);
    await page.evaluate(() => {
      navigator.clipboard.writeText = async () => {};
    });
    await page.getByRole('button', { name: 'Share layout' }).click();
    await expect(page.getByRole('button', { name: 'Share layout' })).toHaveText('Copied, without Free now');
    await tile.click();
    await expect(rows(page)).toHaveCount(all);

    await row(page, 'It Takes Two').getByText('It Takes Two').click();
    await expect(page.locator('#game-panel .panel-price-line')).toHaveText(
      /^Free 🎁\s*giveaway.*Get at Epic Game Store ↗$/,
    );
    await page.keyboard.press('Escape');
    await expect(page.locator('#game-panel')).toBeHidden();

    // It ends: the tile goes, and its filter with it.
    await tile.click();
    await expect(rows(page)).toHaveCount(1);
    await mockApi(page);
    await page
      .getByRole('button', { name: /^Prices/ })
      .filter({ hasText: 'Updated' })
      .click();
    await expect(tile).toHaveCount(0);
    await expect(rows(page)).toHaveCount(all);
  },
);

const HOUR = 3600_000;
const setPageHidden = (page: Page, hidden: boolean) =>
  page.evaluate(
    (state) => {
      Object.defineProperty(document, 'visibilityState', { value: state, configurable: true });
      document.dispatchEvent(new Event('visibilitychange'));
    },
    hidden ? 'hidden' : 'visible',
  );

test(
  'B1 edge: /bundles left open follows the clock: countdowns, New and Ending soon, and at once when shown again',
  { tag: '@any-width' },
  async ({ page }) => {
    await page.clock.install();
    await asPlayer(page, ALICE);
    await page.goto('/bundles');
    const countdown = (title: string) => row(page, title).locator('.bundle-ends-rel');
    const tile = (name: string) => page.getByRole('button', { name: new RegExp(`^${name} \\d`) });
    await expect(countdown(PICK_BUNDLE.title)).toHaveText('⏳ in 19h');
    await expect(tile('New')).toHaveAccessibleName(/^New 2\b/);
    await expect(tile('Ending soon')).toHaveAccessibleName(/^Ending soon 1\b/);
    const asked: string[] = [];
    page.on('request', (r) => void (r.url().includes('/api/') && asked.push(r.url())));

    await page.clock.fastForward(HOUR);
    await expect(countdown(PICK_BUNDLE.title)).toHaveText('⏳ in 18h');
    await expect(page.getByRole('button', { name: /^Updated/ })).toContainText('1h ago');

    // Hidden, it stops; shown again, it catches up without waiting for the next minute.
    await setPageHidden(page, true);
    await page.clock.fastForward(8.5 * 24 * HOUR);
    await expect(countdown(PICK_BUNDLE.title)).toHaveText('⏳ in 18h');
    await setPageHidden(page, false);
    await expect(countdown(PICK_BUNDLE.title)).toHaveText('ended');
    await expect(countdown(BUNDLE.title)).toHaveText('⏳ in 1d');
    await expect(row(page, PICK_BUNDLE.title)).toHaveClass(/bundle-row--expired/);
    await expect(row(page, BUNDLE.title)).not.toHaveClass(/bundle-row--expired/);
    await expect(tile('New')).toHaveCount(0);
    await expect(tile('Ending soon')).toHaveAccessibleName(/^Ending soon 1\b/);
    expect(asked, 'recomputed from the loaded rows').toEqual([]);
  },
);

// The Bundles page's saved layout, over its clock columns.
const bundlesLayout = (page: Page, view: object) =>
  page.addInitScript((view) => {
    const key = 'steam.isonoe.net:prefs';
    const prefs = JSON.parse(localStorage.getItem(key)!);
    const value = { visibleCols: ['title', 'expiry', 'endsIn'], pageSize: 50, ...view };
    localStorage.setItem(key, JSON.stringify({ ...prefs, bundlesBrowseView: { value, updatedAt: 1 } }));
  }, view);

// Enough bundles to scroll the page, half in "This week", half in "Later"; the last goes from the first to "Within 48h" in the hour.
const MOVER = 'Ending soon';
const manyBundles = (page: Page) =>
  patchJson(page, /\/api\/bundles\?/, (body) => {
    const [bundle] = body.bundles;
    const ending = (id: number, title: string, hours: number) => ({
      ...bundle,
      id,
      title,
      expiry: new Date(new Date(bundle.publish).getTime() + (48 + hours) * HOUR).toISOString(),
    });
    body.bundles = [
      ...Array.from({ length: 40 }, (_, i) => ending(i + 1, `Staying ${i + 1}.`, i < 20 ? 100 : 400)),
      ending(99, MOVER, 48.5),
    ];
  });

// The page's scroller: `.app-scroll` on a wide screen, the document on a phone.
const pageScroll = (page: Page, to?: number) =>
  page.evaluate((to) => {
    const wide = matchMedia('(min-width: 769px)').matches;
    const el = wide ? document.querySelector('.app-scroll')! : document.scrollingElement!;
    if (to !== undefined) el.scrollTop = to;
    return el.scrollTop;
  }, to);

const BY_ENDS_IN = [{ key: 'endsIn', dir: 'asc' }];
const groupHeader = (page: Page, name: string) => groupRows(page).filter({ hasText: name }).locator('.dt-group-toggle');

for (const [what, grouped, focused, after] of [
  ['regroups the bundles, nothing focused', true, null, null],
  ['regroups the bundles, one that stays focused', true, (p: Page) => row(p, 'Staying 20.'), null],
  ['regroups the bundles, a group header focused', true, (p: Page) => groupHeader(p, 'This week'), null],
  [
    'moves the focused bundle into a collapsed group',
    true,
    (p: Page) => row(p, MOVER),
    (p: Page) => groupHeader(p, 'Within 48h'),
  ],
  ['reorders the bundles, the one that moves focused', false, (p: Page) => row(p, MOVER), null],
] as const)
  test(`B1 edge: a clock tick that ${what}, keeps the scroll and focus`, async ({ page }) => {
    await page.clock.install();
    await asPlayer(page, ALICE);
    await manyBundles(page);
    await bundlesLayout(page, { sorts: BY_ENDS_IN, ...(grouped && { groupBy: ['endsIn'] }) });
    await page.goto('/bundles');
    if (grouped) for (const name of ['This week', 'Later']) await groupHeader(page, name).click();
    await expect(rows(page)).toHaveCount(41);
    if (focused) await focused(page).focus();
    else await page.evaluate(() => (document.activeElement as HTMLElement).blur());
    expect(await pageScroll(page, 900)).toBe(900);

    await page.clock.fastForward(HOUR);
    if (grouped) await expect(groupRows(page)).toHaveText([/Within 48h/, /This week/, /Later/]);
    else await expect(rows(page).first()).toContainText(MOVER);
    await expect.poll(() => pageScroll(page)).toBe(900);
    await expect((after ?? focused)?.(page) ?? page.locator('body')).toBeFocused();
  });

test(
  "B1 edge: a clock tick that ends the focused group's last bundle leaves the focus in the table",
  { tag: '@any-width' },
  async ({ page }) => {
    await page.clock.install();
    await asPlayer(page, ALICE);
    await bundlesLayout(page, { groupBy: ['endsIn'], sorts: BY_ENDS_IN });
    await page.goto('/bundles');
    await expect(groupRows(page)).toHaveText([/Within 48h/, /Later/]);
    await groupHeader(page, 'Later').focus();
    // Shown again after 11 days: both bundles have ended, in one group.
    await page.clock.fastForward(11 * 24 * HOUR);
    await expect(groupRows(page)).toHaveText([/Ended/]);
    await expect(groupHeader(page, 'Ended')).toBeFocused();
  },
);

test('B1 edge: a clock tick that changes no bundle leaves the table alone', { tag: '@any-width' }, async ({ page }) => {
  await page.clock.install();
  await asPlayer(page, ALICE);
  await bundlesLayout(page, { sorts: BY_ENDS_IN });
  await page.goto('/bundles');
  await expect(rows(page)).toHaveText([new RegExp(PICK_BUNDLE.title), new RegExp(BUNDLE.title)]);
  // The end of the rows' arrival changes them too.
  await expect(page.locator('.dt-tr--arrive')).toHaveCount(0);
  await row(page, PICK_BUNDLE.title).focus();
  await page.evaluate(() => {
    const w = window as unknown as { tableChanges: number };
    w.tableChanges = 0;
    new MutationObserver((l) => (w.tableChanges += l.length)).observe(document.querySelector('.table-container')!, {
      subtree: true,
      childList: true,
      attributes: true,
      characterData: true,
    });
  });

  await page.clock.fastForward(60_000);
  await expect(page.getByRole('button', { name: /^Updated/ })).toContainText('1 min ago');
  expect(await page.evaluate(() => (window as unknown as { tableChanges: number }).tableChanges)).toBe(0);
  await expect(row(page, PICK_BUNDLE.title)).toBeFocused();
});

test.describe('with motion on', () => {
  test.use({ reducedMotion: 'no-preference' });

  test(
    'B1 edge: a hero count counts to its new value, the final value what is read out throughout',
    { tag: '@any-width' },
    async ({ page }) => {
      await asPlayer(page, ALICE);
      await page.goto('/bundles');
      const fresh = page.getByRole('button', { name: /^New \d/ });
      await expect(fresh).toHaveAccessibleName(/^New 2\b/);
      // Showing only the bundle ending soon leaves one of the two new ones. Read in the click's own
      // task: the count is over 400 ms later.
      const mid = await page.getByRole('button', { name: /^Ending soon \d/ }).evaluate((b: HTMLElement) => {
        b.click();
        const drawn = document.querySelector('.list-stat-count');
        return { drawn: drawn?.textContent, hidden: drawn?.ariaHidden, read: drawn?.nextElementSibling?.textContent };
      });
      expect(mid).toEqual({ drawn: '2', hidden: 'true', read: '1' });
      await expect(page.locator('.list-stat-count')).toHaveCount(0);
      await expect(fresh).toHaveAccessibleName(/^New 1\b/);
      await expect(fresh.locator('.list-stat-value')).toHaveText('1');
    },
  );
});

test('B5.1-2: PC Game Pass lists its Steam games for the region, and names the ones not on Steam', async ({ page }) => {
  await mockApi(page);
  await asPlayer(page, ALICE);
  await page.goto('/');
  const requested = page.waitForRequest((req) => /\/api\/game-pass\?country=[A-Z]{2}$/.test(req.url()));
  await page.getByRole('link', { name: 'PC Game Pass' }).click();
  await requested;
  await expect(rows(page)).toHaveCount(4);
  await expect(page.getByRole('button', { name: /Rank this list/ })).toBeVisible();
  await expect(page.getByRole('main')).toContainText(
    /PC Game Pass's catalog for .+\. Game Pass plays them through the Xbox app/,
  );
  await page.getByRole('button', { name: /2 more in PC Game Pass, not on Steam/ }).click();
  await expect(page.getByRole('link', { name: 'Xbox Exclusive Quest' })).toHaveAttribute(
    'href',
    'https://www.xbox.com/games/store/_/9NXBOXONLY01',
  );
  await expect(page.getByRole('link', { name: '9NUNNAMED002' })).toBeVisible();
});

test('B5.3: my wishlist ∩ PC Game Pass as a combined list', async ({ page }) => {
  await mockApi(page);
  await asPlayer(page, ALICE);
  await page.goto('/');
  await page.getByRole('button', { name: 'New combined list' }).click();
  const form = page.locator('.combine-form');
  await form.getByRole('combobox', { name: 'How to combine the sources' }).selectOption('intersect');
  await form.getByRole('checkbox', { name: 'Alice — Wishlist' }).check();
  await form.getByRole('checkbox', { name: 'PC Game Pass' }).check();
  await form.getByRole('button', { name: 'Create combined list' }).click();
  await expect(rows(page)).toHaveCount(2);
  await expect(page.locator('.list-formula')).toContainText('PC Game Pass');
  const forced = page.waitForRequest((req) => /\/api\/game-pass\?.*refresh=1/.test(req.url()));
  await page.getByRole('button', { name: /^Updated\b/ }).click();
  await forced;
});

test('B5 edge: the catalog down says so, and Updated retries it', { tag: '@any-width' }, async ({ page }) => {
  await mockApi(page, { states: ['upstream-down'] });
  await asPlayer(page, ALICE);
  await page.goto('/lists/game-pass');
  await expect(page.locator('.list-status')).toContainText("The PC Game Pass catalog didn't answer");
  await mockApi(page);
  const forced = page.waitForRequest((req) => /\/api\/game-pass\?.*refresh=1/.test(req.url()));
  await page.getByRole('button', { name: /^Updated\b/ }).click();
  await forced;
  await expect(rows(page)).toHaveCount(4);
});

test("B5 edge: a failed refresh keeps the catalog's games, note and games not on Steam", async ({ page }) => {
  await asPlayer(page, ALICE);
  await page.goto('/lists/game-pass');
  await expect(rows(page)).toHaveCount(4);
  await mockApi(page, { states: ['upstream-down'] });
  await page.getByRole('button', { name: /^Updated\b/ }).click();
  await expect(page.locator('.list-status')).toContainText("The PC Game Pass catalog didn't answer");
  await expect(rows(page)).toHaveCount(4);
  await expect(page.getByRole('link', { name: 'PC Game Pass on Xbox' })).toBeVisible();
  await expect(page.getByRole('button', { name: /more in PC Game Pass, not on Steam/ })).toBeVisible();
});

test(
  'B5 edge: without an IsThereAnyDeal key, PC Game Pass says why it is unavailable',
  { tag: '@any-width' },
  async ({ page }) => {
    await mockApi(page, { states: ['no-itad'] });
    await asPlayer(page, ALICE);
    await page.goto('/lists/game-pass');
    await expect(page.locator('.list-status')).toContainText(
      "PC Game Pass isn't available on this instance: it isn't connected to IsThereAnyDeal.",
    );
  },
);
