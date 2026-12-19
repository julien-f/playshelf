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

const ms = (iso) => Date.parse(iso);
const DATES = {
  since: ms('2026-11-01T10:00:00Z'),
  at: {
    2: [ms('2026-12-03T10:00:00Z'), ms('2026-12-01T10:00:00Z')],
    3: [ms('2026-12-10T09:00:00Z'), ms('2026-12-10T08:00:00Z')],
  },
  unseen: [4],
};

test("arrivedFieldsOf: a dated game, one from the first fetch, and one nobody's source holds", () => {
  const fields = arrivals().arrivedFieldsOf(DATES);
  assert.deepEqual(fields(2), {
    arrived: '2026-12-03T10:00:00.000Z',
    arrivedAfter: '2026-12-01T10:00:00.000Z',
    arrivedBefore: '2026-11-01T10:00:00.000Z',
  });
  assert.deepEqual(fields(1), { arrived: null, arrivedBefore: '2026-11-01T10:00:00.000Z' });
  assert.deepEqual(fields(4), {});
  assert.deepEqual(arrivals().arrivedFieldsOf(undefined)(1), {});
});

test('arrivedLabel: one day when its two fetches fall on the same or consecutive days, else the range', () => {
  const { arrivedLabel } = arrivals();
  const label = (after, arrived) => arrivedLabel({ arrived, arrivedAfter: after, arrivedBefore: 'x' });
  assert.equal(label('2026-12-10T08:00:00Z', '2026-12-10T09:00:00Z'), '2026-12-10');
  assert.equal(label('2026-12-09T23:00:00Z', '2026-12-10T22:00:00Z'), '2026-12-10');
  assert.equal(label('2026-12-01T10:00:00Z', '2026-12-03T10:00:00Z'), '2026-12-01 – 2026-12-03');
  assert.equal(arrivedLabel({ arrived: null, arrivedBefore: '2026-11-01T10:00:00Z' }), 'before 2026-11-01');
  assert.equal(arrivedLabel({}), '—');
});

test('newAppids: what arrived after both the first fetch and the last Mark as seen', () => {
  const { newAppids } = arrivals();
  assert.deepEqual([...newAppids(DATES, '2026-10-01T00:00:00Z')].sort(), [2, 3]);
  assert.deepEqual([...newAppids(DATES, '2026-12-05T00:00:00Z')], [3]);
  assert.deepEqual([...newAppids(DATES, '2026-12-10T09:00:00Z')], []);
});

test('markSeen: past ARRIVALS_MAX seen times of a kind, the oldest goes, never a kept one, as a tombstone', () => {
  const { markSeen, getSeenAt, ARRIVALS_MAX } = arrivals();
  const src = (kind, i) => `${kind}:7656119800000${String(i).padStart(4, '0')}`;
  const at = (i) => new Date(Date.UTC(2026, 11, 1) + i * 60_000);
  const keep = [src('account-owned', 0), 'game-pass:US'];
  markSeen('game-pass:US', at(0), undefined, keep);
  for (let i = 0; i <= ARRIVALS_MAX + 1; i++) markSeen(src('account-owned', i), at(i), undefined, keep);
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
