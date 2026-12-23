// What the lightbox shows while media load (F1, M1): frames, thumbnails, preloads, bursts of steps.
import type { Locator, Page } from '@playwright/test';
import { test, expect } from './test.ts';
import { mockApi, respond } from './mockApi.ts';
import { asPlayer, gate, visibleBox } from './state.ts';
import { row } from './rows.ts';
import { fakePlayback, holdTerrariaMedia, refreshMedia, stillShown } from './lightbox.ts';
import { ALICE } from './fixtures.ts';

// Steam's CDN under the `cdn-media` state: each image an SVG of the size its URL names (a 600×338 thumbnail, a
// 1920×1080 screenshot), as Steam's are; `hold(pattern)` keeps the matching ones back until released.
async function steamCdn(page: Page) {
  const held: { pattern: RegExp; released: Promise<void> }[] = [];
  await page.context().route(/^https:\/\/(cdn|shared)\.akamai\.steamstatic\.com\//, async (route) => {
    const url = route.request().url();
    await held.find((h) => h.pattern.test(url))?.released;
    const [, w, h] = /\.(\d+)x(\d+)\.jpg/.exec(url) ?? [, '460', '215'];
    const body = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><rect width="100%" height="100%" fill="#456"/></svg>`;
    await route.fulfill({ contentType: 'image/svg+xml', body }).catch(() => {}); // the page may be gone by then
  });
  return {
    hold(pattern: RegExp) {
      let release!: () => void;
      held.push({ pattern, released: new Promise<void>((resolve) => (release = resolve)) });
      page.once('close', release);
      return release;
    },
  };
}

// Serves the Steam images matching `pattern` as a w×h picture, whatever their URL says, once released.
async function steamImageAs(page: Page, pattern: RegExp, w: number, h: number) {
  let release!: () => void;
  const released = new Promise<void>((resolve) => (release = resolve));
  page.once('close', release);
  await page.route(pattern, async (route) => {
    await released;
    const body = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><rect width="100%" height="100%" fill="#456"/></svg>`;
    await route.fulfill({ contentType: 'image/svg+xml', body }).catch(() => {}); // the page may be gone by then
  });
  return release;
}

// Every `src` the lightbox's picture is given from now on.
async function recordLbSrcs(page: Page) {
  await page.locator('#screenshot-lightbox .lb-img').evaluate((img: HTMLImageElement) => {
    const w = window as Window & { srcs?: string[] };
    w.srcs = [];
    const src = Object.getOwnPropertyDescriptor(HTMLImageElement.prototype, 'src')!;
    Object.defineProperty(img, 'src', { get: src.get, set: (v: string) => (w.srcs!.push(v), src.set!.call(img, v)) });
  });
  return () => page.evaluate(() => (window as Window & { srcs?: string[] }).srcs);
}

// The `src` and computed opacity the lightbox's picture has as each slide starts on it, from now on.
async function recordLbEnters(page: Page) {
  await page.locator('#screenshot-lightbox .lb-img').evaluate((img: HTMLImageElement) => {
    const w = window as Window & { enters?: { src: string | null; opacity: string }[] };
    w.enters = [];
    const cls = Object.getOwnPropertyDescriptor(Element.prototype, 'className')!;
    Object.defineProperty(img, 'className', {
      get: cls.get,
      set: (v: string) => {
        cls.set!.call(img, v);
        if (/lb-anim-/.test(v))
          w.enters!.push({ src: img.getAttribute('src'), opacity: getComputedStyle(img).opacity });
      },
    });
  });
  return () => page.evaluate(() => (window as Window & { enters?: { src: string | null; opacity: string }[] }).enters);
}

const lbSize = (el: Locator) =>
  el.evaluate((e) => {
    const r = e.getBoundingClientRect();
    return [Math.round(r.width), Math.round(r.height)];
  });

test("F1 edge: the banner's frame takes a banner's shape while it loads", async ({ page }) => {
  await mockApi(page, { states: ['cdn-media'] });
  const cdn = await steamCdn(page);
  cdn.hold(/\/1145360\/header\.jpg/);
  await page.clock.install();
  await page.goto('/game/1145360?shot=s1');
  const img = page.locator('#screenshot-lightbox .lb-img');
  await expect(img).toHaveAttribute('src', /ss_1\.1920x1080/);
  await page.clock.pauseAt(Date.now() + 60_000);

  await page.keyboard.press('ArrowLeft');
  await expect(page.locator('.lb-counter-n')).toHaveText('1 / 7');
  const frame = page.locator('#screenshot-lightbox .lb-frame');
  await expect(frame).toBeVisible();
  const [w, h] = await lbSize(frame);
  expect(w / h).toBeCloseTo(460 / 215, 1);
});

test('F1 edge: opening on a picture still loading shows its frame', async ({ page }) => {
  await mockApi(page, { states: ['cdn-media'] });
  const cdn = await steamCdn(page);
  cdn.hold(/\/1145360\/ss_1\./);
  await page.goto('/game/1145360?shot=s1');
  await expect(page.locator('.lb-counter-n')).toHaveText('2 / 7');
  await expect(page.locator('#screenshot-lightbox .lb-frame')).toBeVisible();
  await expect(page.locator('#screenshot-lightbox .lb-img')).not.toHaveAttribute('src');
});

test('F1 edge: a picture that fails leaves its frame for the error, not an empty box under it', async ({ page }) => {
  await mockApi(page, { states: ['cdn-media'] });
  await steamCdn(page);
  await page.route(/\/1145360\/ss_2\.600x338/, (route) => route.abort());
  let failFull!: () => void;
  const fullFails = new Promise<void>((resolve) => (failFull = resolve));
  page.once('close', failFull);
  await page.route(/\/1145360\/ss_2\.1920x1080/, async (route) => {
    await fullFails;
    await route.abort().catch(() => {}); // the page may be gone by then
  });
  await page.goto('/game/1145360?shot=s1');
  const img = page.locator('#screenshot-lightbox .lb-img');
  await expect(img).toHaveAttribute('src', /ss_1\.1920x1080/);
  const thumbFailed = page.waitForEvent('requestfailed', (r) => /ss_2\.600x338/.test(r.url()));

  await page.keyboard.press('ArrowRight');
  await expect(page.locator('.lb-counter-n')).toHaveText('3 / 7');
  await thumbFailed;
  const frame = page.locator('#screenshot-lightbox .lb-frame');
  await expect(frame).toBeVisible(); // the thumbnail's failure leaves it
  failFull();
  await expect(page.locator('.lb-error')).toBeVisible();
  await expect(frame).toBeHidden();
});

test('F1 edge: a lightbox closed on a frame leaves no frame behind', async ({ page }) => {
  await mockApi(page, { states: ['cdn-media'] });
  const cdn = await steamCdn(page);
  cdn.hold(/\/1145360\/ss_1\./);
  await page.goto('/game/1145360?shot=s1');
  const frame = page.locator('#screenshot-lightbox .lb-frame');
  await expect(frame).toBeVisible();
  await page.locator('#screenshot-lightbox').evaluate((d: HTMLDialogElement) => d.close());
  await expect(page.locator('#screenshot-lightbox')).toBeHidden();
  expect(await frame.evaluate((el) => el.style.display)).toBe('none');
});

test("F1 edge: the neighbours' thumbnails wait for the shown full image, not competing with it", async ({ page }) => {
  await mockApi(page, { states: ['cdn-media'] });
  const cdn = await steamCdn(page);
  const releaseFull = cdn.hold(/\/1145360\/ss_1\.1920x1080/);
  await page.clock.install();
  await page.goto('/game/1145360?shot=s1');
  const img = page.locator('#screenshot-lightbox .lb-img');
  await expect(img).toHaveAttribute('src', /ss_1\.600x338/);
  await page.clock.pauseAt(Date.now() + 60_000);
  await page.clock.runFor(300);
  const thumbs = page.locator('#screenshot-lightbox .lb-preload[data-src*=".600x338"]');
  await expect(thumbs).toHaveCount(0);
  releaseFull();
  await expect(img).toHaveAttribute('src', /ss_1\.1920x1080/);
  await page.clock.runFor(100);
  await expect(thumbs).toHaveCount(1); // shot 2's: the banner has none of its own
});

test("F1 edge: the banner's frame is the box a 920×430 banner takes", async ({ page }) => {
  await mockApi(page, { states: ['cdn-media'] });
  await steamCdn(page);
  const releaseBanner = await steamImageAs(page, /\/1145360\/header\.jpg/, 920, 430);
  await page.goto('/game/1145360?shot=s1');
  const img = page.locator('#screenshot-lightbox .lb-img');
  await expect(img).toHaveAttribute('src', /ss_1\.1920x1080/);

  await page.keyboard.press('ArrowLeft');
  await expect(page.locator('.lb-counter-n')).toHaveText('1 / 7');
  const frame = page.locator('#screenshot-lightbox .lb-frame');
  await expect(frame).toBeVisible();
  const box = await lbSize(frame);
  releaseBanner();
  await expect
    .poll(() => img.evaluate((el: HTMLImageElement) => /header/.test(el.src) && el.complete && el.naturalWidth > 0))
    .toBe(true);
  expect(await lbSize(img)).toEqual(box);
});

test("F1 edge: a step onto a preloaded neighbour's thumbnail slides in with it from the first frame", async ({
  page,
}) => {
  await mockApi(page, { states: ['cdn-media'] });
  const cdn = await steamCdn(page);
  cdn.hold(/\/1145360\/ss_2\.1920x1080/); // its preload too, so the step lands on its thumbnail
  await page.clock.install();
  await page.goto('/game/1145360?shot=s1');
  const img = page.locator('#screenshot-lightbox .lb-img');
  await expect(img).toHaveAttribute('src', /ss_1\.1920x1080/); // the neighbours' thumbnails wait for it
  await page.clock.runFor(100); // LB_RAPID_MS: and a held key's pace
  const next = page.locator('.lb-preload[data-src*="ss_2.600x338"]');
  await expect.poll(() => next.evaluate((el: HTMLImageElement) => el.complete && el.naturalWidth > 0)).toBe(true);
  await page.clock.pauseAt(Date.now() + 60_000);
  const enters = await recordLbEnters(page);

  await page.keyboard.press('ArrowRight');
  await expect(page.locator('.lb-counter-n')).toHaveText('3 / 7');
  // Shown at once, not faded in: it was there before the slide.
  expect((await enters())![0]).toEqual({ src: expect.stringMatching(/ss_2\.600x338/), opacity: '1' });
});

test('F1 edge: within a burst of steps the lightbox swaps each picture in place, without restarting a slide', async ({
  page,
}) => {
  await mockApi(page, { states: ['cdn-media'] });
  await steamCdn(page);
  await page.clock.install();
  await page.goto('/game/1145360?shot=s1');
  const img = page.locator('#screenshot-lightbox .lb-img');
  await expect(img).toHaveAttribute('src', /ss_1\.1920x1080/);
  await page.clock.pauseAt(Date.now() + 60_000);
  await img.evaluate((el) => {
    const w = window as Window & { lbMoves?: string[] };
    w.lbMoves = [];
    new MutationObserver((records) => {
      for (const r of records) {
        if (r.type === 'attributes') w.lbMoves!.push(el.className);
        for (const n of r.addedNodes)
          if ((n as Element).classList?.contains('lb-ghost'))
            w.lbMoves!.push((n as Element).nextElementSibling === el ? 'ghost' : 'ghost over the picture');
      }
    }).observe(el.parentElement!, { attributeFilter: ['class'], childList: true, subtree: true });
  });
  const moves = () => page.evaluate(() => (window as Window & { lbMoves?: string[] }).lbMoves!.splice(0));

  await page.keyboard.press('ArrowRight'); // a lone step slides
  await expect(img).toHaveAttribute('src', /ss_2\./);
  // The picture stepped from stays under the one coming in, never dimming the screen between them.
  expect(await moves()).toEqual(expect.arrayContaining(['ghost', 'lb-img lb-anim-right']));
  for (const shot of [3, 4]) {
    await page.clock.runFor(150); // quick taps: within the burst, slower than a held key
    await page.keyboard.press('ArrowRight');
    await expect(img).toHaveAttribute('src', new RegExp(`ss_${shot}\\.`));
  }
  expect(await moves()).not.toEqual(expect.arrayContaining([expect.stringMatching(/ghost|lb-anim/)]));
});

test('F1 edge: a burst of lightbox steps fetches the full image only where it stops', async ({ page }) => {
  await mockApi(page, { states: ['cdn-media'] });
  await steamCdn(page);
  const fulls: string[] = [];
  page.on('request', (r) => /\.1920x1080\./.test(r.url()) && fulls.push(r.url().replace(/.*\/apps\//, '')));
  await page.clock.install();
  await page.goto('/game/1145360?shot=s1');
  const img = page.locator('#screenshot-lightbox .lb-img');
  await expect(img).toHaveAttribute('src', /ss_1\.1920x1080/);
  await expect.poll(() => fulls).toContain('1145360/ss_2.1920x1080.jpg'); // the neighbour's preload
  await page.clock.pauseAt(Date.now() + 60_000);
  fulls.length = 0;

  for (const shot of [2, 3, 4]) {
    if (shot > 2) await page.clock.runFor(150); // quick taps: within the burst, slower than a held key
    await page.keyboard.press('ArrowRight');
    await expect(img).toHaveAttribute('src', new RegExp(`ss_${shot}\\.`));
  }
  expect(fulls).toEqual([]); // shot 2's was in already; 3 and 4 not yet
  await page.clock.runFor(1000); // the burst settles on shot 4
  await expect(img).toHaveAttribute('src', /ss_4\.1920x1080/);
  expect(fulls[0]).toBe('1145360/ss_4.1920x1080.jpg'); // then, shown, its neighbours'
});

test('F1 edge: a held lightbox key fetches no thumbnail for the items it passes', async ({ page }) => {
  await mockApi(page, { states: ['cdn-media'] });
  await steamCdn(page);
  const thumbs: string[] = [];
  page.on('request', (r) => /\.600x338\./.test(r.url()) && thumbs.push(r.url().replace(/.*\/apps\//, '')));
  await page.clock.install();
  await page.goto('/game/1145360?shot=s1');
  const img = page.locator('#screenshot-lightbox .lb-img');
  await expect(img).toHaveAttribute('src', /ss_1\.1920x1080/);
  await page.clock.pauseAt(Date.now() + 60_000);

  for (const shot of [2, 3, 4]) {
    await page.keyboard.press('ArrowRight');
    await expect(page.locator('.lb-counter-n')).toHaveText(`${shot + 1} / 7`);
    if (shot > 2) {
      // Each step swaps to its own frame in place: no picture of an item passed, no slide restarting.
      await expect(img).not.toHaveAttribute('src');
      await expect(page.locator('#screenshot-lightbox .lb-frame')).toBeVisible();
      await expect(page.locator('#screenshot-lightbox .lb-frame')).not.toHaveClass(/lb-anim-/);
      await expect(page.locator('.lb-ghost')).toHaveCount(0);
    }
    await page.clock.runFor(33); // a key's repeat rate
  }
  // Neither the lightbox nor the panel behind; shot 4's neighbours are preloaded once it shows.
  expect(thumbs).not.toContainEqual(expect.stringMatching(/ss_3\./));
  await page.clock.runFor(1000);
  await expect(img).toHaveAttribute('src', /ss_4\.1920x1080/);
  expect(thumbs).toContain('1145360/ss_4.600x338.jpg');
});

test('F1 edge: stepping onto a preloaded screenshot shows it at once, not its thumbnail first', async ({ page }) => {
  await mockApi(page, { states: ['slow-media'] }); // a screenshot's thumbnail and full image apart
  await page.goto('/game/1145360?shot=s1');
  const next = page.locator('.lb-preload[data-src*="Screenshot%202.svg?full"]');
  // Its fetch starts once shot 1 has loaded, so two slow-media delays queue behind the page load.
  await expect
    .poll(() => next.evaluate((el: HTMLImageElement) => el.complete && el.naturalWidth > 0), { timeout: 15_000 })
    .toBe(true);
  await page.locator('#screenshot-lightbox .lb-img').evaluate((img: HTMLImageElement) => {
    const w = window as Window & { srcs?: string[] };
    w.srcs = [];
    const src = Object.getOwnPropertyDescriptor(HTMLImageElement.prototype, 'src')!;
    Object.defineProperty(img, 'src', { get: src.get, set: (v: string) => (w.srcs!.push(v), src.set!.call(img, v)) });
  });
  await page.keyboard.press('ArrowRight');
  await expect(page.locator('#screenshot-lightbox .lb-img')).toHaveAttribute('src', /Screenshot%202\.svg\?full/);
  expect(await page.evaluate(() => (window as Window & { srcs?: string[] }).srcs)).toEqual([
    expect.stringMatching(/Screenshot%202\.svg\?full/),
  ]);
});

test("F1 edge: a screenshot that loads but won't decode ahead still shows", async ({ page }) => {
  await page.addInitScript(() => {
    HTMLImageElement.prototype.decode = function (this: HTMLImageElement) {
      return new Promise((_, reject) =>
        this.addEventListener('load', () => reject(new DOMException('', 'EncodingError')), { once: true }),
      );
    };
  });
  await mockApi(page, { states: ['slow-media'] }); // not in memory yet: it waits for the decode
  await page.goto('/game/1145360?shot=s1');
  await expect(page.locator('#screenshot-lightbox .lb-img')).toHaveAttribute('src', /Screenshot%201\.svg\?full/);
  await expect(page.locator('#screenshot-lightbox .lb-img')).toHaveCSS('opacity', '1');
  await expect(page.locator('.lb-error')).toBeHidden();
});

test(
  "F1 edge: the lightbox preloads a screenshot's neighbours only once it is in, or has failed",
  { tag: '@any-width' },
  async ({ page }) => {
    await mockApi(page, { states: ['slow-media'] }); // its images by URL, so one can be held
    const shown = await gate(page, '**/Screenshot%201.svg?full**');
    await page.goto('/game/1145360?shot=s1');
    await shown.requested;
    // Full images and posters, not counting the neighbours' thumbnails that go with them.
    const preloads = page.locator('#screenshot-lightbox .lb-preload:not([data-src$="?thumb"])');
    await expect(page.locator('.lb-status')).toContainText('Screenshot 1 of 3');
    expect(await preloads.count()).toBe(0); // not competing with the one awaited
    shown.release();
    await expect(page.locator('#screenshot-lightbox .lb-img')).toHaveAttribute('src', /Screenshot%201\.svg\?full/);
    await expect(preloads).toHaveCount(2);

    // A failed one doesn't hold its neighbours back.
    await page.route('**/Screenshot%203.svg?full**', (route) => route.fulfill({ status: 404 }));
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('ArrowRight');
    await expect(page.locator('.lb-status')).toContainText('Screenshot 3 of 3');
    await expect(page.locator('.lb-error')).toBeVisible();
    await expect(preloads).toHaveCount(2);
    await expect(page.locator('#screenshot-lightbox .lb-preload[data-src*="Screenshot%202.svg?full"]')).toHaveCount(1);
  },
);

test(
  'F1 edge: a slow screenshot shows its thumbnail and a spinner until it has loaded',
  { tag: '@any-width' },
  async ({ page }) => {
    await mockApi(page, { states: ['slow-media'] });
    const full = await gate(page, '**/Screenshot%201.svg?full**'); // after its thumbnail, wherever that comes from
    await asPlayer(page, ALICE);
    await page.goto('/lists/owned?game=1145360');
    // The panel's filmstrip (desktop) has the thumbnails by the time the full image is asked for.
    await expect
      .poll(() =>
        page.locator('.panel-film-thumb').evaluateAll((imgs) => imgs.every((i) => (i as HTMLImageElement).complete)),
      )
      .toBe(true);
    await page.getByRole('link', { name: 'Open in lightbox' }).click();
    await page.keyboard.press('ArrowRight'); // past the trailer
    await page.keyboard.press('ArrowRight');
    const lb = page.locator('#screenshot-lightbox');
    const img = lb.locator('.lb-img');
    await expect(lb.locator('.lb-status')).toContainText('Screenshot 1 of 3');
    await expect(lb).toHaveClass(/lb--loading/);
    await expect(img).toHaveAttribute('src', /Screenshot%201\.svg\?thumb/);
    full.release();
    await expect(img).toHaveAttribute('src', /Screenshot%201\.svg\?full/);
    await expect(lb).not.toHaveClass(/lb--loading/);
  },
);

test(
  "F1 edge: a lightbox Retry that lands after a step doesn't paint over the shot stepped to",
  { tag: '@any-width' },
  async ({ page }) => {
    await mockApi(page, { states: ['slow-media'] });
    // Screenshot 1's full image fails; its retry answers only after the viewer has moved on.
    let retried!: () => void;
    const retryDone = new Promise<void>((resolve) => (retried = resolve));
    await page.route(/Screenshot%201\.svg\?full/, async (route) => {
      if (!route.request().url().includes('_retry=')) return route.abort();
      await new Promise((resolve) => setTimeout(resolve, 3000));
      await route.fulfill({ contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg"/>' });
      retried();
    });
    await asPlayer(page, ALICE);
    await page.clock.install();
    await page.goto('/lists/owned?game=1145360&shot=s1');
    const lb = page.locator('#screenshot-lightbox');
    const img = lb.locator('.lb-img');
    await page.getByRole('button', { name: 'Retry' }).click();
    await page.getByRole('button', { name: 'Next screenshot' }).click();
    await expect(lb.locator('.lb-status')).toContainText('Screenshot 2 of 3');
    await expect(img).toHaveAttribute('src', /Screenshot%202\.svg\?full/);
    await retryDone;
    await page.clock.runFor(300); // the stale onload's turn
    await expect(img).toHaveAttribute('src', /Screenshot%202\.svg\?full/);
  },
);

// The panel's Refresh details sits behind the lightbox; clicked there, it refreshes the game the lightbox shows.
const refreshBehindLightbox = (page: Page) => page.locator('.btn--sm-refresh').evaluate((b: HTMLElement) => b.click());

test("F1 edge: a game's media landing under its banner keeps the banner until the first one is in, briefly", async ({
  page,
}) => {
  await asPlayer(page, ALICE);
  await mockApi(page, { states: ['cdn-media'] });
  const cdn = await steamCdn(page);
  cdn.hold(/\/105600\/ss_1\./);
  const terrariaMedia = await holdTerrariaMedia(page);
  await page.clock.install();
  await page.goto('/lists/owned?game=1145360&shot=s1');
  const img = page.locator('#screenshot-lightbox .lb-img');
  await expect(img).toHaveAttribute('src', /1145360\/ss_1\.1920x1080/);
  await page.keyboard.press('ArrowDown');
  await expect(page.locator('.lb-caption-text')).toHaveText('Terraria');
  await expect(img).toHaveAttribute('src', /105600\/header\.jpg/);
  await page.clock.pauseAt(Date.now() + 60_000);

  terrariaMedia.release();
  await expect(page.locator('.lb-counter-n')).toHaveText('2 / 7');
  // Not a step: the banner stays for the screenshot's own, up to LB_KEEP_MAX_MS.
  await expect(img).toHaveAttribute('src', /105600\/header\.jpg/);
  await page.clock.runFor(150);
  await expect(img).not.toHaveAttribute('src');
  await expect(page.locator('#screenshot-lightbox .lb-frame')).toBeVisible();
});

test(
  "F1 edge: a banner shown while a game's media streams isn't where paging back to it lands",
  { tag: '@any-width' },
  async ({ page }) => {
    await asPlayer(page, ALICE);
    const terrariaMedia = await holdTerrariaMedia(page);
    await page.goto('/lists/owned?game=1145360&shot=s1');
    const counter = page.locator('.lb-status');
    const name = page.locator('.lb-caption-text');
    await expect(counter).toContainText('Screenshot 1 of 3');
    await page.keyboard.press('ArrowRight');
    await expect(counter).toContainText('Screenshot 2 of 3');
    await page.keyboard.press('ArrowDown');
    await expect(name).toHaveText('Terraria');
    await expect(counter).toContainText('Cover');
    await page.keyboard.press('ArrowRight'); // nothing else to step to yet
    await page.keyboard.press('ArrowDown');
    await expect(name).not.toHaveText('Terraria');
    await page.keyboard.press('ArrowUp');
    await expect(name).toHaveText('Terraria');
    terrariaMedia.release();
    await expect(counter).toContainText('Screenshot 1 of 2');
  },
);

test(
  'F1 edge: paging back to a game whose media is still loading lands where it was left once it loads',
  { tag: '@any-width' },
  async ({ page }) => {
    let media = true;
    await asPlayer(page, ALICE);
    const terrariaMedia = await holdTerrariaMedia(page);
    await page.route('**/api/game-details/105600?refresh=1', (route) => {
      const req = route.request();
      const full = respond(req.method(), new URL(req.url()), req.postData());
      return route.fulfill(media ? full : { ...full, body: JSON.stringify({ ...JSON.parse(full.body), meta: null }) });
    });
    await page.goto('/lists/owned?game=1145360&shot=s1');
    const counter = page.locator('.lb-status');
    const name = page.locator('.lb-caption-text');
    await expect(counter).toContainText('Screenshot 1 of 3');
    await page.keyboard.press('ArrowDown');
    await expect(name).toHaveText('Terraria');
    terrariaMedia.release();
    await expect(counter).toContainText('Screenshot 1 of 2');
    await page.keyboard.press('ArrowRight');
    await expect(counter).toContainText('Screenshot 2 of 2');
    await page.keyboard.press('ArrowDown');
    await expect(name).not.toHaveText('Terraria');
    await page.keyboard.press('ArrowUp');
    await expect(counter).toContainText('Screenshot 2 of 2');
    // Its media goes away (a refresh the store didn't answer), then comes back.
    media = false;
    await refreshBehindLightbox(page);
    await expect(counter).toContainText('Cover');
    await page.keyboard.press('ArrowDown');
    await expect(name).not.toHaveText('Terraria');
    await page.keyboard.press('ArrowUp');
    await expect(name).toHaveText('Terraria');
    media = true;
    await refreshBehindLightbox(page);
    await expect(counter).toContainText('Screenshot 2 of 2');
  },
);

test(
  'F1 edge: ←/→ on a Cover standing in while the media streams still lets the media replace it',
  { tag: '@any-width' },
  async ({ page }) => {
    await asPlayer(page, ALICE);
    const terrariaMedia = await holdTerrariaMedia(page);
    await page.goto('/lists/owned?game=1145360&shot=s1');
    const counter = page.locator('.lb-status');
    await expect(counter).toContainText('Screenshot 1 of 3');
    await page.keyboard.press('ArrowDown');
    await expect(page.locator('.lb-caption-text')).toHaveText('Terraria');
    await expect(counter).toContainText('Cover');
    await page.keyboard.press('ArrowRight'); // nothing to step to: no pick made
    terrariaMedia.release();
    await expect(counter).toContainText('Screenshot 1 of 2');
  },
);

test(
  'M1 edge: a refresh that shrinks the media on screen still remembers where it was left',
  { tag: '@any-width' },
  async ({ page }) => {
    let shrunk = false;
    await page.route('**/api/game-details/1145360?refresh=1', (route) => {
      const req = route.request();
      const full = respond(req.method(), new URL(req.url()), req.postData());
      const body = JSON.parse(full.body);
      if (shrunk) body.meta.screenshots = body.meta.screenshots.slice(0, 2);
      return route.fulfill({ ...full, body: JSON.stringify(body) });
    });
    await asPlayer(page, ALICE);
    await page.goto('/lists/owned?game=1145360&shot=s3');
    const counter = page.locator('.lb-status');
    await expect(counter).toContainText('Screenshot 3 of 3');
    shrunk = true;
    await refreshBehindLightbox(page);
    await expect(counter).toContainText('Screenshot 2 of 2');
    await page.keyboard.press('ArrowDown');
    await expect(page.locator('.lb-caption-text')).not.toHaveText('Hades');
    await page.keyboard.press('ArrowUp');
    await expect(page.locator('.lb-caption-text')).toHaveText('Hades');
    await expect(counter).toContainText('Screenshot 2 of 2');
  },
);

test('F1 edge: a refresh leaves a zoomed screenshot as it is', { tag: '@any-width' }, async ({ page }) => {
  await asPlayer(page, ALICE);
  await page.goto('/lists/owned?game=1145360&shot=s1');
  const img = page.locator('#screenshot-lightbox .lb-img');
  await stillShown(page, 'Screenshot 1 of 3');
  await page.keyboard.press('z');
  await expect(img).toHaveAttribute('style', /scale\(2\)/);
  const srcs = await recordLbSrcs(page);
  await refreshMedia(page);
  await expect(page.locator('.lb-counter-n')).toHaveText('3 / 6');
  await expect(img).toHaveAttribute('style', /scale\(2\)/);
  expect(await srcs()).toEqual([]);
  await expect(img).toHaveAttribute('alt', /Screenshot 1 of 4$/);
});

test("F1 edge: a refresh leaves a trailer playing, though its stream's address changed", async ({ page }) => {
  await fakePlayback(page);
  await page.addInitScript(() => (HTMLMediaElement.prototype.canPlayType = () => 'maybe'));
  await page.route('**/trailer-*.m3u8*', () => {}); // never answered: nothing to fail
  await mockApi(page, { states: ['playable-trailers'] });
  await asPlayer(page, ALICE);
  await page.goto('/lists/owned?game=1145360&shot=v1');
  const video = page.locator('#screenshot-lightbox video');
  await expect(video).toHaveJSProperty('paused', false);
  await video.evaluate((v: HTMLVideoElement) => {
    const w = window as unknown as { restarts: string[] };
    w.restarts = [];
    for (const type of ['play', 'pause', 'emptied']) v.addEventListener(type, () => w.restarts.push(type));
  });
  await refreshMedia(page, ['playable-trailers'], (meta) => (meta.movies[0].hls += '?t=2'));
  await expect(video).toHaveJSProperty('paused', false);
  await expect(video).toHaveAttribute('src', /\.m3u8$/);
  expect(await page.evaluate(() => (window as unknown as { restarts: string[] }).restarts)).toEqual([]);
});

test('F1 edge: the Cover guessed at first gives way to the real one', { tag: '@any-width' }, async ({ page }) => {
  await steamCdn(page);
  await asPlayer(page, ALICE);
  await page.goto('/lists/owned?game=1145360&shot=banner');
  const img = page.locator('#screenshot-lightbox .lb-img');
  await stillShown(page, 'Cover');
  await expect(img).toHaveAttribute('src', /apps\/1145360\/header\.jpg$/);
  await refreshMedia(page, [], (meta) => (meta.banner = 'https://shared.akamai.steamstatic.com/real/header.jpg'));
  await expect(img).toHaveAttribute('src', /real\/header\.jpg$/);
});

test(
  "F1 edge: a game's media landing under a Cover kept on screen leave it alone, and can be stepped to",
  { tag: '@any-width' },
  async ({ page }) => {
    await steamCdn(page);
    await asPlayer(page, ALICE);
    const terrariaMedia = await holdTerrariaMedia(page);
    await page.goto('/lists/owned?game=1145360&shot=banner');
    await stillShown(page, 'Cover');
    await page.keyboard.press('ArrowDown');
    const img = page.locator('#screenshot-lightbox .lb-img');
    const next = page.locator('#screenshot-lightbox .lb-next');
    await expect(img).toHaveAttribute('src', /105600\/header\.jpg/);
    await expect(next).toBeDisabled();
    const srcs = await recordLbSrcs(page);
    terrariaMedia.release();
    await expect(page.locator('.lb-counter-n')).toHaveText('1 / 4');
    await expect(next).toBeEnabled();
    expect(await srcs()).toEqual([]);
    await expect(page.locator('#screenshot-lightbox .lb-preload')).not.toHaveCount(0); // its new neighbours'
    await page.keyboard.press('ArrowLeft');
    await expect(page.locator('.lb-status')).toContainText('Screenshot 2 of 2');
  },
);

test('F1 edge: a refresh tries a picture that failed again', { tag: '@any-width' }, async ({ page }) => {
  await mockApi(page, { states: ['cdn-media'] });
  await steamCdn(page);
  let fail = true;
  await page.route(/1145360\/ss_1\.1920x1080/, (route) => (fail ? route.abort() : route.fallback()));
  await asPlayer(page, ALICE);
  await page.goto('/lists/owned?game=1145360&shot=s1');
  await expect(page.locator('.lb-error')).toBeVisible();
  fail = false;
  await refreshMedia(page, ['cdn-media']);
  await expect(page.locator('.lb-error')).toBeHidden();
  await expect(page.locator('#screenshot-lightbox .lb-img')).toHaveAttribute('src', /ss_1\.1920x1080/);
});

test("M1 edge: a link's screenshot opens once its game's media are in", { tag: '@any-width' }, async ({ page }) => {
  await asPlayer(page, ALICE);
  const hadesMedia = await gate(page, '**/api/game-meta/1145360');
  await page.goto('/lists/owned?game=1145360&shot=s2');
  await hadesMedia.requested;
  await expect(page.locator('#panel-title')).toHaveText('Hades');
  const lightbox = page.locator('#screenshot-lightbox');
  await expect(lightbox).not.toHaveAttribute('open');
  hadesMedia.release();
  await expect(lightbox.locator('.lb-status')).toContainText('Screenshot 2 of 3');
  await expect(page).toHaveURL(/[?&]shot=s2\b/);
  expect(hadesMedia.count).toBe(1);
});

const MEDIA_FAILED = /Screenshots and trailers: the Steam store didn't answer/;

test("M1 edge: media that don't load leave the Cover, say so, and opening the game again retries", async ({ page }) => {
  await asPlayer(page, ALICE);
  let fail = true;
  await page.route('**/api/game-meta/1145360', (route) =>
    fail ? route.fulfill({ status: 502, json: { error: "Steam store didn't answer" } }) : route.fallback(),
  );
  await page.goto('/lists/owned?game=1145360&shot=s2');
  // The link opens on what there is, and says why.
  const lightbox = page.locator('#screenshot-lightbox');
  await expect(lightbox.locator('.lb-status')).toContainText('Cover');
  await expect(lightbox.locator('.lb-status')).toContainText(MEDIA_FAILED);
  await page.keyboard.press('Escape');
  await expect(lightbox).not.toHaveAttribute('open');
  await expect(page.getByRole('button', { name: 'Screenshot 1 of 3' })).toHaveCount(0);
  const panelLine = page.locator('#panel-hero').getByText(MEDIA_FAILED);
  await expect(panelLine).toBeVisible();
  fail = false;
  await page.getByRole('button', { name: 'Close', exact: true }).click(); // a phone's panel covers the table
  await row(page, 'Hades').getByText('Hades').click();
  await expect(page.getByRole('button', { name: 'Screenshot 1 of 3' })).toBeVisible();
  await expect(panelLine).toHaveCount(0);
});

test("M1 edge: a game whose media load doesn't say they didn't", { tag: '@any-width' }, async ({ page }) => {
  await asPlayer(page, ALICE);
  await page.goto('/lists/owned?game=1145360&shot=s2');
  const lightbox = page.locator('#screenshot-lightbox');
  await expect(lightbox.locator('.lb-status')).toContainText('Screenshot 2 of 3');
  await expect(lightbox.locator('.lb-status')).not.toContainText(MEDIA_FAILED);
  await page.keyboard.press('Home');
  await expect(lightbox.locator('.lb-status')).toContainText('Cover');
  await expect(lightbox.locator('.lb-status')).not.toContainText(MEDIA_FAILED);
  await expect(page.locator('#panel-hero').getByText(MEDIA_FAILED)).toHaveCount(0);
});

test('F1 edge: a lightbox closed mid-burst fetches nothing more', async ({ page }) => {
  await mockApi(page, { states: ['cdn-media'] });
  await steamCdn(page);
  const fulls: string[] = [];
  page.on('request', (r) => /\.1920x1080\./.test(r.url()) && fulls.push(r.url().replace(/.*\/apps\//, '')));
  await page.clock.install();
  await page.goto('/game/1145360?shot=s1');
  const img = page.locator('#screenshot-lightbox .lb-img');
  await expect(img).toHaveAttribute('src', /ss_1\.1920x1080/);
  await page.clock.pauseAt(Date.now() + 60_000);
  await page.keyboard.press('ArrowRight');
  await page.clock.runFor(150);
  await page.keyboard.press('ArrowRight'); // shot 3: its full image waits for the burst to stop
  await expect(img).toHaveAttribute('src', /ss_3\./);
  await page.keyboard.press('Escape');
  await expect(page.locator('#screenshot-lightbox')).toBeHidden();
  await page.clock.runFor(1000);
  // The hero behind loads shot 3 as the lightbox closes; the closed lightbox neither swaps it in nor preloads around it.
  await expect(img).toHaveAttribute('src', /ss_3\.600x338/);
  expect(fulls.filter((f) => /ss_4\./.test(f))).toEqual([]);
  await expect(page.locator('.lb-ghost')).toHaveCount(0);
});

test("F1 edge: on a phone, a swipe onto a picture still loading doesn't snap the one left back", async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== 'phone', 'touch only');
  await mockApi(page, { states: ['cdn-media'] });
  const cdn = await steamCdn(page);
  cdn.hold(/\/1145360\/ss_2\./); // thumbnail and full image
  await page.goto('/game/1145360?shot=s1');
  const img = page.locator('#screenshot-lightbox .lb-img');
  await expect(img).toHaveAttribute('src', /ss_1\.1920x1080/);
  const box = await visibleBox(img);
  const [cx, cy] = [box.x + box.width / 2, box.y + box.height / 2];
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: cx + 80, y: cy }] });
  for (const x of [cx + 40, cx - 20, cx - 100])
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y: cy }] });
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await expect(page.locator('.lb-counter-n')).toHaveText('3 / 7');
  // Gone with the finger, not back in the middle while the next one loads: its frame comes in from where the finger left it.
  await expect(img).not.toHaveAttribute('src');
  const frame = page.locator('#screenshot-lightbox .lb-frame');
  await expect(frame).toBeVisible();
  // The finger left it 180 px left of the centre: the next comes in a screen's width to the right of that.
  const enterFrom = await page.evaluate(() => `${innerWidth - 180}px 0`);
  expect(await frame.evaluate((el) => el.style.getPropertyValue('--lb-enter-from'))).toBe(enterFrom);
});

test("F1 edge: on a phone, a swipe whose peek drew the neighbour's thumbnail enters with it", async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== 'phone', 'touch only');
  await mockApi(page, { states: ['cdn-media'] });
  const cdn = await steamCdn(page);
  cdn.hold(/\/1145360\/ss_2\.1920x1080/);
  await page.goto('/game/1145360?shot=s1');
  const img = page.locator('#screenshot-lightbox .lb-img');
  await expect(img).toHaveAttribute('src', /ss_1\.1920x1080/);
  const enters = await recordLbEnters(page);
  const box = await visibleBox(img);
  const [cx, cy] = [box.x + box.width / 2, box.y + box.height / 2];
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: cx + 80, y: cy }] });
  for (const x of [cx + 40, cx - 20, cx - 100])
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y: cy }] });
  const peek = page.locator('.lb-peek');
  await expect(peek).toHaveAttribute('src', /ss_2\.600x338/);
  await expect.poll(() => peek.evaluate((el: HTMLImageElement) => el.complete && el.naturalWidth > 0)).toBe(true);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await expect(page.locator('.lb-counter-n')).toHaveText('3 / 7');
  expect((await enters())![0]).toEqual({ src: expect.stringMatching(/ss_2\.600x338/), opacity: '1' });
});

test.describe('with motion on', () => {
  test.use({ reducedMotion: 'no-preference' });

  test("F1 edge: a step slides at once onto the next picture's frame, where its thumbnail lands and sharpens", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 600 }); // height-bound: the box follows the URL's aspect
    await mockApi(page, { states: ['cdn-media'] });
    const cdn = await steamCdn(page);
    const releaseThumb = cdn.hold(/\/1145360\/ss_2\.600x338/);
    const releaseFull = cdn.hold(/\/1145360\/ss_2\.1920x1080/); // its preload too
    await page.clock.install();
    await page.goto('/game/1145360?shot=s1');
    const img = page.locator('#screenshot-lightbox .lb-img');
    const frame = page.locator('#screenshot-lightbox .lb-frame');
    await expect(img).toHaveAttribute('src', /ss_1\.1920x1080/);
    await expect(img).toHaveCSS('opacity', '1');
    const srcs = await recordLbSrcs(page);
    await page.clock.pauseAt(Date.now() + 60_000);
    // Slowed down, so what the slide moves is still there to be read.
    await page.addStyleTag({ content: '.lb-ghost, .lb-img, .lb-frame { animation-duration: 60s !important; }' });

    await page.keyboard.press('ArrowRight');
    await expect(page.locator('.lb-counter-n')).toHaveText('3 / 7');
    // At once, the clock paused: shot 1 pushed out, the frame coming in with nothing of shot 1 in it.
    await expect(page.locator('.lb-ghost')).toHaveAttribute('src', /ss_1\.1920x1080/);
    await expect(img).toHaveClass(/lb-anim-right/);
    await expect(img).not.toHaveAttribute('src');
    await expect(frame).toBeVisible();
    await expect(frame).toHaveClass(/lb-anim-right/);

    const box = await lbSize(frame);
    releaseThumb();
    await expect(img).toHaveAttribute('src', /ss_2\.600x338/);
    // Lands on its frame, which goes once the picture has faded in over it.
    expect(await lbSize(img)).toEqual(box);
    await expect(img).toHaveCSS('opacity', '1');
    await expect(frame).toBeHidden();
    releaseFull();
    await expect(img).toHaveAttribute('src', /ss_2\.1920x1080/);
    // The frame's box from the start: no jump as it sharpens.
    expect(await lbSize(img)).toEqual(box);
    expect(await srcs()).toEqual([expect.stringMatching(/ss_2\.600x338/), expect.stringMatching(/ss_2\.1920x1080/)]);
  });

  test('F1 edge: stepping on from a frame pushes the frame out', async ({ page }) => {
    await mockApi(page, { states: ['cdn-media'] });
    const cdn = await steamCdn(page);
    cdn.hold(/\/1145360\/ss_[23]\./);
    await page.clock.install();
    await page.goto('/game/1145360?shot=s1');
    const img = page.locator('#screenshot-lightbox .lb-img');
    await expect(img).toHaveAttribute('src', /ss_1\.1920x1080/);
    await page.clock.pauseAt(Date.now() + 60_000);
    await page.addStyleTag({ content: '.lb-ghost, .lb-img, .lb-frame { animation-duration: 60s !important; }' });

    await page.keyboard.press('ArrowRight');
    await expect(page.locator('.lb-counter-n')).toHaveText('3 / 7');
    await page.clock.runFor(300); // past the burst: the next step slides
    await page.keyboard.press('ArrowRight');
    await expect(page.locator('.lb-counter-n')).toHaveText('4 / 7');
    const ghost = page.locator('.lb-ghost');
    await expect(ghost).toHaveCount(1);
    await expect(ghost).toHaveClass(/lb-frame/);
    await expect(page.locator('#screenshot-lightbox .lb-frame:not(.lb-ghost)')).toBeVisible();
  });

  test('F1 edge: a picture of another shape than its frame leaves no bars beside it once faded in', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 600 });
    await mockApi(page, { states: ['cdn-media'] });
    const cdn = await steamCdn(page);
    cdn.hold(/\/1145360\/ss_2\.600x338/);
    const releaseFull = await steamImageAs(page, /\/1145360\/ss_2\.1920x1080/, 1440, 1080); // a 4:3 shot
    await page.goto('/game/1145360?shot=s1');
    const img = page.locator('#screenshot-lightbox .lb-img');
    const frame = page.locator('#screenshot-lightbox .lb-frame');
    await expect(img).toHaveAttribute('src', /ss_1\.1920x1080/);

    await page.keyboard.press('ArrowRight');
    await expect(frame).toBeVisible();
    await expect(img).toHaveCSS('opacity', '0');
    await page.addStyleTag({ content: '.lb-img { transition-duration: 60s !important; }' });
    releaseFull();
    await expect(img).toHaveAttribute('src', /ss_2\.1920x1080/);
    // Under it while it fades in, so the fade never dips to black; gone once it's in.
    await expect(frame).toBeVisible();
    await img.evaluate((el) => el.getAnimations().forEach((a) => a.finish()));
    await expect(frame).toBeHidden();
  });

  test('F1 edge: a thumbnail pushed out keeps the box it had on screen', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 600 }); // height-bound: the box follows the URL's aspect
    await mockApi(page, { states: ['cdn-media'] });
    const cdn = await steamCdn(page);
    cdn.hold(/\/1145360\/ss_(2\.1920x1080|3\.)/);
    (await steamImageAs(page, /\/1145360\/ss_2\.600x338/, 600, 450))(); // a 4:3 shot, at once
    await page.clock.install();
    await page.goto('/game/1145360?shot=s1');
    const img = page.locator('#screenshot-lightbox .lb-img');
    await expect(img).toHaveAttribute('src', /ss_1\.1920x1080/);
    await page.clock.pauseAt(Date.now() + 60_000);
    await page.addStyleTag({ content: '.lb-ghost, .lb-img, .lb-frame { animation-duration: 60s !important; }' });

    await page.keyboard.press('ArrowRight');
    await expect(img).toHaveAttribute('src', /ss_2\.600x338/);
    const box = await lbSize(img);
    await page.clock.runFor(300); // past the burst: the next step slides
    await page.keyboard.press('ArrowRight');
    await expect(page.locator('.lb-counter-n')).toHaveText('4 / 7');
    const ghost = page.locator('.lb-ghost[src*="ss_2.600x338"]');
    await expect(ghost).toHaveCount(1);
    expect(await lbSize(ghost)).toEqual(box);
  });

  test('F1 edge: a step back onto a decoded picture while the last one fades in shows it at once', async ({ page }) => {
    await mockApi(page, { states: ['cdn-media'] });
    const cdn = await steamCdn(page);
    const releaseThumb = cdn.hold(/\/1145360\/ss_2\.600x338/);
    cdn.hold(/\/1145360\/ss_2\.1920x1080/);
    await page.clock.install();
    await page.goto('/game/1145360?shot=s1');
    const img = page.locator('#screenshot-lightbox .lb-img');
    await expect(img).toHaveAttribute('src', /ss_1\.1920x1080/);
    await page.clock.pauseAt(Date.now() + 60_000);

    await page.keyboard.press('ArrowRight');
    await expect(page.locator('.lb-counter-n')).toHaveText('3 / 7');
    await page.clock.runFor(300); // past the burst: the next step slides
    await expect(img).toHaveCSS('opacity', '0');
    await page.addStyleTag({ content: '.lb-img { transition-duration: 60s !important; }' });
    releaseThumb();
    await expect(img).toHaveAttribute('src', /ss_2\.600x338/); // fading in, for a minute
    const enters = await recordLbEnters(page);
    await page.keyboard.press('ArrowLeft');
    await expect(page.locator('.lb-counter-n')).toHaveText('2 / 7');
    expect((await enters())![0]).toEqual({ src: expect.stringMatching(/ss_1\.1920x1080/), opacity: '1' });
  });

  test('F1 edge: a step from a frame onto a decoded picture shows it at once, not faded in', async ({ page }) => {
    await mockApi(page, { states: ['cdn-media'] });
    const cdn = await steamCdn(page);
    cdn.hold(/\/1145360\/ss_2\./);
    await page.clock.install();
    await page.goto('/game/1145360?shot=s1');
    const img = page.locator('#screenshot-lightbox .lb-img');
    await expect(img).toHaveAttribute('src', /ss_1\.1920x1080/);
    await page.clock.pauseAt(Date.now() + 60_000);

    await page.keyboard.press('ArrowRight');
    await expect(page.locator('#screenshot-lightbox .lb-frame')).toBeVisible();
    await page.clock.runFor(300); // past the burst: the next step slides
    await expect(img).toHaveCSS('opacity', '0');
    await page.addStyleTag({ content: '.lb-img { transition-duration: 60s !important; }' });
    const enters = await recordLbEnters(page);
    await page.keyboard.press('ArrowLeft');
    await expect(page.locator('.lb-counter-n')).toHaveText('2 / 7');
    expect((await enters())![0]).toEqual({ src: expect.stringMatching(/ss_1\.1920x1080/), opacity: '1' });
  });

  test('F1 edge: on a phone, a swipe that starts on a frame drags the picture that lands in it', async ({
    page,
  }, testInfo) => {
    test.skip(testInfo.project.name !== 'phone', 'touch only');
    await mockApi(page, { states: ['cdn-media'] });
    const cdn = await steamCdn(page);
    const releaseThumb = cdn.hold(/\/1145360\/ss_2\.600x338/);
    cdn.hold(/\/1145360\/ss_(2\.1920x1080|3\.)/);
    await page.goto('/game/1145360?shot=s1');
    const img = page.locator('#screenshot-lightbox .lb-img');
    const frame = page.locator('#screenshot-lightbox .lb-frame');
    await expect(img).toHaveAttribute('src', /ss_1\.1920x1080/);
    await page.keyboard.press('ArrowRight');
    await expect(frame).toBeVisible();
    await expect(frame).not.toHaveClass(/lb-anim-/); // its slide in over
    await expect(page.locator('.lb-ghost')).toHaveCount(0);
    await page.addStyleTag({ content: '.lb-ghost { animation-duration: 60s !important; }' });

    const box = await visibleBox(frame);
    const [cx, cy] = [box.x + box.width / 2, box.y + box.height / 2];
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: cx + 80, y: cy }] });
    for (const x of [cx + 40, cx - 20, cx - 100])
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y: cy }] });
    releaseThumb();
    await expect(img).toHaveAttribute('src', /ss_2\.600x338/);
    // Under the finger with its frame, not back in the middle.
    expect(await img.evaluate((el) => el.style.transform)).toBe('translate(-180px, 0px)');
    expect(await frame.evaluate((el) => el.style.transform)).toBe('translate(-180px, 0px)');
    const left = await img.evaluate((el) => el.getBoundingClientRect().left);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await expect(page.locator('.lb-counter-n')).toHaveText('4 / 7');
    // Pushed out from where the finger left it.
    const ghostLeft = await page.locator('.lb-ghost').evaluate((el) => parseFloat(el.style.left));
    expect(ghostLeft).toBeCloseTo(left, 0);
  });
});
