'use strict';

process.env.DB_FILE = '';

const { beforeEach, test } = require('node:test');
const assert = require('node:assert/strict');
const {
  answerArrivals,
  recordObservation,
  recordNoGames,
  readArrivals,
  sweepArrivals,
  _resetArrivals,
} = require('../lib/arrivals');
const { db } = require('../lib/db');
const { ARRIVALS_RETENTION_MS } = require('../lib/config');

const DAY = 24 * 60 * 60 * 1000;
const S = 'owned:76561198000000001';

beforeEach(() => _resetArrivals());

// The source's rows as { item: [arrivedAt, afterAt, leftAt] }.
function rows(source = S) {
  const read = readArrivals([source]).get(source);
  if (!read) return undefined;
  return Object.fromEntries([...read.items].map(([item, r]) => [item, [r.arrivedAt, r.afterAt, r.leftAt]]));
}
const sourceRow = (source = S) => ({ ...db.prepare('SELECT * FROM arrival_sources WHERE source = ?').get(source) });

test('recordObservation: the first observation is the baseline, undated', () => {
  recordObservation(S, 1000, [10, 20]);
  assert.deepEqual(rows(), { 10: [null, null, null], 20: [null, null, null] });
  assert.equal(readArrivals([S]).get(S).firstAt, 1000);
});

test('recordObservation: a later game arrives between the previous observation and this one', () => {
  recordObservation(S, 1000, [10]);
  recordObservation(S, 5000, [10, 20]);
  assert.deepEqual(rows(), { 10: [null, null, null], 20: [5000, 1000, null] });
});

test('recordObservation: a cached repeat (same write time) writes nothing', () => {
  recordObservation(S, 1000, [10]);
  recordObservation(S, 1000, [10, 20]);
  assert.deepEqual(rows(), { 10: [null, null, null] });
  assert.equal(sourceRow().last_at, 1000);
});

test("recordObservation: an older library recorded after another request's refresh records nothing", () => {
  recordObservation(S, 1000, [10, 30]);
  // Request A read the library at 2000; request B's ↻ wrote one at 3000 and recorded it first.
  recordObservation(S, 3000, [10, 20]);
  recordObservation(S, 2000, [10, 30, 40]);
  assert.deepEqual(rows(), { 10: [null, null, null], 20: [3000, 1000, null], 30: [null, null, 3000] });
  assert.equal(sourceRow().last_at, 3000);
});

test('recordObservation: a game missing from one fetch only keeps its date', () => {
  recordObservation(S, 1000, [10]);
  recordObservation(S, 2000, [10, 20]);
  recordObservation(S, 3000, [10]);
  assert.deepEqual(rows()[20], [2000, 1000, 3000]);
  recordObservation(S, 4000, [10, 20]);
  assert.deepEqual(rows(), { 10: [null, null, null], 20: [2000, 1000, null] });
});

test('recordObservation: a game back after a longer absence arrives again', () => {
  recordObservation(S, 1000, [10, 20]);
  recordObservation(S, 2000, [10]);
  recordObservation(S, 3000, [10]);
  recordObservation(S, 4000, [10, 20]);
  assert.deepEqual(rows()[20], [4000, 3000, null]);
});

test('recordObservation: an empty observation after a full one is skipped', () => {
  recordObservation(S, 1000, [10]);
  recordObservation(S, 2000, []);
  assert.deepEqual(rows(), { 10: [null, null, null] });
  assert.equal(sourceRow().last_at, 1000);
});

test('recordObservation: an empty first observation records nothing; the next full one is the baseline', () => {
  recordObservation(S, 1000, []);
  assert.equal(rows(), undefined);
  recordObservation(S, 2000, [10]);
  assert.deepEqual(rows(), { 10: [null, null, null] });
  assert.equal(sourceRow().first_at, 2000);
});

test('recordNoGames: a first reply without games withholds the dates; a good fetch then keeps them all', () => {
  recordObservation(S, 1000, [10]);
  recordNoGames(S);
  assert.equal(rows(), undefined);
  recordObservation(S, 2000, [10, 20]);
  assert.deepEqual(rows(), { 10: [null, null, null], 20: [2000, 1000, null] });
  // The mark went with that fetch: one more glitch only withholds again.
  recordNoGames(S);
  recordObservation(S, 3000, [10, 20]);
  assert.ok(rows());
});

test('recordNoGames: a second reply in a row without games deletes the source and its rows, no other', () => {
  recordObservation(S, 1000, [10]);
  recordObservation('owned:76561198000000002', 1000, [10]);
  recordNoGames(S);
  recordNoGames(S);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM arrivals WHERE source = ?').get(S).n, 0);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM arrival_sources WHERE source = ?').get(S).n, 0);
  assert.ok(rows('owned:76561198000000002'));
});

test('sweepArrivals: a source viewed exactly the retention ago stays, one viewed a day earlier goes with its rows', () => {
  const now = Date.UTC(2026, 11, 19);
  assert.equal(ARRIVALS_RETENTION_MS, 180 * DAY);
  recordObservation('owned:kept', now - 180 * DAY, [10]);
  recordObservation('owned:gone', now - 181 * DAY, [10]);
  sweepArrivals(now);
  assert.deepEqual(
    db
      .prepare('SELECT DISTINCT source FROM arrivals')
      .all()
      .map((r) => r.source),
    ['owned:kept'],
  );
  assert.deepEqual(
    db
      .prepare('SELECT source FROM arrival_sources')
      .all()
      .map((r) => r.source),
    ['owned:kept'],
  );
});

test('readArrivals: viewed_at is written once for two reads the same day', () => {
  const now = Date.UTC(2026, 11, 19, 8);
  recordObservation(S, now - 10 * DAY, [10]);
  const changes = () => db.prepare('SELECT total_changes() AS n').get().n;
  const start = changes();
  readArrivals([S], now);
  readArrivals([S], now + 6 * 60 * 60 * 1000);
  assert.equal(changes() - start, 1);
  assert.equal(sourceRow().viewed_at, now);
  readArrivals([S], now + DAY);
  assert.equal(sourceRow().viewed_at, now + DAY);
});

test('readArrivals: an unobserved source is absent', () => {
  assert.equal(readArrivals(['gamepass:US']).size, 0);
});

// ── The routes' observations ─────────────────────────────────────────────────

process.env.STEAM_API_KEY = 'test-key';
process.env.NODE_ENV = 'test';
const supertest = require('supertest');
const { app } = require('../server');
process.env.ITAD_API_KEY = 'test-itad-key';
const { _reset } = require('../lib/cache');

const api = supertest(app);
const ID1 = '76561198000000001';
const ID2 = '76561198000000002';
const game = (appid) => ({ appid, name: `Game ${appid}` });
const players = [ID1, ID2].map((steamid) => ({ steamid, personaname: steamid, profileurl: '' }));

// Each account's library as the cache holds it, written `ago` ms before now.
function cacheLibraries(libraries, ago = DAY) {
  const ts = Date.now() - ago;
  _reset([
    ...Object.entries(libraries).map(([id, appids]) => [`games:${id}`, { value: appids.map(game), ts }]),
    ...[ID1, ID2].map((id, i) => [`player:${id}`, { value: players[i], ts }]),
  ]);
  return ts;
}

// Steam answering `libraries` (steamid → appids, or null for a private one).
function steamAnswers(t, libraries) {
  t.mock.method(globalThis, 'fetch', async (url) => {
    const id = Object.keys(libraries).find((i) => url.includes('GetOwnedGames') && url.includes(i));
    if (id) {
      const games = libraries[id];
      return { ok: true, json: async () => ({ response: games ? { games: games.map(game) } : {} }) };
    }
    if (url.includes('GetPlayerSummaries')) return { ok: true, json: async () => ({ response: { players } }) };
    throw new Error(`Unexpected fetch: ${url}`);
  });
}

test('POST /api/common-games: records each member as its own source; a cached repeat writes nothing', async (t) => {
  const ts = cacheLibraries({ [ID1]: [10], [ID2]: [20] });
  steamAnswers(t, {});
  await api
    .post('/api/common-games')
    .send({ members: [ID1, ID2] })
    .expect(200);
  assert.deepEqual(rows(`owned:${ID1}`), { 10: [null, null, null] });
  assert.deepEqual(rows(`owned:${ID2}`), { 20: [null, null, null] });
  assert.equal(sourceRow(`owned:${ID1}`).first_at, ts);
  await api
    .post('/api/common-games')
    .send({ members: [ID1, ID2] })
    .expect(200);
  assert.equal(sourceRow(`owned:${ID1}`).last_at, ts);
});

test('POST /api/common-games: a ↻ seeing a new game dates it between the two fetches', async (t) => {
  const ts = cacheLibraries({ [ID1]: [10] });
  steamAnswers(t, {});
  await api
    .post('/api/common-games')
    .send({ members: [ID1] })
    .expect(200);
  steamAnswers(t, { [ID1]: [10, 30] });
  await api
    .post('/api/common-games?refresh=1')
    .send({ members: [ID1] })
    .expect(200);
  const [arrivedAt, afterAt] = rows(`owned:${ID1}`)[30];
  assert.equal(afterAt, ts);
  assert.ok(arrivedAt > ts);
});

test('POST /api/common-games: a library turned private loses its dates at the second read without games', async (t) => {
  cacheLibraries({ [ID1]: [10] });
  steamAnswers(t, {});
  await api
    .post('/api/common-games')
    .send({ members: [ID1] })
    .expect(200);
  steamAnswers(t, { [ID1]: null });
  await api
    .post('/api/common-games?refresh=1')
    .send({ members: [ID1] })
    .expect(400);
  assert.ok(sourceRow(`owned:${ID1}`).source, 'one reply without games only withholds them');
  // The cached library went with the first reply: this ordinary load asks Steam again.
  await api
    .post('/api/common-games')
    .send({ members: [ID1] })
    .expect(400);
  assert.equal(rows(`owned:${ID1}`), undefined);
  assert.equal(sourceRow(`owned:${ID1}`).source, undefined);
});

test("POST /api/common-games: one glitched reply without games keeps a public library's history", async (t) => {
  const ts = cacheLibraries({ [ID1]: [10] });
  steamAnswers(t, {});
  await api
    .post('/api/common-games')
    .send({ members: [ID1] })
    .expect(200);
  steamAnswers(t, { [ID1]: null });
  await api
    .post('/api/common-games?refresh=1')
    .send({ members: [ID1] })
    .expect(400);
  steamAnswers(t, { [ID1]: [10, 30] });
  await api
    .post('/api/common-games')
    .send({ members: [ID1] })
    .expect(200);
  const { 10: baseline, 30: bought } = rows(`owned:${ID1}`);
  assert.deepEqual(baseline, [null, null, null]);
  assert.equal(bought[1], ts);
});

test('POST /api/common-games: once a library turns private, its cached copy records nothing again', async (t) => {
  cacheLibraries({ [ID1]: [10] });
  steamAnswers(t, {});
  await api
    .post('/api/common-games')
    .send({ members: [ID1] })
    .expect(200);
  steamAnswers(t, { [ID1]: null });
  for (const refresh of ['?refresh=1', '?refresh=1', ''])
    await api
      .post(`/api/common-games${refresh}`)
      .send({ members: [ID1] })
      .expect(400);
  assert.equal(rows(`owned:${ID1}`), undefined);
});

test('GET /api/game-pass: records the catalog by product id, games whose Steam lookup failed included', async (t) => {
  _reset([
    [
      'gamepass:pc:DE',
      {
        value: [
          { id: 'A', gid: 'g1' },
          { id: 'B', gid: null },
          { id: 'C', gid: 'g3' },
        ],
        ts: Date.now(),
      },
    ],
    ['itad-shop:microsoft store', { value: 48, ts: Date.now() }],
    ['itad-shop:steam', { value: 61, ts: Date.now() }],
    ['itad-appid:g1', { value: 10, ts: Date.now() }],
    ['msstore-title:B', { value: 'Bee', ts: Date.now() }],
  ]);
  // g3 is a Steam package whose expansion then errors.
  t.mock.method(globalThis, 'fetch', async (url) =>
    url.includes('/lookup/shop/61/id/v1')
      ? { ok: true, json: async () => ({ g3: ['sub/5'] }) }
      : { ok: false, status: 500 },
  );
  const res = await api.get('/api/game-pass?country=DE');
  assert.equal(res.status, 200, JSON.stringify(res.body));
  assert.equal(res.body.failed, 1);
  assert.deepEqual(Object.keys(rows('gamepass:DE')).sort(), ['A', 'B', 'C']);
});

// ── The answer ───────────────────────────────────────────────────────────────

test('answerArrivals: a holder with no source leaves its games unseen; none observed at all, no answer', () => {
  recordObservation(S, 1000, [10]);
  const holders = new Map([
    [10, [[S, '10']]],
    [20, [['owned:76561198000000002', '20']]],
  ]);
  assert.deepEqual(answerArrivals(holders), { since: 1000, at: {}, unseen: [20] });
  assert.equal(answerArrivals(new Map([[20, [['owned:76561198000000002', '20']]]])), undefined);
});

test("POST /api/common-games: a Family's arrivals, merged per game", async (t) => {
  const base = Date.now() - 30 * DAY;
  // Alice: 10 from the start, 30 and 40 later. Bob: 40 from the start, 30 later than Alice.
  recordObservation(`owned:${ID1}`, base, [10]);
  recordObservation(`owned:${ID1}`, base + 2 * DAY, [10, 30, 40]);
  recordObservation(`owned:${ID2}`, base + DAY, [40]);
  recordObservation(`owned:${ID2}`, base + 5 * DAY, [40, 30]);
  cacheLibraries({ [ID1]: [10, 30, 40], [ID2]: [40, 30] }, 10 * DAY);
  steamAnswers(t, {});
  const res = await api
    .post('/api/common-games')
    .send({ members: [ID1, ID2] })
    .expect(200);
  assert.deepEqual(res.body.arrivals, {
    since: base + DAY, // Bob's first observation, the later one
    at: { 30: [base + 2 * DAY, base] }, // Alice's, the earlier arrival; 40 is in Bob's baseline
  });
});

test("POST /api/common-games: a game its account's source doesn't hold is unseen; departures aren't sent", async (t) => {
  const now = Date.now();
  recordObservation(`owned:${ID1}`, now - 3 * DAY, [10, 20]);
  recordObservation(`owned:${ID1}`, now - DAY, [10]);
  // A library read before the last observation (another request's ↻ recorded first): 50 isn't in the source.
  cacheLibraries({ [ID1]: [10, 50] }, 2 * DAY);
  steamAnswers(t, {});
  const res = await api
    .post('/api/common-games')
    .send({ members: [ID1] })
    .expect(200);
  assert.deepEqual(res.body.arrivals, { since: now - 3 * DAY, at: {}, unseen: [50] });
  assert.doesNotMatch(JSON.stringify(res.body), /left/i);
});

test('POST /api/common-games: no arrivals before any observation', async (t) => {
  cacheLibraries({ [ID1]: [] });
  steamAnswers(t, {});
  const res = await api
    .post('/api/common-games')
    .send({ members: [ID1] })
    .expect(200);
  assert.equal('arrivals' in res.body, false);
});

test('GET /api/game-pass: a game is dated by its products; one whose Steam match changes keeps its date', async (t) => {
  const now = Date.now();
  // B had no Steam match at first; C arrived in the second fetch.
  recordObservation('gamepass:DE', now - 3 * DAY, ['A', 'B']);
  recordObservation('gamepass:DE', now - DAY, ['A', 'B', 'C']);
  _reset([
    [
      'gamepass:pc:DE',
      {
        value: [
          { id: 'A', gid: 'g1' },
          { id: 'B', gid: 'g2' },
          { id: 'C', gid: 'g3' },
        ],
        ts: now - 60_000, // the same catalog, read again since
      },
    ],
    ['itad-appid:g1', { value: 10, ts: now }],
    ['itad-appid:g2', { value: 20, ts: now }],
    ['itad-appid:g3', { value: 30, ts: now }],
  ]);
  t.mock.method(globalThis, 'fetch', async (url) => {
    throw new Error(`Unexpected fetch: ${url}`);
  });
  const res = await api.get('/api/game-pass?country=DE');
  assert.equal(res.status, 200, JSON.stringify(res.body));
  assert.deepEqual(res.body.arrivals, { since: now - 3 * DAY, at: { 30: [now - DAY, now - 3 * DAY] } });
});
