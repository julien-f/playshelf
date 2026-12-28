// The game panel (F1 and I2): its cards, hero, menus and what closes it. What every page's panel shares: panel-contract.spec.ts.
import type { Locator, Page } from '@playwright/test';
import { test, expect } from './test.ts';
import { DEMO_OF, mockApi, patchJson, svgImage } from './mockApi.ts';
import { asPlayer, cardButton, gate, openCard, visibleBox } from './state.ts';
import { row, rows } from './rows.ts';
import { ALICE, BOB, BUNDLE, PICK_BUNDLE } from './fixtures.ts';

test('F1 edge: Space presses a focused previous/next link, as it did the button', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name === 'phone', 'a keyboard path');
  await mockApi(page, { states: ['playable-trailers'] });
  await asPlayer(page, ALICE);
  await page.goto('/lists/owned?game=1145360');
  const title = page.locator('#panel-title');
  await expect(title).toHaveText('Hades');
  await page.locator('#panel-next').focus();
  await page.keyboard.press(' ');
  await expect(title).not.toHaveText('Hades');

  // Over a trailer, Space on the link steps instead of playing or pausing it.
  await page.goto('/lists/owned?game=1145360&shot=v1');
  const caption = page.locator('#screenshot-lightbox .lb-game-next');
  await expect(caption).toHaveAttribute('href', /game=\d+/);
  await caption.focus();
  await expect(caption).toBeFocused();
  await page.keyboard.press(' ');
  await expect(page).not.toHaveURL(/game=1145360/);

  await page.goto('/bundles');
  await page.getByRole('cell', { name: BUNDLE.title }).click();
  await page.getByRole('link', { name: 'Next bundle' }).focus();
  await page.keyboard.press(' ');
  await expect(page).toHaveURL(new RegExp(`/lists/bundle/${PICK_BUNDLE.id}(\\?|$)`));
});

for (const close of ['×', 'Esc', 'Back'] as const)
  test(
    `F1 edge: a game looked up from a page without a list closes back to that page (${close})`,
    { tag: '@any-width' },
    async ({ page }) => {
      await asPlayer(page, ALICE);
      await page.goto('/about');
      await page.goto('/');
      await page.getByPlaceholder('Look up any game…').fill('Hades');
      await page.locator('.game-search-result', { hasText: 'Hades' }).first().click();
      await expect(page).toHaveURL(/\/game\/1145360$/);
      await expect(page.locator('#panel-title')).toHaveText('Hades');
      if (close === '×') await page.getByRole('button', { name: 'Close', exact: true }).click();
      else if (close === 'Esc') await page.keyboard.press('Escape');
      else await page.goBack();
      await expect(page).toHaveURL(/\/$/);
      await expect(page.locator('.game-panel')).toBeHidden();
      // One step: the next Back leaves Home.
      await page.goBack();
      await expect(page).toHaveURL(/\/about$/);
    },
  );

// The list page's code already loaded, the game opens before the router has written its address.
test(
  'F1 edge: after a list was visited, a looked-up game still closes back to the page it came from',
  { tag: '@any-width' },
  async ({ page }) => {
    await asPlayer(page, ALICE);
    await page.goto('/lists/owned');
    await expect(rows(page)).toHaveCount(6);
    await page.getByRole('link', { name: 'Playshelf' }).click();
    await page.getByPlaceholder('Look up any game…').fill('Hades');
    await page.locator('.game-search-result', { hasText: 'Hades' }).first().click();
    await expect(page.locator('#panel-title')).toHaveText('Hades');
    await expect(page).toHaveURL(/\/game\/1145360$/);
    await page.keyboard.press('Escape');
    await expect(page).toHaveURL(/\/$/);
    await expect(page.locator('.game-panel')).toBeHidden();
    await page.goBack();
    await expect(page).toHaveURL(/\/lists\/owned$/);
  },
);

test(
  'F1 edge: the panel prices a game, and its bundles, in a newly picked region',
  { tag: '@any-width' },
  async ({ page }) => {
    await asPlayer(page, ALICE);
    await patchJson(page, '**/api/prices?country=US', (body) => {
      for (const info of Object.values<Record<string, { currency: string }>>(body.prices))
        for (const field of Object.values(info)) if (field && typeof field === 'object') field.currency = 'USD';
    });
    await page.goto('/lists/owned?game=892970');
    const amount = page.locator('#game-panel .panel-price-amount');
    await expect(amount).toContainText('€');
    await page.keyboard.press('Escape');
    await expect(page.locator('#game-panel')).toBeHidden();

    await page.getByLabel('Preferences').click();
    await page.locator('#nav-region-select').selectOption({ label: 'United States (USD)' });
    await page.keyboard.press('Escape');
    const bundlesAsked = page.waitForRequest(/\/api\/game-offers\/892970\?.*country=US/);
    await row(page, 'Valheim').getByText('Valheim').click();
    await expect(amount).toContainText('$');
    await bundlesAsked;
  },
);

test(
  "F1 edge: the Price card shows no bundles while the next game's are loading",
  { tag: '@any-width' },
  async ({ page }) => {
    await asPlayer(page, ALICE);
    await page.goto('/lists/owned?game=620');
    await expect(page.locator('.panel-bundle').first()).toBeVisible();
    const held = await gate(page, '**/api/game-offers/**');
    const asked = page.waitForRequest(/\/api\/game-offers\//);
    await page.getByRole('link', { name: 'Next game' }).click();
    await asked;
    await expect(page.locator('#panel-section-price')).toBeVisible();
    await expect(page.locator('.panel-bundles')).toHaveCount(0);
    held.release();
    await expect(page.locator('.panel-bundles')).toBeVisible();
  },
);

test(
  "F1 edge: the Price card lists the game's subscriptions above its bundles",
  { tag: '@any-width' },
  async ({ page }) => {
    await asPlayer(page, ALICE);
    await page.goto('/lists/owned?game=620');
    const lines = page.locator('.panel-bundles li');
    await expect(lines.nth(0)).toHaveText(/^\s*In Game Pass\s*leaves .+ \(in 5d\)$/);
    await expect(lines.nth(1)).toHaveText('In Ubisoft+ Classics');
    await expect(lines.nth(2)).toContainText('Test Co-op Pack');
    await expect(lines.nth(0).getByRole('link')).toHaveCount(0); // ITAD's Game Pass isn't our PC Game Pass list

    await page.route('**/api/game-offers/**', (route) => route.fulfill({ json: { bundles: [], subscriptions: null } }));
    await page.goto('/lists/owned?game=1145360');
    await expect(page.locator('.panel-bundles')).toHaveText(
      "Subscriptions: IsThereAnyDeal didn't answer.Not in any current bundle.",
    );
  },
);

test(
  "F1 edge: the Price card says when a game is in no bundle, and when ITAD didn't answer",
  { tag: '@any-width' },
  async ({ page }) => {
    await asPlayer(page, ALICE);
    await page.goto('/lists/owned?game=892970');
    await expect(page.locator('.panel-bundles')).toHaveText('Not in any current bundle.');

    await mockApi(page, { states: ['upstream-down'] }); // registered last, so it answers first
    await page.goto('/lists/owned?game=1145360');
    await expect(page.locator('.panel-bundles')).toHaveText("Bundles and subscriptions: IsThereAnyDeal didn't answer.");
  },
);

test(
  'F1 edge: the Price card lists the bundles a game was in, folded to one line, folded again on the next game',
  { tag: '@any-width' },
  async ({ page }) => {
    await asPlayer(page, ALICE);
    await page.goto('/lists/owned?game=620');
    const past = page.locator('.panel-past-bundles');
    await expect(past.locator('summary')).toHaveText(
      'In 12 past bundles, latest ended 2025-11-15 — you may hold a key',
    );
    await expect(past.locator('li').first()).toBeHidden();
    await past.locator('summary').click();
    const lines = past.locator('li');
    await expect(lines).toHaveCount(12);
    // By shop, the shop of the latest bundle first: Past Bundle 1, 4, 7, 10 are Humble's.
    await expect(past.locator('.panel-past-shop-name')).toHaveText(['Humble Bundle·Search your keys ↗', 'Fanatical']);
    await expect(lines.first()).toHaveText('Past Bundle 1·2025-11↗');
    await expect(lines.last()).toHaveText('Past Bundle 12·2024-12↗');
    await expect(lines.first().getByRole('link', { name: 'Past Bundle 1 on Humble Bundle' })).toHaveAttribute(
      'href',
      'https://shop.example/past-1',
    );
    const humble = past.getByRole('link', { name: 'Search your keys ↗' });
    await expect(humble).toHaveAttribute('href', 'https://www.humblebundle.com/home/keys');
    await expect(humble).toHaveAttribute('target', '_blank');

    await page.getByRole('link', { name: 'Next game' }).click();
    await expect(past.locator('summary')).toHaveText(/^In 1 past bundle,/); // Hades
    await expect(past).not.toHaveAttribute('open');
  },
);

test('F1 edge: a past bundle opens its games, found through the game it was opened from', async ({ page }) => {
  await asPlayer(page, ALICE);
  await page.goto('/lists/owned?game=620');
  const past = page.locator('.panel-past-bundles');
  await past.locator('summary').click();
  await past.getByRole('link', { name: 'Past Bundle 1', exact: true }).click();
  await expect(page).toHaveURL(/\/lists\/bundle\/9000\?from=620$/);
  await expect(page.getByRole('heading', { name: 'Past Bundle 1' })).toBeVisible();
});

test(
  'F1 edge: one past bundle reads in the singular, and only a Humble one offers the Humble keys link',
  { tag: '@any-width' },
  async ({ page }) => {
    await asPlayer(page, ALICE);
    await page.goto('/lists/owned?game=1145360');
    const past = page.locator('.panel-past-bundles');
    await expect(past.locator('summary')).toHaveText('In 1 past bundle, ended 2025-07-15 — you may hold a key');
    await past.locator('summary').click();
    await expect(past.locator('.panel-past-shop-name')).toHaveText('Unknown shop');
    await expect(past.locator('li')).toHaveText('Old Mystery Bundle·2025-07');
    await expect(past.getByRole('link', { name: /keys/ })).toHaveCount(0);

    await page.goto('/lists/owned?game=105600');
    await past.locator('summary').click();
    await expect(past.locator('li')).toHaveCount(2);
    await expect(past.getByRole('link', { name: /keys/ })).toHaveCount(0);
  },
);

test('F1 edge: a free demo shows as a neutral Demo label and a Try the Free Demo button', async ({ page }) => {
  await asPlayer(page, ALICE);
  await page.goto('/lists/wishlist');
  const pill = row(page, 'It Takes Two').locator('.chip--label-neutral');
  await expect(pill).toHaveText('Demo');
  await expect(pill).toHaveCSS('background-color', 'rgb(34, 44, 61)'); // a label's --line, not the accent
  await expect(row(page, 'Overcooked! 2').locator('.chip--label-neutral')).toHaveCount(0);
  await row(page, 'It Takes Two').getByText('It Takes Two').click();
  const demo = page.getByRole('link', { name: 'Try the Free Demo' });
  await expect(demo).toHaveAttribute('href', `https://store.steampowered.com/app/${DEMO_OF[1426210]}`);
  await expect(demo).not.toHaveClass(/btn-primary/);
});

test(
  'F1 edge: the Price card names its ★ and 🔥 records in visible text, not only in a tooltip',
  { tag: '@any-width' },
  async ({ page }) => {
    await asPlayer(page, ALICE);
    await page.goto('/lists/owned?game=892970');
    await expect(page.locator('.panel-price-line')).toContainText(/★\s*1-year low/);
    await expect(page.locator('.panel-price-low')).toHaveText(/^all-time low €\d+\.\d\d 🔥$/);
  },
);

test(
  "F1 edge: the Achievements card says when Steam didn't answer for rarity",
  { tag: '@any-width' },
  async ({ page }) => {
    await asPlayer(page, ALICE, { openCards: ['achievements'] });
    await page.goto('/lists/owned?game=1145360');
    const card = await openCard(page, 'Achievements');
    await expect(card).toContainText('71.5%');
    await expect(card).not.toContainText("Rarity: Steam didn't answer.");

    await mockApi(page, { states: ['upstream-down'] }); // registered last, so it answers first
    await page.reload();
    await expect(card).toContainText("Rarity: Steam didn't answer.");
  },
);

test("F1 edge: the panel doesn't link an upstream URL that isn't http(s)", { tag: '@any-width' }, async ({ page }) => {
  await asPlayer(page, ALICE);
  await page.goto('/lists/owned?game=892970');
  const metacritic = (await openCard(page, 'Rating')).locator('.panel-fig', { hasText: 'Metacritic' });
  await expect(metacritic).toContainText('85');
  await expect(metacritic.getByRole('link')).toHaveCount(0);
});

test(
  'F1 edge: the Rating tile gives the press scores Steam lacks, each linking its reviews; IsThereAnyDeal down is said',
  { tag: '@any-width' },
  async ({ page }) => {
    await asPlayer(page, ALICE);
    await page.goto('/lists/owned?game=1145360');
    const body = await openCard(page, 'Rating');
    const fig = (name: string) => body.locator('.panel-fig', { hasText: name });
    await expect(fig('Metacritic')).toContainText('9353 critics');
    await expect(fig('Metacritic').getByRole('link')).toHaveAttribute('href', /metacritic\.example/);
    await expect(fig('OpenCritic')).toContainText('94144 critics');
    await expect(fig('OpenCritic').getByRole('link')).toHaveAttribute('href', /opencritic\.example/);

    await expect(fig('Steam')).toContainText('250k reviews');
    await expect(fig('Steam').getByRole('link')).toHaveAttribute('href', /app\/1145360\/#app_reviews_hash/);

    await page.route('**/api/game-critics/**', (route) => route.fulfill({ status: 502, json: { error: 'down' } }));
    await page.reload();
    await expect(fig('OpenCritic')).toContainText("didn't answer");
  },
);

test('F1 edge: leaving a game while its ↻ runs never shows its press scores under the next one', async ({ page }) => {
  await asPlayer(page, ALICE);
  await page.goto('/lists/owned?game=1145360');
  const openCritic = (await openCard(page, 'Rating')).locator('.panel-fig', { hasText: 'OpenCritic' });
  await expect(openCritic).toContainText('94');
  const refresh = await gate(page, '**/api/game-details/1145360?refresh=1');
  const next = await gate(page, /\/api\/game-critics\/(?!1145360)/);
  await page.getByRole('button', { name: 'Refresh details' }).click();
  await refresh.requested;
  await page.locator('#panel-next').click();
  await next.requested;
  await expect(openCritic).toContainText('still loading');
  refresh.release();
  next.release();
  await expect(openCritic).toContainText('—');
});

test(
  "F1 edge: with Steam's reviews down, the Rating tile answers with the Metacritic score and its body says both",
  { tag: '@any-width' },
  async ({ page }) => {
    await mockApi(page, { states: ['upstream-down'] });
    await asPlayer(page, ALICE);
    await page.goto('/lists/owned?game=892970');
    await expect(cardButton(page, 'Rating')).toHaveAccessibleName('Rating, 85, Metacritic');
    const body = await openCard(page, 'Rating');
    await expect(body).toContainText("Steam reviews didn't answer");
    await expect(body.locator('.panel-fig', { hasText: 'Metacritic' })).toContainText('85');
    const steam = body.locator('.panel-fig', { hasText: 'Steam' });
    await expect(steam).toContainText("didn't answer");
    await expect(steam.getByRole('link')).toHaveAttribute('href', /app\/892970\//);
    await expect(body).not.toContainText('Weighted');
  },
);

test(
  "F1 edge: the Rating tile's body explains the weighted score only where it differs from Steam's",
  { tag: '@any-width' },
  async ({ page }) => {
    await asPlayer(page, ALICE);
    await page.goto('/lists/owned?game=3999990'); // 40 reviews
    const body = await openCard(page, 'Rating');
    await expect(body).toContainText("Weighted 83: Steam's 88% pulled toward 50%");

    await page.goto('/lists/owned?game=1145360'); // 250k
    await expect(body.locator('.panel-fig', { hasText: 'Steam' })).toContainText('98%');
    await expect(body).not.toContainText('Weighted');
  },
);

const TILES = ['Rating', 'Linux/Deck', 'To beat', 'Achievements'];

test("F1 edge: opening a tile, then its neighbour, or a tile's data arriving moves no tile", async ({ page }) => {
  await asPlayer(page, ALICE);
  const achievements = await gate(page, '**/api/achievements/**');
  await page.goto('/lists/owned?game=1145360');
  const boxes = () => Promise.all(TILES.map((title) => visibleBox(cardButton(page, title))));
  await expect(cardButton(page, 'Achievements')).toHaveAccessibleName('Achievements, loading');
  const loading = await boxes();
  achievements.release();
  await expect(cardButton(page, 'Achievements')).toHaveAccessibleName(/^Achievements, 1 \/ 2/);
  expect(await boxes()).toEqual(loading);

  const toBeat = await openCard(page, 'To beat');
  expect(await boxes()).toEqual(loading);
  const achievementsBody = await openCard(page, 'Achievements');
  expect(await boxes()).toEqual(loading);
  // Both in one drawer under the row, in tile order.
  const drawer = page.locator('.panel-drawer').first();
  await expect(drawer.locator('section')).toHaveCount(2);
  expect(await toBeat.evaluate((el) => el.nextElementSibling?.id)).toBe(await achievementsBody.getAttribute('id'));
  await expect(drawer.locator('section').first()).toHaveAccessibleName(/^To beat, /);
});

test('I2 edge: a panel tile opens and folds from the keyboard, focus staying on it', async ({ page }) => {
  await asPlayer(page, ALICE);
  await page.goto('/lists/owned?game=1145360');
  const rating = cardButton(page, 'Rating');
  await expect(rating).toHaveAttribute('aria-expanded', 'false');
  await rating.focus();
  await page.keyboard.press('Enter');
  await expect(rating).toHaveAttribute('aria-expanded', 'true');
  await expect(rating).toBeFocused();
  // Reading order: both tiles, then their drawer.
  await page.keyboard.press('Tab');
  await expect(cardButton(page, 'Linux/Deck')).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(page.locator(`[id="${await rating.getAttribute('aria-controls')}"] a`).first()).toBeFocused();
  await rating.focus();
  await page.keyboard.press(' ');
  await expect(rating).toHaveAttribute('aria-expanded', 'false');
  await expect(rating).toBeFocused();
  await expect(page.locator('.panel-drawer')).toHaveCount(0);
});

test("F1 edge: a tile with nothing to show says why, and doesn't open", { tag: '@any-width' }, async ({ page }) => {
  await asPlayer(page, ALICE);
  await page.goto('/lists/wishlist?game=3999990');
  const dlc = cardButton(page, 'DLC');
  await expect(dlc).toHaveAccessibleName('DLC, no DLC');
  await expect(dlc).toHaveAttribute('aria-disabled', 'true');
  await expect(dlc).not.toHaveAttribute('aria-expanded', /.*/);
  await expect(dlc).not.toHaveAttribute('aria-controls', /.*/);
  // Bundles are asked PANEL_SETTLE_MS after the panel opens and push the tile down ~90px as they land.
  await expect(page.locator('#game-panel .panel-bundles')).toBeVisible();
  // aria-disabled reads as not enabled to Playwright, not to a user, and force would also skip
  // the stable-and-hit check: the tile moves as data lands and can sit under the panel's foot nav.
  await dlc.evaluate((el) => el.scrollIntoView({ block: 'center' }));
  await expect
    .poll(() =>
      dlc.evaluate(
        (el) =>
          new Promise((done) => {
            const before = el.getBoundingClientRect();
            requestAnimationFrame(() => {
              const r = el.getBoundingClientRect();
              const hit = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
              done(r.x === before.x && r.y === before.y && !!hit && el.contains(hit));
            });
          }),
      ),
    )
    .toBe(true);
  await dlc.click({ force: true });
  await expect(dlc).toBeFocused();
  await expect(page.locator('.panel-drawer')).toHaveCount(0);
});

test(
  'F1 edge: Rating and To beat with nothing to show open on their link out alone',
  { tag: '@any-width' },
  async ({ page }) => {
    await asPlayer(page, ALICE);
    await page.goto('/game/3999992');
    for (const [title, reason, link, href] of [
      ['Rating', 'no rating', 'Steam reviews ↗', 'https://store.steampowered.com/app/3999992/#app_reviews_hash'],
      ['To beat', 'no times', 'HowLongToBeat ↗', 'https://howlongtobeat.com/?q=Someday%20Saga'],
    ]) {
      await expect(cardButton(page, title)).toHaveAccessibleName(`${title}, ${reason}`);
      const body = await openCard(page, title);
      await expect(body.getByRole('link', { name: link })).toHaveAttribute('href', href);
      await expect(body).toHaveText(`${title}${link}`); // its caps label, then only the link
    }
  },
);

test("F1 edge: a card whose line says it all doesn't open, even stored open", async ({ page }) => {
  await asPlayer(page, ALICE, { openCards: ['linux-deck', 'owned-by', 'about'] });
  await page.goto('/lists/wishlist?game=3999990');
  // Linux/Deck is ProtonDB's page, reports or not.
  const linux = cardButton(page, 'Linux/Deck');
  await expect(linux).toHaveAccessibleName('Linux/Deck, no reports');
  await expect(linux).toHaveAttribute('href', 'https://www.protondb.com/app/3999990');
  await page.goto('/lists/owned?game=1145360');
  await expect(cardButton(page, 'Owned by')).toHaveAccessibleName(/^Owned by, Alice, /);
  for (const title of ['Owned by', 'About']) {
    await expect(cardButton(page, title)).toHaveAttribute('aria-disabled', 'true');
    await expect(cardButton(page, title)).not.toHaveAttribute('aria-expanded', /.*/);
  }
  await expect(page.locator('.panel-drawer, #panel-card-about-body')).toHaveCount(0);
});

test('F1 edge: an opened card stays open on the next game, on its own page and after a reload', async ({ page }) => {
  await asPlayer(page, ALICE);
  await page.goto('/lists/owned?game=1145360');
  await openCard(page, 'To beat');
  await page.getByRole('link', { name: 'Next game' }).click();
  await expect(page.locator('#panel-title')).not.toHaveText('Hades');
  await expect(cardButton(page, 'To beat')).toHaveAttribute('aria-expanded', 'true');
  await expect(cardButton(page, 'Rating')).toHaveAttribute('aria-expanded', 'false');
  await page.goto('/game/1145360');
  await expect(cardButton(page, 'To beat')).toHaveAttribute('aria-expanded', 'true');
  await page.reload();
  await expect(cardButton(page, 'To beat')).toHaveAttribute('aria-expanded', 'true');
});

test("F1 edge: when the account's library doesn't answer, Owned by says so rather than not owned", async ({ page }) => {
  await asPlayer(page, ALICE);
  await page.route('**/api/common-games', (route) => route.fulfill({ status: 502, json: { error: 'mock: down' } }));
  await page.goto('/game/620');
  await expect(cardButton(page, 'Owned by')).toHaveAccessibleName("Owned by, didn't answer");
  await expect(await openCard(page, 'Owned by')).toContainText("Steam didn't answer.");
});

test('F1 edge: a folded DLC card asks for none of its DLC until opened', async ({ page }) => {
  await asPlayer(page, ALICE);
  const metaAsked: string[] = [];
  page.on('request', (req) => {
    if (/\/api\/game-meta\/9000\d\d$/.test(req.url())) metaAsked.push(req.url());
  });
  await page.clock.install();
  await page.goto('/lists/owned?game=1145360');
  await expect(cardButton(page, 'DLC')).toHaveAccessibleName(/^DLC, 25/);
  await page.clock.runFor(1000); // past the settle pause
  expect(metaAsked).toEqual([]);
  const body = await openCard(page, 'DLC');
  await page.clock.runFor(1000);
  await expect(body.locator('.panel-dlc-item').first()).toBeVisible();
  expect(metaAsked.length).toBeGreaterThan(0);
  // The coming-soon one sorts first once listed: it's past the first 20.
  await body.getByRole('button', { name: 'Show 5 more' }).click();
  await page.clock.runFor(1000);
  await expect(body.locator('.panel-dlc-name').first()).toHaveText('Expansion 25');
});

test('F1 edge: News answers with its latest post on its line, and a game without posts has no News card', async ({
  page,
}) => {
  await asPlayer(page, ALICE);
  await page.goto('/lists/owned?game=620');
  await expect(cardButton(page, 'News')).toHaveAccessibleName(/^News, \d{4}-\d\d-\d\d · Patch 1\.38 notes$/);
  await expect(await openCard(page, 'News')).toContainText('Anniversary update');
  await page.goto('/lists/owned?game=1145360');
  await expect(cardButton(page, 'About')).toBeVisible();
  await expect(cardButton(page, 'News')).toHaveCount(0);
});

test('F1 edge: News has no loading row: it shows once the news answers with posts', async ({ page }) => {
  await asPlayer(page, ALICE);
  const held = await gate(page, '**/api/game-news/620');
  await page.goto('/lists/owned?game=620');
  await held.requested;
  await expect(cardButton(page, 'About')).toBeVisible();
  await expect(cardButton(page, 'News')).toHaveCount(0);
  held.release();
  await expect(cardButton(page, 'News')).toHaveAccessibleName(/^News, \d{4}-\d\d-\d\d · Patch 1\.38 notes$/);
});

// News titled by its game, and by whether ↻ asked for it.
async function mockNews(page: Page): Promise<void> {
  await page.route(/\/api\/game-news\//, (route) => {
    const url = new URL(route.request().url());
    const title = `${url.search ? 'Refreshed' : 'Loaded'} ${url.pathname.split('/').pop()}`;
    return route.fulfill({
      json: { news: [{ title, url: 'https://example.com/', date: 1_700_000_000, feedLabel: '' }] },
    });
  });
}

for (const [what, url] of [
  ['first load', /\/api\/game-news\/620$/],
  ['↻', /\/api\/game-news\/620\?refresh=1$/],
] as const)
  test(
    `F1 edge: news landing after a step away from the game, on its ${what}, stays that game's`,
    { tag: '@any-width' },
    async ({ page }) => {
      await asPlayer(page, ALICE);
      await mockNews(page);
      const held = await gate(page, url);
      await page.goto('/lists/owned?game=620');
      const refresh = page.getByRole('button', { name: 'Refresh details' });
      if (what === '↻') {
        await expect(cardButton(page, 'News')).toHaveAccessibleName(/Loaded 620$/);
        await refresh.click();
      }
      await held.requested;
      await page.keyboard.press('ArrowDown');
      await expect(page.locator('#panel-title')).not.toHaveText('Portal 2');
      await expect(cardButton(page, 'News')).toHaveAccessibleName(/Loaded (?!620)\d+$/);
      const landed = page.waitForResponse(url);
      held.release();
      await (await landed).finished();
      await expect(refresh).toBeEnabled();
      await expect(cardButton(page, 'News')).toHaveAccessibleName(/Loaded (?!620)\d+$/);
      await page.keyboard.press('ArrowUp');
      await expect(page.locator('#panel-title')).toHaveText('Portal 2');
      await expect(cardButton(page, 'News')).toHaveAccessibleName(what === '↻' ? /Refreshed 620$/ : /Loaded 620$/);
    },
  );

test("F1 edge: ↻ over a first load still in flight shows ↻'s answer, whatever lands later", async ({ page }) => {
  await asPlayer(page, ALICE);
  await mockNews(page);
  const first = /\/api\/game-news\/620$/;
  const held = await gate(page, first);
  await page.goto('/lists/owned?game=620');
  await held.requested;
  await page.getByRole('button', { name: 'Refresh details' }).click();
  await expect(cardButton(page, 'News')).toHaveAccessibleName(/Refreshed 620$/);
  const landed = page.waitForResponse(first);
  held.release();
  await (await landed).finished();
  await expect(await openCard(page, 'News')).toContainText('Refreshed 620');
});

test('F1 edge: To beat says when HLTB has only the all-playstyles time', { tag: '@any-width' }, async ({ page }) => {
  await asPlayer(page, ALICE);
  await page.goto('/lists/wishlist?game=1172470');
  await expect(cardButton(page, 'To beat')).toHaveAccessibleName('To beat, 120 h, all playstyles');
});

test("F1 edge: Tags & details names each chip's kind, grouped under its kind's label", async ({ page }) => {
  await asPlayer(page, ALICE, { openCards: ['tags'] });
  await page.goto('/lists/owned?game=620');
  const chips = page.locator('.panel-tags').getByRole('button');
  await expect(chips.first()).toBeVisible();
  for (const name of ['Co-op, tag', 'Co-op, category'])
    await expect(page.locator('.panel-tags').getByRole('button', { name, exact: true })).toBeVisible();
  const names = await chips.evaluateAll((els) => els.map((el) => el.getAttribute('aria-label')));
  expect(new Set(names).size).toBe(names.length);
  await expect(page.locator('.panel-tag-group dt')).toHaveText(['Genres', 'Tags', 'Features']);
});

test('F1 edge: play modes show under the header, filter the list, and leave Features', async ({ page }) => {
  await asPlayer(page, ALICE, { openCards: ['tags'] });
  await page.goto('/lists/owned?game=620');
  const modes = page.getByRole('list', { name: 'Key features' });
  const coop = modes.getByRole('button', { name: 'Online Co-op, category', exact: true });
  await expect(modes.getByRole('button')).toHaveCount(1);
  await coop.click();
  await expect(coop).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('.panel-tags').getByRole('button', { name: 'Online Co-op, category' })).toHaveCount(0);
  await expect(page.locator('.panel-tags').getByRole('button', { name: 'Co-op, category', exact: true })).toBeVisible();
});

test('F1 edge: what a game lacks shows after its play modes, once its store page is in', async ({ page }) => {
  await asPlayer(page, ALICE);
  await page.goto('/lists/owned?game=620');
  const features = page.getByRole('list', { name: 'Key features' });
  await expect(features.getByRole('listitem')).toHaveText([
    'Online Co-op',
    'No single-player',
    'No controller support',
    'No Steam Cloud',
    'No Family Sharing',
  ]);
});

// A failed health check stops the panel before its price lookup, so each failure gets its own run.
for (const failing of ['health', 'prices']) {
  test(`F1 edge: the Price card says when ITAD didn't answer its ${failing} call, and the panel's Refresh details retries it`, async ({
    page,
  }) => {
    let down = true;
    await page.route(new RegExp(`/api/${failing}(\\?|$)`), (route) =>
      down ? route.fulfill({ status: 502, json: { error: 'IsThereAnyDeal request failed' } }) : route.fallback(),
    );
    await asPlayer(page, ALICE);
    await page.goto('/lists/owned?game=1145360');
    const card = page.locator('#panel-section-price');
    await expect(card).toContainText("IsThereAnyDeal didn't answer");
    await expect(card).not.toContainText('No pricing data available');

    down = false;
    await page.getByRole('button', { name: 'Refresh details' }).click();
    await expect(card).toContainText('Buy at Test Shop');
  });
}

test("F1 edge: a DLC's capsule that fails to load draws its initial, keeping its box", async ({ page }) => {
  await page.route('**/900001/capsule_231x87.jpg', (route) => route.fulfill(svgImage(231, 87)));
  await asPlayer(page, ALICE);
  await page.goto('/lists/owned?game=1145360');
  const card = await openCard(page, 'DLC');
  const capsule = (name: string) =>
    card.locator('.panel-dlc-item', { hasText: new RegExp(`^${name}$`) }).locator('.panel-dlc-capsule');
  await expect(capsule('Expansion 1')).toHaveJSProperty('tagName', 'IMG');
  await expect(capsule('Expansion 2')).toHaveAttribute('data-initial', 'E');
  expect(await visibleBox(capsule('Expansion 2'))).toMatchObject({ width: 80, height: 30 });
});

test("F1 edge: a loading video's ▶ stays put while the hero shimmers", async ({ page }) => {
  await asPlayer(page, ALICE);
  await page.goto('/lists/owned?game=1145360');
  await expect(page.locator('#panel-title')).toHaveText('Hades');
  // The hero as it stands while a trailer's poster loads.
  const pseudo = await page.locator('#panel-hero .panel-hero-main').evaluate((el) => {
    el.classList.add('is-video', 'panel-hero-main--loading');
    const style = (which: string) => {
      const s = getComputedStyle(el, which);
      return { content: s.content, animation: s.animationName };
    };
    return { before: style('::before'), after: style('::after') };
  });
  expect(pseudo.before).toEqual({ content: '"▶"', animation: 'none' });
  expect(pseudo.after.animation).toBe('shimmer');
});

test(
  'F1 edge: DLC entries streamed in stay put, not redrawn, once the rest arrive',
  { tag: '@any-width' },
  async ({ page }) => {
    const held = await gate(page, '**/api/game-meta/900020');
    await asPlayer(page, ALICE);
    await page.goto('/lists/owned?game=1145360');
    const card = await openCard(page, 'DLC');
    await expect(card.getByText('Loading 1 more…')).toBeVisible();
    const order = () => card.locator('.panel-dlc-name').allTextContents();
    const before = await order();
    await card
      .locator('.panel-dlc-item')
      .evaluateAll((items) => items.forEach((el) => el.setAttribute('data-seen', '')));
    held.release();
    await expect(card.getByText('Loading 1 more…')).toHaveCount(0);
    await expect(card.locator('.panel-dlc-item')).toHaveCount(20);
    // Every entry already on screen is the same element, in the same order: no remount, no reload of its capsule.
    await expect(card.locator('.panel-dlc-item[data-seen]')).toHaveCount(19);
    expect((await order()).filter((name) => before.includes(name))).toEqual(before);
  },
);

test(
  'F1 edge: the DLC card lists 20 entries from store metadata, then more on request',
  { tag: '@any-width' },
  async ({ page }) => {
    const requested: string[] = [];
    page.on('request', (req) => {
      if (/\/api\/game-(details|meta)\/9000\d\d/.test(req.url())) requested.push(new URL(req.url()).pathname);
    });
    await asPlayer(page, ALICE);
    await page.goto('/lists/owned?game=1145360');
    const card = await openCard(page, 'DLC');
    await expect(card.locator('.panel-dlc-item')).toHaveCount(20);
    expect(requested.every((p) => p.startsWith('/api/game-meta/'))).toBe(true);
    expect(requested).toHaveLength(20);

    await card.getByRole('button', { name: 'Show 5 more' }).click();
    await expect(card.locator('.panel-dlc-item')).toHaveCount(25);
    await expect(card.getByRole('button', { name: /Show \d+ more/ })).toHaveCount(0);
    expect(requested).toHaveLength(25);
  },
);

test('F1 edge: the panel closes from its Close button after scrolling it', async ({ page }) => {
  await asPlayer(page, ALICE);
  await page.goto('/lists/owned');
  await row(page, 'Hades').getByText('Hades').click();
  await expect(page.locator('#panel-title')).toHaveText('Hades');
  await page.locator('#panel-body').evaluate((el) => el.scrollTo(0, 400));
  await page.getByRole('button', { name: 'Close', exact: true }).click();
  await expect(page.locator('#game-panel')).toBeHidden();
});

test("F1 edge: the panel's hero never shows the previous item while the next one loads", async ({ page }) => {
  await mockApi(page, { states: ['slow-media'] });
  await asPlayer(page, ALICE);
  await page.goto('/lists/owned?game=1145360');
  const main = page.locator('#panel-hero .panel-hero-main');
  const img = main.locator('.panel-hero-img');
  await expect(img).not.toHaveClass(/loading/); // the cover, loaded
  await page.getByRole('button', { name: 'Next', exact: true }).click();
  await page.getByRole('button', { name: 'Next', exact: true }).click();
  // Screenshot 1's full image is on its way: the cover/trailer is hidden, its thumbnail stands in.
  await expect(img).toHaveAttribute('src', /Screenshot%201\.svg\?full/);
  await expect(img).toHaveClass(/loading/);
  await expect(img).toHaveCSS('opacity', '0');
  await expect(main).toHaveAttribute('style', /Screenshot%201\.svg\?thumb/);
  await expect(img).not.toHaveClass(/loading/);

  // Another game: its title doesn't sit over this game's picture.
  await page.getByRole('link', { name: 'Next game' }).click();
  await expect(page.locator('#panel-title')).not.toHaveText('Hades');
  await expect(img).toHaveCSS('opacity', '0');
  await expect(img).not.toHaveClass(/loading/);
  await expect(img).toHaveCSS('opacity', '1');
});

test("F1 edge: a broken hero cover shows the row's capsule, not the browser's broken image", async ({ page }) => {
  await page.route('**/steam/apps/1145360/header.jpg', (route) => route.fulfill({ status: 404 }));
  await page.route('**/capsule_231x87.jpg', (route) => route.fulfill(svgImage(231, 87, '#d22')));
  await asPlayer(page, ALICE);
  await page.goto('/lists/owned?game=1145360');
  const main = page.locator('#panel-hero .panel-hero-main');
  await expect(main.locator('.panel-hero-img')).toHaveClass(/panel-hero-img--broken/);
  await expect(main.locator('.panel-hero-img')).toBeHidden();
  await expect(main.locator('.panel-hero-fallback-img')).toHaveAttribute('src', /capsule_231x87\.jpg/);
  await expect(main.locator('.panel-hero-fallback-img')).toBeVisible();
});

test("F1 edge: a broken hero cover whose capsule fails too shows the game's name", async ({ page }) => {
  await page.route('**/steamstatic.com/**', (route) => route.fulfill({ status: 404 }));
  await asPlayer(page, ALICE);
  await page.goto('/lists/owned?game=1145360');
  const main = page.locator('#panel-hero .panel-hero-main');
  await expect(main.locator('.panel-hero-img')).toHaveClass(/panel-hero-img--broken/);
  await expect(main.locator('.panel-hero-img')).toBeHidden();
  await expect(main.locator('.panel-hero-fallback-img')).toHaveCount(0);
  await expect(main.locator('.panel-hero-fallback')).toHaveText('Hades');
  await expect(main.locator('.panel-hero-fallback')).toBeVisible();
});

test(
  "F1 edge: a game's name in a table links to it: a plain click opens it in place, a Ctrl/⌘-click in a new tab",
  { tag: '@any-width' },
  async ({ page, context }) => {
    await asPlayer(page, ALICE);
    await page.goto('/lists/owned');
    const link = row(page, 'Hades').getByRole('link', { name: 'Hades' });
    await expect(link).toHaveAttribute('href', '/lists/owned?game=1145360');
    const popup = context.waitForEvent('page');
    await link.click({ modifiers: ['ControlOrMeta'] });
    await expect((await popup).url()).toMatch(/\/lists\/owned\?game=1145360$/);
    await expect(page.locator('#game-panel')).toBeHidden();
    await link.click();
    await expect(page.locator('#game-panel')).toBeVisible();
    await expect(page).toHaveURL(/\/lists\/owned\?game=1145360$/);
    // Recently Looked Up names its game in the path.
    await page.goto('/game/1145360');
    await expect(row(page, 'Hades').getByRole('link', { name: 'Hades' })).toHaveAttribute('href', '/game/1145360');
  },
);

test(
  'F1 edge: the game steppers and Open in lightbox are links to where they lead, stepping in place on a plain click',
  { tag: '@any-width' },
  async ({ page, context }) => {
    await asPlayer(page, ALICE);
    await page.goto('/lists/owned?game=1145360');
    const panel = page.locator('#game-panel');
    const next = panel.getByRole('link', { name: 'Next game' });
    await expect(next).toHaveAttribute('href', /^\/lists\/owned\?game=\d+$/);
    const target = (await next.getAttribute('href'))!;
    expect(target).not.toBe('/lists/owned?game=1145360');
    await expect(panel.getByRole('link', { name: 'Previous game' })).toHaveAttribute(
      'href',
      /^\/lists\/owned\?game=\d+$/,
    );
    const popup = context.waitForEvent('page');
    await next.click({ modifiers: ['ControlOrMeta'] });
    expect((await popup).url()).toMatch(new RegExp(`${target.replace('?', '\\?')}$`));
    await expect(page).toHaveURL(/\/lists\/owned\?game=1145360$/);
    const open = panel.getByRole('link', { name: 'Open in lightbox' });
    await expect(open).toHaveAttribute('href', '/lists/owned?game=1145360&shot=banner');
    await open.click();
    await expect(page).toHaveURL(/\/lists\/owned\?game=1145360&shot=banner$/);
    const lbNext = page.locator('#screenshot-lightbox').getByRole('link', { name: 'Next game' });
    await expect(lbNext).toHaveAttribute('href', target);
    await lbNext.click();
    await expect(page).toHaveURL(new RegExp(`${target.replace('?', '\\?')}(&|$)`));
    await expect(page.locator('#screenshot-lightbox')).toHaveAttribute('open');
  },
);

test(
  'F1 edge: Back from a page the game panel linked to reopens that game',
  { tag: '@any-width' },
  async ({ page }) => {
    await asPlayer(page, ALICE);
    await page.goto('/about');
    await page.goto('/lists/owned');
    await row(page, 'Hades').getByText('Hades').click();
    await page.locator('#game-panel').getByText('Test Co-op Pack').click();
    await expect(page).toHaveURL(/\/lists\/bundle\//);
    await page.goBack();
    await expect(page.locator('#panel-title')).toHaveText('Hades');
    await page.goBack();
    await expect(page.locator('#game-panel')).toBeHidden();
    await page.goBack();
    await expect(page).toHaveURL(/\/about$/);
  },
);

test(
  "F1 edge: the panel's More actions menu holds what the action row leaves out, and Esc closes it before the game",
  { tag: '@any-width' },
  async ({ page }) => {
    await asPlayer(page, ALICE);
    await page.goto('/lists/owned?game=1145360');
    const more = page.getByRole('button', { name: 'More actions' });
    await more.click();
    const menu = page.locator('#panel-more-menu');
    await expect(menu.getByRole('link')).toHaveText(['IsThereAnyDeal ↗', 'Steam Workshop ↗', 'Official website ↗']);
    await expect(menu.getByRole('link', { name: 'Steam Workshop' })).toHaveAttribute(
      'href',
      'https://steamcommunity.com/app/1145360/workshop/',
    );
    await expect(more).toHaveAttribute('aria-expanded', 'true');
    await page.keyboard.press('Escape');
    await expect(menu).toBeHidden();
    await expect(page.locator('#panel-title')).toBeVisible();
    await expect(more).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(page.locator('#panel-title')).toBeHidden();
  },
);

test("F1 edge: the panel's More actions menu closes once focus leaves it", { tag: '@any-width' }, async ({ page }) => {
  await asPlayer(page, ALICE);
  await page.goto('/lists/owned?game=1145360');
  await page.getByRole('button', { name: 'More actions' }).click();
  const menu = page.locator('#panel-more-menu');
  await page.keyboard.press('Tab');
  await expect(menu.getByRole('link').first()).toBeFocused();
  await menu.getByRole('button', { name: 'Copy link to this game' }).focus(); // its last item
  await page.keyboard.press('Tab');
  await expect(menu).toBeHidden();
});

test('F1 edge: a click on More actions with focus in its menu closes it, and it stays closed', async ({ page }) => {
  await asPlayer(page, ALICE);
  await page.goto('/lists/owned?game=1145360');
  const more = page.getByRole('button', { name: 'More actions' });
  await more.click();
  const menu = page.locator('#panel-more-menu');
  await menu.getByRole('link').first().focus();
  await more.click();
  await expect(more).toHaveAttribute('aria-expanded', 'false');
  await expect(menu).toBeHidden();
});

test("F1 edge: the panel's picture opens the lightbox over an open More actions menu, which closes", async ({
  page,
}) => {
  await asPlayer(page, ALICE);
  await page.goto('/lists/owned?game=1145360');
  await page.getByRole('button', { name: 'More actions' }).click();
  const menu = page.locator('#panel-more-menu');
  await expect(menu).toBeVisible();
  await page.getByRole('link', { name: 'Open in lightbox' }).click();
  const lightbox = page.locator('#screenshot-lightbox');
  await expect(lightbox).toHaveAttribute('open', '');
  await expect(menu).toBeHidden();
  await page.keyboard.press('Escape');
  await expect(lightbox).toBeHidden();
  await expect(page.locator('#panel-title')).toBeVisible();
});

test("F1 edge: Esc goes to what's above the panel's More actions menu, and to nothing once the panel is gone", async ({
  page,
}) => {
  await asPlayer(page, ALICE);
  await page.goto('/lists/owned');
  await row(page, 'Hades').getByText('Hades').click();
  await page.getByRole('button', { name: 'More actions' }).click();
  await page.keyboard.press('?');
  const shortcuts = page.getByRole('dialog', { name: 'Keyboard shortcuts' });
  await expect(shortcuts).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(shortcuts).toBeHidden();

  await page.getByRole('button', { name: 'More actions' }).click();
  await page.goBack();
  await expect(page.locator('#game-panel')).toBeHidden();
  await page.keyboard.press('?');
  await expect(shortcuts).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(shortcuts).toBeHidden();
});

test(
  "I2 edge: the open game's row is exposed as current, not only coloured",
  { tag: '@any-width' },
  async ({ page }) => {
    await asPlayer(page, ALICE);
    await page.goto('/lists/owned?game=1145360');
    const current = page.locator('.dt-tr[aria-current="true"]');
    await expect(current).toHaveCount(1);
    await expect(current).toContainText('Hades');
    await page.getByRole('button', { name: 'Close', exact: true }).click();
    await expect(current).toHaveCount(0);
  },
);

test(
  'I2 edge: Esc closing the panel returns focus to the row it was showing',
  { tag: '@any-width' },
  async ({ page }) => {
    await asPlayer(page, ALICE);
    await page.goto('/lists/owned?game=1145360');
    await expect(page.locator('.game-panel')).toBeVisible();
    // The panel can open before the rows land, leaving ↓ nothing to step to.
    await expect(rows(page)).toHaveCount(6);
    await page.keyboard.press('ArrowDown');
    await expect(page).not.toHaveURL(/[?&]game=1145360\b/);
    const shown = new URL(page.url()).searchParams.get('game');
    await page.keyboard.press('Escape');
    await expect(page.locator('.game-panel')).toBeHidden();
    await expect(page.locator(`tr.dt-tr[data-row-key="${shown}"]`)).toBeFocused();
    await page.keyboard.press('ArrowDown');
    await expect(page.locator(`tr.dt-tr[data-row-key="${shown}"]`)).not.toBeFocused();
    await expect(page.locator('tr.dt-tr:focus')).toHaveCount(1);
  },
);

test("F1 edge: the panel's ground isn't sampled under the lightbox's game steps, only as it closes", async ({
  page,
}) => {
  await asPlayer(page, ALICE);
  const capsules: string[] = [];
  await page.route(/steamstatic\.com\/.*capsule/, (route) => {
    capsules.push(route.request().url());
    return route.fulfill(svgImage(231, 87, '#d22'));
  });
  await page.goto('/lists/owned?game=1145360&shot=s1');
  await expect(page.locator('.lb-caption-text')).toHaveText('Hades');
  await expect(page.locator('#game-panel')).toHaveAttribute('style', /--panel-tint/);
  capsules.length = 0;
  for (let i = 0; i < 3; i++) {
    const before = await page.locator('.lb-caption-text').textContent();
    await page.keyboard.press('ArrowDown');
    await expect(page.locator('.lb-caption-text')).not.toHaveText(before!);
  }
  expect(capsules).toEqual([]); // neither the tint nor the list scrolling to each game behind
  await page.keyboard.press('Escape');
  await expect(page.locator('#screenshot-lightbox')).toBeHidden();
  await expect(page.locator('#game-panel')).toHaveAttribute('style', /--panel-tint/);
});

test("I2 edge: the panel's ground takes a trace of the game's art, and stays neutral when the art can't be read", async ({
  page,
}) => {
  await asPlayer(page, ALICE);
  const panel = page.locator('.game-panel');
  // The mock's CDN is unreachable: no tint, the plain surface.
  await page.goto('/lists/owned?game=1145360');
  await expect(page.locator('#panel-title')).toHaveText('Hades');
  const neutral = await panel.evaluate((el) => getComputedStyle(el).backgroundColor);
  expect(await panel.evaluate((el) => el.style.getPropertyValue('--panel-tint'))).toBe('');
  // A red capsule: the ground turns faintly red, dark enough to keep its text's contrast.
  await page.route(/steamstatic\.com/, (route) => route.fulfill(svgImage(231, 87, '#d22')));
  await page.reload();
  await expect(panel).toHaveAttribute('style', /--panel-tint: oklch\(0\.17 0\.040 /);
  await expect(panel).not.toHaveCSS('background-color', neutral);
  await expect(page.locator('.panel-header-sticky')).toHaveCSS(
    'background-color',
    await panel.evaluate((el) => getComputedStyle(el).backgroundColor),
  );
});

// Counts the panel's sliding-out copies, and the ids they duplicate while there.
async function watchPanelGhosts(page: Page) {
  await page.evaluate(() => {
    const w = window as unknown as { ghosts: number; dupIds: number; ghostRefs: number };
    w.ghosts = 0;
    w.dupIds = 0;
    w.ghostRefs = 0;
    new MutationObserver((records) => {
      for (const r of records)
        for (const n of r.addedNodes)
          if ((n as Element).classList?.contains('panel-ghost')) {
            w.ghosts++;
            const ids = [...document.querySelectorAll('[id]')].map((e) => e.id);
            w.dupIds += ids.length - new Set(ids).size;
            w.ghostRefs += (n as Element).querySelectorAll('[aria-controls], [aria-labelledby]').length;
          }
    }).observe(document.body, { childList: true, subtree: true });
  });
  return () => page.evaluate(() => (window as unknown as { ghosts: number; dupIds: number }).ghosts);
}

// Clicks a section's toggle and reports, in that same task, its body's state.
// `to`: the height the slide ends at.
const toggleSectionNow = (toggle: Locator) =>
  toggle.evaluate((b: HTMLElement) => {
    b.click();
    const body = document.getElementById(b.getAttribute('aria-controls')!);
    const slot = body?.closest<HTMLElement>('.panel-drawer-slot, .panel-card-slot');
    const animations = slot?.getAnimations() ?? [];
    const to = (animations[0]?.effect as KeyframeEffect | undefined)?.getKeyframes().at(-1)?.height;
    return body && { animations: animations.length, inert: body.inert, to: parseFloat(String(to)) };
  });

test('I2 edge: under reduced motion, a section shuts at once and a closed panel leaves no sliding copy', async ({
  page,
}) => {
  await asPlayer(page, ALICE);
  await page.goto('/lists/owned?game=1145360');
  const toggle = cardButton(page, 'DLC');
  await toggle.click();
  await expect(page.locator('#panel-card-dlc-body')).toBeVisible();
  expect(await toggleSectionNow(toggle)).toBeNull();
  const ghosts = await watchPanelGhosts(page);
  await page.getByRole('button', { name: 'Close' }).click();
  await expect(page.locator('#panel-title')).toBeHidden();
  expect(await ghosts()).toBe(0);
});

test.describe('with motion on', () => {
  test.use({ reducedMotion: 'no-preference' });

  test(
    'I2 edge: a click slides a section open and shut, its body inert on the way out; a reopened game just shows it',
    { tag: '@any-width' },
    async ({ page }) => {
      await asPlayer(page, ALICE);
      await gate(page, '**/api/game-meta/**'); // a DLC landing after the click would grow the drawer past the slide's end
      await page.goto('/lists/owned?game=1145360');
      const toggle = cardButton(page, 'DLC');
      const body = page.locator('#panel-card-dlc-body');
      // Not the loading shimmer's endless loop, which can't be finished.
      const finishAll = () =>
        page.evaluate(() =>
          document.getAnimations().forEach((a) => a.effect?.getComputedTiming().endTime !== Infinity && a.finish()),
        );
      const opening = await toggleSectionNow(toggle);
      expect(opening).toMatchObject({ animations: 1, inert: false });
      await finishAll();
      await expect(body).toBeVisible();
      // Into an empty drawer, the slide still ends at the drawer's height, not 0.
      const slot = body.locator('xpath=ancestor::div[contains(@class, "-slot")][1]');
      expect(opening!.to).toBeGreaterThan(0);
      expect(opening!.to).toBeCloseTo(await slot.evaluate((el) => el.getBoundingClientRect().height), 0);
      expect(await toggleSectionNow(toggle)).toEqual({ animations: 1, inert: true, to: 0 });
      await finishAll();
      await expect(body).toHaveCount(0);
      await toggle.click();
      await finishAll();
      await page.getByRole('link', { name: 'Next game' }).click();
      await expect(page.locator('#panel-title')).not.toHaveText('Hades');
      await page.getByRole('link', { name: 'Previous game' }).click();
      await expect(page.locator('#panel-title')).toHaveText('Hades');
      await expect(body).toBeVisible();
      expect(await body.evaluate((b) => b.getAnimations().length)).toBe(0);
    },
  );

  test(
    'I2 edge: a closed panel slides out as a copy without ids, which then goes',
    { tag: '@any-width' },
    async ({ page }) => {
      await asPlayer(page, ALICE);
      await page.goto('/lists/owned?game=1145360');
      await expect(page.locator('#panel-title')).toHaveText('Hades');
      const ghosts = await watchPanelGhosts(page);
      await page.getByRole('button', { name: 'Close' }).click();
      await expect.poll(ghosts).toBe(1);
      expect(await page.evaluate(() => (window as unknown as { dupIds: number }).dupIds)).toBe(0);
      // Nor references to ids the live panel answers.
      expect(await page.evaluate(() => (window as unknown as { ghostRefs: number }).ghostRefs)).toBe(0);
      await expect(page.locator('.panel-ghost')).toHaveCount(0);
      await expect(page.locator('#panel-title')).toBeHidden();
      await expect(row(page, 'Hades')).toBeFocused();
    },
  );

  test('I2 edge: leaving the route closes the panel without a sliding copy', async ({ page }) => {
    await asPlayer(page, ALICE);
    await page.goto('/lists/owned?game=1145360');
    await expect(page.locator('#panel-title')).toHaveText('Hades');
    const ghosts = await watchPanelGhosts(page);
    // A DOM click: on a phone the panel covers the nav.
    await page.getByRole('link', { name: 'Home', exact: true }).evaluate((a: HTMLElement) => a.click());
    await expect(page).toHaveURL(/\/$/);
    await expect(page.locator('#panel-title')).toBeHidden();
    expect(await ghosts()).toBe(0);
  });

  test('I2 edge: on a phone, a swiped-away panel leaves no second, sliding copy', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'phone', 'touch only');
    await page.clock.install();
    await asPlayer(page, ALICE);
    await page.goto('/lists/owned?game=1145360');
    await expect(page.locator('#panel-title')).toHaveText('Hades');
    const ghosts = await watchPanelGhosts(page);
    // Synthetic events: Chromium holds back real touchmoves within its slop.
    await page.locator('#panel-title').evaluate((title) => {
      const y = title.getBoundingClientRect().top + 5;
      const fire = (type: string, x: number) => {
        const touch = new Touch({ identifier: 1, target: title, clientX: x, clientY: y });
        const touches = type === 'touchend' ? [] : [touch];
        title.dispatchEvent(
          new TouchEvent(type, { bubbles: true, cancelable: true, touches, changedTouches: [touch] }),
        );
      };
      fire('touchstart', 40);
      for (const x of [50, 100, 160, 220]) fire('touchmove', x);
      fire('touchend', 220);
    });
    await page.clock.runFor(500);
    await expect(page.locator('#panel-title')).toBeHidden();
    expect(await ghosts()).toBe(0);
  });

  for (const how of ['a click', 'Enter'])
    test(`I2 edge: a game opened from its row by ${how} takes focus on its title, and Back closes it`, async ({
      page,
    }) => {
      await asPlayer(page, ALICE);
      await page.goto('/lists/owned');
      await expect(rows(page)).toHaveCount(6);
      if (how === 'Enter') await row(page, 'Hades').press('Enter');
      else await row(page, 'Hades').getByText('Hades').click();
      await expect(page.locator('#panel-title')).toHaveText('Hades');
      await expect(page.locator('#panel-title')).toBeFocused();
      await expect(page.locator('.panel-hero-img')).toHaveCSS('opacity', '1');
      await expect(page.locator('.game-panel')).toHaveCSS('translate', 'none');
      await page.goBack();
      await expect(page.locator('.game-panel')).toBeHidden();
      await expect(page).not.toHaveURL(/[?&]game=/);
      await expect(row(page, 'Hades')).toBeFocused();
    });
});

test(
  'I2 edge: closing a game with no row returns focus to the row it was opened from',
  { tag: '@any-width' },
  async ({ page }) => {
    await asPlayer(page, ALICE);
    // The DLC hopped to has no fixture details; the store not answering is enough here.
    await page.route(/\/api\/game-details\/9000\d\d$/, (route) =>
      route.fulfill({ json: { appid: 900001, meta: null, failed: ['meta'] } }),
    );
    await page.goto('/lists/owned');
    await row(page, 'Hades').focus();
    await page.keyboard.press('Enter');
    await expect(page.locator('#panel-title')).toHaveText('Hades');
    const card = await openCard(page, 'DLC');
    await card.locator('.panel-dlc-item').first().click();
    await expect(page.locator('#panel-title')).not.toHaveText('Hades');
    await page.keyboard.press('Escape');
    await expect(page.locator('.game-panel')).toBeHidden();
    await expect(row(page, 'Hades')).toBeFocused();
  },
);

test('I2 edge: a game outside the list shows the age of its details', { tag: '@any-width' }, async ({ page }) => {
  await asPlayer(page, ALICE);
  await page.goto('/lists/owned?game=1426210');
  await expect(page.locator('#panel-title')).not.toBeEmpty();
  await expect(page.locator('.panel-refresh-age')).not.toBeEmpty();
});

test('I2 edge: a hidden achievement is revealed by Enter, and by Space, keeping focus on it', async ({ page }) => {
  await patchJson(page, '**/api/achievements/**', (body) => {
    for (const a of body.achievements) Object.assign(a, { hidden: true, achieved: false, unlocktime: null });
    body.unlocked = 0;
  });
  await asPlayer(page, ALICE);
  await page.goto('/lists/owned?game=1145360');
  const card = await openCard(page, 'Achievements');
  const hidden = card.getByRole('button', { name: /Hidden achievement/ });
  await expect(hidden).toHaveCount(2);
  await hidden.first().focus();
  await page.keyboard.press('Enter');
  await expect(card).toContainText('First steps');
  await expect(hidden).toHaveCount(1);
  // Focus stays on what was just revealed, so it's read out, not dropped to <body>.
  await expect(card.locator('.panel-achievement-row').filter({ hasText: 'First steps' })).toBeFocused();
  await hidden.focus();
  await page.keyboard.press(' ');
  await expect(card).toContainText('Completionist');
  await expect(hidden).toHaveCount(0);
  await expect(card.locator('.panel-achievement-row').filter({ hasText: 'Completionist' })).toBeFocused();
});

test("I2 edge: Enter or Space on the panel's hero opens the lightbox once", { tag: '@any-width' }, async ({ page }) => {
  await asPlayer(page, ALICE);
  await page.clock.install();
  await page.goto('/lists/owned?game=1145360');
  await expect(page.locator('#panel-title')).toHaveText('Hades');
  const entries = await page.evaluate(() => history.length);
  // A button takes Enter on keydown, Space on keyup: neither may also press the lightbox's Close.
  for (const key of ['Enter', ' ']) {
    await page.getByRole('link', { name: 'Open in lightbox' }).focus();
    await page.keyboard.press(key);
    await expect(page.locator('.lb-surface')).toBeFocused();
    await page.clock.runFor(200); // past a second activation's close
    await expect(page.locator('#screenshot-lightbox')).toHaveAttribute('open');
    expect(await page.evaluate(() => history.length)).toBe(entries + 1);
    await page.goBack();
    await expect(page.locator('#screenshot-lightbox')).not.toHaveAttribute('open');
    await expect(page.locator('#panel-title')).toHaveText('Hades');
  }
});

// ── My note (F5) ─────────────────────────────────────────────────────────────

const noteField = (page: Page) => page.getByRole('textbox', { name: 'My note' });
const noteCard = (page: Page) => page.locator('#game-panel').getByRole('region', { name: 'My note' });
const addNote = (page: Page) => page.getByRole('button', { name: 'Add a note' });

const hidePage = (page: Page) =>
  page.evaluate(() => {
    Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true });
    document.dispatchEvent(new Event('visibilitychange'));
  });

// The note on 620, as another tab writes it.
const writeNoteElsewhere = (page: Page, text: string) =>
  page.evaluate((text) => {
    const key = 'steam.isonoe.net:prefs';
    const oldValue = localStorage.getItem(key);
    const prefs = JSON.parse(oldValue!);
    prefs['note:620'] = { value: { text, name: 'Portal 2' }, updatedAt: Date.now() + 1000 };
    const newValue = JSON.stringify(prefs);
    localStorage.setItem(key, newValue);
    window.dispatchEvent(new StorageEvent('storage', { key, oldValue, newValue, storageArea: localStorage }));
  }, text);

test('F5.1-3: a note is added, kept over a reload, edited and deleted, its mark following it', async ({ page }) => {
  await asPlayer(page, ALICE);
  await page.goto('/lists/owned?game=620');
  await addNote(page).click();
  await expect(noteField(page)).toBeFocused();
  await expect(page.getByText('Kept in this browser only.')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Sign in with Steam' })).toHaveAttribute('href', '/auth/steam/login');
  await noteField(page).fill('Co-op with Bob\n<b>chapter 4</b>');
  await page.keyboard.press('Control+Enter');
  await expect(noteCard(page).getByText('<b>chapter 4</b>')).toBeVisible(); // as text, never HTML
  await expect(page.getByRole('button', { name: 'Edit note' })).toBeFocused();
  await expect(row(page, 'Portal 2').locator('.status-mark.noted')).toHaveAttribute('title', /Co-op with Bob/);
  await expect(page.locator('.status-mark.noted')).toHaveCount(1);

  await page.reload();
  await page.getByRole('button', { name: 'Edit note' }).click();
  await noteField(page).fill('Finished together');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(noteCard(page)).toContainText('Finished together');

  await page.getByRole('button', { name: 'Edit note' }).click();
  await noteField(page).fill('');
  await page.getByRole('button', { name: 'Delete note' }).click();
  await expect(addNote(page)).toBeFocused();
  await expect(page.locator('.status-mark.noted')).toHaveCount(0);
  await page.reload();
  await expect(addNote(page)).toBeVisible();
});

test('F5 edge: Esc or Cancel keeps the old note and the panel', async ({ page }) => {
  await asPlayer(page, ALICE, { notes: [{ appid: 620, text: 'Old' }] });
  await page.goto('/lists/owned?game=620');
  for (const leave of [
    () => page.keyboard.press('Escape'),
    () => page.getByRole('button', { name: 'Cancel', exact: true }).click(),
  ]) {
    await page.getByRole('button', { name: 'Edit note' }).click();
    await noteField(page).fill('New');
    await leave();
    await expect(noteField(page)).toHaveCount(0);
    await expect(noteCard(page)).toContainText('Old');
    await expect(page.getByRole('button', { name: 'Edit note' })).toBeFocused();
  }
});

test('F5 edge: a note is saved by a click or tap elsewhere, which still acts, by another game and by a close', async ({
  page,
}, testInfo) => {
  await asPlayer(page, ALICE);
  await page.goto('/lists/owned?game=620');
  await addNote(page).click();
  await noteField(page).fill('one\ntwo\nthree\nfour\nfive\nsix');
  const tile = cardButton(page, 'To beat');
  const wasOpen = await tile.getAttribute('aria-expanded');
  // A tap moves the focus after pointerup, a click before.
  await (testInfo.project.name === 'phone' ? tile.tap() : tile.click());
  await expect(tile).toHaveAttribute('aria-expanded', wasOpen === 'true' ? 'false' : 'true');
  await expect(noteField(page)).toHaveCount(0);
  await expect(noteCard(page)).toContainText('six');

  const title = page.locator('#panel-title');
  await page.locator('#panel-next').click();
  await expect(title).not.toHaveText('Portal 2');
  const next = await title.textContent();
  await addNote(page).click();
  await noteField(page).fill('Next one');
  await page.locator('#panel-prev').click();
  await expect(title).toHaveText('Portal 2');
  await expect(noteCard(page)).toContainText('six');
  await page.getByRole('button', { name: 'Edit note' }).click();
  await noteField(page).fill('Closing');
  await page.getByRole('button', { name: 'Close', exact: true }).click();
  await expect(page.locator('.game-panel')).toBeHidden();
  await expect(row(page, 'Portal 2').locator('.status-mark.noted')).toHaveAttribute('title', 'Closing');
  await expect(row(page, next!).locator('.status-mark.noted')).toHaveAttribute('title', 'Next one');
});

test("F5 edge: a draft typed before the sign-in check answers joins the account's note", async ({ page }) => {
  await asPlayer(page, ALICE);
  const key = `note:${ALICE.steamid}:620`;
  const prefs = { [key]: { value: { text: 'From my phone', name: 'Portal 2' }, updatedAt: 1000 } };
  await page.route('**/api/me', (route) => route.fulfill({ json: { steamid: ALICE.steamid, prefs } }));
  await page.route('**/api/me/prefs/*', async (route) => {
    const pushed = decodeURIComponent(route.request().url().split('/').pop()!);
    if (pushed === key) prefs[key] = route.request().postDataJSON();
    await route.fulfill({ json: { ok: true } });
  });
  const me = await gate(page, '**/api/me');
  await page.goto('/game/620');
  await me.requested;
  await addNote(page).click();
  await noteField(page).fill('Typed here');
  me.release(); // the merge adopts the account's note and reloads
  await expect(noteCard(page).locator('.panel-note-text')).toHaveText('From my phone\n\nTyped here');
  await expect.poll(() => prefs[key].value.text).toBe('From my phone\n\nTyped here');
});

test('F5 edge: a reload mid-typing keeps the draft', async ({ page }) => {
  await asPlayer(page, ALICE);
  await page.goto('/game/620');
  await addNote(page).click();
  await noteField(page).fill('Half a thou');
  await page.reload();
  await expect(noteCard(page)).toContainText('Half a thou');
});

test('F5 edge: Esc takes back a draft saved while the page was hidden', async ({ page }) => {
  await asPlayer(page, ALICE, { notes: [{ appid: 620, text: 'Old' }] });
  await page.goto('/game/620');
  await page.getByRole('button', { name: 'Edit note' }).click();
  await noteField(page).fill('Half a thou');
  await hidePage(page);
  const stored = () => page.evaluate(() => localStorage.getItem('steam.isonoe.net:prefs'));
  expect(await stored()).toContain('Half a thou');
  await expect(noteField(page)).toHaveValue('Half a thou'); // still editing
  await noteField(page).press('Escape');
  await expect(noteCard(page)).toContainText('Old');
  expect(await stored()).not.toContain('Half a thou');
});

test('F5 edge: an editor left untouched keeps a newer note synced meanwhile', async ({ page }) => {
  await asPlayer(page, ALICE, { notes: [{ appid: 620, text: 'Old' }] });
  await page.goto('/game/620');
  await page.getByRole('button', { name: 'Edit note' }).click();
  await writeNoteElsewhere(page, 'Newer');
  await page.locator('#panel-title').focus();
  await expect(noteField(page)).toHaveCount(0);
  await expect(noteCard(page)).toContainText('Newer');
});

test('F5 edge: a draft over a note changed meanwhile keeps both, and Esc only the other', async ({ page }) => {
  await asPlayer(page, ALICE, { notes: [{ appid: 620, text: 'Old' }] });
  await page.goto('/game/620');
  await page.getByRole('button', { name: 'Edit note' }).click();
  await noteField(page).fill('Mine');
  await writeNoteElsewhere(page, 'Newer');
  await hidePage(page);
  await expect(noteField(page)).toHaveValue('Newer\n\nMine');
  await noteField(page).press('Escape');
  await expect(noteCard(page).locator('.panel-note-text')).toHaveText('Newer');
});

test('F5 edge: a note the browser cannot store keeps its editor and draft', async ({ page }) => {
  await asPlayer(page, ALICE);
  await page.goto('/game/620');
  await addNote(page).click();
  await noteField(page).fill('No room');
  await page.evaluate(() => {
    Storage.prototype.setItem = () => {
      throw new DOMException('full', 'QuotaExceededError');
    };
  });
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(noteField(page)).toHaveValue('No room');
});

test('F5 edge: the shortcuts are plain typing in a note', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name === 'phone', 'a keyboard path');
  await asPlayer(page, ALICE);
  await page.goto('/lists/owned?game=620');
  await addNote(page).click();
  await page.keyboard.type('why? r/p');
  for (const key of ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight']) await page.keyboard.press(key);
  await expect(noteField(page)).toBeFocused();
  await expect(noteField(page)).toHaveValue('why? r/p');
  await expect(page.locator('#panel-title')).toHaveText('Portal 2');
  await expect(page.getByRole('dialog')).toHaveCount(0);
});

test("F5 edge: a game of a friend's library, opened from a link, takes my note", async ({ page }) => {
  await asPlayer(page, ALICE, { current: BOB });
  await page.goto('/lists/owned');
  const game = rows(page).first();
  await game.getByRole('link').first().click();
  await addNote(page).click();
  await noteField(page).fill('Ask Bob');
  await page.keyboard.press('Control+Enter');
  await expect(game.locator('.status-mark.noted')).toHaveCount(1);
});

test('F5 edge: signed in, the editor says the note syncs and who can read it', async ({ page }) => {
  await mockApi(page, { states: ['signed-in'] });
  await asPlayer(page, ALICE);
  await page.goto('/game/620');
  await expect(page.locator('#panel-title')).toHaveText('Portal 2');
  await addNote(page).click();
  await expect(page.getByText('Syncs with your Steam account')).toBeVisible();
  await expect(page.locator('#game-panel').getByRole('link', { name: 'Sign in with Steam' })).toHaveCount(0);
});

test('F5 edge: with an expired sign-in, the editor says the note stays here until signing in again', async ({
  page,
}) => {
  await asPlayer(page, ALICE);
  await page.addInitScript((steamid) => localStorage.setItem('steam.isonoe.net:signed-in-as', steamid), ALICE.steamid);
  await page.goto('/game/620');
  await addNote(page).click();
  await expect(page.getByText('Kept in this browser: your Steam sign-in expired')).toBeVisible();
  await expect(page.locator('#game-panel').getByRole('link', { name: 'Sign in again' })).toBeVisible();
});
