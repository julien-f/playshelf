// The lightbox (F1, I2 and M): controls, zoom, gestures, trailers, closing.
import { test, expect } from './test.ts';
import { mockApi } from './mockApi.ts';
import { asPlayer, visibleBox } from './state.ts';
import { row, rows } from './rows.ts';
import { stillShown, reachForControls, fakePlayback, holdTerrariaMedia } from './lightbox.ts';
import { ALICE } from './fixtures.ts';

test(
  "F1 edge: a looked-up game's lightbox closes back to its panel, then to the page",
  { tag: '@any-width' },
  async ({ page }) => {
    await asPlayer(page, ALICE);
    await page.goto('/');
    await page.getByPlaceholder('Look up any game…').fill('Hades');
    await page.locator('.game-search-result', { hasText: 'Hades' }).first().click();
    await expect(page.locator('#panel-title')).toHaveText('Hades');
    await page.getByRole('link', { name: 'Open in lightbox' }).first().click();
    await expect(page.locator('#screenshot-lightbox')).toHaveAttribute('open');
    await page.goBack();
    await expect(page.locator('#screenshot-lightbox')).not.toHaveAttribute('open');
    await expect(page.locator('#panel-title')).toHaveText('Hades');
    await expect(page).toHaveURL(/\/game\/1145360$/);
    await page.goBack();
    await expect(page).toHaveURL(/\/$/);
  },
);

test('M3 edge: fullscreen media turns a phone to landscape, and keeps it there', async ({ page }) => {
  // Desktop browsers reject the lock, so record the calls instead.
  await page.addInitScript(() => {
    const w = window as Window & { locks?: string[] };
    w.locks = [];
    screen.orientation.lock = async (type: string) => void w.locks!.push(type);
    screen.orientation.unlock = () => void w.locks!.push('unlock');
  });
  await asPlayer(page, ALICE);
  await page.goto('/lists/owned');
  await row(page, 'Hades').getByText('Hades').click();
  await page.getByRole('link', { name: 'Open in lightbox' }).click();
  await page.getByRole('button', { name: 'Enter fullscreen' }).click();
  const locks = () => page.evaluate(() => (window as Window & { locks?: string[] }).locks);
  await expect.poll(locks).toEqual(['landscape']);

  // Firefox for Android drops the lock when a trailer stops; the orientation change re-locks it.
  await page.evaluate(() => screen.orientation.dispatchEvent(new Event('change')));
  await expect.poll(locks).toEqual(['landscape', 'landscape']);
  // Leaving fullscreen hands the rotation back.
  await page.evaluate(() => document.exitFullscreen());
  await expect.poll(locks).toEqual(['landscape', 'landscape', 'unlock']);
});

test(
  'M2 edge: a burst of steps over a trailer starts it only once they stop on it',
  { tag: '@any-width' },
  async ({ page }) => {
    // Native HLS, so a start sets the trailer's `src` at once: each set is a stream loading.
    await page.addInitScript(() => {
      const w = window as Window & { starts?: number };
      w.starts = 0;
      HTMLMediaElement.prototype.canPlayType = () => 'maybe';
      const src = Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, 'src')!;
      Object.defineProperty(HTMLMediaElement.prototype, 'src', {
        get: src.get,
        set(v: string) {
          if (v.includes('.m3u8')) w.starts!++;
          src.set!.call(this, v);
        },
      });
    });
    await fakePlayback(page);
    await page.clock.install();
    await mockApi(page, { states: ['playable-trailers'] });
    await page.goto('/game/1145360?shot=s2');
    await expect(page.locator('#screenshot-lightbox .lb-img')).toBeVisible();
    await page.clock.pauseAt(Date.now() + 60_000); // the steps below are all at one instant
    const starts = () => page.evaluate(() => (window as Window & { starts?: number }).starts);
    const at = (shot: string) => expect(page).toHaveURL(new RegExp(`shot=${shot}`));

    // Held ←: Screenshot 1 on its own, then the trailer and the Cover within the settle.
    await page.keyboard.press('ArrowLeft');
    await page.keyboard.press('ArrowLeft');
    await at('v1');
    await page.keyboard.press('ArrowLeft');
    await at('banner');
    await page.clock.runFor(1000);
    expect(await starts()).toBe(0); // passed over: never loaded

    // A lone step onto it starts it at once, as before; a burst stopping on it, once it has settled.
    await page.keyboard.press('ArrowRight');
    await at('v1');
    expect(await starts()).toBe(1);
    await page.keyboard.press('ArrowLeft');
    await page.keyboard.press('ArrowRight');
    await at('v1');
    expect(await starts()).toBe(1);
    await page.clock.runFor(250);
    expect(await starts()).toBe(2);

    // Closed while it waits: nothing starts behind the closed lightbox.
    await page.keyboard.press('ArrowLeft');
    await page.keyboard.press('ArrowRight');
    await at('v1');
    await page.keyboard.press('Escape');
    await expect(page.locator('#screenshot-lightbox')).toBeHidden();
    await page.clock.runFor(1000);
    expect(await starts()).toBe(2);
  },
);

test(
  'M3 edge: on Firefox for Android, a trailer enters fullscreen unloaded, then plays on as it was',
  { tag: '@any-width' },
  async ({ page }) => {
    // Its media session, loaded before fullscreen, would put the system orientation back over the lock.
    await page.addInitScript(() => {
      Object.defineProperty(navigator, 'userAgent', { get: () => 'Mozilla/5.0 (Android 12; Mobile) Firefox/159.0' });
      const w = window as Window & { steps?: string[] };
      w.steps = [];
      HTMLMediaElement.prototype.load = function () {
        w.steps!.push('unload');
        this.removeAttribute('src');
      };
      document.addEventListener(
        'play',
        () => w.steps!.push(document.fullscreenElement ? 'play fullscreen' : 'play'),
        true,
      );
    });
    await fakePlayback(page);
    await mockApi(page, { states: ['playable-trailers'] });
    await page.goto('/game/1145360?shot=v1');
    const steps = () => page.evaluate(() => (window as Window & { steps?: string[] }).steps);
    const video = page.locator('#screenshot-lightbox .lb-video');
    await expect.poll(() => video.evaluate((v: HTMLVideoElement) => !!v.currentSrc && !v.paused)).toBe(true);
    await page.evaluate(() => ((window as Window & { steps?: string[] }).steps = []));
    await page.getByRole('button', { name: 'Enter fullscreen' }).click();
    await expect.poll(steps).toEqual(['unload', 'play fullscreen']);

    // Paused, it stays paused, and plays from there.
    await page.evaluate(() => document.exitFullscreen());
    await video.evaluate((v: HTMLVideoElement) => v.pause());
    await page.evaluate(() => ((window as Window & { steps?: string[] }).steps = []));
    await page.getByRole('button', { name: 'Enter fullscreen' }).click();
    await expect.poll(() => page.evaluate(() => !!document.fullscreenElement)).toBe(true);
    expect(await steps()).toEqual(['unload']);
    expect(await video.evaluate((v: HTMLVideoElement) => v.paused)).toBe(true);
    await page.getByRole('button', { name: 'Play', exact: true }).click();
    await expect.poll(steps).toEqual(['unload', 'play fullscreen']);
  },
);

test('M3 edge: on Firefox for Android, a trailer’s glass controls have no blur, a screenshot’s keep it', async ({
  page,
}) => {
  // Blur over the video moves it a few pixels each time the controls show or hide.
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'userAgent', { get: () => 'Mozilla/5.0 (Android 12; Mobile) Firefox/159.0' });
  });
  await fakePlayback(page);
  await mockApi(page, { states: ['playable-trailers'] });
  await page.goto('/game/1145360?shot=v1');
  const blur = () =>
    page.locator('#screenshot-lightbox .lb-next').evaluate((el) => getComputedStyle(el).backdropFilter);
  await expect(page.locator('#screenshot-lightbox .lb-video')).toBeAttached();
  expect(await blur()).toBe('none');
  await page.goto('/game/1145360?shot=s1');
  await expect(page.locator('#screenshot-lightbox .lb-img')).toBeVisible();
  expect(await blur()).not.toBe('none');
});

test('M3 edge: without element fullscreen (an iPhone), only a trailer offers it, in the native player', async ({
  page,
}) => {
  await page.addInitScript(() => {
    for (const name of ['fullscreenEnabled', 'webkitFullscreenEnabled'])
      Object.defineProperty(Document.prototype, name, { get: () => false });
    (HTMLVideoElement.prototype as HTMLVideoElement & { webkitEnterFullscreen: () => void }).webkitEnterFullscreen =
      function () {
        (window as unknown as { native: boolean }).native = true;
      };
  });
  await fakePlayback(page);
  await asPlayer(page, ALICE);
  await page.goto('/lists/owned?game=1145360&shot=s1');
  const fullscreen = page.locator('.lb-fullscreen');
  await expect(page.locator('#screenshot-lightbox')).toHaveAttribute('open');
  await expect(fullscreen).toBeHidden();
  await page.goto('/lists/owned?game=1145360&shot=v1');
  await page.getByRole('button', { name: 'Play trailer' }).click();
  await reachForControls(page);
  await fullscreen.click();
  expect(await page.evaluate(() => (window as unknown as { native: boolean }).native)).toBe(true);
});

test('M1 edge: on a phone, a double-tap zoom leaves the controls as they were', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'phone', 'touch only');
  await page.clock.install();
  // Paused from the start: running, the fake clock follows real time, and load let the 3 s idle hide the controls.
  await page.clock.pauseAt(Date.now() + 1000);
  await asPlayer(page, ALICE);
  await page.goto('/lists/owned?game=1145360&shot=s1');
  const lb = page.locator('#screenshot-lightbox');
  await expect(lb).not.toHaveClass(/lb-idle/);
  const box = await visibleBox(page.locator('#screenshot-lightbox .lb-img'));
  const point = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  const cdp = await page.context().newCDPSession(page);
  for (let i = 0; i < 2; i++) {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [point] });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  }
  await expect(page.locator('#screenshot-lightbox .lb-img')).toHaveAttribute('style', /scale\(2\)/);
  await page.clock.runFor(500); // past the single tap's wait
  await expect(lb).not.toHaveClass(/lb-idle/);
});

test('I2 edge: a key on a control reached with Tab leaves the controls shown', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'desktop', 'keyboard');
  await asPlayer(page, ALICE);
  await page.goto('/lists/owned?game=1145360&shot=s1');
  await expect(page.locator('.lb-surface')).toBeFocused(); // opened: its own focus is placed
  await page.locator('.lb-next').focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('.lb-status')).toContainText('Screenshot 2 of 3');
  await expect(page.locator('#screenshot-lightbox')).not.toHaveClass(/lb-idle/);
  await expect(page.locator('.lb-next')).toHaveCSS('opacity', '1');
});

test('F1 edge: on a phone, a double-tap zooms a screenshot and another zooms back out', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'phone', 'touch only');
  await page.clock.install();
  await page.clock.pauseAt(Date.now() + 1000); // load would otherwise outlast the lightbox's timers (testing.md)
  await asPlayer(page, ALICE);
  await page.goto('/lists/owned?game=1145360&shot=s1');
  const img = page.locator('#screenshot-lightbox .lb-img');
  await expect(img).toBeVisible();
  const box = await visibleBox(img);
  const cdp = await page.context().newCDPSession(page);
  const doubleTap = async () => {
    for (let i = 0; i < 2; i++) {
      const point = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [point] });
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    }
  };
  await doubleTap();
  await expect(img).toHaveAttribute('style', /scale\(2\)/);
  await doubleTap();
  await expect(img).not.toHaveAttribute('style', /scale/);
});

test('F1 edge: the panel behind the lightbox follows its steps unrendered, and is scrolled to them on close', async ({
  page,
}) => {
  await page.addInitScript(() => {
    const w = window as Window & { filmScrolls?: number };
    w.filmScrolls = 0;
    const scroll = Element.prototype.scrollIntoView;
    Element.prototype.scrollIntoView = function (this: Element, ...args) {
      if (this.closest('#panel-hero')) w.filmScrolls!++;
      return scroll.apply(this, args);
    };
  });
  await asPlayer(page, ALICE, { recentGames: [620, 1145360, 892970] });
  await page.goto('/game/1145360?shot=s1');
  const panel = page.locator('#game-panel');
  await expect(page.locator('.lb-caption-text')).toHaveText('Hades');
  await expect(panel).toHaveCSS('content-visibility', 'hidden');
  const filmScrolls = () => page.evaluate(() => (window as Window & { filmScrolls?: number }).filmScrolls);
  await page.evaluate(() => ((window as Window & { filmScrolls?: number }).filmScrolls = 0));
  await page.keyboard.press('ArrowRight');
  await expect(page.locator('.lb-status')).toContainText('Screenshot 2 of 3');
  await page.keyboard.press('ArrowDown');
  await expect(page.locator('#panel-title')).toHaveText('Valheim'); // the panel did follow
  await page.keyboard.press('ArrowUp'); // back to a game with a filmstrip
  await expect(page.locator('#panel-title')).toHaveText('Hades');
  expect(await filmScrolls()).toBe(0);

  await page.keyboard.press('Escape');
  await expect(page.locator('#screenshot-lightbox')).toBeHidden();
  await expect(panel).not.toHaveCSS('content-visibility', 'hidden');
  await expect.poll(filmScrolls).toBeGreaterThan(0);
});

test(
  'F1 edge: stepping games in the lightbox on Recently Looked Up shows the game stepped to',
  { tag: '@any-width' },
  async ({ page }) => {
    await asPlayer(page, ALICE, { recentGames: [620, 1145360, 892970] });
    await page.goto('/game/1145360?shot=s1');
    await expect(page.locator('.lb-caption-text')).toHaveText('Hades');
    await page.keyboard.press('ArrowDown');
    await expect(page.locator('.lb-caption-text')).toHaveText('Valheim');
    await expect(page.locator('#panel-title')).toHaveText('Valheim');
    await expect(page).toHaveURL(/\/game\/892970\?shot=banner$/);
    await expect(page.locator('#screenshot-lightbox')).toContainText('game 3 / 3');
    expect(
      await page.evaluate(() => document.getElementById('screenshot-lightbox')!.contains(document.activeElement)),
    ).toBe(true);
    await page.keyboard.press('ArrowUp');
    await page.keyboard.press('ArrowUp');
    await expect(page.locator('.lb-caption-text')).toHaveText('Portal 2');
  },
);

for (const [route, next] of [
  ['/lists/owned?game=1145360', { name: 'Terraria', url: /\/lists\/owned\?game=105600$/ }],
  ['/game/1145360', { name: 'Valheim', url: /\/game\/892970$/ }],
] as const) {
  test(
    `F1 edge: closing the lightbox after stepping games keeps the game stepped to (${route.split('/')[1]})`,
    { tag: '@any-width' },
    async ({ page }) => {
      await asPlayer(page, ALICE, { recentGames: [620, 1145360, 892970] });
      await page.goto(route);
      for (const close of ['button', 'back'] as const) {
        await page.getByRole('link', { name: 'Open in lightbox' }).click();
        await page.keyboard.press(close === 'button' ? 'ArrowDown' : 'ArrowUp');
        await expect(page.locator('#panel-title')).toHaveText(close === 'button' ? next.name : 'Hades');
        if (close === 'button') {
          await reachForControls(page);
          await page.getByRole('button', { name: 'Close lightbox' }).click();
        } else await page.goBack();
        await expect(page.locator('#screenshot-lightbox')).not.toHaveAttribute('open');
        await expect(page.locator('#panel-title')).toHaveText(close === 'button' ? next.name : 'Hades');
        if (close === 'button') await expect(page).toHaveURL(next.url);
        else await expect(page).toHaveURL(new RegExp(`${route.replace('?', '\\?')}$`));
      }
    },
  );
}

test(
  'F1 edge: closing the lightbox leaves the panel on the last item looked at',
  { tag: '@any-width' },
  async ({ page }) => {
    await asPlayer(page, ALICE);
    await page.goto('/lists/owned?game=1145360');
    await page.getByRole('link', { name: 'Open in lightbox' }).click();
    await page.getByRole('button', { name: 'Next screenshot' }).click();
    await page.getByRole('button', { name: 'Next screenshot' }).click();
    await expect(page.locator('.lb-status')).toContainText('Screenshot 1 of 3');
    await page.getByRole('button', { name: 'Close lightbox' }).click();
    await expect(page.locator('.panel-film-item[aria-current="true"]')).toHaveAccessibleName('Screenshot 1 of 3');
  },
);

test('F1 edge: a screenshot shown below its size zooms from a visible button, or Z', async ({ page }) => {
  await page.clock.install();
  // Paused, the 3 s idle never hides the controls the steps below click, however long load stretches them.
  await page.clock.pauseAt(Date.now() + 1000);
  await asPlayer(page, ALICE);
  await page.goto('/lists/owned?game=1145360&shot=s1');
  const zoom = page.getByRole('button', { name: 'Zoom', exact: true });
  const img = page.locator('#screenshot-lightbox .lb-img');
  // The fixture screenshots are 1280×720: at full size on a large screen, zooming would only enlarge pixels.
  await page.setViewportSize({ width: 1600, height: 1000 });
  await expect(page.locator('#screenshot-lightbox')).not.toHaveClass(/lb--loading/);
  await expect(zoom).toBeHidden();
  await page.setViewportSize({ width: 800, height: 600 });
  await zoom.click();
  await expect(zoom).toHaveAttribute('aria-pressed', 'true');
  await expect(img).toHaveAttribute('style', /scale\(2\)/);
  await page.keyboard.press('z');
  await expect(zoom).toHaveAttribute('aria-pressed', 'false');
  await expect(img).not.toHaveAttribute('style', /scale/);
  // Nothing to zoom on a trailer.
  await page.getByRole('button', { name: 'Previous screenshot' }).click();
  await expect(zoom).toBeHidden();
});

test('F1 edge: stepping media leaves hidden controls hidden, flashing only the counter', async ({ page }) => {
  await page.clock.install();
  await asPlayer(page, ALICE);
  await page.goto('/lists/owned?game=1145360&shot=s1');
  const lb = page.locator('#screenshot-lightbox');
  await page.clock.runFor(3500);
  await expect(lb).toHaveClass(/lb-idle/);
  await page.keyboard.press('ArrowRight');
  await expect(page.locator('.lb-status')).toContainText('Screenshot 2 of 3');
  // Read once: a retrying assertion would just wait out the idle timer (the clock keeps running).
  expect(await lb.getAttribute('class')).toMatch(/lb-idle/);
  await expect(page.locator('.lb-counter')).toHaveCSS('opacity', '1');
  await page.clock.runFor(2000);
  await expect(page.locator('.lb-counter')).toHaveCSS('opacity', '0');
  // Tab brings the chrome back, so the focused control is never invisible.
  await page.keyboard.press('Tab');
  await expect(lb).not.toHaveClass(/lb-idle/);
});

test(
  'F1 edge: after ↓ finds no game to step to, → still slides the next screenshot in sideways',
  { tag: '@any-width' },
  async ({ page }) => {
    await asPlayer(page, ALICE);
    await page.goto('/lists/wishlist?game=1145360&shot=s1'); // Hades: not on the wishlist, so no game to step to
    await expect(page.locator('.lb-status')).toContainText('Screenshot 1 of 3');
    await page.locator('#screenshot-lightbox .lb-img').evaluate((img) => {
      const w = window as unknown as { lbAnims: string[] };
      w.lbAnims = [];
      new MutationObserver(() => w.lbAnims.push(img.className)).observe(img, { attributeFilter: ['class'] });
    });
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('ArrowRight');
    await expect(page.locator('.lb-status')).toContainText('Screenshot 2 of 3');
    const anims = await page.evaluate(() => (window as unknown as { lbAnims: string[] }).lbAnims);
    expect(anims).toContain('lb-img lb-anim-right');
  },
);

test('F1 edge: the lightbox leaves Ctrl/⌘/Alt shortcuts to the browser', { tag: '@any-width' }, async ({ page }) => {
  await asPlayer(page, ALICE);
  await page.goto('/lists/owned?game=1145360&shot=s1');
  await expect(page.locator('.lb-status')).toContainText('Screenshot 1 of 3');
  await page.evaluate(() => {
    const w = window as unknown as { taken: string[] };
    w.taken = [];
    addEventListener('keydown', (e) => e.defaultPrevented && w.taken.push(e.key));
  });
  for (const key of ['Control+r', 'Control+f', 'Meta+ArrowRight', 'Alt+ArrowDown', 'Control+z']) {
    await page.keyboard.press(key);
  }
  expect(await page.evaluate(() => (window as unknown as { taken: string[] }).taken)).toEqual([]);
  await expect(page.locator('.lb-caption-text')).toHaveText('Hades');
  await expect(page.locator('.lb-status')).toContainText('Screenshot 1 of 3');
});

test(
  'M2 edge: stepping back to a game just left in the lightbox lands where it was left',
  { tag: '@any-width' },
  async ({ page }) => {
    await asPlayer(page, ALICE);
    await page.goto('/lists/owned?game=1145360&shot=s1');
    await expect(page.locator('.lb-status')).toContainText('Screenshot 1 of 3');
    await page.keyboard.press('ArrowRight');
    await expect(page.locator('.lb-status')).toContainText('Screenshot 2 of 3');
    await page.keyboard.press('ArrowDown');
    await expect(page.locator('.lb-caption-text')).not.toHaveText('Hades');
    await page.keyboard.press('ArrowUp');
    await expect(page.locator('.lb-caption-text')).toHaveText('Hades');
    await expect(page.locator('.lb-status')).toContainText('Screenshot 2 of 3');
  },
);

test(
  'F1 edge: paging back to a game only passed through lands on the kind being left',
  { tag: '@any-width' },
  async ({ page }) => {
    // Hollow Knight (screenshots), Hades, Terraria (a trailer).
    await asPlayer(page, ALICE, { recentGames: [367520, 1145360, 105600] });
    await page.goto('/game/367520?shot=s1');
    const counter = page.locator('.lb-status');
    const name = page.locator('.lb-caption-text');
    await expect(page.locator('.lb-caption-pos')).toHaveText('game 1 / 3');
    await page.keyboard.press('ArrowDown');
    await expect(name).toHaveText('Hades');
    await expect(counter).toContainText('Screenshot 1 of 3');
    await page.keyboard.press('ArrowDown');
    await expect(name).toHaveText('Terraria');
    await expect(counter).toContainText('Screenshot 1 of 2');
    await page.keyboard.press('ArrowLeft');
    await expect(counter).toContainText('Trailer 1 of 1');
    await page.keyboard.press('ArrowUp');
    await expect(name).toHaveText('Hades');
    await expect(counter).toContainText('Trailer 1 of 1');
  },
);

test('F1 edge: paging games from the Cover keeps showing covers', { tag: '@any-width' }, async ({ page }) => {
  await asPlayer(page, ALICE, { recentGames: [1145360, 105600, 367520] });
  await page.goto('/game/1145360?shot=banner');
  const counter = page.locator('.lb-status');
  const name = page.locator('.lb-caption-text');
  await expect(page.locator('.lb-caption-pos')).toHaveText('game 1 / 3');
  await expect(counter).toContainText('Cover');
  for (const next of ['Terraria', 'Hollow Knight']) {
    await page.keyboard.press('ArrowDown');
    await expect(name).toHaveText(next);
    await expect(counter).toContainText('Cover');
  }
  // Onto a game whose media is still loading: its media arriving doesn't move off the Cover.
  const terrariaMedia = await holdTerrariaMedia(page);
  await page.goto('/lists/owned?game=1145360&shot=banner');
  await expect(counter).toContainText('Cover');
  await page.keyboard.press('ArrowDown');
  await expect(name).toHaveText('Terraria');
  terrariaMedia.release();
  await expect(page.locator('#screenshot-lightbox .lb-next')).toBeEnabled();
  await expect(counter).toContainText('Cover');
});

test(
  'F1 edge: stepping past the last media or game slides back in from the other side',
  { tag: '@any-width' },
  async ({ page }) => {
    await asPlayer(page, ALICE, { recentGames: [620, 1145360, 892970] });
    await page.clock.install();
    await page.goto('/game/1145360?shot=s1');
    await expect(page.locator('.lb-caption-pos')).toHaveText('game 2 / 3');
    await page.clock.pauseAt(Date.now() + 60_000);
    // Each checked step after the last one's burst window (a burst swaps in place).
    const apart = () => page.clock.runFor(1000);
    await page.keyboard.press('End');
    await apart();
    await expect(page.locator('.lb-status')).toContainText('Screenshot 3 of 3');
    // The item enters once its picture (or its error: the Cover is off localhost) is in, so it's waited for.
    const enters = async (key: string, anim: string) => {
      await page.locator('#screenshot-lightbox .lb-img').evaluate((img) => {
        const w = window as unknown as { lbAnims: string[] };
        w.lbAnims = [];
        new MutationObserver(() => w.lbAnims.push(img.className)).observe(img, { attributeFilter: ['class'] });
      });
      await page.keyboard.press(key);
      await expect
        .poll(() => page.evaluate(() => (window as unknown as { lbAnims: string[] }).lbAnims))
        .toContain(anim);
    };
    await enters('ArrowRight', 'lb-img lb-anim-left');
    await expect(page.locator('.lb-counter-n')).toHaveText('1 / 5'); // the Cover
    await page.keyboard.press('ArrowDown');
    await expect(page.locator('.lb-caption-pos')).toHaveText('game 3 / 3');
    await apart();
    await enters('ArrowDown', 'lb-img lb-anim-top');
    await expect(page.locator('.lb-caption-pos')).toHaveText('game 1 / 3');
  },
);

test('F1 edge: on a phone, a swipe past the last media or game slides in with the finger', async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== 'phone', 'touch only');
  await asPlayer(page, ALICE, { recentGames: [620, 1145360, 892970] });
  await page.goto('/game/1145360?shot=s3');
  await expect(page.locator('.lb-status')).toContainText('Screenshot 3 of 3');
  const img = page.locator('#screenshot-lightbox .lb-img');
  const cdp = await page.context().newCDPSession(page);
  const swipe = async (points: [number, number][]) => {
    await img.evaluate((el) => {
      const w = window as unknown as { lbAnims: string[] };
      w.lbAnims = [];
      new MutationObserver(() => w.lbAnims.push(el.className)).observe(el, { attributeFilter: ['class'] });
    });
    const [[x0, y0], ...moves] = points;
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: x0, y: y0 }] });
    for (const [x, y] of moves)
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y }] });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  };
  const anims = () => page.evaluate(() => (window as unknown as { lbAnims: string[] }).lbAnims);
  const box = await visibleBox(img);
  const cx = box.x + box.width / 2,
    cy = box.y + box.height / 2;
  // Left, past the last screenshot: the Cover comes in from the right, under the finger.
  await swipe([
    [cx + 80, cy],
    [cx + 40, cy],
    [cx - 20, cy],
    [cx - 100, cy],
  ]);
  await expect(page.locator('.lb-status')).toContainText('Cover');
  expect(await anims()).toContain('lb-img lb-anim-right');
  await page.keyboard.press('ArrowDown');
  await expect(page.locator('.lb-caption-pos')).toHaveText('game 3 / 3');
  // Up, past the last game: game 1 comes in from the bottom.
  await swipe([
    [cx, cy + 60],
    [cx, cy + 30],
    [cx, cy - 20],
    [cx, cy - 100],
  ]);
  await expect(page.locator('.lb-caption-pos')).toHaveText('game 1 / 3');
  expect(await anims()).toContain('lb-img lb-anim-bottom');
});

test('F1 edge: stepping games with hidden controls flashes the game name too', async ({ page }) => {
  await page.clock.install();
  await asPlayer(page, ALICE);
  await page.goto('/lists/owned?game=1145360&shot=s1');
  const lb = page.locator('#screenshot-lightbox');
  const caption = page.locator('.lb-caption');
  await page.clock.runFor(3500);
  await expect(lb).toHaveClass(/lb-idle/);
  await page.keyboard.press('ArrowRight');
  await expect(page.locator('.lb-counter')).toHaveCSS('opacity', '1');
  await expect(caption).toHaveCSS('opacity', '0');
  await page.keyboard.press('ArrowDown');
  await expect(page.locator('.lb-caption-text')).toHaveText('Terraria');
  expect(await lb.getAttribute('class')).toMatch(/lb-idle/);
  await expect(caption).toHaveCSS('opacity', '1');
  // A media step before the flash ends shows the counter alone again.
  await page.keyboard.press('ArrowRight');
  await expect(page.locator('.lb-status')).toContainText(/Screenshot 2 of/);
  // Read once: a retrying assertion would just wait out the flash (the clock keeps running).
  expect(await lb.getAttribute('class')).not.toMatch(/lb--stepped-game/);
  await page.clock.runFor(2000);
  await expect(caption).toHaveCSS('opacity', '0');
});

test('F1 edge: any mouse move brings back all the controls, and a key hides them again', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'desktop', 'mouse only');
  await page.clock.install();
  await asPlayer(page, ALICE);
  await page.goto('/lists/owned?game=1145360&shot=s1');
  const lb = page.locator('#screenshot-lightbox');
  await page.clock.runFor(3500);
  await expect(lb).toHaveClass(/lb-idle/);
  await page.mouse.move(700, 440);
  await page.mouse.move(720, 450);
  await expect(lb).not.toHaveClass(/lb-idle/);
  await expect(page.locator('.lb-backdrop')).toHaveCSS('cursor', 'zoom-out');
  await page.clock.runFor(3500);
  await expect(lb).toHaveClass(/lb-idle/);
  // One under the mouse stays.
  await page.mouse.move(700, 440);
  await page.locator('.lb-next').hover();
  await page.clock.runFor(3500);
  await expect(lb).not.toHaveClass(/lb-idle/);
  await page.keyboard.press('ArrowRight');
  await expect(lb).toHaveClass(/lb-idle/);
  await expect(page.locator('.lb-status')).toContainText('Screenshot 2 of 3');
});

test('I2 edge: opened from the keyboard, the lightbox shows only the media; a key shows only its feedback', async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== 'desktop', 'keyboard');
  await fakePlayback(page);
  await asPlayer(page, ALICE);
  await page.goto('/lists/owned?game=1145360');
  await page.getByRole('link', { name: 'Open in lightbox' }).focus();
  await page.keyboard.press('Enter');
  const lb = page.locator('#screenshot-lightbox');
  await expect(lb).toHaveAttribute('open');
  await expect(lb).toHaveClass(/lb-idle/);
  await expect(page.locator('.lb-caption')).toHaveCSS('opacity', '0');
  await page.keyboard.press('ArrowRight'); // the trailer
  await expect(page.locator('.lb-status')).toContainText('Trailer 1 of 1');
  await page.keyboard.press(' ');
  await expect(page.locator('.lb-osd')).toHaveAttribute('data-kind', 'play');
  await expect(page.locator('.lb-osd')).toHaveClass(/lb-osd--show/);
  await page.keyboard.press(' ');
  await expect(page.locator('.lb-osd')).toHaveAttribute('data-kind', 'pause');
  await expect(lb).toHaveClass(/lb-idle/); // the pause shows the large play button, not the controls
  await page.keyboard.press('m');
  await expect(page.locator('.lb-osd')).toHaveAttribute('data-kind', 'mute');
});

test('M1 edge: the first open shows a hint at the hidden controls, once', async ({ page }, testInfo) => {
  await page.clock.install();
  await asPlayer(page, ALICE);
  await page.goto('/lists/owned?game=1145360');
  await expect(rows(page)).toHaveCount(6); // the list's there: ↑↓ have games to step to
  await page.getByRole('link', { name: 'Open in lightbox' }).click();
  const hint = page.locator('.lb-hint');
  await expect(hint).toHaveClass(/lb-hint--show/);
  await expect(hint).toHaveText(
    testInfo.project.name === 'phone' ? 'swipe ↕ games · swipe ↔ media' : '↑↓ games · ←→ media',
  );
  await page.clock.runFor(4500);
  await expect(hint).not.toHaveClass(/lb-hint--show/);
  await page.goto('/lists/owned?game=1145360&shot=s2');
  await expect(page.locator('#screenshot-lightbox')).toHaveAttribute('open');
  await expect(hint).not.toHaveClass(/lb-hint--show/);
});

test('F1 edge: on a phone, a swipe steps without bringing the controls back, and a tap does', async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== 'phone', 'touch only');
  await page.clock.install();
  await asPlayer(page, ALICE);
  await page.goto('/lists/owned?game=1145360&shot=s1');
  const lb = page.locator('#screenshot-lightbox');
  const box = await visibleBox(page.locator('#screenshot-lightbox .lb-img'));
  const y = box.y + box.height / 2;
  const cdp = await page.context().newCDPSession(page);
  await page.clock.runFor(3500);
  await expect(lb).toHaveClass(/lb-idle/);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: 300, y }] });
  for (const x of [260, 200, 120])
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y }] });
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await expect(page.locator('.lb-status')).toContainText('Screenshot 2 of 3');
  expect(await lb.getAttribute('class')).toMatch(/lb-idle/); // read once, as above
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: 195, y }] });
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await expect(lb).not.toHaveClass(/lb-idle/);
});

test("F1 edge: on a phone, a swipe past the panel's last item stays on it", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'phone', 'touch only');
  await asPlayer(page, ALICE);
  await page.goto('/lists/owned?game=1145360');
  const current = page.locator('.panel-film-item[aria-current="true"]');
  await page.getByRole('button', { name: 'Screenshot 3 of 3' }).click();
  await expect(current).toHaveAccessibleName('Screenshot 3 of 3');
  const box = await visibleBox(page.locator('#panel-hero .panel-hero-img'));
  const y = box.y + box.height / 2;
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: 300, y }] });
  for (const x of [260, 200, 120])
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y }] });
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await expect(current).toHaveAccessibleName('Screenshot 3 of 3');
  await page.getByRole('button', { name: 'Previous', exact: true }).click();
  await expect(current).toHaveAccessibleName('Screenshot 2 of 3');
});

test("F1 edge: on a phone, a slow right swipe on the panel's media steps it, without closing the panel", async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== 'phone', 'touch only');
  await page.clock.install();
  await asPlayer(page, ALICE);
  await page.goto('/lists/owned?game=1145360');
  const current = page.locator('.panel-film-item[aria-current="true"]');
  await page.getByRole('button', { name: 'Screenshot 2 of 3' }).click();
  // Synthetic events: Chromium holds back real touchmoves within its slop, the ones that matter here.
  await page.locator('#panel-hero .panel-hero-img').evaluate((img) => {
    const y = img.getBoundingClientRect().top + 20;
    const fire = (type: string, x: number) => {
      const touch = new Touch({ identifier: 1, target: img, clientX: x, clientY: y });
      const touches = type === 'touchend' ? [] : [touch];
      img.dispatchEvent(new TouchEvent(type, { bubbles: true, cancelable: true, touches, changedTouches: [touch] }));
    };
    fire('touchstart', 100);
    // 7 px decides the panel's own swipe (6 px) before the hero's (8 px).
    for (const x of [107, 115, 160, 220]) fire('touchmove', x);
    fire('touchend', 220);
  });
  await expect(current).toHaveAccessibleName('Screenshot 1 of 3');
  await page.clock.runFor(500);
  await expect(page.locator('#panel-title')).toBeVisible();
});

test('F1 edge: on a phone, the previous/next media buttons sit clear of the media and its controls', async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== 'phone', 'phone layout');
  await fakePlayback(page);
  await asPlayer(page, ALICE);
  const overlap = (a: Box, b: Box) =>
    a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
  type Box = { x: number; y: number; width: number; height: number };
  const clear = async (selector: string) => {
    for (const el of await page.locator(selector).all()) {
      const m = await visibleBox(el);
      for (const name of ['Previous screenshot', 'Next screenshot']) {
        const b = await visibleBox(page.getByRole('button', { name }));
        expect(overlap(b, m), `${name} vs ${selector}`).toBe(false);
      }
    }
  };
  await page.goto('/lists/owned?game=1145360&shot=s1');
  await clear('#screenshot-lightbox .lb-img');
  await page.goto('/lists/owned?game=1145360&shot=v1');
  await page.getByRole('button', { name: 'Play trailer' }).click();
  // At the ends of the trailer's control row.
  await clear('#screenshot-lightbox :is(.lb-vc-row > *, .lb-vc-scrub)');
});

test("F1 edge: the viewer's toolbar holds only Present, on a computer, fullscreen, zoom and close", async ({
  page,
}, testInfo) => {
  await page.clock.install();
  await page.clock.pauseAt(Date.now() + 1000); // load would otherwise outlast the lightbox's timers (testing.md)
  await asPlayer(page, ALICE);
  await page.goto('/lists/owned?game=1145360&shot=s1');
  // The address bar already holds the media's link (`?shot=`), so there is no copy button.
  const buttons = page.locator('.lb-toolbar-right button');
  await expect(buttons.last()).toBeVisible();
  await expect(buttons.first()).toBeVisible({ visible: testInfo.project.name === 'desktop' });
  expect(await buttons.evaluateAll((els) => els.map((el) => el.getAttribute('aria-label')))).toEqual([
    'Present this media',
    'Enter fullscreen',
    'Zoom',
    'Close lightbox',
  ]);
});

test('F1 edge: a trailer fills the window, fullscreen or not, its controls over it', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'desktop', 'desktop layout');
  await fakePlayback(page);
  await asPlayer(page, ALICE);
  await page.goto('/lists/owned?game=1145360&shot=v1');
  await page.getByRole('button', { name: 'Play trailer' }).click();
  const video = await visibleBox(page.locator('#screenshot-lightbox .lb-video'));
  expect(video).toEqual({ x: 0, y: 0, width: 1440, height: 900 });
});

test('I2 edge: Space on a focused lightbox button presses that button, not play/pause', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'desktop', 'keyboard');
  await fakePlayback(page);
  await asPlayer(page, ALICE);
  await page.goto('/lists/owned?game=1145360&shot=v1');
  await page.getByRole('button', { name: 'Play trailer' }).click();
  const mute = page.locator('.lb-vc-mute');
  await mute.focus();
  await page.keyboard.press(' ');
  await expect(mute).toHaveAccessibleName('Unmute');
  await expect(page.locator('.lb-vc-play')).toHaveAccessibleName('Pause');
});

test("F1 edge: the viewer's game stepper shows with its other controls, not only on hover", async ({ page }) => {
  await asPlayer(page, ALICE);
  await page.goto('/lists/owned?game=1145360&shot=s1');
  await page.mouse.move(720, 450);
  for (const sel of ['.lb-caption-pos', '.lb-game-prev', '.lb-game-next'])
    await expect(page.locator(`#screenshot-lightbox ${sel}`)).toHaveCSS('opacity', '1');
  // Tab reaches the stepper too.
  const prev = page.locator('#screenshot-lightbox .lb-game-prev');
  for (let i = 0; i < 10 && !(await prev.evaluate((el) => el === document.activeElement)); i++)
    await page.keyboard.press('Tab');
  await expect(prev).toBeFocused();
});

test("F1 edge: the viewer's ↑/↓ game buttons stay put from game to game", async ({ page }) => {
  await asPlayer(page, ALICE);
  await mockApi(page, { states: ['many-shots'] });
  await page.goto('/lists/owned?game=1145360&shot=s1');
  const boxes = () =>
    page.evaluate(() =>
      // Layout offsets: a key hides the controls, drifting them a few pixels as they go.
      ['.lb-game-prev', '.lb-game-next'].map((sel) => {
        const el = document.querySelector<HTMLElement>(`#screenshot-lightbox ${sel}`)!;
        return [el.offsetLeft, el.offsetTop];
      }),
    );
  await expect(page.locator('.lb-caption-pos')).toHaveText(/^game \d+ \/ 6$/);
  const first = await boxes();
  const names = new Set<string>();
  for (let i = 0; i < 6; i++) {
    const name = (await page.locator('.lb-caption-text').textContent())!;
    names.add(name);
    expect(await boxes()).toEqual(first);
    await page.keyboard.press('ArrowDown');
    await expect(page.locator('.lb-caption-text')).not.toHaveText(name);
  }
  expect(names.size).toBe(6);
  // Nor from one media counter to the next, short or long.
  for (const [key, label] of [
    ['Home', 'Cover'],
    ['End', 'Screenshot 24 of 24'],
  ]) {
    await page.keyboard.press(key);
    await expect(page.locator('.lb-status')).toContainText(label);
    expect(await boxes()).toEqual(first);
  }
});

test("F1 edge: a trailer's Steam title and upload month show beside its number", async ({ page }) => {
  await asPlayer(page, ALICE);
  await mockApi(page, { states: ['named-trailers'] });
  await page.goto('/lists/owned?game=1145360');
  await expect(page.getByRole('button', { name: 'Trailer 1 of 1: Launch Trailer' })).toHaveAttribute(
    'title',
    'Launch Trailer · 2026-10',
  );
  await page.goto('/lists/owned?game=1145360&shot=v1');
  await expect(page.locator('.lb-counter')).toHaveText('2 / 5· Launch Trailer· 2026-10');
  await expect(page.locator('#screenshot-lightbox [role="status"]')).toContainText('Trailer 1 of 1: Launch Trailer');
  await page.getByRole('button', { name: 'Next screenshot' }).click();
  await expect(page.locator('.lb-counter')).toHaveText('3 / 5');
});

test('F1 edge: nothing of the page shows around the media', async ({ page }) => {
  await asPlayer(page, ALICE);
  await page.goto('/lists/owned?game=1145360&shot=s1');
  await expect(page.locator('#screenshot-lightbox .lb-backdrop')).toHaveCSS('background-color', 'rgb(0, 0, 0)');
});

test("F1 edge: the lightbox's counters say what they count", async ({ page }) => {
  await asPlayer(page, ALICE);
  await page.goto('/lists/owned?game=1145360&shot=v1');
  // Two fractions side by side: the game's one says so.
  await expect(page.locator('.lb-caption-pos')).toHaveText(/^game \d+ \/ 6$/);
  await expect(page.locator('.lb-counter')).toHaveText('2 / 5');
  // Read out in full, the game named once: each kind numbered on its own (the banner, trailers, screenshots).
  const status = page.locator('#screenshot-lightbox [role="status"]');
  await expect(status).toHaveText(/^Hades, game \d+ of 6, Trailer 1 of 1$/);
  await page.getByRole('button', { name: 'Next screenshot' }).click();
  await expect(status).toHaveText('Screenshot 1 of 3');
  await expect(page.locator('.lb-counter')).toHaveText('3 / 5');
  await page.getByRole('button', { name: 'Previous screenshot' }).click();
  await page.getByRole('button', { name: 'Previous screenshot' }).click();
  await expect(status).toHaveText('Cover');
  await expect(page.getByRole('dialog', { name: 'Hades media viewer' })).toBeVisible();
});

test(
  "M3 edge: a trailer the browser won't play with sound plays muted and says so; a mute is kept",
  { tag: '@any-width' },
  async ({ page }) => {
    await fakePlayback(page);
    // A browser that plays the stream natively (so it autoplays here) and refuses sound before any click.
    await page.addInitScript(() => {
      HTMLMediaElement.prototype.canPlayType = () => 'maybe';
      const play = HTMLMediaElement.prototype.play;
      HTMLMediaElement.prototype.play = function (this: HTMLMediaElement) {
        return this.muted ? play.call(this) : Promise.reject(new DOMException('No sound yet', 'NotAllowedError'));
      };
    });
    await mockApi(page, { states: ['playable-trailers'] });
    await asPlayer(page, ALICE);
    await page.goto('/lists/owned?game=1145360&shot=v1');
    const unmute = page.locator('.lb-unmute');
    await expect(unmute).toBeVisible();
    await expect(page.locator('.lb-vc-play')).toHaveAccessibleName('Pause'); // playing, muted
    await unmute.click();
    await expect(unmute).toBeHidden();
    expect(await page.locator('.lb-video').evaluate((v: HTMLVideoElement) => v.muted)).toBe(false);
    // The viewer's own mute holds for the next trailer, even after a reload.
    await page.locator('.lb-vc-mute').click();
    await page.goto('/lists/owned?game=1145360&shot=v1');
    await expect(page.locator('.lb-vc-mute')).toHaveAccessibleName('Unmute');
    await expect(unmute).toBeHidden(); // muted by choice, not by the browser
    await expect(page.locator('.lb-vc-play')).toHaveAccessibleName('Pause');
  },
);

test(
  'M3 edge: a trailer that ends offers a replay, and its seek line reads out its time',
  { tag: '@any-width' },
  async ({ page }) => {
    await fakePlayback(page);
    await asPlayer(page, ALICE);
    await page.goto('/lists/owned?game=1145360&shot=v1');
    await page.getByRole('button', { name: 'Play trailer' }).click();
    await expect(page.getByRole('slider', { name: 'Seek' })).toHaveAttribute('aria-valuetext', '0:00 of 0:00');
    // As a browser does at the end: pause, then ended.
    await page.locator('.lb-video').evaluate(async (v: HTMLVideoElement) => {
      v.pause();
      await new Promise((resolve) => setTimeout(resolve));
      v.dispatchEvent(new Event('ended'));
    });
    const replay = page.getByRole('button', { name: 'Replay trailer' });
    await expect(replay).toBeVisible();
    await expect(replay.locator('.lucide-rotate-ccw')).toBeVisible();
    await expect(replay).toContainText('Replay'); // the arrow alone read as undo or refresh
    await replay.click();
    await expect(page.locator('.lb-vc-play')).toHaveAccessibleName('Pause');
  },
);

test('F1 edge: a paused trailer offers a large play button', { tag: '@any-width' }, async ({ page }) => {
  await fakePlayback(page);
  await asPlayer(page, ALICE);
  await page.goto('/lists/owned?game=1145360&shot=v1');
  const bigPlay = page.getByRole('button', { name: 'Play trailer' });
  await expect(bigPlay).toBeVisible();
  await bigPlay.click();
  await expect(bigPlay).toBeHidden();
  await expect(page.locator('.lb-vc-play')).toHaveAccessibleName('Pause');
  // The control draws its state: Pause while playing, not Play.
  await expect(page.locator('.lb-vc-play .lucide-pause')).toBeVisible();
  await expect(page.locator('.lb-vc-play .lucide-play')).toBeHidden();
});

test(
  'F1 edge: a trailer not yet played shows its large play button, not the control bar',
  { tag: '@any-width' },
  async ({ page }) => {
    await fakePlayback(page);
    await asPlayer(page, ALICE);
    await page.goto('/lists/owned?game=1145360&shot=v1');
    await expect(page.getByRole('button', { name: 'Play trailer' })).toBeVisible();
    await expect(page.locator('.lb-vctrls')).toBeHidden();
    await page.getByRole('button', { name: 'Play trailer' }).click();
    await expect(page.locator('.lb-vctrls')).toBeVisible();
  },
);

test("F1 edge: a paused trailer's controls idle out, leaving its large play button", async ({ page }) => {
  await page.clock.install();
  await fakePlayback(page);
  await asPlayer(page, ALICE);
  await page.goto('/lists/owned?game=1145360&shot=v1');
  await page.getByRole('button', { name: 'Play trailer' }).click();
  await page.locator('.lb-vc-play').click(); // pause
  await page.mouse.move(720, 300); // off the button: a control under the mouse stays in sight
  const lb = page.locator('#screenshot-lightbox');
  await page.clock.runFor(3500);
  await expect(lb).toHaveClass(/lb-idle/);
  await expect(page.getByRole('button', { name: 'Play trailer' })).toBeVisible();
});

test(
  'F1 edge: the viewer reopened after closing a playing trailer shows its controls',
  { tag: '@any-width' },
  async ({ page }) => {
    await page.clock.install();
    await fakePlayback(page);
    await asPlayer(page, ALICE);
    await page.goto('/lists/owned?game=1145360&shot=v1');
    await page.getByRole('button', { name: 'Play trailer' }).click();
    await page.getByRole('button', { name: 'Close lightbox' }).click();
    await page.clock.runFor(3500);
    await page.getByRole('link', { name: 'Open in lightbox' }).click();
    const lb = page.locator('#screenshot-lightbox');
    await expect(lb).toHaveAttribute('open');
    expect(await lb.getAttribute('class')).not.toMatch(/lb-idle/); // read once: the idle timer runs again
  },
);

test('F1 edge: on a phone, swiping off a playing trailer leaves hidden controls hidden', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'phone', 'touch only');
  await page.clock.install();
  await fakePlayback(page);
  await asPlayer(page, ALICE);
  await page.goto('/lists/owned?game=1145360&shot=v1');
  await page.getByRole('button', { name: 'Play trailer' }).click();
  const lb = page.locator('#screenshot-lightbox');
  await page.clock.runFor(3500);
  await expect(lb).toHaveClass(/lb-idle/);
  const box = await visibleBox(page.locator('#screenshot-lightbox .lb-video'));
  const y = box.y + box.height / 2;
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: 300, y }] });
  for (const x of [260, 200, 120])
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y }] });
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await expect(page.locator('.lb-status')).toContainText('Screenshot 1 of 3');
  expect(await lb.getAttribute('class')).toMatch(/lb-idle/); // read once, as above
});

test('M1 edge: ←/→ step past a playing trailer; Shift+←/→ and J/L seek it', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'desktop', 'keyboard');
  await fakePlayback(page);
  await asPlayer(page, ALICE);
  await page.goto('/lists/owned?game=1145360&shot=v1');
  const status = page.locator('.lb-status');
  const time = () => page.locator('.lb-video').evaluate((v: HTMLVideoElement) => v.currentTime);
  await page.getByRole('button', { name: 'Play trailer' }).click();
  await page.keyboard.press('Shift+ArrowRight');
  expect(await time()).toBe(5);
  await page.keyboard.press('l');
  expect(await time()).toBe(15);
  await page.keyboard.press('j');
  await page.keyboard.press('Shift+ArrowLeft');
  expect(await time()).toBe(0);
  await expect(status).toContainText('Trailer 1 of 1');
  await page.keyboard.press('ArrowRight');
  await expect(status).toContainText('Screenshot 1 of 3');
});

test('F1 edge: the wheel zooms toward the cursor over the picture only; a sideways swipe steps once', async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== 'desktop', 'mouse');
  await asPlayer(page, ALICE);
  await page.goto('/lists/owned?game=1145360&shot=s1');
  const img = page.locator('#screenshot-lightbox .lb-img');
  await stillShown(page, 'Screenshot 1 of 3');
  const box = await visibleBox(img);
  await page.mouse.move(box.x + 5, 450); // the backdrop, beside the picture
  await page.mouse.move(box.x - 20, 450);
  await page.mouse.wheel(0, -100);
  await expect(img).not.toHaveAttribute('style', /scale/);
  // Over the picture, near its right edge: that edge stays under the cursor.
  const at = { x: box.x + box.width - 40, y: box.y + box.height / 2 };
  await page.mouse.move(at.x, at.y);
  await page.mouse.wheel(0, -100);
  await expect(img).toHaveAttribute('style', /scale\(1\.15\)/);
  const after = await visibleBox(img);
  expect(Math.abs(after.x + after.width - 40 * 1.15 - at.x)).toBeLessThan(1);
  await page.keyboard.press('z'); // back out
  await expect(img).not.toHaveAttribute('style', /scale/);
  // One trackpad gesture, many events: one step. Frozen, so a slow event can't end the gesture early.
  await page.clock.install();
  await page.clock.pauseAt(Date.now() + 60_000);
  const counter = page.locator('#screenshot-lightbox .lb-counter-n'); // not the status line: its debounce is frozen too
  for (let i = 0; i < 8; i++) await page.mouse.wheel(30, 0);
  await expect(counter).toHaveText('4 / 5'); // Screenshot 2 of 3
  await page.clock.runFor(400); // the gesture ends
  for (let i = 0; i < 8; i++) await page.mouse.wheel(-30, 0);
  await expect(counter).toHaveText('3 / 5'); // Screenshot 1 of 3
});

test('F1 edge: on a zoomed screenshot the arrows pan it, and Esc zooms back out before closing', async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== 'desktop', 'keyboard');
  await page.setViewportSize({ width: 800, height: 600 });
  await asPlayer(page, ALICE);
  await page.goto('/lists/owned?game=1145360&shot=s1');
  const img = page.locator('#screenshot-lightbox .lb-img');
  const lb = page.locator('#screenshot-lightbox');
  // Z acts once the still is drawn below its natural size, as its button shows; "not loading" alone holds before it opens.
  await expect(lb.getByRole('button', { name: 'Zoom' })).toBeVisible();
  await page.keyboard.press('z');
  await expect(img).toHaveAttribute('style', /scale\(2\) translate\(0px, 0px\)/);
  await page.keyboard.press('ArrowRight');
  await expect(img).toHaveAttribute('style', /scale\(2\) translate\(-40px, 0px\)/);
  await expect(page.locator('.lb-status')).toContainText('Screenshot 1 of 3'); // panned, not stepped
  await page.keyboard.press('Escape');
  await expect(img).not.toHaveAttribute('style', /scale/);
  await expect(lb).toHaveAttribute('open');
  await page.keyboard.press('Escape');
  await expect(lb).not.toHaveAttribute('open');
});

test('F1 edge: a trailer pauses when the page is hidden, and stays paused', { tag: '@any-width' }, async ({ page }) => {
  await fakePlayback(page);
  await asPlayer(page, ALICE);
  await page.goto('/lists/owned?game=1145360&shot=v1');
  await page.getByRole('button', { name: 'Play trailer' }).click();
  await expect(page.locator('.lb-vc-play')).toHaveAccessibleName('Pause');
  const setHidden = (hidden: boolean) =>
    page.evaluate((h) => {
      Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => (h ? 'hidden' : 'visible') });
      document.dispatchEvent(new Event('visibilitychange'));
    }, hidden);
  await setHidden(true);
  await setHidden(false);
  await expect(page.locator('.lb-vc-play')).toHaveAccessibleName('Play');
  await expect(page.getByRole('button', { name: 'Play trailer' })).toBeVisible();
});

test("M3 edge: on a phone, the tap that brings back a trailer's controls leaves it playing", async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== 'phone', 'touch only');
  await page.clock.install();
  await fakePlayback(page);
  await asPlayer(page, ALICE);
  await page.goto('/lists/owned?game=1145360&shot=v1');
  await page.getByRole('button', { name: 'Play trailer' }).tap();
  const lb = page.locator('#screenshot-lightbox');
  await page.clock.runFor(3500);
  await expect(lb).toHaveClass(/lb-idle/);
  await page.locator('.lb-video').tap();
  await expect(lb).not.toHaveClass(/lb-idle/);
  await expect(page.locator('.lb-vc-play')).toHaveAccessibleName('Pause');
  // A tap toggles the controls, as photo and video players do; the centre button plays and pauses.
  const offCentre = { position: { x: 195, y: 250 } };
  await page.locator('.lb-video').tap(offCentre);
  await expect(lb).toHaveClass(/lb-idle/);
  await expect(page.locator('.lb-vc-play')).toHaveAccessibleName('Pause');
  await page.locator('.lb-video').tap(offCentre);
  await page.getByRole('button', { name: 'Pause trailer' }).tap();
  await expect(page.locator('.lb-vc-play')).toHaveAccessibleName('Play');
});

test('M3 edge: on a phone, a double-tap seek leaves the trailer playing', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'phone', 'touch only');
  await page.clock.install();
  await fakePlayback(page);
  await asPlayer(page, ALICE);
  await page.goto('/lists/owned?game=1145360&shot=v1');
  await page.getByRole('button', { name: 'Play trailer' }).tap();
  await page.clock.runFor(3500); // controls idled out: the first tap only brings them back
  await expect(page.locator('#screenshot-lightbox')).toHaveClass(/lb-idle/);
  // Paused, so a slow tap under load still lands within the double-tap's 300 ms.
  await page.clock.pauseAt((await page.evaluate(() => Date.now())) + 1000);
  const box = await visibleBox(page.locator('.lb-video'));
  const point = { x: box.x + box.width * 0.85, y: box.y + box.height / 2 };
  const cdp = await page.context().newCDPSession(page);
  const tap = async (times: number) => {
    for (let i = 0; i < times; i++) {
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [point] });
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    }
  };
  const time = () => page.locator('.lb-video').evaluate((v: HTMLVideoElement) => v.currentTime);
  await tap(2);
  await expect(page.locator('.lb-seek-flash-right')).toHaveClass(/lb-seek-flash--show/);
  expect(await time()).toBe(10);
  // Each further tap on that side adds 10 s more, as YouTube's do.
  await tap(1);
  await expect(page.locator('.lb-seek-flash-right')).toHaveText('20s');
  expect(await time()).toBe(20);
  await page.clock.runFor(1000);
  await expect(page.locator('.lb-vc-play')).toHaveAccessibleName('Pause');
});

test('F1 edge: on a phone, a sideways swipe drags the next media in beside the one leaving', async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== 'phone', 'touch only');
  await asPlayer(page, ALICE);
  // The panel's settle-delayed loads land right after the media do: a gesture during them loses touches (C224).
  const panelSettled = page.waitForResponse('**/api/game-news/**');
  await page.goto('/lists/owned?game=1145360&shot=s1');
  await stillShown(page, 'Screenshot 1 of 3');
  await panelSettled;
  const peek = page.locator('.lb-peek');
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: 300, y: 420 }] });
  for (let x = 280; x >= 200; x -= 20)
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y: 420 }] });
  await expect(peek).toBeVisible();
  await expect(peek).toHaveAttribute('src', /Screenshot%202/);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await expect(peek).toBeHidden();
  await expect(page.locator('.lb-status')).toContainText('Screenshot 2 of 3');
});

test('F1 edge: on a phone, a pinch zooms around the point between the fingers', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'phone', 'touch only');
  await page.clock.install();
  await page.clock.pauseAt(Date.now() + 1000); // load would otherwise outlast the lightbox's timers (testing.md)
  await asPlayer(page, ALICE);
  await page.goto('/lists/owned?game=1145360&shot=s1');
  const img = page.locator('#screenshot-lightbox .lb-img');
  // The counter, not the status line: paused, its debounced write waits.
  await expect(page.locator('.lb-counter-n')).toHaveText('3 / 5'); // screenshot 1 of 3, after the trailers
  await expect(page.locator('#screenshot-lightbox')).not.toHaveClass(/lb--loading/);
  const before = await visibleBox(img);
  const mid = { x: before.x + before.width * 0.75, y: before.y + before.height / 2 };
  const cdp = await page.context().newCDPSession(page);
  const fingers = (gap: number) => [
    { x: mid.x - gap, y: mid.y },
    { x: mid.x + gap, y: mid.y },
  ];
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: fingers(20) });
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: fingers(40) });
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await expect(img).toHaveAttribute('style', /scale\(2\)/);
  const after = await visibleBox(img);
  // The same spot of the picture is still between the fingers.
  expect(Math.abs((mid.x - after.x) / after.width - 0.75)).toBeLessThan(0.01);
});

test('M1 edge: on a phone, swiping down closes a lightbox with no list of games to page', async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== 'phone', 'touch only');
  await asPlayer(page, ALICE);
  await page.goto('/lists/wishlist?game=1145360&shot=s1'); // Hades isn't on the wishlist: no game to page to
  const lb = page.locator('#screenshot-lightbox');
  await expect(lb).toHaveAttribute('open');
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: 195, y: 350 }] });
  for (let y = 360; y <= 500; y += 20)
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: 195, y }] });
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await expect(lb).not.toHaveAttribute('open');
  await expect(page.locator('#panel-title')).toHaveText('Hades');
});

test(
  "F1 edge: Back closes the lightbox, then the game, in a tab past the browser's 50-entry history cap",
  { tag: '@any-width' },
  async ({ page }) => {
    await asPlayer(page, ALICE);
    await page.goto('/lists/owned');
    // Stamped as the router stamps its pushes; Chromium stops growing `history.length` at 50.
    await page.evaluate(() => {
      for (let i = 0; i < 52; i++) history.pushState({ ...history.state, _depth: history.length - 1 }, '');
    });
    await row(page, 'Hades').getByText('Hades').click();
    await page.getByRole('link', { name: 'Open in lightbox' }).click();
    await expect(page).toHaveURL(/&shot=banner/);
    await page.goBack();
    await expect(page.locator('#screenshot-lightbox')).not.toHaveAttribute('open');
    await expect(page.locator('#game-panel')).toBeVisible();
    await expect(page).toHaveURL(/\?game=1145360$/);
    await page.goBack();
    await expect(page.locator('#game-panel')).toBeHidden();
    await expect(page).toHaveURL(/\/lists\/owned$/);
  },
);

test('F1 edge: Back closes the lightbox before the game behind it', { tag: '@any-width' }, async ({ page }) => {
  await asPlayer(page, ALICE);
  await page.goto('/lists/owned');
  await row(page, 'Hades').getByText('Hades').click();
  await page.getByRole('link', { name: 'Open in lightbox' }).click();
  await expect(page).toHaveURL(/&shot=banner/);
  await page.goBack();
  await expect(page.locator('#screenshot-lightbox')).not.toHaveAttribute('open');
  await expect(page.locator('#game-panel')).toBeVisible();
  await expect(page).toHaveURL(/\?game=1145360$/);
});

test('I2 edge: the lightbox opens focused on its media, with no ring; Tab brings one to its controls', async ({
  page,
}, testInfo) => {
  await asPlayer(page, ALICE);
  await page.goto('/lists/owned?game=1145360');
  const hero = page.getByRole('link', { name: 'Open in lightbox' });
  const ring = () => page.evaluate(() => document.activeElement!.matches(':focus-visible'));
  if (testInfo.project.name === 'phone') await hero.tap();
  else {
    await hero.focus();
    await page.keyboard.press('Enter');
  }
  await expect(page.locator('.lb-surface')).toBeFocused();
  // Opaque, so the panel behind doesn't show through around the media.
  await expect(page.locator('.lb-backdrop')).toHaveCSS('background-color', 'rgb(0, 0, 0)');
  await expect(page.locator('.lb-surface')).toHaveCSS('outline-style', 'none');
  if (testInfo.project.name === 'phone') return;
  await page.keyboard.press('Tab');
  await expect(page.locator('#screenshot-lightbox button:focus')).toHaveCount(1);
  expect(await ring()).toBe(true);
});

test('I2 edge: Tab cycles the lightbox controls on a game with a single item', async ({ page }, testInfo) => {
  // Serves the cover from localhost, so it loads instead of showing its Retry.
  await mockApi(page, { states: ['slow-media'] });
  await asPlayer(page, ALICE);
  await page.goto('/lists/owned?game=620');
  await page.getByRole('link', { name: 'Open in lightbox' }).focus();
  await page.keyboard.press('Enter');
  const img = page.locator('.lb-img');
  await expect.poll(() => img.evaluate((el: HTMLImageElement) => el.naturalWidth)).toBeGreaterThan(0);
  await expect(page.locator('.lb-surface')).toBeFocused();
  const focused = () =>
    page.evaluate(() => {
      const el = document.activeElement as HTMLElement;
      return el.checkVisibility({ visibilityProperty: true }) ? el.ariaLabel : null;
    });
  const seen: (string | null)[] = [];
  for (let i = 0; i < 6; i++) {
    await page.keyboard.press('Tab');
    seen.push(await focused());
  }
  // Zoom only where the 1280 px cover is drawn smaller: a phone, not desktop.
  const cycle =
    testInfo.project.name === 'phone'
      ? ['Previous game', 'Next game', 'Enter fullscreen', 'Zoom', 'Close lightbox']
      : ['Previous game', 'Next game', 'Present this media', 'Enter fullscreen', 'Close lightbox'];
  expect(seen).toEqual([...cycle, ...cycle].slice(0, 6));
});

test('I2 edge: a focused lightbox control stays visible while the controls idle out', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'desktop', 'keyboard');
  await page.clock.install();
  await asPlayer(page, ALICE);
  await page.goto('/lists/owned?game=1145360&shot=s1');
  await expect(page.locator('.lb-surface')).toBeFocused();
  await page.keyboard.press('Tab');
  const focused = page.locator('#screenshot-lightbox :is(button, a):focus-visible');
  await expect(focused).toHaveCount(1);
  await page.clock.runFor(4000);
  await expect(page.locator('#screenshot-lightbox')).not.toHaveClass(/lb-idle/);
  await expect(focused).toHaveCSS('opacity', '1');
});

test('I2 edge: the lightbox is modal; ? opens the shortcuts over it, and Esc closes the innermost', async ({
  page,
}) => {
  await asPlayer(page, ALICE);
  await page.goto('/lists/owned?game=1145360&shot=s1');
  const lb = page.locator('#screenshot-lightbox');
  await expect(page.locator('.lb-status')).toContainText('Screenshot 1 of 3');
  expect(await lb.evaluate((d) => d.matches(':modal'))).toBe(true); // the page behind is inert
  await page.keyboard.press('?');
  const shortcuts = page.getByRole('dialog', { name: 'Keyboard shortcuts' });
  await expect(shortcuts).toBeVisible();
  await page.keyboard.press('ArrowRight'); // the shortcuts dialog has the keyboard
  await page.keyboard.press('Escape');
  await expect(shortcuts).toBeHidden();
  await expect(lb).toHaveAttribute('open');
  await expect(page.locator('.lb-status')).toContainText('Screenshot 1 of 3');
  await page.keyboard.press('Escape');
  await expect(lb).not.toHaveAttribute('open');
  await expect(page.locator('#panel-title')).toHaveText('Hades');
  await expect(page).toHaveURL(/\?game=1145360$/);
});

test(
  'I2 edge: a lightbox the browser closes itself leaves the address and history as a close does',
  { tag: '@any-width' },
  async ({ page }) => {
    await asPlayer(page, ALICE);
    await page.goto('/lists/owned');
    await row(page, 'Hades').getByText('Hades').click();
    await page.getByRole('link', { name: 'Open in lightbox' }).click();
    await expect(page).toHaveURL(/&shot=/);
    // As the browser does when it won't let `cancel` be cancelled (no user activation since the last).
    await page.locator('#screenshot-lightbox').evaluate((d) => (d as HTMLDialogElement).close());
    await expect(page).toHaveURL(/\?game=1145360$/);
    await expect(page.locator('#panel-title')).toHaveText('Hades');
    await page.goBack();
    await expect(page.locator('#game-panel')).toBeHidden();
    await expect(page).toHaveURL(/\/lists\/owned$/);
  },
);

test('F1 edge: closing the lightbox moves the list only to a game stepped to under it', async ({ page }) => {
  await mockApi(page, { states: ['big-library'] });
  await asPlayer(page, ALICE);
  await page.goto('/lists/owned');
  await expect(page.locator('tr.dt-tr').nth(45)).toHaveCount(1); // well below the fold
  const key = await page.locator('tr.dt-tr').nth(45).getAttribute('data-row-key');
  const target = page.locator(`tr.dt-tr[data-row-key="${key}"]`);
  await target.locator('td').nth(1).click();
  await expect(page).toHaveURL(new RegExp(`game=${key}`));
  await expect(target).toBeInViewport();
  // The viewer browses away from it, then looks at its media.
  await page.evaluate(() => {
    scrollTo(0, 0);
    document.querySelector('.app-scroll')?.scrollTo(0, 0);
  });
  await expect(target).not.toBeInViewport();
  await page.getByRole('link', { name: 'Open in lightbox' }).click();
  await expect(page.locator('#screenshot-lightbox')).toHaveAttribute('open', '');
  await page.keyboard.press('Escape');
  await expect(page.locator('#screenshot-lightbox')).toBeHidden();
  await expect(target).not.toBeInViewport();
});

test(
  'F1 edge: under reduced motion the lightbox opens and closes without morphing',
  { tag: '@any-width' },
  async ({ page }) => {
    await asPlayer(page, ALICE);
    await page.goto('/lists/owned?game=1145360');
    await expect(page.locator('.panel-hero-img')).not.toHaveClass(/loading/);
    await page.evaluate(() => {
      const w = window as unknown as { transitions: number };
      w.transitions = 0;
      const start = document.startViewTransition.bind(document);
      document.startViewTransition = (cb) => (w.transitions++, start(cb));
    });
    await page.getByRole('link', { name: 'Open in lightbox' }).click();
    await expect(page.locator('#screenshot-lightbox')).toHaveAttribute('open');
    await page.keyboard.press('ArrowRight');
    await expect(page.locator('.lb-status')).toContainText('Trailer 1 of 1');
    await page.keyboard.press('Escape');
    await expect(page.locator('#screenshot-lightbox')).toBeHidden();
    expect(await page.evaluate(() => (window as unknown as { transitions: number }).transitions)).toBe(0);
  },
);

test.describe('with motion on', () => {
  test.use({ reducedMotion: 'no-preference' });

  test(
    "F1 edge: a click on the panel's picture grows it into the lightbox, focused, Back closing only that",
    { tag: '@any-width' },
    async ({ page }) => {
      await asPlayer(page, ALICE);
      await page.goto('/lists/owned?game=1145360');
      await page.getByRole('button', { name: 'Screenshot 1 of 3' }).click();
      await expect(page.locator('.panel-hero-img')).not.toHaveClass(/loading/);
      const started = page.evaluate(
        () =>
          new Promise<boolean>((resolve) => {
            const start = document.startViewTransition.bind(document);
            document.startViewTransition = (cb) => (resolve(true), start(cb));
          }),
      );
      await page.getByRole('link', { name: 'Open in lightbox' }).click();
      expect(await started).toBe(true);
      await expect(page.locator('.lb-surface')).toBeFocused();
      await expect(page.locator('#screenshot-lightbox')).toHaveCSS('opacity', '1');
      await expect(page.locator('.lb-img')).toHaveAttribute('src', /Screenshot%201%3C/);
      await expect(page.locator('.lb-img')).toHaveCSS('opacity', '1');
      await expect(page.locator('[style*="view-transition-name"]')).toHaveCount(0);
      await page.goBack();
      await expect(page.locator('#screenshot-lightbox')).toBeHidden();
      await expect(page.locator('#panel-title')).toHaveText('Hades');
    },
  );

  test(
    'F1 edge: closing the lightbox shrinks its picture back into the panel; a step fades the old one out',
    { tag: '@any-width' },
    async ({ page }) => {
      await asPlayer(page, ALICE);
      await page.goto('/lists/owned?game=1145360');
      await page.getByRole('button', { name: 'Screenshot 1 of 3' }).click();
      await expect(page.locator('.panel-hero-img')).not.toHaveClass(/loading/);
      await page.getByRole('link', { name: 'Open in lightbox' }).click();
      await expect(page.locator('#screenshot-lightbox')).toHaveCSS('opacity', '1');
      await expect(page.locator('.lb-img')).not.toHaveClass(/lb-anim/);
      // Recorded as they happen: the ghost and the entry class live only as long as the animation, which load can outrun.
      await page.evaluate(() => {
        const w = window as unknown as { seen: string[] };
        w.seen = [];
        const img = document.querySelector('.lb-img')!;
        new MutationObserver(() => w.seen.push(img.className)).observe(img, { attributeFilter: ['class'] });
        new MutationObserver((records) => {
          for (const r of records)
            for (const n of r.addedNodes) if ((n as Element).classList?.contains('lb-ghost')) w.seen.push('ghost');
        }).observe(document.querySelector('.lb-stage')!, { childList: true });
      });
      await page.keyboard.press('ArrowRight');
      const seen = () => page.evaluate(() => (window as unknown as { seen: string[] }).seen);
      await expect.poll(seen).toContain('ghost');
      await expect.poll(seen).toContainEqual(expect.stringMatching(/lb-anim-right/));
      await expect(page.locator('.lb-ghost')).toHaveCount(0); // gone once faded
      await expect(page.locator('.lb-img')).not.toHaveClass(/lb-anim/);
      await page.evaluate(() => {
        const w = window as unknown as { transitions: number };
        w.transitions = 0;
        const start = document.startViewTransition.bind(document);
        document.startViewTransition = (cb) => (w.transitions++, start(cb));
      });
      await page.keyboard.press('Escape');
      expect(await page.evaluate(() => (window as unknown as { transitions: number }).transitions)).toBe(1);
      await expect(page.locator('#screenshot-lightbox')).toBeHidden();
      await expect(page.locator('.panel-hero-img')).toHaveAttribute('src', /Screenshot%202/);
      await expect(page.locator('[style*="view-transition-name"]')).toHaveCount(0);
      await expect(page.locator('.panel-hero-open')).toBeFocused();
    },
  );

  test('F1 edge: a swiped-away screenshot carries on out beside the next, not fading where it was let go', async ({
    page,
  }, testInfo) => {
    test.skip(testInfo.project.name !== 'phone', 'touch only');
    await page.goto('/game/1145360?shot=s1');
    const img = page.locator('#screenshot-lightbox .lb-img');
    await expect(img).toHaveAttribute('alt', /Screenshot 1 of 3/); // not the lone Cover: it takes no step
    await expect(img).toHaveCSS('opacity', '1');
    // Read as it's added: it lives only for its animation.
    await page.evaluate(() => {
      const w = window as unknown as { ghost: { animation: string; to: string } | null };
      w.ghost = null;
      new MutationObserver((records) => {
        for (const r of records)
          for (const n of r.addedNodes) {
            const el = n as HTMLElement;
            if (!el.classList?.contains('lb-ghost')) continue;
            w.ghost = { animation: getComputedStyle(el).animationName, to: el.style.getPropertyValue('--lb-exit-to') };
          }
      }).observe(document.querySelector('.lb-stage')!, { childList: true });
    });
    const box = await visibleBox(img);
    const y = box.y + box.height / 2;
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: 300, y }] });
    for (const x of [260, 200, 120])
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y }] });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await expect(page.locator('.lb-status')).toContainText('Screenshot 2 of 3');
    const ghost = await page.evaluate(() => (window as unknown as { ghost: { animation: string; to: string } }).ghost);
    const enterFrom = await img.evaluate((el) => el.style.getPropertyValue('--lb-enter-from'));
    // As far as the next one comes in, so the two move as one.
    expect(ghost.animation).toBe('lb-exit');
    expect(parseFloat(ghost.to)).toBe(-parseFloat(enterFrom));
  });

  test('F1 edge: a step while the last slide still runs restarts it, leaving one outgoing picture', async ({
    page,
  }) => {
    await page.clock.install();
    await page.goto('/game/1145360?shot=s1');
    const img = page.locator('#screenshot-lightbox .lb-img');
    await expect(img).toHaveAttribute('alt', /Screenshot 1 of 3/); // not the lone Cover: it takes no step
    await expect(img).toHaveCSS('opacity', '1');
    await page.clock.pauseAt(Date.now() + 60_000);
    await page.clock.runFor(1000);
    // Slowed down, so the next step lands during the slide whatever the machine's pace.
    await page.addStyleTag({ content: '.lb-ghost, .lb-img { animation-duration: 60s !important; }' });
    await page.keyboard.press('ArrowRight');
    await expect(img).toHaveClass(/lb-anim-right/);
    await expect(page.locator('.lb-ghost')).toHaveCount(1);
    await img.evaluate((el) => ((window as unknown as { first: Animation }).first = el.getAnimations()[0]));
    await page.clock.runFor(300); // past the burst window, which would swap in place
    await page.keyboard.press('ArrowLeft');
    await expect(img).toHaveClass(/lb-anim-left/);
    const restarted = await img.evaluate((el) => {
      const anims = el.getAnimations();
      return anims.length === 1 && anims[0] !== (window as unknown as { first: Animation }).first;
    });
    expect(restarted).toBe(true);
    await expect(page.locator('.lb-ghost')).toHaveCount(1);
  });

  test('F1 edge: a key step pushes the picture out a screen away, with no crossfade', async ({ page }) => {
    await page.goto('/game/1145360?shot=s1');
    const img = page.locator('#screenshot-lightbox .lb-img');
    await expect(img).toHaveAttribute('alt', /Screenshot 1 of 3/); // not the lone Cover: it takes no step
    await expect(img).toHaveCSS('opacity', '1');
    // The open's own animations done, named if not: only the step's are recorded (the lightbox's only: testing.md).
    await expect
      .poll(() =>
        img.evaluate(() =>
          document
            .querySelector('#screenshot-lightbox')!
            .getAnimations({ subtree: true })
            .filter((a) => a.playState === 'running')
            .map(
              (a) =>
                `${((a.effect as KeyframeEffect).target as Element).className}: ${(a as CSSAnimation).animationName ?? (a as CSSTransition).transitionProperty}`,
            ),
        ),
      )
      .toEqual([]);
    // Read as they start: each lives only for its animation.
    await page.evaluate(() => {
      const w = window as unknown as { anims: string[] };
      w.anims = [];
      const record = (el: Element) => {
        for (const a of el.getAnimations()) {
          const frames = (a.effect as KeyframeEffect).getKeyframes();
          const name = (a as CSSAnimation).animationName ?? (a as CSSTransition).transitionProperty;
          w.anims.push(`${el.className}: ${frames.some((f) => 'opacity' in f) ? 'fades' : 'slides'} (${name})`);
        }
      };
      document
        .querySelector('.lb-surface')!
        .addEventListener('animationstart', (e) => record(e.target as Element), true);
    });
    await page.keyboard.press('ArrowRight');
    await expect(page.locator('.lb-status')).toContainText('Screenshot 2 of 3');
    const anims = () => page.evaluate(() => (window as unknown as { anims: string[] }).anims);
    await expect
      .poll(anims)
      .toEqual(expect.arrayContaining(['lb-ghost: slides (lb-exit)', 'lb-img lb-anim-right: slides (lb-enter)']));
    expect(await anims()).not.toEqual(expect.arrayContaining([expect.stringMatching(/fades/)]));
    const width = await page.evaluate(() => innerWidth);
    expect(await img.evaluate((el) => el.style.getPropertyValue('--lb-enter-from'))).toBe(`${width}px 0`);
  });

  test('F1 edge: stepping off a trailer fades it out too, not through black', async ({ page }) => {
    await fakePlayback(page);
    await mockApi(page, { states: ['playable-trailers'] });
    await page.clock.install();
    await page.goto('/game/1145360?shot=v1');
    const video = page.locator('#screenshot-lightbox .lb-video');
    await expect(video).toBeVisible();
    await page.clock.pauseAt(Date.now() + 60_000);
    // Each step after the last one's burst window (a burst swaps in place).
    const apart = () => page.clock.runFor(1000);
    // Counted as added: each lives only for its fade.
    await page.evaluate(() => {
      const w = window as unknown as { ghosts: string[] };
      w.ghosts = [];
      new MutationObserver((records) => {
        for (const r of records)
          for (const n of r.addedNodes) {
            const el = n as HTMLElement;
            if (el.classList?.contains('lb-ghost')) w.ghosts.push(el instanceof HTMLImageElement ? el.src : el.tagName);
          }
      }).observe(document.querySelector('.lb-stage')!, { childList: true });
    });
    const ghosts = () => page.evaluate(() => (window as unknown as { ghosts: string[] }).ghosts);
    // No frame yet (the fixture stream never has one, whatever its readyState says): its poster fades out.
    await video.evaluate((v: HTMLVideoElement) =>
      Object.defineProperty(v, 'readyState', { configurable: true, get: () => 2 }),
    );
    await page.keyboard.press('ArrowRight');
    await expect.poll(ghosts).toEqual([expect.stringMatching(/Trailer/)]);
    // A frame: it does.
    await apart();
    await page.keyboard.press('ArrowLeft');
    await video.evaluate((v: HTMLVideoElement) => {
      for (const [k, n] of [
        ['videoWidth', 320],
        ['videoHeight', 180],
      ] as const)
        Object.defineProperty(v, k, { configurable: true, get: () => n });
    });
    await apart();
    await page.keyboard.press('ArrowRight');
    await expect.poll(ghosts).toEqual([expect.stringMatching(/Trailer/), expect.anything(), 'CANVAS']);
  });
});

test(
  'I2 edge: Esc in the lightbox closes only it, drops its shot from the URL, and one Back closes the game',
  { tag: '@any-width' },
  async ({ page }) => {
    await asPlayer(page, ALICE);
    await page.goto('/about');
    await page.goto('/lists/owned');
    await row(page, 'Hades').getByText('Hades').click();
    await page.getByRole('link', { name: 'Open in lightbox' }).click();
    await expect(page).toHaveURL(/&shot=banner/);
    await page.keyboard.press('Escape');
    await expect(page.locator('#screenshot-lightbox')).not.toHaveAttribute('open');
    await expect(page.locator('#panel-title')).toHaveText('Hades');
    await expect(page).toHaveURL(/\?game=1145360$/);
    await page.goBack();
    await expect(page.locator('#game-panel')).toBeHidden();
    await expect(page).toHaveURL(/\/lists\/owned$/);
  },
);
