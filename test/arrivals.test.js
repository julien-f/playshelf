'use strict';

const { test, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const { makeMemoryLocalStorage } = require('./memoryStorage.js');

beforeEach(() => {
  global.localStorage = makeMemoryLocalStorage();
  require('../public/prefs.ts')._resetPrefsState();
});

const arrivals = () => require('../public/arrivals.ts');
const prefs = () => require('../public/prefs.ts');

const SRC = 'account-owned:76561198000000001';
const t0 = new Date('2026-12-01T10:00:00.000Z');
const t1 = new Date('2026-12-03T10:00:00.000Z');
const t2 = new Date('2026-12-03T18:00:00.000Z');

test('the first load sets a silent baseline', () => {
  const { recordArrivals, newAppids, arrivalTimes, getArrivals } = arrivals();
  recordArrivals(SRC, [1, 2], t0);
  const record = getArrivals(SRC);
  assert.deepEqual([...newAppids(record, undefined)], []);
  assert.equal(arrivalTimes(record).get(1), t0.toISOString());
});

test('a game appearing in a later load is new, dated by that load', () => {
  const { recordArrivals, newAppids, arrivalTimes, getArrivals } = arrivals();
  recordArrivals(SRC, [1, 2], t0);
  recordArrivals(SRC, [1, 2, 3], t1);
  const record = getArrivals(SRC);
  assert.deepEqual([...newAppids(record, undefined)], [3]);
  assert.equal(arrivalTimes(record).get(3), t1.toISOString());
});

test('Mark as seen clears New, and a game arriving later the same day is new again', () => {
  const { recordArrivals, newAppids, getArrivals, markSeen, getSeenAt } = arrivals();
  recordArrivals(SRC, [1], t0);
  recordArrivals(SRC, [1, 2], t1);
  markSeen(SRC, t1);
  assert.deepEqual([...newAppids(getArrivals(SRC), getSeenAt(SRC))], [], 'arrived exactly at seenAt: not new');
  recordArrivals(SRC, [1, 2, 3], t2);
  assert.deepEqual([...newAppids(getArrivals(SRC), getSeenAt(SRC))], [3]);
});

test('a departed game is forgotten, and new again when it returns', () => {
  const { recordArrivals, newAppids, arrivalTimes, getArrivals } = arrivals();
  recordArrivals(SRC, [1, 2], t0);
  recordArrivals(SRC, [1], t1);
  assert.equal(arrivalTimes(getArrivals(SRC)).has(2), false);
  recordArrivals(SRC, [1, 2], t2);
  assert.deepEqual([...newAppids(getArrivals(SRC), undefined)], [2]);
});

test('an empty load records nothing: Steam answers a private library with one', () => {
  const { recordArrivals, getArrivals } = arrivals();
  recordArrivals(SRC, [], t0);
  assert.equal(getArrivals(SRC), undefined);
  recordArrivals(SRC, [1], t0);
  recordArrivals(SRC, [], t1);
  assert.deepEqual([...require('../public/arrivals.ts').arrivalTimes(getArrivals(SRC)).keys()], [1]);
});

test('a load with no change writes nothing', () => {
  const { recordArrivals } = arrivals();
  recordArrivals(SRC, [1, 2], t0);
  const before = prefs().getAllPrefEntries()[`arrivals:${SRC}`].updatedAt;
  recordArrivals(SRC, [2, 1], t1);
  assert.equal(prefs().getAllPrefEntries()[`arrivals:${SRC}`].updatedAt, before);
});

test('past ARRIVALS_MAX records, the least recently changed goes, never a kept one, as a tombstone', () => {
  const { recordArrivals, getArrivals, ARRIVALS_MAX } = arrivals();
  const src = (i) => `account-owned:7656119800000${String(i).padStart(4, '0')}`;
  const at = (i) => new Date(t0.getTime() + i * 60_000);
  for (let i = 0; i < ARRIVALS_MAX; i++) recordArrivals(src(i), [1], at(i), [src(0)]);
  assert.ok(getArrivals(src(1)), 'at the limit nothing is evicted');
  recordArrivals(src(ARRIVALS_MAX), [1], at(ARRIVALS_MAX), [src(0)]);
  assert.ok(getArrivals(src(0)), 'kept');
  assert.equal(getArrivals(src(1)), undefined, 'the oldest not kept is evicted');
  assert.equal(
    prefs().getAllPrefEntries()[`arrivals:${src(1)}`].value,
    null,
    'a tombstone, so a merge cannot bring it back',
  );
  assert.ok(getArrivals(src(2)));
});

test("an evicted record takes its seen time with it, and a Wishlist's seen times are capped on their own", () => {
  const { recordArrivals, markSeen, getSeenAt, ARRIVALS_MAX } = arrivals();
  const src = (kind, i) => `${kind}:7656119800000${String(i).padStart(4, '0')}`;
  const at = (i) => new Date(t0.getTime() + i * 60_000);
  markSeen(src('account-owned', 0), at(0));
  for (let i = 0; i <= ARRIVALS_MAX; i++) recordArrivals(src('account-owned', i), [1], at(i));
  assert.equal(prefs().getAllPrefEntries()[`arrivals-seen:${src('account-owned', 0)}`].value, null);

  for (let i = 0; i <= ARRIVALS_MAX; i++) markSeen(src('account-wishlist', i), at(i));
  assert.equal(getSeenAt(src('account-wishlist', 0)), undefined, 'the oldest goes');
  assert.ok(getSeenAt(src('account-wishlist', 1)));
});
