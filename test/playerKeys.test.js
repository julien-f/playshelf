'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');

const { isComparison, listPlayers, remapPlayerKeys } = require('../public/playerKeys.ts');

const owned = (accountId) => ({ kind: 'account-owned', accountId });
const dynamic = (...sources) => ({ id: 'l1', kind: 'dynamic', op: 'union', sources });
const NEVER_PLAYED = { min: '', max: '0' };

// Every column-keyed field, with Alice at 0 and Bob at 1.
const VIEW = {
  visibleCols: ['name', 'playtime:0', 'playtime:1', 'recentPlaytime:1', 'groupFit'],
  columnOrder: ['name', 'playtime:1', 'playtime:0'],
  sorts: [
    { key: 'playtime:1', dir: 'desc' },
    { key: 'name', dir: 'asc' },
  ],
  filters: { 'playtime:0': ['10h'], genres: ['RPG'] },
  excludeFilters: { 'recentPlaytime:0': ['0h'] },
  filterModes: { 'playtime:1': 'or' },
  rangeFilters: { 'playtime:1': NEVER_PLAYED },
  groupBy: ['playtime:0'],
  collapsedGroups: ['Not played'],
  pageSize: 50,
};

test('remapPlayerKeys: a reorder moves every per-player key with its player', () => {
  assert.deepEqual(remapPlayerKeys(VIEW, ['alice', 'bob'], ['bob', 'alice']), {
    visibleCols: ['name', 'playtime:1', 'playtime:0', 'recentPlaytime:0', 'groupFit'],
    columnOrder: ['name', 'playtime:0', 'playtime:1'],
    sorts: [
      { key: 'playtime:0', dir: 'desc' },
      { key: 'name', dir: 'asc' },
    ],
    filters: { 'playtime:1': ['10h'], genres: ['RPG'] },
    excludeFilters: { 'recentPlaytime:1': ['0h'] },
    filterModes: { 'playtime:0': 'or' },
    rangeFilters: { 'playtime:0': NEVER_PLAYED },
    groupBy: ['playtime:1'],
    collapsedGroups: ['Not played'],
    pageSize: 50,
  });
});

test("remapPlayerKeys: a removed player's keys are dropped, the others shift; Bob's never played stays Bob's", () => {
  const view = remapPlayerKeys(VIEW, ['alice', 'bob', 'carol'], ['bob', 'carol']);
  assert.deepEqual(view.visibleCols, ['name', 'playtime:0', 'recentPlaytime:0', 'groupFit']);
  assert.deepEqual(view.rangeFilters, { 'playtime:0': NEVER_PLAYED });
  assert.deepEqual(view.filters, { genres: ['RPG'] });
  assert.equal('excludeFilters' in view, false);
  // Grouped by Alice's Played: her groups are gone with her.
  assert.equal('groupBy' in view, false);
  assert.equal('collapsedGroups' in view, false);
});

test('remapPlayerKeys: an added player keeps the existing ones where they are', () => {
  const view = remapPlayerKeys(VIEW, ['alice', 'bob'], ['alice', 'bob', 'carol']);
  assert.deepEqual(view, VIEW);
});

test('remapPlayerKeys: a player added in front shifts the others', () => {
  const view = remapPlayerKeys(VIEW, ['alice', 'bob'], ['carol', 'alice', 'bob']);
  assert.deepEqual(view.rangeFilters, { 'playtime:2': NEVER_PLAYED });
  assert.deepEqual(view.groupBy, ['playtime:1']);
});

test('remapPlayerKeys: 2 players down to 1 drops every per-player key', () => {
  const view = remapPlayerKeys(VIEW, ['alice', 'bob'], []);
  assert.deepEqual(view.visibleCols, ['name', 'groupFit']);
  assert.deepEqual(view.sorts, [{ key: 'name', dir: 'asc' }]);
  assert.equal('rangeFilters' in view, false);
});

test("remapPlayerKeys: a field emptied by a removed player is dropped, so the table's default applies", () => {
  const view = remapPlayerKeys(
    {
      sorts: [{ key: 'playtime:0', dir: 'desc' }],
      visibleCols: ['playtime:0'],
      rangeFilters: { 'playtime:0': NEVER_PLAYED },
    },
    ['alice', 'bob'],
    ['bob'],
  );
  assert.deepEqual(view, {});
});

test('remapPlayerKeys: an unchanged order returns the same view', () => {
  assert.equal(remapPlayerKeys(VIEW, ['alice', 'bob'], ['alice', 'bob']), VIEW);
});

test('remapPlayerKeys: fields the view lacks stay absent', () => {
  assert.deepEqual(remapPlayerKeys({ visibleCols: ['playtime:1'] }, ['a', 'b'], ['b', 'a']), {
    visibleCols: ['playtime:0'],
  });
});

test('listPlayers: a Family is one player; a nested list or a duplicate account shifts no position', () => {
  const family = owned('a+b');
  assert.deepEqual(listPlayers(dynamic(family, owned('c'))), ['a+b', 'c']);
  const before = listPlayers(dynamic(owned('alice'), owned('bob')));
  const after = listPlayers(
    dynamic(owned('alice'), { kind: 'user', listId: 'l2' }, owned('alice'), { kind: 'account-wishlist' }, owned('bob')),
  );
  assert.deepEqual(after, before);
  assert.equal(remapPlayerKeys(VIEW, before, after), VIEW);
});

test("isComparison: only players' Owned lists, two different ones at least", () => {
  assert.equal(isComparison([owned('a'), owned('b+c')]), true);
  for (const sources of [
    [],
    [owned('a')],
    [owned('a'), owned('a')],
    [owned('a'), owned('b'), { kind: 'account-wishlist', accountId: 'a' }],
    [owned('a'), owned('b'), owned('')],
  ])
    assert.equal(isComparison(sources), false);
});
