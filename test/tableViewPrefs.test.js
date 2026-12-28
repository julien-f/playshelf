'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { layoutDraft, prefViewStore, shareTableView } = require('../public/tableViewPrefs.ts');

// Just enough DOM for clipboard.ts's copy announcement.
globalThis.document = { createElement: () => ({ setAttribute() {}, style: {} }), body: { append() {} } };

// tableViewPrefs.ts reads/writes `location`/`history` and prefs.ts's own localStorage-backed
// store directly — stub the minimal browser globals it touches, same idea prefs.test.js/
// region.test.js already use for their own localStorage stubbing.
function fakeTable(initial = {}) {
  let state = initial;
  return {
    setViewState: (v) => {
      state = v;
    },
    getViewState: () => state,
  };
}

function withLocation(search, fn) {
  const store = {};
  globalThis.localStorage = {
    getItem: (k) => (k in store ? store[k] : null),
    setItem: (k, v) => {
      store[k] = v;
    },
    removeItem: (k) => {
      delete store[k];
    },
  };
  const session = {};
  globalThis.sessionStorage = {
    getItem: (k) => (k in session ? session[k] : null),
    setItem: (k, v) => {
      session[k] = v;
    },
    removeItem: (k) => {
      delete session[k];
    },
  };
  let currentSearch = search;
  globalThis.location = { search: currentSearch, origin: 'https://example.test', pathname: '/library.html' };
  globalThis.history = {
    replaceState: (_s, _t, url) => {
      currentSearch = url.split('?')[1] ? `?${url.split('?')[1]}` : '';
      globalThis.location.search = currentSearch;
    },
  };
  try {
    const result = fn();
    return result && typeof result.finally === 'function' ? result.finally(cleanup) : (cleanup(), result);
  } catch (err) {
    cleanup();
    throw err;
  }
  function cleanup() {
    delete globalThis.localStorage;
    delete globalThis.sessionStorage;
    delete globalThis.location;
    delete globalThis.history;
  }
}

test('layoutDraft restore: an incoming param wins for this visit only — applied, not stored, stripped from the URL', () => {
  withLocation('?tv=%7B%22pageSize%22%3A25%7D', () => {
    const { getPref, setPref } = require('../public/prefs.ts');
    setPref('libraryView', { pageSize: 10 });
    const table = fakeTable();
    assert.equal(restoreFor(table), true, 'reports a shared view');
    assert.deepEqual(table.getViewState(), { pageSize: 25 });
    assert.deepEqual(getPref('libraryView'), { pageSize: 10 }, "the viewer's own view is untouched");
    assert.equal(new URLSearchParams(location.search).has('tv'), false, 'param consumed');
  });
});

test('layoutDraft restore: a malformed param falls through to the stored default', () => {
  withLocation('?tv=not-json', () => {
    const table = fakeTable();
    assert.equal(restoreFor(table), false);
    assert.deepEqual(table.getViewState(), {}, 'no stored pref yet either');
    assert.equal(new URLSearchParams(location.search).has('tv'), false, 'param consumed anyway');
  });
});

test('layoutDraft restore: valid JSON that is no view object falls through to the stored default', () => {
  const bad = ['[]', '5', 'null', '"view"'];
  for (const raw of bad) {
    withLocation(`?tv=${encodeURIComponent(raw)}`, () => {
      const { setPref } = require('../public/prefs.ts');
      setPref('libraryView', { pageSize: 10 });
      const table = fakeTable();
      assert.equal(restoreFor(table), false, raw);
      assert.deepEqual(table.getViewState(), { pageSize: 10 }, raw);
    });
  }
});

test('layoutDraft restore: a full well-formed view is applied', () => {
  const view = {
    visibleCols: ['name'],
    columnOrder: ['name', 'price'],
    sorts: [{ key: 'name', dir: 'asc' }],
    filters: { tags: ['RPG'] },
    excludeFilters: { tags: ['Horror'] },
    filterModes: { tags: 'and' },
    rangeFilters: { price: { min: '1', max: '' } },
    groupBy: ['tags'],
    collapsedGroups: ['RPG'],
    page: 2,
    pageSize: 25,
    searchQuery: 'portal',
  };
  withLocation(`?tv=${encodeURIComponent(JSON.stringify(view))}`, () => {
    const table = fakeTable();
    assert.equal(restoreFor(table), true);
    assert.deepEqual(table.getViewState(), view);
  });
});

test('layoutDraft restore: no param at all falls back to whatever is already stored', () => {
  withLocation('', () => {
    const { setPref } = require('../public/prefs.ts');
    setPref('libraryView', { pageSize: 10 });
    const table = fakeTable();
    restoreFor(table);
    assert.deepEqual(table.getViewState(), { pageSize: 10 });
  });
});

test("layoutDraft: reset is a change over the stored layout, and leaves a shared link's", () => {
  withLocation('?tv=%7B%22pageSize%22%3A50%7D', () => {
    const { getPref, setPref } = require('../public/prefs.ts');
    setPref('libraryView', { pageSize: 25 });
    const table = fakeTable();
    const layout = layoutDraft(table, 'libraryView', prefViewStore('libraryView'));
    layout.restore();
    assert.equal(layout.viewingShared(), true);
    layout.reset();
    assert.deepEqual(table.getViewState(), {});
    assert.equal(layout.viewingShared(), false);
    assert.deepEqual(layout.changes(), ['Page size']);
    assert.deepEqual(getPref('libraryView'), { pageSize: 25 });
  });
});

// ── layoutDraft: a change stays a draft until Save or Discard ───────────────────────────────

// Whether a shared view applied.
const restoreFor = (table) => {
  const layout = layoutDraft(table, 'libraryView', prefViewStore('libraryView'));
  layout.restore();
  return layout.viewingShared();
};

test('layoutDraft: a change goes to the draft, not the stored layout, and says what differs', () => {
  withLocation('', () => {
    const { getPref, setPref } = require('../public/prefs.ts');
    setPref('libraryView', { pageSize: 10 });
    const table = fakeTable();
    const layout = layoutDraft(table, 'libraryView', prefViewStore('libraryView'));
    layout.restore();
    assert.deepEqual(layout.changes(), []);
    table.setViewState({ pageSize: 25, sorts: [{ key: 'name', dir: 'asc' }] });
    layout.store.save(table.getViewState());
    assert.deepEqual(layout.changes(), ['Sort', 'Page size']);
    assert.deepEqual(getPref('libraryView'), { pageSize: 10 });
    // A reload in the same tab finds the draft.
    const again = fakeTable();
    layoutDraft(again, 'libraryView', prefViewStore('libraryView')).restore();
    assert.deepEqual(again.getViewState(), { pageSize: 25, sorts: [{ key: 'name', dir: 'asc' }] });
  });
});

test('layoutDraft: Save stores the layout without page or search; Discard goes back to it', () => {
  withLocation('', () => {
    const { getPref } = require('../public/prefs.ts');
    const table = fakeTable();
    const layout = layoutDraft(table, 'libraryView', prefViewStore('libraryView'));
    layout.restore();
    table.setViewState({ pageSize: 25, page: 3, searchQuery: 'hades' });
    layout.store.save(table.getViewState());
    layout.save();
    assert.deepEqual(getPref('libraryView'), { pageSize: 25 });
    assert.deepEqual(layout.changes(), []);
    table.setViewState({ pageSize: 100 });
    layout.store.save(table.getViewState());
    layout.discard();
    assert.deepEqual(table.getViewState(), { pageSize: 25 });
    assert.deepEqual(layout.changes(), []);
  });
});

test('layoutDraft: compares against the stored layout as the table applies it, temporary columns aside', () => {
  withLocation('', () => {
    const { setPref } = require('../public/prefs.ts');
    setPref('libraryView', { pageSize: 25, visibleCols: ['name', 'gone'] });
    // A table that resolves away a column it doesn't have.
    let state = {};
    const table = {
      setViewState: (v) => {
        state = { ...v, ...(v.visibleCols && { visibleCols: v.visibleCols.filter((c) => c !== 'gone') }) };
      },
      getViewState: () => state,
    };
    const layout = layoutDraft(table, 'libraryView', prefViewStore('libraryView'), { cols: ['similarity'] });
    layout.restore();
    assert.deepEqual(layout.changes(), []);
    table.setViewState({ ...state, sorts: [{ key: 'similarity', dir: 'desc' }], visibleCols: ['similarity', 'name'] });
    assert.deepEqual(layout.changes(), []);
  });
});

test('layoutDraft: a temporary column moved beside Name is no change, and never saved', () => {
  withLocation('', () => {
    const { getPref, setPref } = require('../public/prefs.ts');
    const defaults = { columnOrder: ['name', 'rating', 'tags', 'tagMatch', 'note'] };
    const moved = ['name', 'tagMatch', 'rating', 'tags', 'note'];
    const table = fakeTable();
    const open = () => {
      const layout = layoutDraft(
        table,
        'libraryView',
        prefViewStore('libraryView'),
        { cols: ['tagMatch', 'similarity'] },
        defaults,
      );
      layout.restore();
      return layout;
    };
    let layout = open();
    table.setViewState({ columnOrder: moved });
    assert.deepEqual(layout.changes(), []);
    table.setViewState({ columnOrder: moved, pageSize: 25 });
    layout.save();
    assert.deepEqual(getPref('libraryView'), { pageSize: 25 });
    // Nor written to the tab's draft, which another mode of the comparison, with other columns, shares.
    table.setViewState({ columnOrder: moved, pageSize: 50 });
    layout.store.save(table.getViewState());
    assert.deepEqual(layout.store.load(), { pageSize: 50 });
    layout.discard();
    // Over an order of the user's own, it stays theirs.
    setPref('libraryView', { columnOrder: ['rating', 'name', 'tags', 'note'] });
    layout = open();
    table.setViewState({ columnOrder: ['rating', 'name', 'tagMatch', 'tags', 'note'] });
    assert.deepEqual(layout.changes(), []);
    layout.save();
    assert.deepEqual(getPref('libraryView').columnOrder, ['rating', 'name', 'tags', 'note']);
    // Another column moved is a change.
    table.setViewState({ columnOrder: ['name', 'tagMatch', 'rating', 'tags', 'note'] });
    assert.deepEqual(layout.changes(), ['Column order']);
  });
});

test('layoutDraft: the draft of a sorted temporary column over the default columns leaves them to the table', () => {
  withLocation('', () => {
    const temporary = { cols: ['tagMatch'] };
    const defaults = { visibleCols: ['name', 'genres'] };
    const draftOf = (view) => {
      const layout = layoutDraft(fakeTable(), 'compareView', prefViewStore('compareView'), temporary, defaults);
      layout.store.save({ filters: { tags: ['Co-op'] }, ...view });
      return layout.store.load().visibleCols;
    };
    const sorts = [{ key: 'tagMatch', dir: 'desc' }];
    assert.equal(draftOf({ sorts, visibleCols: ['name', 'genres', 'tagMatch'] }), undefined);
    // Shown by hand, or beside columns of the user's own, nothing would bring it back.
    assert.deepEqual(draftOf({ visibleCols: ['name', 'genres', 'tagMatch'] }), ['name', 'genres', 'tagMatch']);
    assert.deepEqual(draftOf({ sorts, visibleCols: ['name', 'tagMatch'] }), ['name', 'tagMatch']);
  });
});

// A bound draft over a reactive table, `elsewhere` writing its stored layout as another tab does.
function withBound(search, stored, fn) {
  return withLocation(search, async () => {
    const { createSignal } = await import('solid-js'); // the instance the module under test uses
    const { onStorage, _resetPrefsState } = require('../public/prefs.ts');
    const KEY = 'steam.isonoe.net:prefs';
    const elsewhere = (view) => {
      const oldValue = localStorage.getItem(KEY);
      const newValue = JSON.stringify({ schemaVersion: 3, libraryView: { value: view, updatedAt: Date.now() } });
      localStorage.setItem(KEY, newValue);
      onStorage({ key: KEY, oldValue, newValue, storageArea: localStorage });
    };
    _resetPrefsState();
    elsewhere(stored);
    const [getViewState, set] = createSignal({});
    let applied = 0;
    const table = { getViewState, setViewState: (v) => (applied++, set(v)) };
    const layout = layoutDraft(table, 'libraryView', prefViewStore('libraryView'));
    layout.restore();
    const count = () => applied;
    const bind = (follow) => layout.bind(follow);
    return fn({ table, layout, elsewhere, bind, count });
  });
}
const BY_NAME = { sorts: [{ key: 'name', dir: 'asc' }] };
const BY_RATING = { sorts: [{ key: 'rating', dir: 'desc' }] };

test('layoutDraft follow: an unedited table takes a layout saved elsewhere, its page and search kept', async () => {
  await withBound('', BY_NAME, ({ table, layout, elsewhere, bind }) => {
    const dispose = bind();
    table.setViewState({ ...BY_NAME, page: 2, searchQuery: 'x' });
    elsewhere(BY_RATING);
    assert.deepEqual(table.getViewState(), { ...BY_RATING, page: 2, searchQuery: 'x' });
    assert.deepEqual(layout.changes(), []);
    assert.equal(layout.savedElsewhere(), false);
    dispose();
    elsewhere(BY_NAME);
    assert.deepEqual(table.getViewState().sorts, BY_RATING.sorts, 'nothing once disposed');
  });
});

test('layoutDraft follow: an edited table keeps its own layout, compared with the new one, until Save or Discard', async () => {
  await withBound('', {}, ({ table, layout, elsewhere, bind }) => {
    const dispose = bind();
    table.setViewState(BY_NAME);
    elsewhere({ pageSize: 25 });
    assert.deepEqual(table.getViewState(), BY_NAME);
    assert.deepEqual(layout.changes(), ['Sort', 'Page size']);
    assert.equal(layout.savedElsewhere(), true);
    layout.discard();
    assert.deepEqual(table.getViewState(), { pageSize: 25 });
    assert.equal(layout.savedElsewhere(), false);

    table.setViewState(BY_NAME);
    elsewhere(BY_RATING);
    layout.save();
    assert.equal(layout.savedElsewhere(), false);
    assert.deepEqual(prefViewStore('libraryView').load(), BY_NAME);
    dispose();
  });
});

test('layoutDraft follow: the warning outlives a table rebuilt, not the changes it is about', async () => {
  await withBound('', {}, ({ table, layout, elsewhere, bind }) => {
    let dispose = bind();
    table.setViewState(BY_NAME);
    elsewhere(BY_RATING);
    dispose();
    const again = layoutDraft(table, 'libraryView', prefViewStore('libraryView'));
    again.restore();
    dispose = again.bind();
    assert.deepEqual(table.getViewState(), BY_NAME);
    assert.equal(again.savedElsewhere(), true);
    table.setViewState(BY_RATING); // undone by hand
    table.setViewState({ pageSize: 25 });
    assert.equal(again.savedElsewhere(), false);
    dispose();
  });
});

test('layoutDraft follow: the same layout saved elsewhere ends the unsaved state', async () => {
  await withBound('', {}, ({ table, layout, elsewhere, bind }) => {
    const dispose = bind();
    table.setViewState(BY_NAME);
    elsewhere(BY_NAME);
    assert.deepEqual(layout.changes(), []);
    assert.equal(layout.savedElsewhere(), false);
    dispose();
  });
});

test("layoutDraft follow: a shared link's layout stays, and going back lands on the new one, unchanged", async () => {
  await withBound(`?tv=${encodeURIComponent(JSON.stringify(BY_NAME))}`, {}, ({ table, layout, elsewhere, bind }) => {
    const dispose = bind();
    elsewhere(BY_RATING);
    assert.deepEqual(table.getViewState(), BY_NAME);
    assert.equal(layout.viewingShared(), true);
    layout.discardShared();
    assert.deepEqual(table.getViewState(), BY_RATING);
    assert.deepEqual(layout.changes(), []);
    table.setViewState(BY_NAME);
    assert.equal(layout.savedElsewhere(), false, 'these changes began from the new one');
    dispose();
  });
});

test("layoutDraft follow: this tab's own Save, refused or not, is no change from elsewhere", async () => {
  await withBound('', {}, ({ table, layout, bind, count }) => {
    let followed = 0;
    const dispose = bind(() => followed++);
    table.setViewState(BY_NAME);
    const before = count();
    layout.save();
    const write = localStorage.setItem;
    localStorage.setItem = () => {
      throw new DOMException('full', 'QuotaExceededError');
    };
    layout.save();
    table.setViewState(BY_RATING);
    layout.save();
    localStorage.setItem = write;
    assert.equal(followed, 0);
    assert.equal(count(), before + 1);
    dispose();
  });
});

test('layoutDraft follow: one declined is offered again at the next change', async () => {
  await withBound('', {}, ({ table, elsewhere, bind }) => {
    let accept = false;
    const dispose = bind((apply) => accept && apply());
    elsewhere(BY_NAME);
    assert.deepEqual(table.getViewState(), {});
    accept = true;
    elsewhere(BY_RATING);
    assert.deepEqual(table.getViewState(), BY_RATING);
    dispose();
  });
});

test('layoutDraft: hasOwn is a stored layout or a draft, not a page, a search or a temporary range', () => {
  const hasOwn = (stored, draft) =>
    withLocation('?tv=%7B%22pageSize%22%3A25%7D', () => {
      const { setPref } = require('../public/prefs.ts');
      if (stored) setPref('libraryView', stored);
      if (draft) sessionStorage.setItem('steam.isonoe.net:layout-draft:libraryView', JSON.stringify(draft));
      const temporary = { ranges: ['tierPrice'] };
      const layout = layoutDraft(fakeTable(), 'libraryView', prefViewStore('libraryView'), temporary);
      layout.restore();
      return layout.hasOwn();
    });
  assert.equal(hasOwn(), false);
  assert.equal(hasOwn({}), false);
  assert.equal(hasOwn({ rangeFilters: { tierPrice: { min: '', max: '12' } } }), false);
  assert.equal(hasOwn(undefined, { page: 2, searchQuery: 'portal' }), false);
  assert.equal(hasOwn({ pageSize: 10 }), true);
  assert.equal(hasOwn(undefined, { pageSize: 10 }), true);
});

test("layoutDraft: columnOrder is the shared link's until I go back to my own", () => {
  const theirs = ['tags', 'name', 'rating'];
  const mine = ['rating', 'name', 'tags'];
  withLocation(`?tv=${encodeURIComponent(JSON.stringify({ columnOrder: theirs }))}`, () => {
    const { setPref } = require('../public/prefs.ts');
    setPref('libraryView', { columnOrder: mine });
    const layout = layoutDraft(fakeTable(), 'libraryView', prefViewStore('libraryView'));
    layout.restore();
    assert.deepEqual(layout.columnOrder(), theirs);
    layout.discardShared();
    assert.deepEqual(layout.columnOrder(), mine);
  });
});

test('layoutDraft: Discard keeps the search and page, which were never part of the change', () => {
  withLocation('', () => {
    const table = fakeTable();
    const layout = layoutDraft(table, 'libraryView', prefViewStore('libraryView'));
    layout.restore();
    table.setViewState({ pageSize: 25, page: 2, searchQuery: 'portal' });
    layout.discard();
    assert.deepEqual(table.getViewState(), { page: 2, searchQuery: 'portal' });
  });
});

test('layoutDraft: a sort holding only a temporary column is the default sort, not a change', () => {
  withLocation('', () => {
    const table = fakeTable();
    const layout = layoutDraft(
      table,
      'libraryView',
      prefViewStore('libraryView'),
      { cols: ['similarity'] },
      {
        sorts: [{ key: 'rating', dir: 'desc' }],
      },
    );
    layout.restore();
    table.setViewState({ sorts: [{ key: 'similarity', dir: 'desc' }] });
    assert.deepEqual(layout.changes(), []);
  });
});

test("layoutDraft: a temporary column's sort beside the default grouping's is the default sort, not a change", () => {
  withLocation('', () => {
    const table = fakeTable();
    const group = { key: 'membership', dir: 'asc' };
    const temporary = { cols: ['tagMatch'] };
    const defaults = { groupBy: ['membership'], sorts: [group, { key: 'rating', dir: 'desc' }] };
    const layout = layoutDraft(table, 'compareView', prefViewStore('compareView'), temporary, defaults);
    layout.restore();
    const tagMatch = { key: 'tagMatch', dir: 'desc' };
    table.setViewState({ sorts: [group, tagMatch] }); // its header clicked
    assert.deepEqual(layout.changes(), []);
    table.setViewState({ sorts: [{ ...group, dir: 'desc' }, tagMatch] });
    assert.deepEqual(layout.changes(), ['Sort']);
    table.setViewState({ sorts: [group] }); // the rating sort removed by hand
    assert.deepEqual(layout.changes(), ['Sort']);
  });
});

test('layoutDraft: a temporary range is no change, never saved, and dropped from a stored layout', () => {
  withLocation('', () => {
    const { setPref, getPref } = require('../public/prefs.ts');
    // Saved before the range was temporary: it isn't restored.
    setPref('libraryView', { pageSize: 25, rangeFilters: { tierPrice: { min: '', max: '12' } } });
    const table = fakeTable();
    const layout = layoutDraft(table, 'libraryView', prefViewStore('libraryView'), { ranges: ['tierPrice'] });
    layout.restore();
    assert.deepEqual(table.getViewState().rangeFilters ?? {}, {});
    table.setViewState({ ...table.getViewState(), rangeFilters: { tierPrice: { min: '', max: '5' } } });
    assert.deepEqual(layout.changes(), []);
    // Sorting on the same column is still layout.
    table.setViewState({ ...table.getViewState(), sorts: [{ key: 'tierPrice', dir: 'asc' }] });
    assert.notDeepEqual(layout.changes(), []);
    // The tab's draft, which every bundle shares, doesn't carry it either.
    layout.store.save(table.getViewState());
    assert.deepEqual(layout.store.load().rangeFilters ?? {}, {});
    layout.save();
    assert.deepEqual(getPref('libraryView').rangeFilters ?? {}, {});
    assert.deepEqual(getPref('libraryView').sorts, [{ key: 'tierPrice', dir: 'asc' }]);
  });
});

test("layoutDraft: a temporary filter (the New tile's) is no change, never saved, and dropped from a stored layout", () => {
  withLocation('', () => {
    const { setPref, getPref } = require('../public/prefs.ts');
    setPref('libraryView', { pageSize: 25, filters: { arrivalNew: ['New'], genres: ['RPG'] } });
    const table = fakeTable();
    const layout = layoutDraft(table, 'libraryView', prefViewStore('libraryView'), { filters: ['arrivalNew'] });
    layout.restore();
    assert.deepEqual(table.getViewState().filters, { genres: ['RPG'] });
    table.setViewState({ ...table.getViewState(), filters: { genres: ['RPG'], arrivalNew: ['New'] } });
    assert.deepEqual(layout.changes(), []);
    layout.store.save(table.getViewState());
    assert.deepEqual(layout.store.load().filters, { genres: ['RPG'] });
    layout.save();
    assert.deepEqual(getPref('libraryView').filters, { genres: ['RPG'] });
  });
});

test('layoutDraft: a column a control shows for a while is no change, even when it makes the visible columns the default', () => {
  withLocation('', () => {
    const { setPref, getPref } = require('../public/prefs.ts');
    const defaults = { visibleCols: ['name', 'hltbAll', 'genres'] };
    setPref('libraryView', { visibleCols: ['name', 'genres'] });
    const table = fakeTable();
    let shown = [];
    const temporary = { filters: ['failedLookup'], shown: () => shown };
    const layout = layoutDraft(table, 'libraryView', prefViewStore('libraryView'), temporary, defaults);
    layout.restore();
    shown = ['hltbAll'];
    // As the table reports it: the default visible columns are left out.
    table.setViewState({ filters: { failedLookup: ['details'] } });
    assert.deepEqual(layout.changes(), []);
    layout.store.save(table.getViewState());
    assert.deepEqual(layout.store.load().visibleCols, ['name', 'genres']);
    layout.save();
    assert.deepEqual(getPref('libraryView').visibleCols, ['name', 'genres']);
  });
});

test('shareTableView: copies a link with the view snapshotted into the param, without touching the live URL', async () => {
  const originalNavDesc = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  try {
    await withLocation('', async () => {
      const table = fakeTable({ pageSize: 25 });
      let copied = null;
      const stubNav = {
        clipboard: {
          writeText: async (text) => {
            copied = text;
          },
        },
      };
      Object.defineProperty(globalThis, 'navigator', { value: stubNav, configurable: true });
      const btn = {
        textContent: 'Share layout',
        childNodes: [],
        replaceChildren() {},
        classList: { add() {}, remove() {} },
      };
      shareTableView(table, btn);
      await Promise.resolve();
      await Promise.resolve(); // let writeText()'s .then() microtask run
      assert.match(copied, /\?tv=%7B%22pageSize%22%3A25%7D/);
      assert.equal(location.search, '', 'live URL left untouched');
    });
  } finally {
    if (originalNavDesc) Object.defineProperty(globalThis, 'navigator', originalNavDesc);
  }
});

test('shareTableView: an unchanged view sends no param, so the link opens on the defaults', async () => {
  const originalNavDesc = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  try {
    await withLocation('?q=x', async () => {
      let copied = null;
      const stubNav = { clipboard: { writeText: async (text) => (copied = text) } };
      Object.defineProperty(globalThis, 'navigator', { value: stubNav, configurable: true });
      shareTableView(fakeTable({}), {
        textContent: 'Share layout',
        childNodes: [],
        replaceChildren() {},
        classList: { add() {}, remove() {} },
      });
      await Promise.resolve();
      await Promise.resolve();
      assert.equal(new URL(copied).searchParams.has('tv'), false);
      assert.equal(new URL(copied).searchParams.get('q'), 'x');
    });
  } finally {
    if (originalNavDesc) Object.defineProperty(globalThis, 'navigator', originalNavDesc);
  }
});

test('shareTableView: adds extra params, but never over one the URL already sets', async () => {
  const originalNavDesc = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  try {
    let copied = null;
    const stubNav = {
      clipboard: {
        writeText: async (text) => {
          copied = text;
        },
      },
    };
    Object.defineProperty(globalThis, 'navigator', { value: stubNav, configurable: true });
    const share = async (search) => {
      await withLocation(search, async () => {
        shareTableView(
          fakeTable({}),
          { textContent: 'Share layout', childNodes: [], replaceChildren() {}, classList: { add() {}, remove() {} } },
          { u: 'alice' },
        );
        await Promise.resolve();
        await Promise.resolve();
      });
      return new URL(copied).searchParams.getAll('u');
    };
    assert.deepEqual(await share(''), ['alice']);
    assert.deepEqual(await share('?u=bob'), ['bob'], 'a shared link keeps the account it names');
  } finally {
    if (originalNavDesc) Object.defineProperty(globalThis, 'navigator', originalNavDesc);
  }
});

test('shareTableView: drops the params the recipient has no use for', async () => {
  const originalNavDesc = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  try {
    await withLocation('?u=alice&view=abc', async () => {
      let copied = null;
      const stubNav = { clipboard: { writeText: async (text) => (copied = text) } };
      Object.defineProperty(globalThis, 'navigator', { value: stubNav, configurable: true });
      shareTableView(
        fakeTable({}),
        { textContent: 'Share layout', childNodes: [], replaceChildren() {}, classList: { add() {}, remove() {} } },
        {},
        ['view'],
      );
      await Promise.resolve();
      await Promise.resolve();
      const params = new URL(copied).searchParams;
      assert.equal(params.has('view'), false);
      assert.equal(params.get('u'), 'alice');
      assert.equal(location.search, '?u=alice&view=abc', 'live URL left untouched');
    });
  } finally {
    if (originalNavDesc) Object.defineProperty(globalThis, 'navigator', originalNavDesc);
  }
});

test("shareTableView: drops a pressed control's filter and shown column, but keeps a bundle's pressed tier", async () => {
  const originalNavDesc = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  try {
    await withLocation('', async () => {
      let copied = null;
      const stubNav = { clipboard: { writeText: async (text) => (copied = text) } };
      Object.defineProperty(globalThis, 'navigator', { value: stubNav, configurable: true });
      const table = fakeTable({
        filters: { failedLookup: ['details'] },
        rangeFilters: { tierPrice: { min: 5, max: 5 } },
        visibleCols: ['name', 'hltbAll'],
      });
      const temporary = { ranges: ['tierPrice'], filters: ['failedLookup'], shown: () => ['hltbAll'] };
      const btn = {
        textContent: 'Share layout',
        childNodes: [],
        replaceChildren() {},
        classList: { add() {}, remove() {} },
      };
      let shown = null;
      btn.replaceChildren = (label) => (shown ??= label);
      shareTableView(table, btn, {}, [], temporary, {}, { copied: 'Copied, without Show only these' });
      await Promise.resolve();
      await Promise.resolve();
      const view = JSON.parse(new URL(copied).searchParams.get('tv'));
      assert.deepEqual(view, { rangeFilters: { tierPrice: { min: 5, max: 5 } }, visibleCols: ['name'] });
      assert.equal(shown, 'Copied, without Show only these'); // the caller's note on what the link leaves out
    });
  } finally {
    if (originalNavDesc) Object.defineProperty(globalThis, 'navigator', originalNavDesc);
  }
});
