'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { TABLE_VIEW_PREF_KEYS } = require('../public/tableViewKeys.ts');
const {
  stripTransientViewFields,
  diffViewLabels,
  personalColumnsUsed,
  withoutPersonalColumns,
} = require('../public/tableViewSync.ts');

test('TABLE_VIEW_PREF_KEYS: covers every shared table-view pref key', () => {
  assert.deepEqual([...TABLE_VIEW_PREF_KEYS].sort(), [
    'bundleListView',
    'bundlesBrowseView',
    'compareListView',
    'creatorListView',
    'gamePassListView',
    'notesListView',
    'ownedListView',
    'pickBundleListView',
    'recentListView',
    'sharedListView',
    'wishlistListView',
  ]);
});

test('stripTransientViewFields: drops page and searchQuery, keeps everything else', () => {
  assert.deepEqual(stripTransientViewFields({ pageSize: 25, page: 3, searchQuery: 'portal', sorts: [] }), {
    pageSize: 25,
    sorts: [],
  });
});

test('stripTransientViewFields: undefined input yields an empty object', () => {
  assert.deepEqual(stripTransientViewFields(undefined), {});
});

test('diffViewLabels: names each differing field, deduped and grouped under a shared label', () => {
  const saved = { sorts: [{ key: 'name', dir: 'asc' }], visibleCols: ['name'], filters: {}, excludeFilters: {} };
  const current = {
    sorts: [{ key: 'rating', dir: 'desc' }],
    visibleCols: ['name'],
    filters: { tag: ['Co-op'] },
    excludeFilters: { tag: ['Horror'] },
  };
  assert.deepEqual(diffViewLabels(saved, current), ['Sort', 'Filters']);
});

test('diffViewLabels: page and searchQuery aside', () => {
  const saved = { sorts: [{ key: 'name', dir: 'asc' }] };
  assert.deepEqual(diffViewLabels(saved, { ...saved, page: 2, searchQuery: 'x' }), []);
  assert.deepEqual(diffViewLabels(saved, { rangeFilters: { playtime: { min: '', max: '2' } } }), ['Sort', 'Filters']);
});

const RATING = { key: 'steamdbRating', dir: 'desc' };

test('withoutPersonalColumns: drops every trace of My lists and My note, and only that', () => {
  const view = {
    visibleCols: ['name', 'myLists', 'note', 'genres'],
    sorts: [{ key: 'myLists', dir: 'asc' }, RATING],
    groupBy: ['genres', 'myLists'],
    collapsedGroups: ['RPG › Gift for Bob'],
    filters: { myLists: ['Gift for Bob'], genres: ['RPG'] },
    excludeFilters: { myLists: ['Secret'] },
    filterModes: { myLists: 'and' },
    rangeFilters: { playtime: { min: '', max: '2' } },
    searchQuery: 'portal',
  };
  const before = structuredClone(view);
  assert.deepEqual(withoutPersonalColumns(view), {
    visibleCols: ['name', 'genres'],
    sorts: [RATING],
    groupBy: ['genres'],
    filters: { genres: ['RPG'] },
    rangeFilters: { playtime: { min: '', max: '2' } },
    searchQuery: 'portal',
  });
  assert.deepEqual(view, before); // the table's own view is untouched
  assert.deepEqual(personalColumnsUsed(view), ['My lists', 'My note']);
});

test('withoutPersonalColumns: a view back at the defaults, or left empty, sends nothing', () => {
  const defaults = { visibleCols: ['name', 'genres'], sorts: [RATING] };
  const view = {
    visibleCols: ['name', 'genres', 'myLists'],
    sorts: [{ key: 'myLists', dir: 'asc' }, RATING],
    groupBy: ['myLists'],
  };
  assert.deepEqual(withoutPersonalColumns(view, defaults), {});
});

test('withoutPersonalColumns: groups folded under My lists go even once grouped by something else', () => {
  assert.deepEqual(withoutPersonalColumns({ groupBy: ['genres'], collapsedGroups: ['Gift for Bob'] }), {
    groupBy: ['genres'],
  });
});

test('personalColumnsUsed: none in a view that only touches shared columns, an emptied sort kept', () => {
  const view = { visibleCols: ['name'], sorts: [], filters: { tags: ['Co-op'] } };
  assert.deepEqual(personalColumnsUsed(view), []);
  assert.deepEqual(withoutPersonalColumns(view), view);
});
