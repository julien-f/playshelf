'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { registerHooks } = require('node:module');

// As in detailsEvent.test.js. Drop once it loads in Node.
registerHooks({
  resolve(specifier, context, next) {
    return next(specifier === '@vates/data-table-solid' ? '@vates/data-table-core' : specifier, context);
  },
});

const { applyDetailsEvent } = require('../public/detailsEvent.ts');
const { forgetDetails, recallDetails, rememberDetails } = require('../public/detailsMemory.ts');
const { CLIENT_CACHE_MAX_AGE_MS } = require('../public/utils.ts');

const event = (appid, extra = {}) => ({
  appid,
  name: `Game ${appid}`,
  basics: null,
  rating: { score: 9, desc: 'Overwhelmingly Positive', positive: 900, total: 1000 },
  hltb: { id: 1, main: 8, extra: 12, completionist: 20, all: 10 },
  tags: ['Puzzle'],
  tagWeights: { Puzzle: 1 },
  demo: null,
  protondb: { tier: 'platinum', confidence: 'strong', total: 10 },
  meta: { name: `Game ${appid}`, type: 'game', genres: ['Puzzle'], platforms: ['Windows'], dlc: [] },
  fetchedAts: { rating: 100, hltb: 200, tags: 300, protondb: 400, meta: 50 },
  ...extra,
});
const newRow = (appid, own = {}) => ({ appid, name: '', loading: true, details: null, ...own });
function streamed(appid, extra, own) {
  const row = newRow(appid, own);
  applyDetailsEvent(row, event(appid, extra));
  return row;
}

test('detailsMemory: a recalled row equals the streamed one, ages included', () => {
  rememberDetails(streamed(1));
  const row = newRow(1);
  assert.equal(recallDetails(row), true);
  assert.deepEqual(row, streamed(1));
  assert.equal(row.detailsFetchedAt, 50);
});

test("detailsMemory: only details cross from one list to another, not a row's own fields", () => {
  rememberDetails(streamed(2, {}, { name: 'As owned', playtime: 12, bestDealPrice: 5, inLibrary: true }));
  const row = newRow(2, { name: 'As wished', priority: 3 });
  recallDetails(row);
  assert.deepEqual(row, streamed(2, {}, { name: 'As wished', priority: 3 }));
});

test('detailsMemory: a game with a failed, refused or pending source is asked again, its older answer dropped', () => {
  for (const extra of [
    { failed: ['hltb'], hltb: null },
    { refused: ['meta'], meta: null },
    { part: 'fast' },
    { protondb: { tier: null, pending: true } },
  ]) {
    rememberDetails(streamed(3));
    rememberDetails(streamed(3, extra));
    const row = newRow(3);
    assert.equal(recallDetails(row), false, JSON.stringify(extra));
    assert.deepEqual(row, newRow(3));
  }
});

test('detailsMemory: forgotten by a ↻, and after CLIENT_CACHE_MAX_AGE_MS', (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: 1_000_000 });
  rememberDetails(streamed(4));
  forgetDetails(4);
  assert.equal(recallDetails(newRow(4)), false);
  rememberDetails(streamed(5));
  t.mock.timers.tick(CLIENT_CACHE_MAX_AGE_MS - 1);
  assert.equal(recallDetails(newRow(5)), true);
  t.mock.timers.tick(1);
  assert.equal(recallDetails(newRow(5)), false);
});

test('detailsMemory: a stream asked before a ↻ answered does not bring the old answer back', () => {
  recallDetails(newRow(6)); // a list asks for it
  forgetDetails(6);
  rememberDetails(streamed(6)); // that list's stream, late
  assert.equal(recallDetails(newRow(6)), false); // the next list asks again
  rememberDetails(streamed(6));
  assert.equal(recallDetails(newRow(6)), true);
});

test('detailsMemory: holds a whole 5000-game list, then drops the oldest', () => {
  for (let appid = 10_001; appid <= 15_000; appid++) rememberDetails(streamed(appid));
  assert.equal(recallDetails(newRow(10_001)), true);
  rememberDetails(streamed(15_001));
  assert.equal(recallDetails(newRow(10_001)), false);
  assert.equal(recallDetails(newRow(10_002)), true);
  assert.equal(recallDetails(newRow(15_001)), true);
});
