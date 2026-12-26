'use strict';

// An in-memory stand-in for the browser's localStorage, fresh per call.
function makeMemoryLocalStorage() {
  const store = new Map();
  return {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => store.set(k, String(v)),
    removeItem: (k) => store.delete(k),
    key: (i) => [...store.keys()][i] ?? null,
    get length() {
      return store.size;
    },
  };
}

// The values `key` (a pref) is given while `run` runs, one per write that changes it.
function prefWrites(key, run) {
  const { PREFS_STORAGE_KEY } = require('../public/prefs.ts');
  const { setItem, getItem } = global.localStorage;
  const read = (raw) => JSON.stringify(JSON.parse(raw ?? '{}')[key]?.value);
  const writes = [];
  global.localStorage.setItem = (k, v) => {
    if (k === PREFS_STORAGE_KEY && read(v) !== read(getItem(k))) writes.push(JSON.parse(read(v)));
    setItem(k, v);
  };
  run();
  global.localStorage.setItem = setItem;
  return writes;
}

module.exports = { makeMemoryLocalStorage, prefWrites };
