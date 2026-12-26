// The nav popovers (Popover.tsx) and the shortcuts dialog (Dialog.tsx): keyboard, focus return and placement.
import type { Locator, Page } from '@playwright/test';
import { test, expect } from './test.ts';
import { asPlayer, visibleBox } from './state.ts';
import { rows } from './rows.ts';
import { ALICE, BUNDLE } from './fixtures.ts';

const SHORT_VIEW = { id: 'short', name: 'Short', tableView: { rangeFilters: { playtime: { min: '', max: '2' } } } };
const list = (id: string, name: string, order: number) => ({
  id,
  name,
  kind: 'manual',
  appids: [620],
  parentId: null,
  order,
  createdAt: 0,
  updatedAt: 0,
});
const LISTS = ['Picks', 'Co-op', 'Later', 'Maybe', 'Gifts', 'Retro'].map((name, i) => list(`l${i}`, name, i));

// A list with a ranking shows the rank menu in place of the Rank button.
async function rankOnce(page: Page, url: string, reveal: () => Promise<void>) {
  await page.goto(url);
  await expect(rows(page).first()).toBeVisible();
  await reveal();
  await page.getByRole('button', { name: /Rank this list/ }).click();
  await page.keyboard.press('Escape');
  await page.goto(url);
  await expect(rows(page).first()).toBeVisible();
  await reveal();
}

// The bundle's rank menu sits behind the hero's ⋯ on a phone.
const revealHeroMore = (page: Page) => async () => {
  const more = page.locator('.list-hero-more');
  if (await more.isVisible()) await more.click();
};

interface Case {
  name: string;
  open: (page: Page) => Promise<{ trigger: Locator; panel: Locator }>;
}

const CASES: Case[] = [
  {
    name: 'Preferences',
    open: async (page) => {
      await page.goto('/lists/owned');
      return { trigger: page.getByRole('button', { name: 'Preferences' }), panel: page.locator('#nav-prefs-panel') };
    },
  },
  {
    name: 'the account chip, with recents',
    open: async (page) => {
      await page.goto('/lists/owned');
      return { trigger: page.locator('.btn--avatar-account'), panel: page.locator('#account-chip-panel') };
    },
  },
  {
    name: 'Manage view',
    open: async (page) => {
      await page.goto('/lists/owned?view=short');
      return { trigger: page.getByRole('button', { name: 'Manage Short' }), panel: page.locator('#view-manage-panel') };
    },
  },
  {
    name: 'New view',
    open: async (page) => {
      await page.goto('/lists/owned');
      return { trigger: page.getByRole('button', { name: 'New view' }), panel: page.locator('#new-view-panel') };
    },
  },
  {
    name: "the last tree row's ⋯",
    open: async (page) => {
      await page.goto('/');
      const trigger = page.getByRole('button', { name: 'More actions for Retro' });
      // At the window's bottom edge, where its menu flips above it.
      await trigger.evaluate((el) => el.scrollIntoView({ block: 'end' }));
      return { trigger, panel: page.locator('#tree-menu-l5') };
    },
  },
  {
    name: 'the rank menu',
    open: async (page) => {
      await rankOnce(page, '/lists/wishlist', async () => {});
      return { trigger: page.getByRole('button', { name: /Rank this list/ }), panel: page.locator('#rank-menu-panel') };
    },
  },
  {
    name: "a bundle's rank menu",
    open: async (page) => {
      await rankOnce(page, `/lists/bundle/${BUNDLE.id}`, revealHeroMore(page));
      return { trigger: page.getByRole('button', { name: /Rank this list/ }), panel: page.locator('#rank-menu-panel') };
    },
  },
  {
    name: "a game panel's More actions",
    open: async (page) => {
      await page.goto('/game/1145360');
      return {
        trigger: page.locator('#game-panel').getByRole('button', { name: 'More actions' }),
        panel: page.locator('#panel-more-menu'),
      };
    },
  },
  {
    name: "a game panel's Add to list",
    open: async (page) => {
      await page.goto('/game/1145360');
      return { trigger: page.getByRole('button', { name: 'Add to list' }), panel: page.locator('#panel-lists-menu') };
    },
  },
];

async function expectInViewport(page: Page, el: Locator) {
  const box = await visibleBox(el);
  const { width, height } = page.viewportSize()!;
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.y).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(width);
  expect(box.y + box.height).toBeLessThanOrEqual(height);
}

for (const c of CASES) {
  test(`I2 edge: ${c.name} takes Tab into its panel, and Esc hands focus back`, async ({ page }) => {
    await asPlayer(page, ALICE, { listViews: { owned: [SHORT_VIEW] }, lists: LISTS, otherAccounts: ['Bob', 'Carol'] });
    const { trigger, panel } = await c.open(page);
    await trigger.focus();
    await page.keyboard.press('Enter');
    await expectInViewport(page, panel);
    // A native popover doesn't move focus on open: Tab from its trigger goes into it.
    await page.keyboard.press('Tab');
    expect(
      await panel.evaluate((p) => {
        const first = [...p.querySelectorAll<HTMLElement>('a[href], button, input, select')].find((el) =>
          el.checkVisibility(),
        );
        return !!first && first === document.activeElement;
      }),
    ).toBe(true);
    await page.keyboard.press('Escape');
    await expect(panel).toBeHidden();
    await expect(trigger).toBeFocused();
  });
}

test('I2 edge: deleting the last view hands focus to New view', async ({ page }) => {
  await asPlayer(page, ALICE, { listViews: { owned: [SHORT_VIEW] } });
  await page.goto('/lists/owned?view=short');
  page.once('dialog', (d) => d.accept());
  await page.getByRole('button', { name: 'Manage Short' }).click();
  await page.getByRole('button', { name: 'Delete view' }).click();
  await expect(page.getByRole('navigation', { name: 'Views' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'New view' })).toBeFocused();
});

test("I2 edge: deleting Home's last list hands focus to the section's heading", async ({ page }) => {
  await asPlayer(page, ALICE, { lists: [list('l0', 'Picks', 0)] });
  await page.goto('/');
  page.once('dialog', (d) => d.accept());
  await page.getByRole('button', { name: 'More actions for Picks' }).click();
  await page.getByRole('button', { name: 'Delete Picks' }).click();
  await expect(page.getByRole('heading', { name: 'Your lists' })).toBeFocused();
});

test("I3 edge: a popover trigger's name follows an account switch and a rename", async ({ page }) => {
  await asPlayer(page, ALICE, { listViews: { owned: [SHORT_VIEW] }, otherAccounts: ['Bob'] });
  await page.goto('/lists/owned?view=short');
  const chip = page.locator('.btn--avatar-account');
  await expect(chip).toHaveAccessibleName(/Alice/);
  await chip.click();
  await page.locator('#account-chip-panel').getByRole('link', { name: /Bob/ }).click();
  await expect(chip).toHaveAccessibleName(/Bob/);

  await page.getByRole('button', { name: 'Manage Short' }).click();
  await page.getByRole('textbox', { name: 'View name' }).fill('Quick ones');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('button', { name: 'Manage Quick ones' })).toBeFocused();
});

test('I2 edge: a pick whose click left focus on the page still hands it to the trigger', async ({ page }) => {
  await asPlayer(page, ALICE, { otherAccounts: ['Bob'] });
  await page.goto('/lists/owned');
  const chip = page.locator('.btn--avatar-account');
  await chip.click();
  // As Safari clicks: the link clicked doesn't take focus.
  await page
    .locator('#account-chip-panel')
    .getByRole('link', { name: /Bob/ })
    .evaluate((b: HTMLElement) => {
      (document.activeElement as HTMLElement | null)?.blur();
      b.click();
    });
  await expect(chip).toHaveAccessibleName(/Bob/);
  await expect(chip).toBeFocused();
});

test('I2 edge: the shortcuts dialog whose opener went meanwhile hands focus to the page', async ({ page }) => {
  await asPlayer(page, ALICE);
  await page.goto('/lists/owned?game=1145360&shot=s1');
  const lb = page.locator('#screenshot-lightbox');
  await expect(page.locator('.lb-status')).toContainText('Screenshot 1 of 3');
  await page.keyboard.press('?');
  const dialog = page.getByRole('dialog', { name: 'Keyboard shortcuts' });
  await expect(dialog.getByRole('button', { name: 'Close' })).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(dialog.getByRole('button', { name: 'Close' })).toBeFocused();
  // As the browser does when it closes a dialog itself: the `?` pressed in the lightbox is gone.
  await lb.evaluate((d) => (d as HTMLDialogElement).close());
  await expect(page).toHaveURL(/\?game=1145360$/);
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(page.locator('main.app-content')).toBeFocused();
});

async function openHadesFromList(page: Page) {
  await asPlayer(page, ALICE);
  await page.goto('/about');
  await page.goto('/lists/owned');
  await rows(page).filter({ hasText: 'Hades' }).getByText('Hades').click();
  await expect(page.locator('#panel-title')).toHaveText('Hades');
}

test('I2 edge: Back closes the shortcuts dialog, then the lightbox, then the game', async ({ page }) => {
  await openHadesFromList(page);
  await page.getByRole('link', { name: 'Open in lightbox' }).click();
  const lb = page.locator('#screenshot-lightbox');
  await expect(lb).toHaveAttribute('open');
  await page.keyboard.press('?');
  const dialog = page.getByRole('dialog', { name: 'Keyboard shortcuts' });
  await expect(dialog).toBeVisible();
  await page.goBack();
  await expect(dialog).toBeHidden();
  await expect(lb).toHaveAttribute('open');
  await page.goBack();
  await expect(lb).not.toHaveAttribute('open');
  await expect(page.locator('#game-panel')).toBeVisible();
  await expect(page).toHaveURL(/\?game=1145360$/);
  await page.goBack();
  await expect(page.locator('#game-panel')).toBeHidden();
  await expect(page).toHaveURL(/\/lists\/owned$/);
});

test('I2 edge: Esc on the shortcuts dialog over no overlay stays on the page', async ({ page }) => {
  await asPlayer(page, ALICE);
  await page.goto('/about');
  await page.goto('/lists/owned');
  await expect(rows(page)).toHaveCount(6);
  // As a lookup leaves it (AppShell's openGameGlobally): the entry a panel would take as its own page.
  await page.evaluate(() => history.replaceState({ ...history.state, lookup: true }, ''));
  await page.keyboard.press('?');
  const dialog = page.getByRole('dialog', { name: 'Keyboard shortcuts' });
  await expect(dialog).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect.poll(() => page.evaluate(() => history.state?.overlay ?? null)).toBeNull();
  await expect(page).toHaveURL(/\/lists\/owned$/);
  await expect(rows(page)).toHaveCount(6);
  await page.goBack();
  await expect(page).toHaveURL(/\/about$/);
});

for (const [how, close] of [
  ['?', (page: Page) => page.keyboard.press('?')],
  ['the backdrop', (page: Page) => page.locator('.shortcuts-backdrop').click({ position: { x: 4, y: 4 } })],
] as const) {
  test(`I2 edge: after closing the shortcuts dialog with ${how}, Back closes the game`, async ({ page }) => {
    await openHadesFromList(page);
    await page.locator('#panel-title').click();
    await page.keyboard.press('?');
    const dialog = page.getByRole('dialog', { name: 'Keyboard shortcuts' });
    await expect(dialog).toBeVisible();
    await close(page);
    await expect(dialog).toBeHidden();
    await expect.poll(() => page.evaluate(() => history.state?.overlay)).toBe('panel');
    await page.goBack();
    await expect(page.locator('#game-panel')).toBeHidden();
    await expect(page).toHaveURL(/\/lists\/owned$/);
    await page.goBack();
    await expect(page).toHaveURL(/\/about$/);
  });
}

const pressQuestionMark = () => document.dispatchEvent(new KeyboardEvent('keydown', { key: '?', bubbles: true }));

test('I2 edge: Forward after Back reopens the shortcuts dialog', async ({ page }) => {
  await openHadesFromList(page);
  await page.keyboard.press('?');
  const dialog = page.getByRole('dialog', { name: 'Keyboard shortcuts' });
  await expect(dialog).toBeVisible();
  await page.goBack();
  await expect(dialog).toBeHidden();
  await page.goForward();
  await expect(dialog).toBeVisible();
  await page.goBack();
  await expect(dialog).toBeHidden();
  await expect(page.locator('#panel-title')).toHaveText('Hades');
});

// A held `?` repeats: the dialog can reopen while its close is still stepping back over its entry.
for (const [when, reopen] of [
  ['before its close steps back', `(${pressQuestionMark})(); (${pressQuestionMark})(); (${pressQuestionMark})();`],
  [
    'while its close steps back',
    `(${pressQuestionMark})(); (${pressQuestionMark})(); setTimeout(${pressQuestionMark});
     await new Promise((r) => addEventListener('popstate', r, { once: true }));`,
  ],
] as const) {
  test(`I2 edge: the shortcuts dialog reopened ${when} stays open, and Back closes it`, async ({ page }) => {
    await openHadesFromList(page);
    await page.evaluate(`(async () => { ${reopen} })()`);
    const dialog = page.getByRole('dialog', { name: 'Keyboard shortcuts' });
    await expect(dialog).toBeVisible();
    await page.goBack();
    await expect(dialog).toBeHidden();
    await expect(page.locator('#panel-title')).toHaveText('Hades');
    await expect(page).toHaveURL(/\?game=1145360$/);
  });
}

for (const [when, during] of [
  ['before its close steps back', false],
  ['while its close steps back', true],
] as const) {
  test(`I2 edge: a game then the shortcuts dialog opened ${when} each keep their entry`, async ({ page }) => {
    await asPlayer(page, ALICE);
    await page.goto('/about');
    await page.goto('/lists/owned');
    await expect(rows(page)).toHaveCount(6);
    await page.keyboard.press('?');
    const dialog = page.getByRole('dialog', { name: 'Keyboard shortcuts' });
    await expect(dialog).toBeVisible();
    await page.evaluate((during) => {
      const press = (key: string) => document.body.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }));
      const openBoth = () => {
        press('r');
        press('?');
      };
      const go = history.go.bind(history);
      history.go = (delta) => {
        history.go = go;
        go(delta);
        if (during) openBoth();
      };
      press('?');
      if (!during) openBoth();
    }, during);
    await expect.poll(() => page.evaluate(() => history.state?.overlay)).toBe('shortcuts');
    await expect(page).toHaveURL(/\/lists\/owned\?game=\d+$/);
    await expect(dialog).toBeVisible();
    await page.goBack();
    await expect(dialog).toBeHidden();
    await expect(page.locator('#game-panel')).toBeVisible();
    await expect(page).toHaveURL(/\/lists\/owned\?game=\d+$/);
    await page.goBack();
    await expect(page.locator('#game-panel')).toBeHidden();
    await expect(page).toHaveURL(/\/lists\/owned$/);
    await page.goBack();
    await expect(page).toHaveURL(/\/about$/);
  });
}
