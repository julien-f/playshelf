import type { Page } from '@playwright/test';
import { expect } from './test.ts';
import { gate } from './state.ts';

// The lightbox's still drawn among all its game's media: not loading alone holds before they arrive.
export async function stillShown(page: Page, status: string) {
  const lb = page.locator('#screenshot-lightbox');
  await expect(lb.locator('.lb-status')).toContainText(status);
  await expect(lb).not.toHaveClass(/lb--loading/);
}

// A key hides the lightbox's controls; moving the mouse, as one reaching for them does (a tap on a phone), brings them back.
export async function reachForControls(page: Page) {
  if (await page.evaluate(() => matchMedia('(pointer: coarse)').matches)) {
    // Forced: whatever covers the media (a loading banner's error card) takes the tap the same way.
    await page.locator('#screenshot-lightbox').locator('.lb-img:visible, .lb-video').first().tap({ force: true });
    return;
  }
  await page.mouse.move(700, 440);
  await page.mouse.move(720, 450);
}

// The fixture trailer has no stream: play()/pause() only flip `paused` and fire their events.
export async function fakePlayback(page: Page) {
  await page.addInitScript(() => {
    const playing = new WeakSet<HTMLMediaElement>();
    Object.defineProperty(HTMLMediaElement.prototype, 'paused', {
      get(this: HTMLMediaElement) {
        return !playing.has(this);
      },
    });
    HTMLMediaElement.prototype.play = async function (this: HTMLMediaElement) {
      playing.add(this);
      this.dispatchEvent(new Event('play'));
    };
    HTMLMediaElement.prototype.pause = function (this: HTMLMediaElement) {
      if (!playing.delete(this)) return;
      queueMicrotask(() => this.dispatchEvent(new Event('pause'))); // queued, as a real pause event is
    };
  });
}

// Terraria (Hades' ↓ neighbour on /lists/owned) shows only its banner until its held media are released.
export const holdTerrariaMedia = (page: Page) => gate(page, '**/api/game-meta/105600');
