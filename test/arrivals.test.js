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

const DATES = {
  since: '2026-11-01',
  at: {
    2: ['2026-12-03', '2026-12-01'],
    3: ['2026-12-10', '2026-12-10'],
  },
  unseen: [4],
};

test("arrivedFieldsOf: a dated game, one from the first fetch, and one nobody's source holds", () => {
  const fields = arrivals().arrivedFieldsOf(DATES);
  assert.deepEqual(fields(2), { arrived: '2026-12-03', arrivedAfter: '2026-12-01', arrivedBefore: '2026-11-01' });
  assert.deepEqual(fields(1), { arrived: null, arrivedBefore: '2026-11-01' });
  assert.deepEqual(fields(4), {});
  assert.deepEqual(arrivals().arrivedFieldsOf(undefined)(1), {});
});

test('arrivedLabel: one day when its two fetches fall on the same or consecutive days, else the range', () => {
  const { arrivedLabel } = arrivals();
  const label = (after, arrived) => arrivedLabel({ arrived, arrivedAfter: after, arrivedBefore: 'x' });
  assert.equal(label('2026-12-10', '2026-12-10'), '2026-12-10');
  assert.equal(label('2026-12-09', '2026-12-10'), '2026-12-10');
  assert.equal(label('2026-12-01', '2026-12-03'), '2026-12-01 – 2026-12-03');
  assert.equal(arrivedLabel({ arrived: null, arrivedBefore: '2026-11-01' }), 'before 2026-11-01');
  assert.equal(arrivedLabel({}), '—');
});

// Owned's rows: their day is `arrived`.
const owned = (days) => Object.entries(days).map(([appid, arrived]) => ({ appid: Number(appid), arrived }));
const arrivedDay = (r) => r.arrived;

test('newAppids: dated after the seen day, or that day and not there when it was marked', () => {
  const { newAppids, seenOf } = arrivals();
  const marked = seenOf(
    owned({ 1: null, 2: '2026-12-03', 3: '2026-12-05' }),
    arrivedDay,
    new Date('2026-12-05T10:00Z'),
  );
  assert.deepEqual(marked, { at: '2026-12-05T10:00:00.000Z', ids: [3] });
  const later = owned({ 1: null, 2: '2026-12-03', 3: '2026-12-05', 4: '2026-12-05', 5: '2026-12-06', 6: undefined });
  assert.deepEqual([...newAppids(later, arrivedDay, marked)].sort(), [4, 5]);
  assert.deepEqual([...newAppids(later, arrivedDay, { at: '2026-12-01T00:00:00Z' })].sort(), [2, 3, 4, 5]);
});

test("newAppids: a device clock behind the server's leaves nothing New once marked", () => {
  const { newAppids, seenOf } = arrivals();
  // The server dated it the 20th; this device still reads the 19th.
  const rows = owned({ 7: '2026-12-20' });
  const seen = seenOf(rows, arrivedDay, new Date('2026-12-19T23:50:00Z'));
  assert.deepEqual([...newAppids(rows, arrivedDay, seen)], []);
});

test('markSeen: past ARRIVALS_MAX seen times of a kind, the oldest goes, never a kept one, as a tombstone', () => {
  const { markSeen, getSeenAt, ARRIVALS_MAX } = arrivals();
  const src = (kind, i) => `${kind}:7656119800000${String(i).padStart(4, '0')}`;
  const at = (i) => ({ at: new Date(Date.UTC(2026, 11, 1) + i * 60_000).toISOString() });
  const keep = [src('account-owned', 0), 'game-pass:US'];
  markSeen('game-pass:US', at(0), keep);
  for (let i = 0; i <= ARRIVALS_MAX + 1; i++) markSeen(src('account-owned', i), at(i), keep);
  assert.ok(getSeenAt(src('account-owned', 0)), 'kept');
  assert.equal(getSeenAt(src('account-owned', 1)), undefined, 'the oldest not kept goes');
  assert.equal(getSeenAt(src('account-owned', 2)), undefined);
  assert.ok(getSeenAt(src('account-owned', 3)));
  assert.equal(prefs().getAllPrefEntries()[`arrivals-seen:${src('account-owned', 1)}`].value, null);
  assert.ok(getSeenAt('game-pass:US'), "another kind's seen times aren't counted");

  for (let i = 0; i <= ARRIVALS_MAX; i++) markSeen(src('account-wishlist', i), at(i));
  assert.equal(getSeenAt(src('account-wishlist', 0)), undefined, 'a Wishlist keeps its own cap');
  assert.ok(getSeenAt(src('account-owned', 0)));
});
