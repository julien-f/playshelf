'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');

const MINUTE = 60_000;

test('createMinuteClock: ticks every minute until the page using it is left, a return to the tab included', async (t) => {
  t.mock.timers.enable({ apis: ['setInterval', 'Date'], now: 0 });
  const doc = Object.assign(new EventTarget(), { visibilityState: 'visible' });
  globalThis.document = doc;
  t.after(() => delete globalThis.document);
  const { createRoot } = await import('solid-js');
  const { createMinuteClock } = await import('../public/minuteClock.ts');
  const { now, dispose } = createRoot((dispose) => ({ now: createMinuteClock(), dispose }));
  t.mock.timers.tick(MINUTE);
  assert.equal(now(), MINUTE);

  dispose();
  t.mock.timers.tick(MINUTE);
  assert.equal(now(), MINUTE, 'the timer stopped');
  doc.dispatchEvent(new Event('visibilitychange'));
  t.mock.timers.tick(MINUTE);
  assert.equal(now(), MINUTE, 'and showing the tab does not start it again');
});
