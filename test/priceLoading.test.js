'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const {
  PRICE_FIELDS,
  applyPriceInfo,
  failedPriceTargets,
  nullMissingPriceFields,
  postPrices,
  priceChunks,
} = require('../public/priceLoading.ts');
const { discountPct } = require('../public/utils.ts');

test('applyPriceInfo: maps an ITAD price response onto a row', () => {
  const row = {};
  applyPriceInfo(row, {
    steamRegular: { amount: 1999, currency: 'USD' },
    bestDeal: { price: { amount: 999 }, shop: 'Fanatical', url: 'https://example.com' },
    lowAll: { amount: 799 },
    lowY1: { amount: 899 },
    lowM3: { amount: 999 },
  });
  assert.equal(row.steamRegular, 1999);
  assert.equal(row.bestDealPrice, 999);
  assert.equal(row.bestDealShop, 'Fanatical');
  assert.equal(row.bestDealUrl, 'https://example.com');
  assert.equal(row.bestDealCut, discountPct(999, 1999));
  assert.equal(row.lowAll, 799);
  assert.equal(row.lowY1, 899);
  assert.equal(row.lowM3, 999);
  assert.equal(row.priceCurrency, 'USD');
});

test('applyPriceInfo: missing info fields resolve to null, not undefined', () => {
  const row = {};
  applyPriceInfo(row, {});
  for (const f of PRICE_FIELDS) assert.equal(row[f], null, f);
  assert.equal(row.priceCurrency, null);
});

test('nullMissingPriceFields: only fills fields that are still undefined', () => {
  const row = { steamRegular: 1999, bestDealPrice: undefined };
  nullMissingPriceFields(row);
  assert.equal(row.steamRegular, 1999, 'already-set field left untouched');
  assert.equal(row.bestDealPrice, null);
  for (const f of PRICE_FIELDS) assert.notEqual(row[f], undefined, f);
});

test('nullMissingPriceFields: a row an earlier lookup fully answered keeps its answer, unflagged', () => {
  const row = {};
  applyPriceInfo(row, { steamRegular: { amount: 1999, currency: 'USD' } });
  nullMissingPriceFields(row);
  assert.equal(row.pricesFailed, false, "ITAD's earlier nulls still mean no data, not didn't answer");
});

test('nullMissingPriceFields: flags a row the lookup never answered', () => {
  const row = {};
  nullMissingPriceFields(row);
  assert.equal(row.pricesFailed, true);
});

test('postPrices: sends gids or appids and returns .prices on success', async (t) => {
  const restore = globalThis.fetch;
  let seenBody;
  globalThis.fetch = async (url, opts) => {
    seenBody = JSON.parse(opts.body);
    return { ok: true, json: async () => ({ prices: { 42: { steamRegular: { amount: 100 } } }, fetchedAt: 1234 }) };
  };
  t.after(() => {
    globalThis.fetch = restore;
  });

  const { prices, fetchedAt } = await postPrices({ gids: ['g1'], country: 'US' });
  assert.deepEqual(seenBody, { gids: ['g1'] });
  assert.equal(prices[42].steamRegular.amount, 100);
  assert.equal(fetchedAt, 1234);
});

test('postPrices: a response with no fetchedAt (fetched fresh) is null, not undefined', async (t) => {
  const restore = globalThis.fetch;
  globalThis.fetch = async () => ({ ok: true, json: async () => ({ prices: {} }) });
  t.after(() => {
    globalThis.fetch = restore;
  });
  assert.equal((await postPrices({ appids: [1], country: 'US' })).fetchedAt, null);
});

test('postPrices: throws with the server error message on a non-2xx response', async (t) => {
  const restore = globalThis.fetch;
  globalThis.fetch = async () => ({ ok: false, json: async () => ({ error: 'rate limited' }) });
  t.after(() => {
    globalThis.fetch = restore;
  });

  await assert.rejects(() => postPrices({ appids: [1], country: 'US' }), /rate limited/);
});

test("priceChunks: at most the server's 500 per request", () => {
  const ids = (n) => Array.from({ length: n }, (_, i) => i);
  assert.deepEqual(
    priceChunks(ids(500)).map((c) => c.length),
    [500],
  );
  assert.deepEqual(
    priceChunks(ids(501)).map((c) => c.length),
    [500, 1],
  );
  assert.equal(priceChunks(ids(501))[1][0], 500);
  assert.deepEqual(priceChunks([]), []);
});

test("failedPriceTargets: only the targets whose prices didn't answer, a bundle's gids kept", () => {
  const targets = [{ appid: 1 }, { appid: 2 }, { appid: 3 }];
  const failed = (ids) => (appid) => ids.includes(appid);
  assert.deepEqual(failedPriceTargets(targets, failed([])), []);
  assert.deepEqual(failedPriceTargets(targets, failed([2])), [{ appid: 2 }]);
  assert.deepEqual(failedPriceTargets(targets, failed([1, 2, 3])), targets);
  const bundle = [
    { appid: 1, gid: 'a' },
    { appid: 2, gid: 'b' },
  ];
  assert.deepEqual(failedPriceTargets(bundle, failed([2])), [{ appid: 2, gid: 'b' }]);
});

test('nullMissingPriceFields: a refused lookup marks the row refused, not failed', () => {
  const row = {};
  nullMissingPriceFields(row, { refused: true });
  assert.equal(row.bestDealPrice, null);
  assert.equal(row.pricesRefused, true);
  assert.equal(row.pricesFailed, false);
  applyPriceInfo(row, {});
  assert.equal(row.pricesRefused, false);
});

test("nullMissingPriceFields: a row no lookup answered takes the latest outcome's flag, not the first's", () => {
  const row = {};
  nullMissingPriceFields(row);
  nullMissingPriceFields(row, { refused: true });
  assert.equal(row.pricesRefused, true, 'refused after failing');
  assert.equal(row.pricesFailed, false);
  nullMissingPriceFields(row);
  assert.equal(row.pricesFailed, true, 'failed after being refused');
  assert.equal(row.pricesRefused, false);
});
