// The presentation window and the live lightbox (journey C8).
import type { Locator, Page } from '@playwright/test';
import { test, expect } from './test.ts';
import { mockApi } from './mockApi.ts';
import { HEARTBEAT_MS, PRESENTATION_CHANNEL } from '../public/presentationProtocol.ts';
import { hookPresentation, type PresentationHooks, type PresTest } from './presentationHooks.ts';
import { asPlayer, gate, visibleBox } from './state.ts';
import { rankChosen } from './rows.ts';
import { stillShown, reachForControls, fakePlayback } from './lightbox.ts';
import { ALICE } from './fixtures.ts';

// The presentation window, which P opens.
async function startPresenting(page: Page) {
  const popup = page.waitForEvent('popup');
  await page.keyboard.press('p');
  return popup;
}

// The remote's picture, in the nav or a preview: the live lightbox, which the TV follows.
async function goLive(page: Page) {
  const lightbox = page.locator('#screenshot-lightbox');
  const open = (await lightbox.getAttribute('open')) !== null;
  const picture = (open ? lightbox : page.getByRole('banner')).getByRole('button', { name: "Open what's on the TV" });
  await picture.click();
  await expect(lightbox.locator('.lb-live')).toContainText('Live on TV');
}

// Where the lightbox's own trailer is, not the TV's.
const localTrailer = (page: Page) =>
  page.locator('#screenshot-lightbox video').evaluate((v: HTMLVideoElement) => ({
    t: Math.round(v.currentTime),
    paused: v.paused,
    muted: v.muted,
  }));

// Says something to the TV as the main window would (for what no control sends yet).
async function tellTv(page: Page, body: Record<string, unknown>) {
  await page.evaluate(
    ([name, body]) => {
      const main = sessionStorage.getItem('playshelf-presentation-main');
      const channel = new BroadcastChannel(name as string);
      channel.postMessage({ main, ...(body as object) });
      channel.close();
    },
    [PRESENTATION_CHANNEL, body] as const,
  );
}

// Says something to the main window as the TV would (a message its page can't be made to send).
async function tellMain(shown: Page, body: Record<string, unknown>) {
  await shown.evaluate(
    ([name, body]) => {
      const channel = new BroadcastChannel(name as string);
      channel.postMessage({ main: new URLSearchParams(location.search).get('main'), ...(body as object) });
      channel.close();
    },
    [PRESENTATION_CHANNEL, body] as const,
  );
}

// The media main sent the TV, in order (the TV's own log: `hookPresentation`).
async function sentOnAir(shown: Page) {
  return shown.evaluate(() =>
    (window as unknown as { presTest: PresTest }).presTest.heard
      .filter((m) => m.type === 'onAir')
      .map((m) => m.onAir as { appid: number; item: { shotId: string } }),
  );
}

async function sentShots(shown: Page) {
  return (await sentOnAir(shown)).map((m) => m.item.shotId);
}

// Keys pressed in one task, quicker than any settle delay: on the lightbox's surface, as the keyboard would.
async function stepsAtOnce(page: Page, keys: string[]) {
  await page.evaluate((keys) => {
    const surface = document.querySelector('#screenshot-lightbox .lb-surface')!;
    for (const key of keys)
      surface.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
  }, keys);
}

// What the TV last reported of its trailer.
async function lastPlayback(shown: Page) {
  return shown.evaluate(
    () => (window as unknown as { presTest: PresTest }).presTest.heard.findLast((m) => m.type === 'playback')?.playback,
  );
}

test.describe(() => {
  test.beforeEach(({}, testInfo) => {
    test.skip(testInfo.project.name === 'phone', 'a second screen is a desktop setup');
  });

  test('C8.1-4,7-8: the presentation window shows only what is presented, stays fullscreen, and stops from the nav', async ({
    page,
  }) => {
    await page.goto('/game/1145360');
    await expect(page.locator('#panel-title')).toHaveText('Hades');
    const shown = await startPresenting(page);
    await expect(shown.locator('.pres-caption-name')).toHaveText('Hades');
    const chip = page.getByRole('banner').locator('.present-chip');
    await expect(chip).toContainText('Hades');
    // Chromium 159 grants fullscreen only to a focused window, and a headless popup opens unfocused. Remove once https://github.com/microsoft/playwright/issues/44288 is fixed
    await shown.bringToFront();
    await shown.keyboard.press('f');
    await expect.poll(() => shown.evaluate(() => !!document.fullscreenElement)).toBe(true);

    await page.getByPlaceholder('Look up any game…').fill('Portal 2');
    await page.locator('.game-search-result', { hasText: 'Portal 2' }).first().click();
    await expect(page.locator('#panel-title')).toHaveText('Portal 2');
    await expect(shown.locator('.pres-caption-name')).toHaveText('Hades');

    await page.getByRole('button', { name: 'More actions' }).click();
    await page.getByRole('button', { name: 'Present on second screen' }).click();
    await expect(shown.locator('.pres-caption-name')).toHaveText('Portal 2');
    await expect(chip).toContainText('Portal 2');
    expect(await shown.evaluate(() => !!document.fullscreenElement)).toBe(true);

    const closed = shown.waitForEvent('close');
    await chip.getByRole('button', { name: 'Stop presenting' }).click();
    await closed;
    await expect(chip).toBeHidden();
  });

  test('C8 edge: a desktop window narrowed while presenting keeps Present and the chip that stops it', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 700, height: 800 });
    await page.goto('/game/1145360');
    await expect(page.locator('#panel-title')).toHaveText('Hades');
    await page.getByRole('button', { name: 'More actions' }).click();
    await expect(page.getByRole('button', { name: 'Present on second screen' })).toBeVisible();
    await page.keyboard.press('Escape'); // the menu first
    const shown = await startPresenting(page);
    await page.keyboard.press('Escape'); // this narrow, the panel covers the nav, as everywhere in the app
    const chip = page.getByRole('banner').locator('.present-chip');
    await expect(chip).toBeVisible();
    // Compact: the item and the picture go first, Stop always stays.
    await expect(chip.locator('.present-chip-item')).toBeHidden();
    await expect(chip.locator('.present-chip-thumb')).toBeHidden();
    const closed = shown.waitForEvent('close');
    await chip.getByRole('button', { name: 'Stop presenting' }).click();
    await closed;
  });

  test('C8 edge: the TV survives a reload of the main window, and an occluded TV its throttled silence', async ({
    page,
  }) => {
    await page.clock.install(); // the main window's: its checks decide whether the TV is forgotten
    await hookPresentation(page, { occludable: true });
    await page.goto('/game/1145360');
    await expect(page.locator('#panel-title')).toHaveText('Hades');
    const shown = await startPresenting(page);
    const chip = page.getByRole('banner').locator('.present-chip');
    await expect(chip).toContainText('Hades');
    // The TV up first: one reloaded before it has what to show has nothing to tell the reloaded main window.
    await expect(shown.locator('.pres-caption-name')).toHaveText('Hades');
    // The wall clock set an hour ahead isn't an hour of silence.
    await page.clock.setSystemTime(Date.now() + 3600_000);
    await page.clock.runFor(6000); // past main's next check
    await expect(page.locator('[role="status"]', { hasText: 'Presentation window closed' })).toHaveCount(0);
    // A reload says bye then main again: the TV stays.
    await page.reload();
    await expect(chip).toContainText('Hades');
    // Without the TV's handle (lost in the reload), main goes by its beats: an occluded TV beats about once a minute.
    await shown.evaluate(() => (window as unknown as { presTest: PresTest }).presTest.hide());
    await page.clock.runFor(60_000);
    await expect(chip).toContainText('Hades');
    await page.clock.runFor(120_000); // past 2.5 min of silence: gone after all
    await expect(chip).toBeHidden();
  });

  test('C8 edge: a blocked pop-up is announced', async ({ page }) => {
    await page.addInitScript(() => (window.open = () => null));
    await page.goto('/game/1145360');
    await expect(page.locator('#panel-title')).toHaveText('Hades');
    await page.keyboard.press('p');
    await expect(
      page.locator('[role="status"]', { hasText: 'Allow pop-ups for this site to present.' }),
    ).toBeAttached();
    await expect(page.getByRole('banner').locator('.present-chip')).toHaveCount(0);
  });

  test('C8.5: the nav chip plays, pauses, mutes and replays the TV, and shows how it goes', async ({ page }) => {
    await hookPresentation(page, { fakePlayback: true, neverActivated: true });
    await mockApi(page, { states: ['playable-trailers'] });
    await page.goto('/game/1145360');
    await page.getByRole('button', { name: 'Trailer 1 of 1' }).click();
    const shown = await startPresenting(page);
    const tv = shown.locator('video.pres-media');
    const chip = page.getByRole('group', { name: /^Presenting Hades, Trailer 1 of 1/ });
    await expect(chip).toContainText('Trailer 1 / 1');
    await expect(chip.locator('.present-chip-thumb')).toBeVisible();
    const status = page.locator('[role="status"]', { hasText: 'Presenting Hades, Trailer 1 of 1' });
    await expect(status).toBeAttached();

    await chip.getByRole('button', { name: 'Pause the TV' }).click();
    await expect(tv).toHaveJSProperty('paused', true);
    await chip.getByRole('button', { name: 'Play on the TV' }).click();
    await expect(tv).toHaveJSProperty('paused', false);

    await chip.getByRole('button', { name: 'Mute the TV' }).click();
    await expect(tv).toHaveJSProperty('muted', true);
    // Unmuted before a click there, Chrome would pause it: the TV waits, and the chip says why.
    await chip.getByRole('button', { name: 'Unmute the TV' }).click();
    const waiting = chip.getByRole('button', { name: 'Unmute the TV' });
    await expect(waiting).toHaveAttribute('aria-disabled', 'true');
    await expect(waiting).toHaveAttribute('title', 'Click the TV for sound');
    await waiting.dispatchEvent('click'); // says why, sends nothing (Playwright won't press an aria-disabled button)
    await expect(page.locator('[role="status"]', { hasText: 'Click the TV for sound' })).toBeAttached();
    expect(await tv.evaluate((v: HTMLVideoElement) => v.muted)).toBe(true);
    await shown.locator('.pres').click();
    await expect(chip.getByRole('button', { name: 'Mute the TV' })).toBeVisible();

    // Ended (pause, then ended, as browsers do): replay from the chip.
    await tv.evaluate(async (v: HTMLVideoElement) => {
      v.pause();
      await new Promise((resolve) => setTimeout(resolve));
      Object.defineProperty(v, 'ended', { configurable: true, get: () => true });
      v.dispatchEvent(new Event('ended'));
    });
    await chip.getByRole('button', { name: 'Replay on the TV' }).click();
    await expect.poll(() => tv.evaluate((v: HTMLVideoElement) => v.currentTime === 0 && !v.paused)).toBe(true);
  });

  test("C8 edge: the host's mute holds from one media to the next on the TV", async ({ page }) => {
    await hookPresentation(page, { fakePlayback: true });
    await mockApi(page, { states: ['playable-trailers'] });
    await page.goto('/game/1145360');
    await page.getByRole('button', { name: 'Trailer 1 of 1' }).click();
    const shown = await startPresenting(page);
    await shown.locator('.pres').click(); // sound and fullscreen
    const chip = page.getByRole('group', { name: /^Presenting Hades/ });
    await chip.getByRole('button', { name: 'Mute the TV' }).click();
    const tv = shown.locator('video.pres-media');
    await expect(tv).toHaveJSProperty('muted', true);
    // A screenshot, then the trailer again: still muted.
    await page.getByRole('button', { name: 'Screenshot 1 of 3' }).click();
    await page.keyboard.press('p');
    await expect(shown.locator('img.pres-media')).toHaveAttribute('src', /Screenshot%201/);
    await page.getByRole('button', { name: 'Trailer 1 of 1' }).click();
    await page.keyboard.press('p');
    await expect.poll(() => tv.evaluate((v: HTMLVideoElement) => !v.hidden && !v.paused)).toBe(true);
    expect(await tv.evaluate((v: HTMLVideoElement) => v.muted)).toBe(true);
    await expect(chip.getByRole('button', { name: 'Unmute the TV' })).toBeVisible();
    // A click in the room doesn't undo it either.
    await shown.locator('.pres').click();
    expect(await tv.evaluate((v: HTMLVideoElement) => v.muted)).toBe(true);
  });

  test('C8 edge: Space and M on the focused chip pause and mute the TV, without scrolling the page', async ({
    page,
  }) => {
    await hookPresentation(page, { fakePlayback: true });
    await mockApi(page, { states: ['playable-trailers'] });
    await page.goto('/game/1145360');
    await page.getByRole('button', { name: 'Trailer 1 of 1' }).click();
    const shown = await startPresenting(page);
    const tv = shown.locator('video.pres-media');
    await expect(tv).toHaveJSProperty('paused', false);
    const chip = page.getByRole('group', { name: /^Presenting Hades/ });
    await chip.focus();
    const scroll = () => page.evaluate(() => [scrollY, document.querySelector('.app-scroll')?.scrollTop ?? 0]);
    const before = await scroll();
    await page.keyboard.press(' ');
    await expect(tv).toHaveJSProperty('paused', true);
    expect(await scroll()).toEqual(before);
    await page.keyboard.press('m');
    await expect(tv).toHaveJSProperty('muted', true);
  });

  test("C8.5: the nav chip steps the TV through its game's media, the panel staying where it was", async ({ page }) => {
    await hookPresentation(page, { fakePlayback: true });
    await mockApi(page, { states: ['playable-trailers'] });
    await page.goto('/game/1145360');
    await page.getByRole('button', { name: 'Screenshot 1 of 3' }).click();
    const shown = await startPresenting(page);
    await expect(shown.locator('.pres-caption-name')).toHaveText('Hades');
    await page.getByPlaceholder('Look up any game…').fill('Portal 2');
    await page.locator('.game-search-result', { hasText: 'Portal 2' }).first().click();
    await expect(page.locator('#panel-title')).toHaveText('Portal 2');

    const chip = page.getByRole('group', { name: /^Presenting Hades/ });
    const next = chip.getByRole('button', { name: 'Next media on the TV' });
    await next.click();
    await expect(chip).toContainText('Screenshot 2 / 3');
    await expect(shown.locator('img.pres-media')).toHaveAttribute('src', /Screenshot%202/);
    // Onto a trailer, whose own buttons appear: ‹ stays under the pointer.
    const previous = chip.getByRole('button', { name: 'Previous media on the TV' });
    await previous.click();
    const before = await previous.boundingBox();
    await previous.click();
    await expect(chip).toContainText('Trailer 1 / 1');
    await expect(chip.getByRole('button', { name: 'Mute the TV' })).toBeVisible();
    expect(Math.abs((await previous.boundingBox())!.x - before!.x)).toBeLessThan(1);

    // The keys on the focused chip step the TV, not the panel's own media.
    const hero = page.locator('#panel-hero img').first();
    const heroSrc = await hero.getAttribute('src');
    await chip.focus();
    await page.keyboard.press('ArrowRight');
    await expect(chip).toContainText('Screenshot 1 / 3');
    expect(await hero.getAttribute('src')).toBe(heroSrc);
    await expect(page.locator('#panel-title')).toHaveText('Portal 2');
    await expect(page.locator('#screenshot-lightbox')).not.toHaveAttribute('open');

    // A reloaded main window steps them still, though it no longer has the game.
    await page.reload();
    await next.click();
    await expect(chip).toContainText('Screenshot 2 / 3');
  });

  // A trailer of Hades on the TV, playing at 0:30 of 1:30, presented from the panel.
  async function trailerOnTv(page: Page) {
    await page.setViewportSize({ width: 1700, height: 900 }); // room for the chip's seek bar beside the panel
    await hookPresentation(page, { fakePlayback: true });
    await mockApi(page, { states: ['playable-trailers'] });
    await page.goto('/game/1145360');
    await page.getByRole('button', { name: 'Trailer 1 of 1' }).click();
    const shown = await startPresenting(page);
    const tv = shown.locator('video.pres-media');
    await expect(tv).toHaveJSProperty('paused', false);
    await tv.evaluate((v: HTMLVideoElement) => (v.currentTime = 30));
    return { shown, tv };
  }

  // The TV's last report again, changed: a state its fake trailer can't get into.
  async function reportAs(shown: Page, change: Record<string, unknown>) {
    const last = await lastPlayback(shown);
    await tellMain(shown, { type: 'playback', playback: { ...(last as object), ...change } });
  }

  test("C8.5: the chip's seek bar moves the TV's trailer, the panel staying put", async ({ page }) => {
    const { tv } = await trailerOnTv(page);
    await page.getByRole('button', { name: 'Screenshot 1 of 3' }).click();
    const hero = page.locator('#panel-hero img').first();
    const heroSrc = await hero.getAttribute('src');
    const chip = page.getByRole('group', { name: /^Presenting Hades/ });
    const bar = chip.getByRole('slider', { name: 'Seek on the TV' });
    await expect(bar).toHaveAttribute('aria-valuetext', /^0:3\d of 1:30$/);
    const box = await visibleBox(bar);
    await page.mouse.move(box.x + box.width * 0.4, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width * 0.8, box.y + box.height / 2, { steps: 5 });
    // Dragged: its own time, the TV's untouched until let go.
    await expect(bar).toHaveAttribute('aria-valuetext', /^1:1\d of 1:30$/);
    expect(await tv.evaluate((v: HTMLVideoElement) => v.currentTime)).toBe(30);
    await page.mouse.up();
    await expect.poll(() => tv.evaluate((v: HTMLVideoElement) => Math.round(v.currentTime / 9))).toBe(8); // ≈ 72 s of 90
    await expect(chip.locator('.present-chip-time').first()).toHaveText(/^1:1\d$/);
    expect(await hero.getAttribute('src')).toBe(heroSrc);
    await expect(page.locator('#screenshot-lightbox')).not.toHaveAttribute('open');

    // On the chip itself, Shift+←/→ seek; ←/→ alone still step its media.
    await tv.evaluate((v: HTMLVideoElement) => (v.currentTime = 30));
    await chip.focus();
    await page.keyboard.press('Shift+ArrowRight');
    await expect(tv).toHaveJSProperty('currentTime', 35);
    await page.keyboard.press('Shift+ArrowLeft');
    await expect(tv).toHaveJSProperty('currentTime', 30);
    expect(await hero.getAttribute('src')).toBe(heroSrc);
    await expect(chip).toContainText('Trailer 1 / 1');
  });

  test("C8 edge: no seek bar before the trailer's length is known, once it failed, or in a narrow nav", async ({
    page,
  }) => {
    const { shown } = await trailerOnTv(page);
    const chip = page.getByRole('group', { name: /^Presenting Hades/ });
    const bar = chip.getByRole('slider', { name: 'Seek on the TV' });
    await expect(bar).toBeVisible();
    await reportAs(shown, { dur: 0 });
    await expect(bar).toBeHidden();
    await reportAs(shown, { dur: 90, failed: false });
    await expect(bar).toBeVisible();
    await reportAs(shown, { failed: true });
    await expect(chip.getByRole('button', { name: 'Retry' })).toBeVisible();
    await expect(bar).toBeHidden();
    await reportAs(shown, { dur: 90, failed: false });
    await expect(bar).toBeVisible();
    await page.setViewportSize({ width: 1440, height: 900 }); // narrow beside the open panel, wide once it's closed
    await expect(bar).toBeHidden();
    await page.getByRole('button', { name: 'Close', exact: true }).click();
    await expect(bar).toBeVisible();
    await page.setViewportSize({ width: 1250, height: 800 });
    await expect(bar).toBeHidden();
    await expect(chip.getByRole('button', { name: 'Pause the TV' })).toBeVisible();
  });

  test("C8 edge: a right press on a TV seek bar, the remote's or the live lightbox's, holds nothing", async ({
    page,
  }) => {
    const { tv } = await trailerOnTv(page);
    const rightPress = async (bar: Locator) => {
      const box = await visibleBox(bar);
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
      await page.mouse.down({ button: 'right' }); // let go in its menu: no pointerup comes
    };
    const bar = page.getByRole('slider', { name: 'Seek on the TV' });
    await expect(bar).toHaveAttribute('aria-valuetext', /^0:3/);
    await rightPress(bar);
    await tv.evaluate((v: HTMLVideoElement) => (v.currentTime = 60));
    await expect(bar).toHaveAttribute('aria-valuetext', /^1:0/);
    await page.mouse.up({ button: 'right' });

    await goLive(page);
    const live = page.locator('#screenshot-lightbox');
    const time = live.locator('.lb-vc-time');
    await expect(time).toHaveText(/^1:0/);
    await rightPress(live.locator('.lb-vc-scrub'));
    await tv.evaluate((v: HTMLVideoElement) => (v.currentTime = 30));
    await expect(time).toHaveText(/^0:3/);
  });

  test('C8 edge: every key of the seek bar stays on it', async ({ page }) => {
    await asPlayer(page, ALICE, { recentGames: [620, 1145360, 892970] }); // games ↑/↓ would step to
    const { tv } = await trailerOnTv(page);
    const chip = page.getByRole('group', { name: /^Presenting Hades/ });
    const bar = chip.getByRole('slider', { name: 'Seek on the TV' });
    const at = () => tv.evaluate((v: HTMLVideoElement) => v.currentTime);
    await bar.focus();
    await page.evaluate(() => {
      const w = window as unknown as { leaked: string[] };
      w.leaked = [];
      document.addEventListener('keydown', (e) => w.leaked.push(e.key));
    });
    for (const [key, time] of [
      ['ArrowRight', 35],
      ['ArrowLeft', 30],
      ['ArrowUp', 30],
      ['ArrowDown', 30],
      ['PageUp', 39],
      ['PageDown', 30],
      ['Home', 0],
      ['End', 90],
    ] as const) {
      await page.keyboard.press(key);
      await expect.poll(at, key).toBe(time);
    }
    expect(await page.evaluate(() => (window as unknown as { leaked: string[] }).leaked)).toEqual([]);
    await expect(page.locator('#panel-title')).toHaveText('Hades');
    await expect(chip).toContainText('Trailer 1 / 1');
    await expect(bar).toBeFocused();
  });

  // The lightbox previewing Hades' first screenshot, its trailer playing on the TV at 0:30 of 1:30.
  async function previewOverTrailer(page: Page) {
    await fakePlayback(page);
    await hookPresentation(page, { fakePlayback: true });
    await mockApi(page, { states: ['playable-trailers'] });
    await page.goto('/game/1145360?shot=v1');
    const lightbox = page.locator('#screenshot-lightbox');
    await expect(lightbox.locator('.lb-caption-text')).toHaveText('Hades'); // opened: P is now the lightbox's
    const shown = await startPresenting(page);
    const tv = shown.locator('video.pres-media');
    await expect(tv).toHaveJSProperty('paused', false);
    await tv.evaluate((v: HTMLVideoElement) => (v.currentTime = 30));
    await page.keyboard.press('ArrowRight');
    await expect(lightbox.locator('.lb-counter-n')).toHaveText('3 / 5');
    const remote = lightbox.getByRole('group', { name: /^Presenting Hades/ });
    await expect(remote.getByRole('slider', { name: 'Seek on the TV' })).toBeVisible();
    return { lightbox, remote, shown, tv, counter: lightbox.locator('.lb-counter-n') };
  }

  test("C8.5: the lightbox's remote pauses, seeks and steps the TV without moving the lightbox", async ({ page }) => {
    const { lightbox, remote, shown, tv, counter } = await previewOverTrailer(page);
    await expect(remote).toContainText('On TV · Trailer 1 / 1');
    // Docked: the picture ends above it.
    const dock = await visibleBox(remote);
    expect(dock.y + dock.height).toBe(page.viewportSize()!.height);
    const picture = await visibleBox(lightbox.locator('.lb-img'));
    expect(picture.y + picture.height).toBeLessThanOrEqual(dock.y);

    await remote.getByRole('button', { name: 'Pause the TV' }).click();
    await expect(tv).toHaveJSProperty('paused', true);
    const box = await visibleBox(remote.getByRole('slider', { name: 'Seek on the TV' }));
    await page.mouse.move(box.x + box.width * 0.4, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width * 0.8, box.y + box.height / 2, { steps: 5 });
    await page.mouse.up();
    await expect.poll(() => tv.evaluate((v: HTMLVideoElement) => Math.round(v.currentTime / 9))).toBe(8); // ≈ 72 s of 90
    await remote.getByRole('button', { name: 'Next media on the TV' }).click();
    await expect(remote).toContainText('On TV · Screenshot 1 / 3');
    await expect(shown.locator('img.pres-media')).toHaveAttribute('src', /Screenshot%201/);
    // Said by the lightbox: the shell's status line is inert under it.
    await expect(lightbox.locator('.lb-status')).toHaveText('Presenting Hades, Screenshot 1 of 3');
    // A sideways wheel or swipe on it steps nothing.
    await page.mouse.wheel(120, 0);
    await remote.evaluate((el) => {
      const at = (x: number) =>
        new Touch({ identifier: 1, target: el, clientX: x, clientY: el.getBoundingClientRect().top + 9 });
      const fire = (type: string, x: number, touches: Touch[]) =>
        el.dispatchEvent(
          new TouchEvent(type, {
            bubbles: true,
            cancelable: true,
            touches,
            changedTouches: [at(x)],
            targetTouches: [],
          }),
        );
      fire('touchstart', 700, [at(700)]);
      for (const x of [600, 400, 200]) fire('touchmove', x, [at(x)]);
      fire('touchend', 200, []);
    });
    await expect(counter).toHaveText('3 / 5');
    await expect(page).toHaveURL(/shot=s1/);

    await remote.getByRole('button', { name: 'Stop presenting' }).click();
    await expect(remote).toHaveCount(0);
    await expect(lightbox.locator('.lb-status')).toHaveText('Stopped presenting');
    await expect(lightbox).toHaveAttribute('open');
    await page.keyboard.press('ArrowRight');
    await expect(counter).toHaveText('4 / 5');
  });

  test("C8 edge: after a click on the remote's pause or its bar, an arrow steps the preview only", async ({ page }) => {
    const { remote, shown, tv, counter } = await previewOverTrailer(page);
    await remote.getByRole('button', { name: 'Pause the TV' }).click();
    await expect(tv).toHaveJSProperty('paused', true);
    await page.keyboard.press('ArrowRight');
    await expect(counter).toHaveText('4 / 5');
    const bar = remote.getByRole('slider', { name: 'Seek on the TV' });
    await bar.click(); // its middle
    await expect.poll(() => tv.evaluate((v: HTMLVideoElement) => Math.round(v.currentTime))).toBe(45);
    await expect(bar).not.toBeFocused();
    await page.keyboard.press('ArrowRight');
    await expect(counter).toHaveText('5 / 5');
    expect(await tv.evaluate((v: HTMLVideoElement) => Math.round(v.currentTime))).toBe(45);
    expect(await sentShots(shown)).toEqual(['v1']);
  });

  test('C8 edge: with keyboard focus on the remote, Space, M and arrows reach the TV only', async ({ page }) => {
    const { lightbox, remote, tv, counter } = await previewOverTrailer(page);
    await page.keyboard.press('ArrowLeft'); // the preview's own trailer: Space or M would pause or mute it
    await expect(counter).toHaveText('2 / 5');
    await expect(lightbox.locator('video')).toHaveJSProperty('paused', false);
    const local = await localTrailer(page);
    await remote.focus();
    await page.keyboard.press(' ');
    await expect(tv).toHaveJSProperty('paused', true);
    await page.keyboard.press('m');
    await expect(tv).toHaveJSProperty('muted', true);
    await page.keyboard.press('Shift+ArrowRight');
    await expect(tv).toHaveJSProperty('currentTime', 35);
    // From a button: K and the arrows still the TV's, Space the button's own press.
    const mute = remote.getByRole('button', { name: 'Unmute the TV' });
    await mute.focus();
    await page.keyboard.press('k');
    await expect(tv).toHaveJSProperty('paused', false);
    await page.keyboard.press('ArrowRight');
    await expect(remote).toContainText('On TV · Screenshot 1 / 3');
    // The mute button went with the trailer: the remote keeps the focus, and the keys.
    await expect(remote).toBeFocused();
    await page.keyboard.press(' '); // a picture: nothing to play, there or here
    await page.keyboard.press('ArrowRight');
    await expect(remote).toContainText('On TV · Screenshot 2 / 3');
    await expect(counter).toHaveText('2 / 5');
    expect(await localTrailer(page)).toEqual(local);
    // Stopped from the keyboard, the lightbox has the focus back.
    await remote.getByRole('button', { name: 'Stop presenting' }).press('Enter');
    await expect(remote).toHaveCount(0);
    await expect(lightbox.locator('.lb-surface')).toBeFocused();
  });

  test('C8 edge: Tab goes round the lightbox through the remote', async ({ page }) => {
    const { lightbox, remote } = await previewOverTrailer(page);
    const stop = remote.getByRole('button', { name: 'Stop presenting' });
    const first = lightbox.getByRole('button', { name: 'Previous screenshot' });
    await first.focus();
    await page.keyboard.press('Shift+Tab');
    await expect(stop).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(first).toBeFocused();
    const passed: string[] = [];
    while (!(await stop.evaluate((el) => el === document.activeElement)) && passed.length < 30) {
      await page.keyboard.press('Tab');
      passed.push(
        await page.evaluate(() => {
          const el = document.activeElement!;
          return el.closest('#screenshot-lightbox') ? (el.getAttribute('aria-label') ?? '') : 'outside';
        }),
      );
    }
    expect(passed).not.toContain('outside');
    expect(passed).toEqual(
      expect.arrayContaining([
        'Presenting Hades, Trailer 1 of 1',
        'Pause the TV',
        'Seek on the TV',
        'Next media on the TV',
      ]),
    );
  });

  test('C8 edge: nothing presented, no remote', async ({ page }) => {
    await page.goto('/game/1145360?shot=s1');
    const lightbox = page.locator('#screenshot-lightbox');
    await expect(lightbox.locator('.lb-caption-text')).toHaveText('Hades');
    await expect(lightbox.locator('.present-chip')).toHaveCount(0);
    const bottom = () =>
      lightbox.locator('.lb-stage').evaluate((el) => innerHeight - el.getBoundingClientRect().bottom);
    expect(await bottom()).toBe(0);
    const shown = await startPresenting(page);
    await expect(shown.locator('.pres-caption-name')).toHaveText('Hades');
    await expect(lightbox.locator('.present-chip')).toBeVisible();
    expect(await bottom()).toBe(56);
    await shown.close(); // the 2 s bye grace
    await expect(lightbox.locator('.present-chip')).toHaveCount(0);
    expect(await bottom()).toBe(0);
  });

  test('C8 edge: P on what failed on the TV tries it again', async ({ page }) => {
    await mockApi(page, { states: ['slow-media'] });
    let broken = true;
    await page
      .context()
      .route('**/api/mock-media/**?full', (route) => (broken ? route.fulfill({ status: 500 }) : route.fallback()));
    await page.goto('/game/1145360');
    await expect(page.locator('#panel-title')).toHaveText('Hades');
    await page.getByRole('button', { name: 'Screenshot 1 of 3' }).click();
    const shown = await startPresenting(page);
    await expect(shown.getByRole('alert')).toBeVisible();
    broken = false;
    await page.keyboard.press('p');
    await expect(shown.getByRole('alert')).toHaveCount(0);
  });

  test('C8 edge: a picture the TV failed to load shows on the chip, which retries it', async ({ page }) => {
    await mockApi(page, { states: ['slow-media'] }); // media from /api/mock-media, so one can fail
    let broken = true;
    await page
      .context()
      .route('**/api/mock-media/**?full', (route) => (broken ? route.fulfill({ status: 500 }) : route.fallback()));
    await page.goto('/game/1145360');
    await expect(page.locator('#panel-title')).toHaveText('Hades');
    await page.getByRole('button', { name: 'Screenshot 1 of 3' }).click();
    const shown = await startPresenting(page);
    const chip = page.getByRole('group', { name: /^Presenting Hades/ });
    await expect(chip.getByRole('img', { name: "Couldn't load on the TV" })).toBeVisible();
    broken = false;
    await chip.getByRole('button', { name: 'Retry' }).click();
    await expect(shown.getByRole('alert')).toHaveCount(0);
    await expect(chip.locator('.present-chip-thumb')).toBeVisible();
  });

  test('C8 edge: P again on a picture the TV failed to load loads it, the spinner going', async ({ page }) => {
    await mockApi(page, { states: ['slow-media'] }); // media from /api/mock-media, so one can fail
    let broken = true;
    await page
      .context()
      .route('**/api/mock-media/**?full', (route) => (broken ? route.fulfill({ status: 500 }) : route.fallback()));
    await page.goto('/game/1145360');
    await expect(page.locator('#panel-title')).toHaveText('Hades');
    await page.getByRole('button', { name: 'Screenshot 1 of 3' }).click();
    const shown = await startPresenting(page);
    await expect(shown.getByRole('alert')).toBeVisible();
    broken = false;
    await page.keyboard.press('p');
    await expect(shown.getByRole('alert')).toHaveCount(0);
    await expect(shown.locator('img.pres-media')).toHaveAttribute('src', /full/);
    await expect(shown.locator('.pres')).not.toHaveClass(/pres--loading/);
  });

  test('C8 edge: the panel says which of its media is on the TV', async ({ page }) => {
    await page.goto('/game/1145360');
    await expect(page.locator('#panel-title')).toHaveText('Hades');
    await startPresenting(page);
    const more = page.getByRole('button', { name: 'More actions' });
    await more.click();
    // Present turns into its stop while the hero's media is on the TV.
    const onTv = page.locator('#game-panel').getByRole('button', { name: 'Stop presenting', exact: true });
    await expect(onTv).toHaveClass(/panel-present-btn--on/);
    await expect(page.locator('.panel-hero-present')).toHaveText('On TV');
    await page.getByRole('button', { name: 'Screenshot 1 of 3' }).click(); // another item, not presented
    await more.click();
    await expect(page.getByRole('button', { name: 'Present on second screen' })).not.toHaveClass(
      /panel-present-btn--on/,
    );
    await expect(page.locator('.panel-hero-present')).toHaveText('Present');
  });

  test("C8: the hero's Present button does as P with the mouse, never opening the lightbox", async ({ page }) => {
    await hookPresentation(page, {});
    await page.goto('/game/1145360');
    await expect(page.locator('#panel-title')).toHaveText('Hades');
    const button = page.locator('.panel-hero-present');
    await expect(button).toHaveCSS('opacity', '0'); // nothing over the picture until it's hovered
    await page.locator('.panel-hero-main').hover();
    await expect(button).toHaveCSS('opacity', '1');
    const popup = page.waitForEvent('popup');
    await button.dblclick(); // the second click lands on "On TV"
    const shown = await popup;
    await expect(button).toHaveText('On TV');
    await page.getByRole('button', { name: 'Screenshot 1 of 3' }).click();
    await expect(button).toHaveText('Present');
    await button.click();
    await expect(button).toHaveText('On TV');
    await expect(shown.locator('img.pres-media')).toHaveAttribute('src', /Screenshot%201/);
    await expect(page.locator('#screenshot-lightbox')).not.toHaveAttribute('open');
  });

  test("C8 edge: the keyboard's play/pause key pauses the TV's trailer from anywhere, and resumes it", async ({
    page,
  }) => {
    await hookPresentation(page, { fakePlayback: true, mediaKeys: true });
    await mockApi(page, { states: ['playable-trailers'] });
    await page.goto('/game/1145360');
    await page.getByRole('button', { name: 'Trailer 1 of 1' }).click();
    const shown = await startPresenting(page);
    const tv = shown.locator('video.pres-media');
    await expect(tv).toHaveJSProperty('paused', false);
    expect(await shown.evaluate(() => navigator.mediaSession.metadata?.title)).toBe('Hades');
    type Keys = { mediaKeys: Record<string, (() => void) | null> };
    const press = (key: string) => shown.evaluate((k) => (window as unknown as Keys).mediaKeys[k]!(), key);
    await press('pause');
    await expect(tv).toHaveJSProperty('paused', true);
    await press('play'); // still the TV's through the pause
    await expect(tv).toHaveJSProperty('paused', false);
    // Ended: the keys go back to whatever else plays.
    await tv.evaluate((v: HTMLVideoElement) => v.dispatchEvent(new Event('ended')));
    await expect.poll(() => shown.evaluate(() => navigator.mediaSession.metadata)).toBeNull();
    expect(await shown.evaluate(() => (window as unknown as Keys).mediaKeys.play)).toBeNull();
    // Replayed: the TV's again.
    await tv.evaluate((v: HTMLVideoElement) => {
      v.currentTime = 90; // ended, for the chip too
      v.pause();
    });
    await page
      .getByRole('group', { name: /^Presenting Hades/ })
      .getByRole('button', { name: 'Replay on the TV' })
      .click();
    await expect.poll(() => shown.evaluate(() => navigator.mediaSession.metadata?.title)).toBe('Hades');
    await press('pause');
    await expect(tv).toHaveJSProperty('paused', true);
  });

  test("C8 edge: the TV's lower third says the game and media a while, not on a mouse move; its title and labels too", async ({
    page,
  }) => {
    await page.goto('/game/1145360');
    await expect(page.locator('#panel-title')).toHaveText('Hades');
    const shown = await startPresenting(page);
    await page.clock.install(); // after the TV opens: its windows below run on it too
    const caption = shown.locator('.pres-caption');
    await expect(caption).toHaveClass(/pres-caption--on/);
    await expect(caption).toContainText('Cover');
    expect(await shown.title()).toBe('Hades — Playshelf presentation');
    await expect(shown.locator('img.pres-media')).toHaveAttribute('alt', 'Hades, Cover');
    await expect(caption).not.toHaveClass(/pres-caption--on/, { timeout: 7000 }); // a new game: 5 s
    await shown.mouse.move(200, 200);
    await shown.mouse.move(220, 220);
    await expect(shown.locator('.pres')).toHaveClass(/pres--awake/); // the cursor, only
    await page.clock.runFor(600);
    await expect(caption).not.toHaveClass(/pres-caption--on/);
    // Another media of the same game: 2 s.
    await page.getByRole('button', { name: 'Screenshot 1 of 3' }).click();
    await page.keyboard.press('p');
    await expect(caption).toHaveClass(/pres-caption--on/);
    await expect(caption).toContainText('Screenshot 1 / 3');
    await expect(caption).not.toHaveClass(/pres-caption--on/, { timeout: 3500 });
  });

  test('C8 edge: on the TV, Space and M play and mute a trailer; a stall spins, and stopping fades out', async ({
    page,
  }) => {
    await hookPresentation(page, { fakePlayback: true });
    await mockApi(page, { states: ['playable-trailers'] });
    await page.goto('/game/1145360');
    await page.getByRole('button', { name: 'Trailer 1 of 1' }).click();
    const shown = await startPresenting(page);
    const tv = shown.locator('video.pres-media');
    await shown.locator('.pres').click(); // the first click: fullscreen and sound
    await expect(tv).toHaveJSProperty('paused', false);
    await shown.keyboard.press(' ');
    await expect(tv).toHaveJSProperty('paused', true);
    await shown.keyboard.press('m');
    await expect(tv).toHaveJSProperty('muted', true);
    await tv.evaluate((v: HTMLVideoElement) => v.dispatchEvent(new Event('waiting')));
    await expect(shown.locator('.pres')).toHaveClass(/pres--loading/);
    // Under reduced motion (the tests' default), the spinner stands still, still after a moment.
    expect(await shown.locator('.pres').evaluate((el) => getComputedStyle(el, '::after').animationName)).toBe(
      'pres-appear',
    );
    await shown.evaluate(() => {
      const w = window as unknown as { faded: boolean };
      new MutationObserver(
        () => (w.faded ||= document.querySelector('.pres')!.classList.contains('pres--closing')),
      ).observe(document.querySelector('.pres')!, { attributeFilter: ['class'] });
    });
    const closed = shown.waitForEvent('close');
    await page.getByRole('button', { name: 'Stop presenting Hades' }).click();
    // Read during its 400 ms fade, before it closes itself.
    expect(await shown.evaluate(() => (window as unknown as { faded: boolean }).faded)).toBe(true);
    await closed;
  });

  test('C8 edge: in forced colours, the TV keeps its black and its text takes the system colours', async ({ page }) => {
    await page.goto('/game/1145360');
    await expect(page.locator('#panel-title')).toHaveText('Hades');
    const shown = await startPresenting(page);
    await shown.emulateMedia({ forcedColors: 'active' });
    await expect(shown.locator('.pres')).toHaveCSS('background-color', 'rgb(0, 0, 0)');
    await expect(shown.locator('.pres-card')).not.toHaveCSS('background-color', 'rgba(0, 0, 0, 0.7)');
  });

  for (const [permission, clicks] of [
    ['granted', 1],
    ['prompt', 2],
  ] as const) {
    test(`C8 edge: with a second screen and the permission ${permission}, the TV goes fullscreen on it in ${clicks} click(s), remembered`, async ({
      page,
    }) => {
      await hookPresentation(page, { screens: { permission, count: 2 } });
      await page.goto('/game/1145360');
      await expect(page.locator('#panel-title')).toHaveText('Hades');
      const shown = await startPresenting(page);
      type Placed = { placed: { fullscreen: string[]; moves: number[][] } };
      const placed = () => shown.evaluate(() => (window as unknown as Placed).placed);
      const place = shown.locator('.pres-place');
      if (clicks === 2) {
        await place.click(); // asks the permission: that click's activation is spent on the prompt
        expect((await placed()).fullscreen).toEqual([]);
      }
      await expect(place).toHaveText('Fullscreen on “LG TV”');
      await place.click();
      expect(await placed()).toEqual({ fullscreen: ['LG TV'], moves: [[1920, 0]] });
      await expect(shown.locator('.pres-card')).toBeHidden();
      // Next time, the main window opens it there.
      await page.evaluate(() => {
        const w = window as unknown as { opens: string[] };
        w.opens = [];
        const open = window.open.bind(window);
        window.open = (url, name, features) => (w.opens.push(String(features)), open(url, name, features));
      });
      const closed = shown.waitForEvent('close');
      await page.getByRole('button', { name: 'Stop presenting Hades' }).click();
      await closed;
      await startPresenting(page);
      expect(await page.evaluate(() => (window as unknown as { opens: string[] }).opens)).toEqual([
        'popup,left=1920,top=0,width=1920,height=1080',
      ]);
    });
  }

  test("C8 edge: the TV's Place button is reached by Tab, which doesn't go fullscreen here; placing it gives sound", async ({
    page,
  }) => {
    await hookPresentation(page, {
      screens: { permission: 'granted', count: 2 },
      fakePlayback: true,
      neverActivated: true,
    });
    await mockApi(page, { states: ['playable-trailers'] });
    await page.goto('/game/1145360');
    await page.getByRole('button', { name: 'Trailer 1 of 1' }).click();
    const shown = await startPresenting(page);
    const chip = page.getByRole('group', { name: /^Presenting Hades/ });
    // Unmuted before any click there: the TV waits for one.
    await chip.getByRole('button', { name: 'Mute the TV' }).click();
    await chip.getByRole('button', { name: /Unmute the TV/ }).click();
    await expect(chip.locator('.icon-btn--ghost-present[title="Click the TV for sound"]')).toBeVisible();
    const place = shown.getByRole('button', { name: 'Fullscreen on “LG TV”' });
    await expect(place).toBeVisible();
    await shown.keyboard.press('Tab');
    await expect(place).toBeFocused();
    await shown.keyboard.press('Enter');
    expect(
      await shown.evaluate(() => (window as unknown as { placed: { fullscreen: string[] } }).placed.fullscreen),
    ).toEqual(['LG TV']);
    await expect(chip.getByRole('button', { name: 'Mute the TV' })).toBeVisible(); // sound: no click wanted any more
  });

  for (const [why, screens] of [
    ['the permission refused', { permission: 'denied', count: 2 }],
    ['one screen', { permission: 'granted', count: 1 }],
  ] as const) {
    test(`C8 edge: with ${why}, the TV offers no placing`, async ({ page }) => {
      await hookPresentation(page, { screens });
      await page.goto('/game/1145360');
      await expect(page.locator('#panel-title')).toHaveText('Hades');
      const shown = await startPresenting(page);
      const place = shown.locator('.pres-place');
      if (screens.count > 1) {
        await expect(place).toHaveText('Place on the other screen');
        await place.click();
      }
      await expect(place).toBeHidden();
      await expect(shown.locator('.pres-card')).toHaveText('Click for fullscreen'); // the drag, then
    });
  }

  test("C8 edge: Ctrl+P is the browser's print, not P", async ({ page }) => {
    await page.goto('/game/1145360');
    await expect(page.locator('#panel-title')).toHaveText('Hades');
    const chip = page.getByRole('banner').locator('.present-chip');
    await page.keyboard.press('Control+p');
    expect(await chip.count()).toBe(0); // a snapshot: P would have shown it while handling the key
    const shown = await startPresenting(page);
    await expect(shown.locator('.pres-caption-name')).toHaveText('Hades');
  });

  test('C8 edge: closing the presentation window drops the nav chip', async ({ page }) => {
    await page.goto('/game/1145360');
    await expect(page.locator('#panel-title')).toHaveText('Hades');
    const shown = await startPresenting(page);
    await expect(shown.locator('.pres-caption-name')).toHaveText('Hades'); // mounted: its pagehide says bye
    const chip = page.getByRole('banner').locator('.present-chip');
    await expect(chip).toContainText('Hades');
    await shown.close();
    await expect(chip).toBeHidden(); // the 2 s bye grace, within expect's 5 s; heartbeats alone take 20 s
  });

  test('C8.6: a media opened from the panel while presenting is a preview: opening and stepping send the TV nothing', async ({
    page,
  }) => {
    await hookPresentation(page, {});
    await page.goto('/game/1145360');
    await expect(page.locator('#panel-title')).toHaveText('Hades');
    const shown = await startPresenting(page);
    await page.clock.install(); // after the TV opens: its windows below run on it too
    await expect(shown.locator('.pres-caption-name')).toHaveText('Hades');
    await page.getByRole('button', { name: 'Screenshot 3 of 3' }).click();
    await page.getByRole('link', { name: 'Open in lightbox' }).click();
    const lightbox = page.locator('#screenshot-lightbox');
    await expect(lightbox).toHaveAttribute('open');
    await expect(lightbox.locator('.lb-status')).toHaveText('Preview. Hades, game 1 of 1, Screenshot 3 of 3');
    await expect(lightbox.getByRole('group', { name: /^Presenting Hades/ })).toBeVisible(); // the TV's remote
    await expect(lightbox.locator('.lb-live')).toHaveCount(0);
    await page.keyboard.press('ArrowLeft');
    await expect(lightbox.locator('.lb-status')).toHaveText('Screenshot 2 of 3');
    await page.keyboard.press('Home');
    await page.keyboard.press('End');
    await page.clock.runFor(500); // past any settle
    await page.keyboard.press('Escape');
    await expect(lightbox).not.toHaveAttribute('open');
    await page.clock.runFor(500);
    expect(await sentShots(shown)).toEqual(['banner']);
  });

  test('C8.6: P in a preview shows its item on the TV and stays a preview', async ({ page }) => {
    await hookPresentation(page, {});
    await page.goto('/game/1145360?shot=s1');
    const lightbox = page.locator('#screenshot-lightbox');
    await stillShown(page, 'Screenshot 1 of 3');
    // Nothing presented yet: an icon among the controls, hiding with them.
    await reachForControls(page);
    const present = lightbox.locator('.lb-present');
    await expect(present).toHaveAccessibleName('Present this media');
    await expect(present).toHaveText('');
    const shown = await startPresenting(page);
    await page.clock.install(); // after the TV opens: its windows below run on it too
    await expect.poll(() => sentShots(shown)).toEqual(['s1']);
    await expect(lightbox.locator('.lb-status')).toHaveText('Hades, Screenshot 1 of 3 sent to the TV');
    await expect(present).toHaveAccessibleName('On TV: present again');
    await page.keyboard.press('ArrowRight');
    await expect(present).toHaveAccessibleName('Present this media');
    await expect(present).toHaveText('Present');
    await page.clock.runFor(500);
    expect(await sentShots(shown)).toEqual(['s1']);
    // Held, it sends once.
    await page.keyboard.down('p');
    await page.keyboard.down('p');
    await page.keyboard.up('p');
    await expect(lightbox.locator('.lb-status')).toHaveText('Hades, Screenshot 2 of 3 sent to the TV');
    // The button does as P, and what it left on the TV isn't followed.
    await page.keyboard.press('ArrowRight');
    await reachForControls(page);
    await present.click();
    await expect.poll(() => sentShots(shown)).toEqual(['s1', 's2', 's3']);
    await page.keyboard.press('ArrowLeft');
    await page.clock.runFor(500);
    expect(await sentShots(shown)).toEqual(['s1', 's2', 's3']);
    await expect(lightbox.locator('.lb-live')).toHaveCount(0);
  });

  test("C8.7: the chip's picture opens the live lightbox, which the TV follows; closed, the next open is a preview", async ({
    page,
  }) => {
    await hookPresentation(page, {});
    await page.goto('/game/1145360');
    await expect(page.locator('#panel-title')).toHaveText('Hades');
    await page.getByRole('button', { name: 'Screenshot 3 of 3' }).click();
    const shown = await startPresenting(page);
    await page.clock.install(); // after the TV opens: its windows below run on it too
    await expect.poll(() => sentShots(shown)).toEqual(['s3']);
    await goLive(page);
    const lightbox = page.locator('#screenshot-lightbox');
    await expect(lightbox.locator('.lb-status')).toHaveText('Live on TV. On TV: Hades, game 1 of 1, Screenshot 3 of 3');
    await expect(lightbox.locator('.lb-live')).toContainText('The room sees every step');
    await page.keyboard.press('ArrowLeft');
    await expect.poll(() => sentShots(shown)).toEqual(['s3', 's2']);
    await expect(lightbox.locator('.lb-status')).toHaveText('On TV: Screenshot 2 of 3');
    // Said once, by the lightbox: the shell's own status line sits in the page the dialog makes inert.
    await expect(page.locator('[role="status"]', { hasText: 'Presenting Hades, Screenshot 2' })).toHaveCount(0);
    await page.keyboard.press('Escape');
    await expect(lightbox).not.toHaveAttribute('open');
    await expect(page.locator('.panel-hero-present')).toHaveText('On TV'); // the TV keeps it
    await page.getByRole('link', { name: 'Open in lightbox' }).click();
    await expect(lightbox).toHaveAttribute('open');
    await expect(lightbox.locator('.lb-live')).toHaveCount(0);
    await page.keyboard.press('ArrowLeft');
    await page.clock.runFor(500);
    expect(await sentShots(shown)).toEqual(['s3', 's2']);
  });

  test('C8 edge: a burst of steps sends the TV its first at once and then only where it stops; Esc sends that at once', async ({
    page,
  }) => {
    await hookPresentation(page, {});
    await page.goto('/game/1145360?shot=s3');
    await expect(page.locator('#screenshot-lightbox')).toHaveAttribute('open');
    const shown = await startPresenting(page);
    await expect(shown.locator('img.pres-media')).toHaveAttribute('src', /Screenshot%203/);
    await goLive(page);
    // Frozen, so a slow poll can't miss the burst's first before the settle sends its last.
    await page.clock.install();
    await page.clock.pauseAt(Date.now() + 60_000);
    await stepsAtOnce(page, ['ArrowLeft', 'ArrowLeft', 'ArrowLeft']);
    await expect.poll(() => sentShots(shown)).toEqual(['s3', 's2']); // the first, at once
    await page.clock.runFor(250); // past the settle
    await expect.poll(() => sentShots(shown)).toEqual(['s3', 's2', 'v1']);
    await page.clock.runFor(1000); // and nothing after
    expect(await sentShots(shown)).toEqual(['s3', 's2', 'v1']);
    await stepsAtOnce(page, ['ArrowRight', 'ArrowRight']);
    await page.keyboard.press('Escape'); // within the settle: the clock stands still
    await expect.poll(() => sentShots(shown)).toEqual(['s3', 's2', 'v1', 's1', 's2']);
  });

  test('C8 edge: game steps in the live lightbox put each game on the TV once its media is in', async ({ page }) => {
    await hookPresentation(page, {});
    await asPlayer(page, ALICE, { recentGames: [620, 1145360, 105600] });
    const terrariaMedia = await gate(page, '**/api/game-meta/105600');
    await page.goto('/game/1145360?shot=s1');
    const lightbox = page.locator('#screenshot-lightbox');
    await expect(lightbox.locator('.lb-caption-text')).toHaveText('Hades');
    const shown = await startPresenting(page);
    await page.clock.install(); // after the TV opens: its windows below run on it too
    await expect(shown.locator('.pres-caption-name')).toHaveText('Hades');
    await goLive(page);
    // Every line said, as the TV may say something after (its fixture media doesn't load).
    await lightbox.locator('.lb-status').evaluate((el) => {
      const w = window as unknown as { said: string[] };
      w.said = [];
      new MutationObserver(() => w.said.push(el.textContent ?? '')).observe(el, {
        childList: true,
        characterData: true,
      });
    });
    await terrariaMedia.requested; // Hades' neighbour's, held
    await page.keyboard.press('ArrowDown');
    await expect(lightbox.locator('.lb-caption-text')).toHaveText('Terraria');
    const terraria = async () => (await sentOnAir(shown)).filter((m) => m.appid === 105600);
    await page.clock.runFor(600); // past the settle
    expect(await terraria()).toEqual([]);
    terrariaMedia.release();
    await expect
      .poll(() => page.evaluate(() => (window as unknown as { said: string[] }).said.join('\n')))
      .toContain('On TV: Terraria, game 3 of 3');
    await page.clock.runFor(600); // and nothing after
    // One send, of what the lightbox landed on once the media came, not the Cover first.
    expect((await terraria()).map((m) => m.item.shotId)).toEqual([new URL(page.url()).searchParams.get('shot')]);
    expect(terrariaMedia.count).toBe(1);
    await page.keyboard.press('ArrowUp');
    await expect(shown.locator('.pres-caption-name')).toHaveText('Hades');
  });

  test('C8 edge: R in the live lightbox puts another game on the TV, still live', async ({ page }) => {
    await hookPresentation(page, {});
    await asPlayer(page, ALICE, { recentGames: [620, 1145360, 892970] });
    await page.goto('/game/1145360?shot=s1');
    const lightbox = page.locator('#screenshot-lightbox');
    await expect(lightbox.locator('.lb-caption-text')).toHaveText('Hades');
    const shown = await startPresenting(page);
    await expect.poll(() => sentShots(shown)).toEqual(['s1']);
    await goLive(page);
    await page.keyboard.press('r');
    await expect(lightbox.locator('.lb-caption-text')).toHaveText(/^(Portal 2|Valheim)$/);
    const game = (await lightbox.locator('.lb-caption-text').textContent())!;
    await expect(shown.locator('.pres-caption-name')).toHaveText(game);
    await expect(lightbox.locator('.lb-live')).toBeVisible();
  });

  test('C8 edge: P in the live lightbox only shows the caption again, its steps still followed', async ({ page }) => {
    await hookPresentation(page, { fakePlayback: true });
    await mockApi(page, { states: ['playable-trailers'] });
    await page.goto('/game/1145360?shot=v1');
    const lightbox = page.locator('#screenshot-lightbox');
    await expect(lightbox.locator('.lb-caption-text')).toHaveText('Hades'); // opened: P is now the lightbox's
    const shown = await startPresenting(page);
    await page.clock.install(); // after the TV opens: its windows below run on it too
    const tv = shown.locator('video.pres-media');
    await expect(tv).toHaveJSProperty('paused', false);
    await goLive(page);
    await tv.evaluate((v: HTMLVideoElement) => {
      v.currentTime = 30;
      v.pause();
    });
    await expect(shown.locator('.pres-caption')).not.toHaveClass(/pres-caption--on/, { timeout: 8000 });
    await page.keyboard.press('p');
    await expect(shown.locator('.pres-caption')).toHaveClass(/pres-caption--on/);
    expect(await tv.evaluate((v: HTMLVideoElement) => [v.currentTime, v.paused])).toEqual([30, true]);
    await expect(lightbox.locator('.lb-live')).toBeVisible();
    // A step still settling goes first: P is about what's on screen.
    await page.clock.pauseAt(Date.now() + 60_000);
    await stepsAtOnce(page, ['ArrowRight', 'ArrowRight', 'p']);
    await expect.poll(() => sentShots(shown)).toEqual(['v1', 'v1', 's1', 's2', 's2']);
  });

  test('C8 edge: a trailer sent stays paused and silent here through a refresh, muted once played', async ({
    page,
  }) => {
    await fakePlayback(page);
    await hookPresentation(page, { fakePlayback: true });
    await mockApi(page, { states: ['playable-trailers'] });
    await page.goto('/game/1145360?shot=v1');
    const lightbox = page.locator('#screenshot-lightbox');
    const local = lightbox.locator('video');
    await expect(local).toHaveJSProperty('paused', false);
    await page.keyboard.press(' '); // paused at a moment the host chose
    await local.evaluate((v: HTMLVideoElement) => (v.currentTime = 42));
    await page.keyboard.press(' ');
    await expect(local).toHaveJSProperty('paused', false);
    const shown = await startPresenting(page);
    await expect(shown.locator('video.pres-media')).toHaveJSProperty('paused', false);
    expect(await localTrailer(page)).toEqual({ t: 42, paused: true, muted: true });
    // The panel's ↻, behind it: the media come again, and the lightbox draws its item again.
    await local.evaluate((v: HTMLVideoElement) => (v.poster = 'about:blank'));
    await page.evaluate(() => document.querySelector<HTMLElement>('[aria-label="Refresh details"]')!.click());
    await expect(local).not.toHaveJSProperty('poster', 'about:blank');
    expect(await localTrailer(page)).toEqual({ t: 42, paused: true, muted: true });
    await page.keyboard.press(' ');
    await expect.poll(() => localTrailer(page)).toEqual({ t: 42, paused: false, muted: true });
    expect(await sentShots(shown)).toEqual(['v1']);
  });

  test("C8 edge: a trailer sent before it starts here doesn't start", async ({ page }) => {
    await fakePlayback(page);
    await hookPresentation(page, { fakePlayback: true });
    await mockApi(page, { states: ['playable-trailers'] });
    await page.goto('/game/1145360?shot=s1');
    const lightbox = page.locator('#screenshot-lightbox');
    await stillShown(page, 'Screenshot 1 of 3');
    await page.clock.install();
    await page.clock.pauseAt(Date.now() + 60_000);
    const popup = page.waitForEvent('popup');
    await stepsAtOnce(page, ['ArrowRight', 'ArrowLeft', 'ArrowLeft']); // a burst, whose trailer waits for its end
    await page.keyboard.press('p');
    const shown = await popup;
    await expect.poll(() => sentShots(shown)).toEqual(['v1']);
    await page.clock.runFor(1000);
    expect(await localTrailer(page)).toEqual({ t: 0, paused: true, muted: true });
    await expect(lightbox.getByRole('button', { name: 'Play trailer' })).toBeVisible();
  });

  // The lightbox previewing Hades' trailer, playing, over one of its screenshots on the TV.
  async function previewTrailer(page: Page, hooks: PresentationHooks = {}) {
    await fakePlayback(page);
    await hookPresentation(page, { fakePlayback: true, ...hooks });
    await mockApi(page, { states: ['playable-trailers'] });
    await page.goto('/game/1145360?shot=s1');
    const lightbox = page.locator('#screenshot-lightbox');
    await stillShown(page, 'Screenshot 1 of 3');
    const shown = await startPresenting(page);
    await expect.poll(() => sentShots(shown)).toEqual(['s1']);
    await page.keyboard.press('ArrowLeft');
    await expect(lightbox.locator('video')).toHaveJSProperty('paused', false); // no press to wait for: it's silent
    return { lightbox, shown };
  }

  test("C8 edge: a preview's trailer plays muted while presenting, its unmute lasting until it closes and leaving the saved choice", async ({
    page,
  }) => {
    const { lightbox, shown } = await previewTrailer(page);
    const muted = async () => (await localTrailer(page)).muted;
    const saved = () => page.evaluate(() => localStorage.getItem('steam.isonoe.net:lightbox-muted'));
    const pill = lightbox.locator('.lb-unmute');
    expect(await muted()).toBe(true);
    await expect(pill).toHaveText('Muted while presenting · Unmute');
    await pill.click();
    await expect(pill).toBeHidden();
    expect(await muted()).toBe(false);
    expect(await saved()).toBeNull();
    // Still unmuted on the next one, until the lightbox closes.
    await page.keyboard.press('ArrowRight');
    await expect(lightbox.locator('video')).toHaveCount(0);
    await page.keyboard.press('ArrowLeft');
    await expect(lightbox.locator('video')).toHaveJSProperty('paused', false);
    expect(await muted()).toBe(false);
    // Sent, it's silent again.
    await page.keyboard.press('p');
    await expect(shown.locator('video.pres-media')).toHaveJSProperty('paused', false);
    expect(await localTrailer(page)).toMatchObject({ paused: true, muted: true });
    await page.keyboard.press('Escape');
    await expect(lightbox).not.toHaveAttribute('open');
    await page.getByRole('link', { name: 'Open in lightbox' }).click();
    await expect(lightbox.locator('video')).toHaveJSProperty('paused', false);
    expect(await muted()).toBe(true);
    expect(await saved()).toBeNull();
  });

  test("C8 edge: stepping the TV leaves the preview's trailer running", async ({ page }) => {
    const { lightbox, shown } = await previewTrailer(page);
    await lightbox.locator('video').evaluate((v: HTMLVideoElement) => {
      const w = window as unknown as { restarts: number };
      w.restarts = 0;
      for (const type of ['play', 'pause']) v.addEventListener(type, () => w.restarts++);
      v.currentTime = 20;
    });
    await lightbox.getByRole('button', { name: 'Next media on the TV' }).click();
    await expect.poll(() => sentShots(shown)).toEqual(['s1', 's2']);
    await expect(lightbox.locator('.present-chip')).toContainText('Screenshot 2 / 3');
    expect(await localTrailer(page)).toEqual({ t: 20, paused: false, muted: true });
    expect(await page.evaluate(() => (window as unknown as { restarts: number }).restarts)).toBe(0);
  });

  test('C8 edge: presenting stopped under a preview starts no sound', async ({ page }) => {
    const { lightbox } = await previewTrailer(page);
    await lightbox.getByRole('button', { name: 'Stop presenting' }).click();
    await expect(lightbox.locator('.present-chip')).toHaveCount(0);
    expect(await localTrailer(page)).toMatchObject({ paused: false, muted: true });
    await expect(lightbox.locator('.lb-unmute')).toHaveText('Unmute');
    // Drawn again by a refresh, still silent; the next one is a plain lightbox's.
    await lightbox.locator('video').evaluate((v: HTMLVideoElement) => (v.poster = 'about:blank'));
    await page.evaluate(() => document.querySelector<HTMLElement>('[aria-label="Refresh details"]')!.click());
    await expect(lightbox.locator('video')).not.toHaveJSProperty('poster', 'about:blank');
    expect(await localTrailer(page)).toMatchObject({ paused: false, muted: true });
    await page.keyboard.press('ArrowRight');
    await expect(lightbox.locator('video')).toHaveCount(0);
    await page.keyboard.press('ArrowLeft');
    await expect(lightbox.locator('video')).toHaveJSProperty('paused', false);
    expect((await localTrailer(page)).muted).toBe(false);
  });

  test('C8 edge: the TV coming back by itself silences the trailer played aloud meanwhile', async ({ page }) => {
    const { lightbox, shown } = await previewTrailer(page, { occludable: true });
    await shown.evaluate(() => (window as unknown as { presTest: PresTest }).presTest.hide()); // its beats cancel the bye
    await tellMain(shown, { type: 'bye' });
    await expect(lightbox.locator('.present-chip')).toHaveCount(0);
    await lightbox.locator('.lb-unmute').click();
    expect(await localTrailer(page)).toMatchObject({ paused: false, muted: false });
    await tellMain(shown, { type: 'hello' });
    await expect(lightbox.locator('.present-chip')).toBeVisible();
    await expect(lightbox.locator('.lb-unmute')).toHaveText('Muted while presenting · Unmute');
    expect(await localTrailer(page)).toMatchObject({ paused: false, muted: true });
  });

  test('C8 edge: two P before the TV answers keep the playhead', async ({ page }) => {
    await fakePlayback(page);
    await hookPresentation(page, { fakePlayback: true });
    let answer!: () => void;
    const answered = new Promise<void>((resolve) => (answer = resolve));
    await page.context().route('**/present.html*', async (route) => {
      await answered;
      await route.fallback();
    });
    await mockApi(page, { states: ['playable-trailers'] });
    await page.goto('/game/1145360?shot=v1');
    const lightbox = page.locator('#screenshot-lightbox');
    await expect(lightbox.locator('video')).toHaveJSProperty('paused', false);
    await page.keyboard.press(' ');
    await lightbox.locator('video').evaluate((v: HTMLVideoElement) => (v.currentTime = 42));
    const popup = page.waitForEvent('popup'); // told of once its page answers
    await page.keyboard.press('p');
    await page.keyboard.press('p');
    answer();
    const shown = await popup;
    await expect(shown.locator('video.pres-media')).toHaveJSProperty('currentTime', 42);
  });

  test('C8 edge: a blocked pop-up is said in the lightbox, its trailer playing on', async ({ page }) => {
    await page.addInitScript(() => (window.open = () => null));
    await fakePlayback(page);
    await mockApi(page, { states: ['playable-trailers'] });
    await page.goto('/game/1145360?shot=v1');
    const lightbox = page.locator('#screenshot-lightbox');
    await expect(lightbox.locator('video')).toHaveJSProperty('paused', false);
    await expect(lightbox.locator('.lb-status')).toContainText('Trailer 1 of 1');
    await page.keyboard.press('p');
    await expect(lightbox.locator('.lb-status')).toHaveText('Allow pop-ups for this site to present.');
    expect(await localTrailer(page)).toMatchObject({ paused: false, muted: false });
    await expect(lightbox.locator('.present-chip')).toHaveCount(0);
  });

  test('C8 edge: Present keeps the focus', async ({ page }) => {
    await hookPresentation(page, {});
    await page.goto('/game/1145360?shot=s1');
    const lightbox = page.locator('#screenshot-lightbox');
    await expect(lightbox.locator('.lb-caption-text')).toHaveText('Hades');
    const present = lightbox.locator('.lb-present');
    await present.focus();
    const popup = page.waitForEvent('popup');
    await page.keyboard.press('Enter');
    const shown = await popup;
    await expect(present).toHaveAccessibleName('On TV: present again');
    await expect(present).toBeFocused();
    await page.keyboard.press('ArrowRight');
    await expect(present).toHaveAccessibleName('Present this media');
    await page.keyboard.press('Enter');
    await expect.poll(() => sentShots(shown)).toEqual(['s1', 's2']);
    await expect(present).toBeFocused();
    // Gone with going live, it leaves the focus in the lightbox.
    await lightbox.getByRole('button', { name: "Open what's on the TV" }).press('Enter');
    await expect(lightbox.locator('.lb-live')).toBeVisible();
    await expect(lightbox.locator('.lb-surface')).toBeFocused();
    await lightbox.getByRole('button', { name: 'Back to preview' }).press('Enter');
    await expect(lightbox.locator('.lb-live')).toHaveCount(0);
    await expect(lightbox.locator('.lb-surface')).toBeFocused();
  });

  test("C8 edge: from a preview of another game, the remote's picture goes live on the TV's, in the list or not, and Back leaves cleanly", async ({
    page,
  }) => {
    await hookPresentation(page, {});
    await asPlayer(page, ALICE);
    await page.goto('/lists/owned?game=1145360');
    await expect(page.locator('#panel-title')).toHaveText('Hades');
    await page.getByRole('button', { name: 'Screenshot 2 of 3' }).click();
    const shown = await startPresenting(page);
    await expect.poll(() => sentShots(shown)).toEqual(['s2']);
    const lightbox = page.locator('#screenshot-lightbox');
    // Terraria previewed: Hades is in Alice's library, not in Bob's.
    for (const list of ['/lists/owned?game=105600&shot=s1', '/lists/owned?u=bob&game=105600&shot=s1']) {
      await page.goto(list);
      await expect(lightbox.locator('.lb-caption-text')).toHaveText('Terraria');
      await goLive(page);
      await expect(lightbox.locator('.lb-caption-text')).toHaveText('Hades');
      await expect(lightbox.locator('.lb-status')).toContainText('Screenshot 2 of 3');
      await expect(page).toHaveURL(/game=1145360&shot=s2/);
      expect(await sentShots(shown)).toEqual(['s2']);
      await page.goBack();
      await expect(lightbox).not.toHaveAttribute('open');
      await expect(page).toHaveURL(/game=1145360$/);
      await expect(page.locator('#panel-title')).toHaveText('Hades');
      await page.goBack();
      await expect(page.locator('#game-panel')).not.toHaveClass(/open/);
    }
  });

  // A preview of Terraria in Bob's library, Hades (not in it) on the TV, its details held back.
  async function previewWhileTvGameLoads(page: Page) {
    await hookPresentation(page, {});
    await asPlayer(page, ALICE);
    await page.goto('/game/1145360?shot=s1');
    const lightbox = page.locator('#screenshot-lightbox');
    await expect(lightbox.locator('.lb-caption-text')).toHaveText('Hades');
    const shown = await startPresenting(page);
    await expect.poll(() => sentShots(shown)).toEqual(['s1']);
    const hades = await gate(page, '**/api/game-details/1145360');
    await page.goto('/lists/owned?u=bob&game=105600&shot=s1');
    await expect(lightbox.locator('.lb-caption-text')).toHaveText('Terraria');
    const remote = lightbox.getByRole('group', { name: /^Presenting Hades/ });
    await remote.getByRole('button', { name: "Open what's on the TV" }).click();
    await hades.requested;
    return { lightbox, remote, shown, hades };
  }

  test('C8 edge: a TV step while the live lightbox is loading is kept', async ({ page }) => {
    const { lightbox, remote, shown, hades } = await previewWhileTvGameLoads(page);
    await expect(lightbox.locator('.lb-caption-text')).toHaveText('Terraria'); // the preview, until it's ready
    await remote.getByRole('button', { name: 'Next media on the TV' }).click();
    await expect(remote).toContainText('Screenshot 2 / 3');
    hades.release();
    await expect(lightbox.locator('.lb-live')).toBeVisible();
    await expect(lightbox.locator('.lb-status')).toContainText('Hades, Screenshot 2 of 3');
    expect(await sentShots(shown)).toEqual(['s1', 's2']);
  });

  test("C8 edge: the TV's game not loading in 5 s leaves the preview, which says so; closed meanwhile, nothing opens", async ({
    page,
  }) => {
    const { lightbox, remote, shown, hades } = await previewWhileTvGameLoads(page);
    await expect(lightbox.locator('.lb-status')).toHaveText("Couldn't open what's on the TV", { timeout: 8000 });
    await expect(lightbox.locator('.lb-live')).toHaveCount(0);
    await expect(lightbox.locator('.lb-caption-text')).toHaveText('Terraria');
    await expect(page.locator('#panel-title')).toHaveText('Terraria'); // the panel behind, on it too
    await expect(page).toHaveURL(/game=105600&shot=s1/);
    await remote.getByRole('button', { name: "Open what's on the TV" }).click();
    await expect.poll(() => hades.count).toBe(2);
    await page.keyboard.press('Escape');
    const answer = page.waitForResponse('**/api/game-details/1145360');
    hades.release();
    await (await answer).finished();
    await expect(page.locator('#panel-title')).toHaveText('Terraria');
    await expect(lightbox).not.toHaveAttribute('open');
    expect(await sentShots(shown)).toEqual(['s1']);
  });

  test('C8 edge: presenting stopped while the live lightbox is loading leaves the preview and its panel', async ({
    page,
  }) => {
    const { lightbox, remote, hades } = await previewWhileTvGameLoads(page);
    await remote.getByRole('button', { name: /^Stop presenting/ }).click();
    await expect(remote).toHaveCount(0);
    hades.release();
    await expect(lightbox.locator('.lb-caption-text')).toHaveText('Terraria');
    await expect(page).toHaveURL(/game=105600&shot=s1/);
    await expect(page.locator('#panel-title')).toHaveText('Terraria');
  });

  // The TV on `shot`, its details and media then held back from a preview opened at `preview`.
  async function previewWithTvGameHeld(page: Page, tv: { appid: number; shot: string }, preview: string) {
    await hookPresentation(page, {});
    await asPlayer(page, ALICE);
    await page.goto(`/game/${tv.appid}?shot=${tv.shot}`);
    const lightbox = page.locator('#screenshot-lightbox');
    await expect(lightbox.locator('.lb-counter-n')).toHaveText(/\/ [2-9]/); // its media in
    const shown = await startPresenting(page);
    await expect.poll(() => sentShots(shown)).toEqual([tv.shot]);
    const held = await gate(page, new RegExp(`/api/game-(meta|details)/${tv.appid}$`));
    await page.goto(preview);
    await expect(lightbox.locator('.lb-counter-n')).toHaveText(/\/ [2-9]/);
    return { lightbox, shown, held, picture: lightbox.getByRole('button', { name: "Open what's on the TV" }) };
  }

  test('C8 edge: while the live lightbox is loading, the preview keeps its place in the list, and ↓ goes on from it', async ({
    page,
  }) => {
    const list = '/lists/owned?game=105600&shot=s1';
    const { lightbox, held, picture } = await previewWithTvGameHeld(page, { appid: 1145360, shot: 's1' }, list);
    const name = lightbox.locator('.lb-caption-text');
    const place = lightbox.locator('.lb-caption-pos');
    await expect(place).toHaveText(/^game \d/);
    const from = (await place.textContent())!;
    await page.keyboard.press('ArrowDown');
    await expect(name).not.toHaveText('Terraria');
    const next = (await name.textContent())!;
    await page.keyboard.press('ArrowUp');
    await expect(name).toHaveText('Terraria');
    await picture.click();
    await expect(place).toHaveText(from);
    await page.keyboard.press('ArrowDown');
    await expect(name).toHaveText(next);
    held.release();
    // Stepped, going live is no longer asked for.
    await expect(page.locator('#panel-title')).toHaveText(next);
    await expect(lightbox.locator('.lb-live')).toHaveCount(0);
  });

  test("C8 edge: the TV's game not loading leaves a preview of a game outside the list as it was", async ({ page }) => {
    const looked: string[] = [];
    page.on('request', (r) => r.url().endsWith('/api/game-details/1145360') && looked.push(r.url()));
    const outside = '/lists/owned?u=bob&game=1145360&shot=s2';
    const { lightbox, picture } = await previewWithTvGameHeld(page, { appid: 105600, shot: 's1' }, outside);
    await picture.click();
    await expect(lightbox.locator('.lb-status')).toHaveText("Couldn't open what's on the TV", { timeout: 8000 }); // drawn again, it'd say its item
    await expect(lightbox.locator('.lb-counter-n')).toHaveText('4 / 5');
    await expect(page).toHaveURL(/game=1145360&shot=s2/);
    expect(looked).toHaveLength(1); // not looked up again
  });

  test("C8 edge: from a ranking's preview, the remote's picture closes it, then goes live on the TV's game; Back leaves cleanly", async ({
    page,
  }) => {
    await hookPresentation(page, {});
    await asPlayer(page, ALICE);
    await page.goto('/game/1145360?shot=s2');
    const lightbox = page.locator('#screenshot-lightbox');
    await expect(lightbox.locator('.lb-caption-text')).toHaveText('Hades');
    const shown = await startPresenting(page);
    await expect.poll(() => sentShots(shown)).toEqual(['s2']);
    await page.goto('/lists/owned');
    await rankChosen(page, ['Portal 2', 'Terraria']);
    await page.getByRole('link', { name: 'Details', exact: true }).first().click();
    await expect(page).toHaveURL(/\/rank\?game=\d+$/);
    const ranking = page.url();
    const previewed = (await page.locator('#panel-title').textContent())!;
    const open = page.getByRole('link', { name: 'Open in lightbox' });
    await open.click();
    // Until the TV's game is in, the preview stays on its page: Back closes it.
    const hades = await gate(page, /\/api\/game-(meta|details)\/1145360$/);
    await lightbox.getByRole('button', { name: "Open what's on the TV" }).click();
    await hades.requested;
    await page.goBack();
    await expect(lightbox).not.toHaveAttribute('open');
    await expect(page).toHaveURL(ranking);
    hades.release();
    await open.click();
    await goLive(page);
    await expect(lightbox.locator('.lb-caption-text')).toHaveText('Hades');
    await expect(page).toHaveURL(/\/game\/1145360\?shot=s2$/);
    expect(await sentShots(shown)).toEqual(['s2']);
    await page.goBack();
    await expect(lightbox).not.toHaveAttribute('open');
    await expect(page).toHaveURL(/\/game\/1145360$/);
    await page.goBack();
    await expect(page).toHaveURL(ranking);
    await expect(page.locator('#panel-title')).toHaveText(previewed);
    await page.goBack();
    await expect(page).toHaveURL(/\/rank$/);
  });

  test("C8 edge: from a preview in Recently Looked Up, the remote's picture goes live, the address naming both", async ({
    page,
  }) => {
    await hookPresentation(page, {});
    await asPlayer(page, ALICE, { recentGames: [105600, 1145360] });
    await page.goto('/game/1145360?shot=s2');
    const lightbox = page.locator('#screenshot-lightbox');
    await expect(lightbox.locator('.lb-caption-text')).toHaveText('Hades');
    const shown = await startPresenting(page);
    await expect.poll(() => sentShots(shown)).toEqual(['s2']);
    const terraria = async () => {
      await expect(lightbox.locator('.lb-caption-text')).toHaveText('Terraria');
      await goLive(page);
      await expect(lightbox.locator('.lb-caption-text')).toHaveText('Hades');
      await expect(page).toHaveURL(/\/game\/1145360\?shot=s2$/);
      await expect(page.locator('#panel-title')).toHaveText('Hades');
    };
    await lightbox.locator('.lb-surface').press('ArrowUp'); // the TV's game still at hand here
    await terraria();
    await page.goto('/game/105600?shot=s1'); // gone with a reload
    await terraria();
    expect(await sentShots(shown)).toEqual(['s2']);
  });

  test('C8 edge: a live lightbox says so with its controls hidden', async ({ page }) => {
    await hookPresentation(page, {});
    await page.goto('/game/1145360?shot=s1');
    const lightbox = page.locator('#screenshot-lightbox');
    await stillShown(page, 'Screenshot 1 of 3');
    await startPresenting(page);
    const frame = () =>
      lightbox.locator('.lb-surface').evaluate((el) => {
        const { content, borderTopWidth, borderLeftWidth } = getComputedStyle(el, '::after');
        return content === 'none' ? null : [borderTopWidth, borderLeftWidth];
      });
    await expect(lightbox.locator('.present-chip')).toBeVisible();
    expect(await frame()).toBeNull();
    const strip = () => lightbox.locator('.lb-stage').evaluate((el) => innerHeight - el.getBoundingClientRect().bottom);
    const docked = await strip();
    await goLive(page);
    await page.clock.install();
    await reachForControls(page);
    await page.mouse.move(720, 300); // over the picture, no control
    await page.clock.runFor(3500);
    await expect(lightbox).toHaveClass(/lb-idle/);
    await expect(lightbox.locator('.lb-toolbar-right')).toHaveCSS('opacity', '0');
    await expect(lightbox.getByRole('group', { name: 'Live on TV' })).toBeVisible();
    await expect(lightbox.getByRole('button', { name: 'Back to preview' })).toBeVisible();
    expect(await frame()).toEqual(['3px', '3px']);
    expect(await strip()).toBe(docked); // the same height: the media doesn't move
    await lightbox.getByRole('button', { name: 'Back to preview' }).click();
    await expect(lightbox.locator('.lb-live')).toHaveCount(0);
    expect(await frame()).toBeNull();
  });

  test("C8 edge: the first preview while presenting says the room doesn't see it, once", async ({ page }) => {
    await hookPresentation(page, {});
    await page.addInitScript(() => localStorage.setItem('steam.isonoe.net:lightbox-hint-seen', '1')); // an old hand
    await page.goto('/game/1145360');
    await expect(page.locator('#panel-title')).toHaveText('Hades');
    await startPresenting(page);
    const lightbox = page.locator('#screenshot-lightbox');
    const hint = lightbox.locator('.lb-hint');
    await goLive(page);
    await expect(hint).not.toHaveClass(/lb-hint--show/); // the room does see that one
    await page.keyboard.press('Escape');
    await expect(lightbox).not.toHaveAttribute('open');
    await page.getByRole('link', { name: 'Open in lightbox' }).click();
    await expect(hint).toHaveClass(/lb-hint--show/);
    await expect(hint).toHaveText("The room doesn't see this preview · P presents it");
    await page.keyboard.press('ArrowRight');
    await expect(hint).not.toHaveClass(/lb-hint--show/);
    await page.keyboard.press('Escape');
    await expect(lightbox).not.toHaveAttribute('open');
    await page.getByRole('link', { name: 'Open in lightbox' }).click();
    await expect(lightbox.locator('.lb-status')).toContainText('Preview');
    await expect(hint).not.toHaveClass(/lb-hint--show/);
  });

  test('C8 edge: a main window reloaded on a live lightbox comes back as a preview', async ({ page }) => {
    await hookPresentation(page, {});
    await page.goto('/game/1145360?shot=s1');
    const lightbox = page.locator('#screenshot-lightbox');
    await expect(lightbox.locator('.lb-caption-text')).toHaveText('Hades');
    const shown = await startPresenting(page);
    await expect.poll(() => sentShots(shown)).toEqual(['s1']);
    await goLive(page);
    await page.reload();
    await expect(lightbox.getByRole('group', { name: /^Presenting Hades/ })).toBeVisible();
    await expect(lightbox.locator('.lb-caption-text')).toHaveText('Hades');
    await expect(lightbox.locator('.lb-live')).toHaveCount(0);
    await page.clock.install();
    await page.keyboard.press('ArrowRight');
    await expect(lightbox.locator('.lb-status')).toContainText('Screenshot 2 of 3');
    await page.clock.runFor(500);
    expect(await sentShots(shown)).toEqual(['s1']);
  });

  test('C8 edge: the TV closed or slowly reloaded under a live lightbox leaves a preview, P included', async ({
    page,
  }) => {
    await hookPresentation(page, { occludable: true });
    await page.goto('/game/1145360?shot=s3');
    const lightbox = page.locator('#screenshot-lightbox');
    await expect(lightbox.locator('.lb-caption-text')).toHaveText('Hades'); // opened: P is now the lightbox's
    let shown = await startPresenting(page);
    await expect.poll(() => sentShots(shown)).toEqual(['s3']);
    await goLive(page);
    // A reload slower than the 2 s bye grace, its heartbeats silenced: they'd cancel the bye.
    await shown.evaluate(() => (window as unknown as { presTest: PresTest }).presTest.hide());
    await tellMain(shown, { type: 'bye' });
    await expect(lightbox.locator('.lb-live')).toHaveCount(0);
    await expect(lightbox.locator('.lb-status')).toHaveText('Presentation window closed');
    await expect(lightbox.locator('.present-chip')).toHaveCount(0);
    await tellMain(shown, { type: 'hello' });
    await expect(lightbox.locator('.present-chip')).toBeVisible();
    await expect(lightbox.locator('.lb-live')).toHaveCount(0);

    // Lost for good, then presented again: still a preview.
    await goLive(page);
    await shown.close();
    await expect(lightbox.locator('.lb-live')).toHaveCount(0);
    await expect(lightbox.locator('.present-chip')).toHaveCount(0);
    shown = await startPresenting(page);
    await expect(lightbox.locator('.present-chip')).toBeVisible();
    await expect(lightbox.locator('.lb-live')).toHaveCount(0);

    // Stopped from the live strip: a plain lightbox.
    await expect.poll(() => sentShots(shown)).toEqual(['s3']);
    await goLive(page);
    const closed = shown.waitForEvent('close');
    await lightbox.locator('.lb-live').getByRole('button', { name: 'Stop presenting' }).click();
    await closed;
    await expect(lightbox).toHaveAttribute('open');
    await expect(lightbox.locator('.lb-live, .present-chip')).toHaveCount(0);
    await expect(lightbox.locator('.lb-status')).toHaveText('Stopped presenting');
  });

  test('C8 edge: a trailer in the live lightbox plays on the TV only', async ({ page }) => {
    await fakePlayback(page);
    await hookPresentation(page, { fakePlayback: true });
    await mockApi(page, { states: ['playable-trailers'] });
    await page.goto('/game/1145360?shot=s1');
    const lightbox = page.locator('#screenshot-lightbox');
    await expect(lightbox.locator('.lb-caption-text')).toHaveText('Hades'); // opened: P is now the lightbox's
    const shown = await startPresenting(page);
    await expect(shown.locator('.pres-caption-name')).toHaveText('Hades');
    await goLive(page);
    await page.keyboard.press('ArrowLeft'); // the trailer
    await expect(shown.locator('video.pres-media')).toHaveJSProperty('paused', false);
    await expect(lightbox.locator('video')).toHaveCount(0); // no second decoder, no second sound
    await expect(lightbox.locator('.lb-img')).toBeVisible();
  });

  test("C8 edge: a trailer on the TV preloads its neighbours' thumbnails in the live lightbox", async ({ page }) => {
    await fakePlayback(page);
    await hookPresentation(page, { fakePlayback: true });
    await mockApi(page, { states: ['playable-trailers', 'slow-media'] }); // a screenshot's thumbnail apart
    await page.goto('/game/1145360?shot=s1');
    const lightbox = page.locator('#screenshot-lightbox');
    await expect(lightbox.locator('.lb-caption-text')).toHaveText('Hades');
    const shown = await startPresenting(page);
    await page.clock.install();
    await expect(shown.locator('.pres-caption-name')).toHaveText('Hades');
    await goLive(page);
    await page.keyboard.press('ArrowLeft'); // the trailer: its poster here
    await expect(lightbox.locator('.lb-img')).toHaveAttribute('src', /Trailer/);
    await page.clock.runFor(200);
    await expect(lightbox.locator('.lb-preload[data-src*="Screenshot%201.svg?thumb"]')).toHaveCount(1);
  });

  test('C8 edge: closing the main window closes the presentation', async ({ page }) => {
    await page.goto('/game/1145360');
    await expect(page.locator('#panel-title')).toHaveText('Hades');
    const shown = await startPresenting(page);
    await expect(shown.locator('.pres-caption-name')).toHaveText('Hades');
    const closed = shown.waitForEvent('close', { timeout: HEARTBEAT_MS + 3000 });
    await page.close();
    await closed;
  });

  test("C8 edge: a live trailer's controls drive the TV, showing one state at a time", async ({ page }) => {
    await fakePlayback(page);
    await hookPresentation(page, { fakePlayback: true, neverActivated: true });
    await mockApi(page, { states: ['playable-trailers'] });
    await page.goto('/game/1145360?shot=v1');
    const lightbox = page.locator('#screenshot-lightbox');
    await expect(lightbox.locator('.lb-caption-text')).toHaveText('Hades'); // opened: P is now the lightbox's
    const shown = await startPresenting(page);
    const tv = shown.locator('video.pres-media');
    await expect(tv).toHaveJSProperty('paused', false);
    await goLive(page);
    // One overlay at a time: failed > buffering > paused or ended > playing.
    const overlays = () =>
      lightbox.evaluate((lb) =>
        ['.lb-error', '.lb-bigplay', '.lb-tvplaying'].filter((sel) => {
          const el = lb.querySelector<HTMLElement>(sel)!;
          return el.checkVisibility({ opacityProperty: true, visibilityProperty: true });
        }),
      );
    await expect.poll(overlays).toEqual(['.lb-tvplaying']);
    await expect(lightbox.locator('.lb-tvplaying')).toHaveText('Playing on TV');

    await reachForControls(page);
    await lightbox.getByRole('button', { name: 'Pause the TV' }).click();
    await expect(tv).toHaveJSProperty('paused', true);
    await expect.poll(overlays).toEqual(['.lb-bigplay']);
    await lightbox.getByRole('button', { name: 'Play trailer on the TV' }).click();
    await expect(tv).toHaveJSProperty('paused', false);

    await reachForControls(page);
    await lightbox.getByRole('button', { name: 'Mute the TV' }).click();
    await expect(tv).toHaveJSProperty('muted', true);
    // Unmuted before a click there, the TV waits for one, and the lightbox says so.
    await lightbox.getByRole('button', { name: 'Unmute the TV' }).click();
    await expect(lightbox.locator('.lb-vc-mute')).toHaveAttribute('aria-disabled', 'true');
    await expect(lightbox.locator('.lb-unmute')).toHaveText('Click the TV for sound');
    await expect(lightbox.locator('.lb-status')).toContainText('Click the TV for sound');

    // Seeking: Shift+→ and L add up on the TV's own position.
    await tv.evaluate((v: HTMLVideoElement) => (v.currentTime = 30));
    await lightbox.locator('.lb-surface').focus();
    await page.keyboard.press('Shift+ArrowRight');
    await page.keyboard.press('l');
    await expect(tv).toHaveJSProperty('currentTime', 45);
    const scrub = lightbox.getByRole('slider', { name: 'Seek on the TV' });
    // Focused by a click, the scrubber takes no key of its own: the same shortcuts as anywhere.
    await scrub.focus();
    await page.keyboard.press('Shift+ArrowLeft');
    await expect(tv).toHaveJSProperty('currentTime', 40);

    await shown.evaluate(() => (window as unknown as { presTest: PresTest }).presTest.stall());
    await expect(lightbox).toHaveClass(/lb--buffering/);
    await expect.poll(overlays).toEqual([]);
    await shown.evaluate(() => (window as unknown as { presTest: PresTest }).presTest.resume());
    await expect(lightbox).not.toHaveClass(/lb--buffering/);

    await tv.evaluate((v: HTMLVideoElement) => {
      v.currentTime = 90;
      v.pause();
      v.dispatchEvent(new Event('ended'));
    });
    await expect.poll(overlays).toEqual(['.lb-bigplay']);
    await lightbox.getByRole('button', { name: 'Replay on the TV' }).click();
    await expect.poll(() => tv.evaluate((v: HTMLVideoElement) => [v.currentTime, v.paused])).toEqual([0, false]);
  });

  test('C8 edge: what the TV fails to load the live lightbox says, and retries', async ({ page }) => {
    await mockApi(page, { states: ['broken-trailer'] });
    await page.goto('/game/1145360?shot=s1');
    const lightbox = page.locator('#screenshot-lightbox');
    await expect(lightbox.locator('.lb-caption-text')).toHaveText('Hades'); // opened: P is now the lightbox's
    const shown = await startPresenting(page);
    await expect(shown.locator('.pres-caption-name')).toHaveText('Hades');
    await goLive(page);
    await page.keyboard.press('ArrowLeft'); // the trailer, broken
    await expect(shown.getByRole('alert')).toHaveText("Couldn't load this video.");
    await expect(lightbox.getByRole('alert')).toContainText("Couldn't load on the TV");
    const retried = shown.evaluate(
      (name) =>
        new Promise((resolve) => {
          new BroadcastChannel(name).onmessage = (e) => e.data?.control === 'retry' && resolve(true);
        }),
      PRESENTATION_CHANNEL,
    );
    await lightbox.getByRole('button', { name: 'Retry' }).click();
    expect(await retried).toBe(true);
    // A step away: no failure that isn't this item's.
    await page.keyboard.press('ArrowRight');
    await expect(lightbox.getByRole('alert')).toBeHidden();
  });

  test('C8 edge: Back to preview leaves the TV as it is', async ({ page }) => {
    await fakePlayback(page);
    await hookPresentation(page, { fakePlayback: true });
    await mockApi(page, { states: ['playable-trailers'] });
    await page.goto('/game/1145360?shot=v1');
    const lightbox = page.locator('#screenshot-lightbox');
    await expect(lightbox.locator('.lb-caption-text')).toHaveText('Hades'); // opened: P is now the lightbox's
    const shown = await startPresenting(page);
    const tv = shown.locator('video.pres-media');
    await expect(tv).toHaveJSProperty('paused', false);
    await goLive(page);
    await expect(lightbox.locator('.lb-status')).toContainText('Live on TV'); // its timer done before the clock's
    await page.clock.install(); // after the TV opens: its windows below run on it too
    await tv.evaluate((v: HTMLVideoElement) => (v.currentTime = 30));
    await expect(lightbox.locator('.lb-vc-time')).toHaveText(/^0:3\d/);
    await lightbox.getByRole('button', { name: 'Back to preview' }).click();
    await expect(lightbox.locator('.lb-live')).toHaveCount(0);
    await expect(lightbox.locator('.present-chip')).toBeVisible();
    await expect(lightbox.locator('.lb-status')).toContainText('Preview');
    // The local trailer waits for a press, from where the TV was.
    const local = lightbox.locator('video');
    await expect(local).toHaveCount(1);
    await page.clock.runFor(500);
    expect((await localTrailer(page)).paused).toBe(true);
    await page.keyboard.press(' ');
    await expect.poll(async () => (await localTrailer(page)).paused).toBe(false);
    expect((await localTrailer(page)).t).toBeGreaterThanOrEqual(30);
    expect((await localTrailer(page)).t).toBeLessThan(40);
    await page.keyboard.press('ArrowRight');
    await page.clock.runFor(500);
    expect(await sentShots(shown)).toEqual(['v1']);
    expect(await tv.evaluate((v: HTMLVideoElement) => [v.currentTime, v.paused])).toEqual([30, false]);
    // Live on it again, the TV gone: no sound starting here by itself.
    await goLive(page);
    await expect(local).toHaveCount(0);
    await shown.close();
    await expect(lightbox.locator('.lb-live')).toHaveCount(0);
    await expect(local).toHaveCount(1);
    await page.clock.runFor(300);
    expect((await localTrailer(page)).paused).toBe(true);
  });

  test("C8 edge: the chip opens what's on the TV in the lightbox, steering it from that game, without sending it again", async ({
    page,
  }) => {
    await hookPresentation(page, {});
    await asPlayer(page, ALICE, { recentGames: [620, 1145360, 892970] });
    await page.goto('/game/1145360?shot=s1');
    const lightbox = page.locator('#screenshot-lightbox');
    await expect(lightbox.locator('.lb-caption-text')).toHaveText('Hades'); // opened: P is now the lightbox's
    const shown = await startPresenting(page);
    await page.clock.install(); // after the TV opens: its windows below run on it too
    await expect.poll(() => sentShots(shown)).toEqual(['s1']);
    await page.keyboard.press('Escape');
    await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Home' }).click();
    await expect(page).toHaveURL(/\/$/);
    await page.getByRole('button', { name: "Open what's on the TV" }).click();
    await expect(lightbox.locator('.lb-caption-text')).toHaveText('Hades');
    await expect(lightbox.locator('.lb-live')).toBeVisible();
    await page.clock.runFor(500);
    expect(await sentShots(shown)).toEqual(['s1']);
    await page.keyboard.press('ArrowDown');
    await expect(shown.locator('.pres-caption-name')).toHaveText('Valheim');
  });

  test("C8 edge: after a reload, the chip opens what's on the TV once its game's media are in", async ({ page }) => {
    await hookPresentation(page, {});
    await page.goto('/game/1145360?shot=s2');
    const lightbox = page.locator('#screenshot-lightbox');
    await expect(lightbox.locator('.lb-caption-text')).toHaveText('Hades'); // opened: P is now the lightbox's
    const shown = await startPresenting(page);
    await page.clock.install(); // after the TV opens: its windows below run on it too
    await expect.poll(() => sentShots(shown)).toEqual(['s2']);
    await page.keyboard.press('Escape');
    await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Home' }).click();
    await expect(page).toHaveURL(/\/$/);
    const hadesMedia = await gate(page, '**/api/game-meta/1145360');
    await page.reload();
    await expect(page.getByRole('banner').locator('.present-chip')).toContainText('Hades');
    await page.getByRole('button', { name: "Open what's on the TV" }).click();
    await hadesMedia.requested;
    await expect(page.locator('#panel-title')).toHaveText('Hades');
    await expect(lightbox).not.toHaveAttribute('open');
    hadesMedia.release();
    await expect(lightbox.locator('.lb-status')).toContainText('Screenshot 2 of 3');
    await expect(lightbox.locator('.lb-live')).toBeVisible();
    await page.clock.runFor(500);
    expect(await sentShots(shown)).toEqual(['s2']);
  });

  test("C8 edge: a game step onto media that don't load puts its Cover on the TV", async ({ page }) => {
    await hookPresentation(page, {});
    await asPlayer(page, ALICE, { recentGames: [620, 1145360, 105600] });
    await page.route('**/api/game-meta/105600', (route) =>
      route.fulfill({ status: 502, json: { error: "Steam store didn't answer" } }),
    );
    await page.goto('/game/1145360?shot=s1');
    const lightbox = page.locator('#screenshot-lightbox');
    await expect(lightbox.locator('.lb-caption-text')).toHaveText('Hades');
    const shown = await startPresenting(page);
    await expect.poll(() => sentShots(shown)).toEqual(['s1']);
    await goLive(page);
    await page.keyboard.press('ArrowDown');
    await expect(lightbox.locator('.lb-caption-text')).toHaveText('Terraria');
    await expect(shown.locator('.pres-caption-name')).toHaveText('Terraria');
    expect(await sentShots(shown)).toEqual(['s1', 'banner']);
  });

  test("C8 edge: keys pressed on the TV step it through the main window's lightbox, opening it live if need be", async ({
    page,
  }) => {
    await hookPresentation(page, {});
    await page.goto('/game/1145360');
    await expect(page.locator('#panel-title')).toHaveText('Hades');
    await page.getByRole('button', { name: 'Screenshot 1 of 3' }).click();
    const shown = await startPresenting(page); // from the panel: no lightbox
    await expect.poll(() => sentShots(shown)).toEqual(['s1']);
    await shown.locator('.pres').click(); // its first click; then keys go on to the main window
    await shown.keyboard.press('ArrowRight');
    await expect(page.locator('#screenshot-lightbox .lb-live')).toBeVisible();
    await expect.poll(() => sentShots(shown)).toEqual(['s1', 's2']);
    await shown.keyboard.press('ArrowRight');
    await expect.poll(() => sentShots(shown)).toEqual(['s1', 's2', 's3']);
  });

  test('C8 edge: arrows pressed on the TV during a preview step the TV, not the preview', async ({ page }) => {
    await hookPresentation(page, {});
    await page.goto('/game/1145360?shot=s1');
    const lightbox = page.locator('#screenshot-lightbox');
    await stillShown(page, 'Screenshot 1 of 3');
    const shown = await startPresenting(page);
    await expect.poll(() => sentShots(shown)).toEqual(['s1']);
    await page.keyboard.press('End');
    const counter = lightbox.locator('.lb-counter-n');
    await expect(counter).toHaveText('5 / 5');
    await shown.locator('.pres').click(); // its first click; then keys go on to the main window
    await shown.keyboard.press('ArrowRight');
    await expect.poll(() => sentShots(shown)).toEqual(['s1', 's2']);
    // Held, it steps once: the TV would flash through them.
    await shown.keyboard.down('ArrowLeft');
    await shown.keyboard.down('ArrowLeft');
    await shown.keyboard.up('ArrowLeft');
    await expect.poll(() => sentShots(shown)).toEqual(['s1', 's2', 's1']);
    // The others only have it say what it shows.
    const captions = () =>
      shown.evaluate(
        () => (window as unknown as { presTest: PresTest }).presTest.heard.filter((m) => m.type === 'caption').length,
      );
    expect(await captions()).toBe(0);
    await shown.keyboard.press('ArrowDown');
    await expect.poll(captions).toBe(1);
    await expect(shown.locator('.pres-caption')).toHaveClass(/pres-caption--on/);
    expect(await sentShots(shown)).toEqual(['s1', 's2', 's1']);
    await expect(counter).toHaveText('5 / 5');
    await expect(lightbox.locator('.lb-live')).toHaveCount(0);
  });

  test('C8 edge: hidden behind a fullscreen TV, the main window sends a key held there once, on its release', async ({
    page,
  }) => {
    await hookPresentation(page, {});
    await page.goto('/game/1145360?shot=s3');
    const lightbox = page.locator('#screenshot-lightbox');
    await expect(lightbox.locator('.lb-caption-text')).toHaveText('Hades'); // opened: P is now the lightbox's
    const shown = await startPresenting(page);
    await expect.poll(() => sentShots(shown)).toEqual(['s3']);
    await goLive(page);
    await shown.locator('.pres').click();
    // Hidden, its timers throttled: frozen here, so only the release can send it.
    await page.clock.install();
    await page.clock.pauseAt(Date.now() + 60_000);
    await page.evaluate(() =>
      Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' }),
    );
    for (let i = 0; i < 3; i++) await shown.keyboard.down('ArrowLeft');
    await shown.keyboard.up('ArrowLeft');
    await expect.poll(() => sentShots(shown)).toEqual(['s3', 's2', 'v1']); // the first at once, then on release
    await page.clock.runFor(300);
    expect(await sentShots(shown)).toEqual(['s3', 's2', 'v1']);
  });

  test("C8 edge: a live trailer's scrubber seeks the TV once when let go; a cancelled drag sends nothing and lets the TV's time back", async ({
    page,
  }) => {
    await fakePlayback(page);
    await hookPresentation(page, { fakePlayback: true });
    await mockApi(page, { states: ['playable-trailers'] });
    await page.goto('/game/1145360?shot=v1');
    const lightbox = page.locator('#screenshot-lightbox');
    await expect(lightbox.locator('.lb-caption-text')).toHaveText('Hades'); // opened: P is now the lightbox's
    const shown = await startPresenting(page);
    const tv = shown.locator('video.pres-media');
    await expect(tv).toHaveJSProperty('paused', false);
    await goLive(page);
    await reachForControls(page);
    const scrub = lightbox.getByRole('slider', { name: 'Seek on the TV' });
    const box = await visibleBox(scrub);
    const seeks = () =>
      shown.evaluate(
        () =>
          (window as unknown as { presTest: PresTest }).presTest.heard.filter(
            (m) => (m.control as { seekTo?: number })?.seekTo != null,
          ).length,
      );
    await page.mouse.move(box.x + box.width * 0.2, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width * 0.5, box.y + box.height / 2, { steps: 5 });
    await page.mouse.up();
    await expect.poll(() => tv.evaluate((v: HTMLVideoElement) => Math.round(v.currentTime / 9))).toBe(5); // ≈ 45 s of 90
    expect(await seeks()).toBe(1);
    await scrub.dispatchEvent('pointerdown');
    await scrub.dispatchEvent('pointercancel');
    await tv.evaluate((v: HTMLVideoElement) => (v.currentTime = 72)); // reported at once (seeked)
    await expect.poll(() => scrub.evaluate((el: HTMLInputElement) => Math.round(Number(el.value) * 10))).toBe(8);
    expect(await seeks()).toBe(1);
  });

  test('C8 edge: P in a lightbox with nothing presented opens the TV on its media, once', async ({ page }) => {
    // A second present() in the same keydown (the panel's own P, once the lightbox closed) would send it the media.
    await page.addInitScript(() => {
      const w = window as unknown as { posts: number; postsAtKey: number[] };
      w.posts = 0;
      w.postsAtKey = [];
      const post = BroadcastChannel.prototype.postMessage;
      BroadcastChannel.prototype.postMessage = function (this: BroadcastChannel, msg: { type?: string }) {
        if (msg?.type === 'onAir') w.posts++;
        return post.call(this, msg);
      };
      addEventListener('keydown', () => setTimeout(() => w.postsAtKey.push(w.posts)), true); // once dispatched
    });
    await page.goto('/game/1145360');
    await expect(page.locator('#panel-title')).toHaveText('Hades');
    await page.getByRole('button', { name: 'Screenshot 3 of 3' }).click();
    await page.getByRole('link', { name: 'Open in lightbox' }).click();
    const lightbox = page.locator('#screenshot-lightbox');
    await expect(lightbox).toHaveAttribute('open');
    let popups = 0;
    page.on('popup', () => popups++);
    const popup = page.waitForEvent('popup', { timeout: 3000 });
    await page.keyboard.press('p');
    const shown = await popup;
    await expect(shown.locator('img.pres-media')).toHaveAttribute('src', /Screenshot%203/);
    await expect(lightbox).toHaveAttribute('open');
    await expect(lightbox.locator('.lb-present')).toHaveAccessibleName('On TV: present again');
    await expect(page.getByRole('banner').locator('.present-chip')).toContainText('Hades');
    expect(popups).toBe(1);
    expect(await page.evaluate(() => (window as unknown as { postsAtKey: number[] }).postsAtKey)).toEqual([0]);
  });

  test("C8 edge: a trailer the browser won't play with sound there says a click gives it; the next media cross-fades in", async ({
    page,
  }) => {
    await hookPresentation(page, { fakePlayback: true, refusedSound: true });
    await mockApi(page, { states: ['playable-trailers'] });
    await page.goto('/game/1145360');
    await expect(page.locator('#panel-title')).toHaveText('Hades');
    await page.getByRole('button', { name: 'Trailer 1 of 1' }).click();
    const shown = await startPresenting(page);
    const card = shown.locator('.pres-card');
    await expect(card).toHaveText('Click for fullscreen and sound');
    await expect(card).toHaveCSS('background-color', 'rgba(0, 0, 0, 0.7)'); // the TV's glass, darker than the lightbox's
    await shown.locator('.pres').click();
    await expect(card).toBeHidden();
    await expect(shown.getByText('Click for sound')).toBeHidden();
    expect(await shown.locator('video.pres-media').evaluate((v: HTMLVideoElement) => v.muted)).toBe(false);
    // The trailer fades out over the screenshot presented next (1 ms here, under reduced motion).
    await shown.evaluate(() => {
      const w = window as unknown as { ghosts: number };
      w.ghosts = 0;
      new MutationObserver((records) => {
        for (const r of records)
          for (const n of r.addedNodes) if ((n as Element).classList?.contains('pres-ghost')) w.ghosts++;
      }).observe(document.querySelector('.pres')!, { childList: true });
    });
    await page.getByRole('button', { name: 'Screenshot 1 of 3' }).click();
    await page.keyboard.press('p');
    await expect.poll(() => shown.evaluate(() => (window as unknown as { ghosts: number }).ghosts)).toBe(1);
    await expect(shown.locator('.pres-ghost')).toHaveCount(0);
    await expect(shown.locator('img.pres-media')).toHaveAttribute('src', /Screenshot%201/);
  });

  test('C8 edge: before its first click, the TV says what a click does; then never again', async ({ page }) => {
    await page.goto('/game/1145360');
    await expect(page.locator('#panel-title')).toHaveText('Hades');
    const shown = await startPresenting(page);
    const card = shown.locator('.pres-card');
    await expect(card).toHaveText('Click for fullscreen'); // a screenshot: no sound to give
    await shown.locator('.pres').click();
    await expect(card).toBeHidden();
    await page.getByRole('button', { name: 'Screenshot 1 of 3' }).click();
    await page.keyboard.press('p');
    await expect(shown.locator('img.pres-media')).toHaveAttribute('src', /Screenshot%201/);
    await expect(card).toBeHidden();
  });

  test('C8 edge: a trailer the browser lets play with sound starts with it, no pill', async ({ page }) => {
    await hookPresentation(page, { fakePlayback: true });
    await mockApi(page, { states: ['playable-trailers'] });
    await page.goto('/game/1145360');
    await page.getByRole('button', { name: 'Trailer 1 of 1' }).click();
    const shown = await startPresenting(page);
    const video = shown.locator('video.pres-media');
    await expect(video).toHaveJSProperty('paused', false);
    expect(await video.evaluate((v: HTMLVideoElement) => v.muted)).toBe(false);
    await expect(shown.getByText('Click for sound')).toBeHidden();
  });

  test('C8 edge: a click on the TV enters fullscreen, and no later click leaves it; F and double-click do', async ({
    page,
  }) => {
    await page.goto('/game/1145360');
    await expect(page.locator('#panel-title')).toHaveText('Hades');
    const shown = await startPresenting(page);
    await page.clock.install(); // after the TV opens: its windows below run on it too
    await expect(shown.locator('.pres-caption-name')).toHaveText('Hades');
    const fullscreen = () => shown.evaluate(() => !!document.fullscreenElement);
    // Chromium 159 grants fullscreen only to a focused window, and a headless popup opens unfocused. Remove once https://github.com/microsoft/playwright/issues/44288 is fixed
    await shown.bringToFront();
    // A double-click as the first: its second half doesn't undo the first's fullscreen.
    await shown.locator('.pres').dblclick();
    await expect.poll(fullscreen).toBe(true);
    await page.clock.runFor(600);
    await shown.locator('.pres').click(); // someone in the room
    await page.clock.runFor(200);
    expect(await fullscreen()).toBe(true);
    await shown.keyboard.press('Control+f'); // the browser's find
    await page.clock.runFor(200);
    expect(await fullscreen()).toBe(true);
    await shown.keyboard.press('f');
    await expect.poll(fullscreen).toBe(false);
    await shown.locator('.pres').dblclick();
    await expect.poll(fullscreen).toBe(true);
  });

  test("C8 edge: P on what's already up doesn't restart it; on an ended trailer, it does", async ({ page }) => {
    await hookPresentation(page, { fakePlayback: true });
    await mockApi(page, { states: ['playable-trailers'] });
    await page.goto('/game/1145360');
    await page.getByRole('button', { name: 'Trailer 1 of 1' }).click();
    const shown = await startPresenting(page);
    await page.clock.install(); // after the TV opens: its windows below run on it too
    const video = shown.locator('video.pres-media');
    await expect(video).toHaveJSProperty('paused', false);
    await video.evaluate((v: HTMLVideoElement) => {
      const w = window as unknown as { plays: number; ghosts: number };
      w.plays = w.ghosts = 0;
      v.addEventListener('play', () => w.plays++);
      new MutationObserver(() => w.ghosts++).observe(document.querySelector('.pres')!, { childList: true });
      v.currentTime = 30;
    });
    const seen = () =>
      shown.evaluate(() => {
        const { plays, ghosts } = window as unknown as { plays: number; ghosts: number };
        return { plays, ghosts };
      });
    await page.keyboard.press('p');
    await page.clock.runFor(300);
    expect(await seen()).toEqual({ plays: 0, ghosts: 0 });
    expect(await video.evaluate((v: HTMLVideoElement) => v.currentTime)).toBe(30);
    await video.evaluate((v: HTMLVideoElement) => {
      v.pause();
      Object.defineProperty(v, 'ended', { get: () => true });
    });
    await page.keyboard.press('p');
    await expect.poll(async () => (await seen()).plays).toBe(1);
  });

  test('C8 edge: P on a trailer paused at a chosen moment plays it on the TV from there', async ({ page }) => {
    await fakePlayback(page);
    await hookPresentation(page, { fakePlayback: true });
    await mockApi(page, { states: ['playable-trailers'] });
    await page.goto('/game/1145360?shot=v1');
    const local = page.locator('#screenshot-lightbox video');
    await expect(local).toHaveJSProperty('paused', false);
    await page.keyboard.press(' ');
    await local.evaluate((v: HTMLVideoElement) => (v.currentTime = 42)); // where the pause landed
    const shown = await startPresenting(page);
    const tv = shown.locator('video.pres-media');
    await expect(tv).toHaveJSProperty('currentTime', 42);
    await expect(tv).toHaveJSProperty('paused', false);
  });

  test("C8 edge: P sends a trailer not up yet from where a seek, a pressed play or an unmute chose, over what's on the TV", async ({
    page,
  }) => {
    const { lightbox, shown } = await previewTrailer(page);
    const local = lightbox.locator('video');
    const at = (t: number) => local.evaluate((v: HTMLVideoElement, t) => (v.currentTime = t), t);
    const starts = async () => ((await sentOnAir(shown)) as { startAt?: number }[]).map((m) => m.startAt);
    // Afresh each time: the TV on a picture, the trailer autoplaying here.
    const again = async () => {
      await page.keyboard.press('ArrowRight');
      await expect(local).toHaveCount(0);
      await page.keyboard.press('p');
      await expect(lightbox.locator('.present-chip')).toContainText('Screenshot 1 / 3');
      await page.keyboard.press('ArrowLeft');
      await expect(local).toHaveJSProperty('paused', false);
    };
    await at(20);
    await page.keyboard.press('Shift+ArrowRight');
    await page.keyboard.press('p');
    await expect.poll(starts).toEqual([undefined, 25]);

    await again();
    await local.evaluate((v: HTMLVideoElement) => v.pause()); // not the host's: the browser's, on a hidden tab
    await page.keyboard.press(' ');
    await expect(local).toHaveJSProperty('paused', false);
    await at(33);
    await page.keyboard.press('p');
    await expect.poll(starts).toEqual([undefined, 25, undefined, 33]);

    await again();
    await lightbox.locator('.lb-unmute').click();
    await at(41);
    await page.keyboard.press('p');
    await expect.poll(starts).toEqual([undefined, 25, undefined, 33, undefined, 41]);
  });

  test("C8 edge: P on an autoplayed preview starts the TV at 0; on the item already up, it doesn't seek", async ({
    page,
  }) => {
    await fakePlayback(page);
    await hookPresentation(page, { fakePlayback: true });
    await mockApi(page, { states: ['playable-trailers'] });
    await page.goto('/game/1145360?shot=v1');
    const local = page.locator('#screenshot-lightbox video');
    await expect(local).toHaveJSProperty('paused', false);
    await local.evaluate((v: HTMLVideoElement) => (v.currentTime = 20)); // played on by itself
    const shown = await startPresenting(page);
    const tv = shown.locator('video.pres-media');
    await expect(tv).toHaveJSProperty('paused', false);
    const sent = async () => (await sentOnAir(shown)) as { startAt?: number }[];
    expect((await sent()).map((m) => m.startAt)).toEqual([undefined]);
    // Paused on the TV, then sought here: P again moves nothing there.
    await tv.evaluate((v: HTMLVideoElement) => {
      v.currentTime = 50;
      v.pause();
    });
    await page.keyboard.press('Shift+ArrowRight');
    await page.keyboard.press('p');
    await expect.poll(async () => (await sent()).length).toBe(2);
    expect(await tv.evaluate((v: HTMLVideoElement) => [v.currentTime, v.paused])).toEqual([50, true]);
    // Once ended, it plays again.
    await tv.evaluate((v: HTMLVideoElement) => (v.currentTime = 90));
    await page.keyboard.press('p');
    await expect(tv).toHaveJSProperty('paused', false);
  });

  test('C8 edge: the TV seeks where it is told and reports seeks and stalls at once', async ({ page }) => {
    await hookPresentation(page, { fakePlayback: true });
    await mockApi(page, { states: ['playable-trailers'] });
    await page.goto('/game/1145360');
    await page.getByRole('button', { name: 'Trailer 1 of 1' }).click();
    const shown = await startPresenting(page);
    const video = shown.locator('video.pres-media');
    await expect(video).toHaveJSProperty('paused', false);
    await video.evaluate((v: HTMLVideoElement) => (v.currentTime = 30));
    // Presses add up on the TV's own position, not on a report main may not have yet.
    await tellTv(page, { type: 'control', control: { seekBy: 10 } });
    await tellTv(page, { type: 'control', control: { seekBy: 10 } });
    await expect(video).toHaveJSProperty('currentTime', 50);
    await tellTv(page, { type: 'control', control: { seekTo: 5 } });
    await expect(video).toHaveJSProperty('currentTime', 5);
    // Within the 1 s the time reports wait: the seek's own report.
    await expect.poll(() => lastPlayback(shown)).toMatchObject({ t: 5 });
    await shown.evaluate(() => (window as unknown as { presTest: PresTest }).presTest.stall());
    await expect.poll(() => lastPlayback(shown)).toMatchObject({ buffering: true });
    await shown.evaluate(() => (window as unknown as { presTest: PresTest }).presTest.resume());
    await expect.poll(() => lastPlayback(shown)).toMatchObject({ buffering: false });
  });

  test("C8 edge: a screenshot whose thumbnail is broken but picture loads isn't called broken", async ({ page }) => {
    await mockApi(page, { states: ['slow-media'] }); // media served from /api/mock-media, so a thumbnail can fail alone
    await page.context().route('**/api/mock-media/**?thumb', (route) => route.fulfill({ status: 404 }));
    await page.goto('/game/1145360');
    await expect(page.locator('#panel-title')).toHaveText('Hades');
    await page.getByRole('button', { name: 'Screenshot 1 of 3' }).click();
    const shown = await startPresenting(page);
    await expect(shown.locator('img.pres-media')).toHaveAttribute('src', /full/);
    await expect(shown.getByRole('alert')).toHaveCount(0);
  });

  test('C8 edge: a trailer that fails to load says so on the presentation', async ({ page }) => {
    await mockApi(page, { states: ['broken-trailer'] });
    await page.goto('/game/1145360');
    await expect(page.locator('#panel-title')).toHaveText('Hades');
    await page.getByRole('button', { name: 'Trailer 1 of 1' }).click();
    const shown = await startPresenting(page);
    const error = shown.getByRole('alert');
    await expect(error).toHaveText("Couldn't load this video.");
    await page.getByRole('button', { name: 'Screenshot 1 of 3' }).click();
    await page.keyboard.press('p');
    await expect(shown.locator('img.pres-media')).toHaveAttribute('src', /Screenshot%201/);
    await expect(error).toBeHidden();
  });
});

test("C8 edge: the lightbox offers Present on a computer only, a touch screen's having no second window", async ({
  page,
}, testInfo) => {
  await page.goto('/game/1145360?shot=s1');
  const lightbox = page.locator('#screenshot-lightbox');
  await expect(lightbox.locator('.lb-caption-text')).toHaveText('Hades');
  await expect(lightbox.locator('.lb-close')).toBeVisible();
  await expect(lightbox.locator('.lb-present')).toBeVisible({ visible: testInfo.project.name !== 'phone' });
});

test('C8 edge: the tokens shared with the TV leave the app as it was', async ({ page }) => {
  await page.goto('/game/1145360?shot=s1');
  await expect(page.locator('#screenshot-lightbox')).toHaveAttribute('open');
  await expect(page.locator('body')).toHaveCSS('background-color', 'rgb(15, 20, 32)'); // --bg
  await expect(page.locator('.lb-close')).toHaveCSS('background-color', 'rgba(0, 0, 0, 0.55)'); // --glass-bg
  await expect(page.locator('.lb-close')).toHaveCSS('backdrop-filter', 'blur(12px) saturate(1.4)');
});
