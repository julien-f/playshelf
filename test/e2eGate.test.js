'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');

// A page whose navigations all succeed, one gate() already on it.
async function gated(url) {
  const { gate } = await import('../e2e/state.ts');
  const page = { route: async () => {}, once: () => {}, goto: async () => 'opened', reload: async () => 'reloaded' };
  return { page, held: await gate(page, url) };
}

// docs/dev/testing.md#writing-reliable-tests: an image asked for before the load event holds that event too.
test('e2e gate: refuses to wait for the load event while it can hold it', async () => {
  for (const url of [/\/1145360\/ss_1\./, '**/Screenshot%201.svg?full**', /\/api\/mock-media\/x/]) {
    const { page, held } = await gated(url);
    await assert.rejects(page.goto('/'), /domcontentloaded/);
    await assert.rejects(page.reload(), /domcontentloaded/);
    assert.equal(await page.goto('/', { waitUntil: 'domcontentloaded' }), 'opened');
    assert.equal(await page.goto('/', { waitUntil: 'load' }), 'opened'); // asked for on purpose
    held.release();
    assert.equal(await page.goto('/'), 'opened');
    assert.equal(await page.reload(), 'reloaded');
  }
});

test('e2e gate: a held /api call leaves the load event alone', async () => {
  for (const url of ['**/api/me', /\/api\/game-details\/620\?refresh=1$/]) {
    const { page } = await gated(url);
    assert.equal(await page.goto('/'), 'opened');
  }
});
