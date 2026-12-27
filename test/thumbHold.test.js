'use strict';

const { test, beforeEach } = require('node:test');
const assert = require('node:assert/strict');

let notify;
const observed = new Set();
globalThis.IntersectionObserver = class {
  constructor(callback) {
    notify = (target, isIntersecting) => observed.has(target) && callback([{ target, isIntersecting }]);
  }
  observe(target) {
    observed.add(target);
  }
  unobserve(target) {
    observed.delete(target);
  }
};
const { HOLD_MS, holdThumbs, loadThumb } = require('../public/thumbHold.ts');

beforeEach((t) => t.mock.timers.enable({ apis: ['setTimeout'] }));

test('loadThumb: at once when nothing holds thumbnails back', () => {
  const img = new EventTarget();
  loadThumb(img, 'a.jpg');
  assert.equal(img.src, 'a.jpg');
  assert.equal(observed.size, 0);
});

test('loadThumb: during a hold, only once its row has stayed in view for HOLD_MS', (t) => {
  const release = holdThumbs();
  const [stays, passes] = [new EventTarget(), new EventTarget()];
  loadThumb(stays, 'a.jpg');
  loadThumb(passes, 'b.jpg');
  t.mock.timers.tick(HOLD_MS * 2);
  assert.equal(stays.src, undefined, 'never in view');
  notify(stays, true);
  notify(passes, true);
  t.mock.timers.tick(HOLD_MS - 1);
  assert.equal(stays.src, undefined);
  notify(passes, false);
  t.mock.timers.tick(HOLD_MS);
  assert.equal(stays.src, 'a.jpg');
  assert.equal(passes.src, undefined);
  notify(passes, true); // back in view: a full wait again
  t.mock.timers.tick(HOLD_MS - 1);
  assert.equal(passes.src, undefined);
  t.mock.timers.tick(1);
  assert.equal(passes.src, 'b.jpg');
  release();
});

test("holdThumbs: the last hold's end loads the images still waiting", () => {
  const releases = [holdThumbs(), holdThumbs()];
  const img = new EventTarget();
  loadThumb(img, 'a.jpg');
  releases[0]();
  assert.equal(img.src, undefined);
  releases[1]();
  assert.equal(img.src, 'a.jpg');
  assert.equal(observed.size, 0);
});

test('loadThumb: during a hold, an image loaded before shows at once when its cell is drawn again', () => {
  const first = new EventTarget();
  loadThumb(first, 'seen.jpg');
  const release = holdThumbs();
  const early = new EventTarget();
  loadThumb(early, 'seen.jpg');
  assert.equal(early.src, undefined, 'asked for, not loaded yet');
  first.dispatchEvent(new Event('load'));
  const again = new EventTarget();
  loadThumb(again, 'seen.jpg');
  assert.equal(again.src, 'seen.jpg');
  release();
});
