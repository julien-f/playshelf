'use strict';

// Several people on one browser: whose prefs the blob holds, through sign-ins, reloads, other tabs and refused writes.
const { test, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const { makeMemoryLocalStorage } = require('./memoryStorage.js');
const { withFetch } = require('./withFetch.js');

const prefs = require('../public/prefs.ts');
const auth = require('../public/authStore.ts');
const owner = require('../public/prefsOwner.ts');
const notes = require('../public/gameNotes.ts');

const A = '76561198000000501';
const B = '76561198000000502';
const FRIEND = '76561198000000509';
const BLOB = 'steam.isonoe.net:prefs';
const aside = (who) => `steam.isonoe.net:prefs-aside:${who}`;
const RANKING = 'ranking:0b7e6c1a-3f2d-4e5a-9b8c-1d2e3f4a5b6c';
const slot = (...members) => ({ id: members.join('+'), members, rawInputs: members });
const list = (id) => ({ id, name: id, kind: 'manual', appids: [1], parentId: null, order: 0 });

// The server: one account's prefs per steamid, `session` the cookie's; `me` and `held` delay its answers.
let server;
let reloads;
let time;
beforeEach((t) => {
  time = 1000;
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: time });
  t.mock.method(console, 'warn', () => {});
  global.localStorage = makeMemoryLocalStorage();
  global.window = { dispatchEvent: () => {} };
  global.location = { reload: () => reloads++ };
  global.document = { createElement: () => ({ setAttribute() {}, style: {} }), body: { append() {} } };
  t.after(() => {
    prefs.setSignedInSteamid(null);
    delete global.window;
    delete global.location;
    delete global.document;
  });
  prefs._resetPrefsState();
  server = { session: null, prefs: { [A]: {}, [B]: {} }, writes: [], status: null };
  withFetch(t, async (url, opts = {}) => {
    const reply = (status, body = {}) => ({ ok: status < 300, status, json: async () => body });
    if (url === '/api/me' && !opts.method) {
      const { session } = server;
      const answer = { steamid: session, prefs: session && structuredClone(server.prefs[session]) };
      await server.me;
      return reply(200, answer);
    }
    if (url === '/auth/logout') server.session = null;
    if (url.startsWith('/api/me/prefs/')) {
      const key = decodeURIComponent(url.slice('/api/me/prefs/'.length));
      const { value, updatedAt, steamid } = JSON.parse(opts.body);
      server.writes.push({ as: steamid, key });
      await server.held;
      if (server.status) return reply(server.status);
      if (!server.session) return reply(401);
      if (steamid !== server.session) return reply(403);
      server.prefs[steamid][key] = { value, updatedAt };
    }
    if (url === '/api/common-games') {
      if (server.resolveFails) return reply(502, { error: 'down' });
      const { members } = JSON.parse(opts.body);
      const players = members.map((steamid) => ({ steamid, personaname: steamid, profileurl: '' }));
      return reply(200, { games: [], players, playtime: {}, lastPlayed: {} });
    }
    return reply(200, { items: [] });
  });
});

const settle = () => new Promise((resolve) => setImmediate(resolve));
const tick = (t, ms = 1000) => t.mock.timers.setTime((time += ms));
// What a page load does; `load` follows the reloads it asks for.
async function loadOnce(session = server.session) {
  server.session = session;
  reloads = 0;
  prefs._resetPrefsState();
  await auth.initAuth();
}
async function load(session) {
  let count = 0;
  do {
    await loadOnce(session);
    assert.ok(++count < 5, 'reloads forever');
  } while (reloads);
  return count;
}
const listIds = (value) => (value ?? []).map((l) => l.id);
const localLists = () => listIds(prefs.getPref('lists'));
const serverLists = (who) => listIds(server.prefs[who].lists?.value);
const refuse = (matches) => {
  const { setItem } = localStorage;
  localStorage.setItem = (key, value) => {
    if (matches(key)) throw new DOMException('full', 'QuotaExceededError');
    setItem(key, value);
  };
  return () => (localStorage.setItem = setItem);
};

// A signs in with a list and a region, then out.
async function aWasHere(t) {
  await load(A);
  prefs.setPref('lists', [list('a1')]);
  prefs.setPref('region', 'FR');
  await auth.signOut();
  tick(t);
}

test("B gets, sends and reloads into nothing of A's, whose prefs wait with their dates", async (t) => {
  await aWasHere(t);
  const before = prefs.getAllPrefEntries();
  server.writes = [];

  await loadOnce(B);
  assert.equal(reloads, 1);
  assert.deepEqual(server.writes, [], 'nothing sent before the reload');
  assert.equal(auth.lastSignedInSteamid(), B);

  await load(B);
  assert.deepEqual(localLists(), []);
  assert.equal(prefs.getPref('region'), undefined);
  assert.ok(!server.writes.some((w) => w.key === 'lists' || w.key === 'region'));
  assert.deepEqual(JSON.parse(localStorage.getItem(aside(A))).lists, before.lists);
  assert.equal(owner.getAsideNotice(), 'returning');

  await auth.signOut();
  await load(A);
  assert.equal(owner.getAsideNotice(), null, 'B had no list to set aside');
});

test("A's prefs come back: edits made after their sign-out beat an older server value, and lose to a newer one", async (t) => {
  await aWasHere(t);
  prefs.setPref('lists', [list('a1'), list('a2')]); // signed out
  prefs.setPref('region', 'DE');
  await load(B);
  prefs.setPref('lists', [list('b1')]);
  await auth.signOut();
  tick(t);
  server.prefs[A].region = { value: 'GB', updatedAt: time }; // from another device

  await load(A);
  assert.deepEqual(localLists(), ['a1', 'a2']);
  assert.deepEqual(serverLists(A), ['a1', 'a2']);
  assert.equal(prefs.getPref('region'), 'GB');
  assert.equal(localStorage.getItem(aside(A)), null);
  assert.deepEqual(serverLists(B), ['b1']);
  assert.deepEqual(listIds(JSON.parse(localStorage.getItem(aside(B))).lists.value), ['b1']);
});

test('B signing in after A deleted their synced copy still gets nothing, and A finds it all', async (t) => {
  await load(A);
  prefs.setPref('lists', [list('a1')]);
  assert.equal(await auth.deleteSyncedData(), null);
  server.prefs[A] = {};
  await load(B);
  assert.deepEqual(localLists(), []);
  await auth.signOut();
  await load(A);
  assert.deepEqual(localLists(), ['a1']);
  assert.deepEqual(serverLists(A), ['a1']);
});

test('prefs made before any sign-in join the account: lists, folders, rankings and what lists read are added', async (t) => {
  prefs.setPref('lists', [list('mine'), list('both')]);
  prefs.setPref('folders', [{ id: 'f1' }]);
  prefs.setPref(RANKING, { order: [1] });
  prefs.setPref('bundleSnapshots', { b1: { title: 'Mine' }, b2: { title: 'Mine' } });
  prefs.setPref('gameStatuses', { 1: 'f', 2: 'f' });
  prefs.setPref('region', 'FR');
  prefs.setPref('recentAccounts', [slot(FRIEND)]);
  server.prefs[A] = {
    recentAccounts: { value: [slot(B)], updatedAt: 10 },
    lists: { value: [list('theirs'), { ...list('both'), name: 'Theirs' }], updatedAt: 9000 }, // another clock, ahead
    folders: { value: [{ id: 'f2' }], updatedAt: 10 },
    bundleSnapshots: { value: { b2: { title: 'Theirs' } }, updatedAt: 10 },
    gameStatuses: { value: { 2: 'a' }, updatedAt: 10 },
    region: { value: 'GB', updatedAt: 10 },
  };
  await load(A);
  assert.deepEqual(serverLists(A), ['theirs', 'both', 'mine']);
  assert.equal(server.prefs[A].lists.value[1].name, 'Theirs');
  assert.deepEqual(listIds(server.prefs[A].folders.value), ['f2', 'f1']);
  assert.deepEqual(server.prefs[A][RANKING].value, { order: [1] });
  assert.deepEqual(server.prefs[A].bundleSnapshots.value, { b1: { title: 'Mine' }, b2: { title: 'Theirs' } });
  assert.deepEqual(server.prefs[A].gameStatuses.value, { 1: 'f', 2: 'a' });
  const recents = listIds(server.prefs[A].recentAccounts.value);
  assert.ok(recents.includes(B) && recents.includes(FRIEND));
  assert.equal(prefs.getPref('region'), 'GB', "anything else is the account's");
  assert.equal(owner.getAsideNotice(), null);

  await auth.signOut();
  await load(B);
  assert.deepEqual(localLists(), [], 'given once');
});

// A browser from before owners were recorded.
const legacy = (t, { signedInAs, synced = [] }) => {
  prefs.setPref('lists', [list('old')]);
  if (signedInAs) localStorage.setItem('steam.isonoe.net:signed-in-as', signedInAs);
  for (const who of synced) localStorage.setItem(`steam.isonoe.net:prefs-synced:${who}`, '1');
  tick(t);
};

for (const [name, browser] of Object.entries({
  'the account last signed in': { signedInAs: A, synced: [A, B] },
  'the only one that synced': { synced: [A] },
}))
  test(`an existing browser's prefs belong to ${name}`, async (t) => {
    legacy(t, browser);
    await load(null);
    auth.dismissSessionExpired(); // forgets who it was
    await load(B);
    assert.deepEqual(localLists(), []);
    await load(A);
    assert.deepEqual(localLists(), ['old']);
  });

test('an existing browser several accounts had synced on: set aside for good, nothing sent, one warning', async (t) => {
  legacy(t, { synced: [A, B] });
  assert.equal(owner.isOwnerUnknown(), true);
  await load(A);
  assert.deepEqual(localLists(), []);
  assert.deepEqual(serverLists(A), []);
  assert.deepEqual(listIds(JSON.parse(localStorage.getItem(aside('unknown'))).lists.value), ['old']);
  assert.equal(owner.getAsideNotice(), 'unknown');
  const warned = console.warn.mock.calls.filter((c) => /^\[auth\] several/.test(c.arguments[0]));
  assert.equal(warned.length, 1);
});

for (const [step, matches] of [
  ['the copy set aside', (key) => key === aside(A)],
  ['the swap', (key) => key === BLOB],
])
  test(`storage refusing ${step}: nothing merged, sent or claimed, and the next load does it all`, async (t) => {
    await aWasHere(t);
    localStorage.removeItem('steam.isonoe.net:signed-in-as');
    server.prefs[B] = { lists: { value: [list('b1')], updatedAt: 10 } };
    const blob = JSON.parse(localStorage.getItem(BLOB));
    localStorage.setItem(
      BLOB,
      JSON.stringify({ ...blob, 'note:620': { value: { text: 'n', name: 'P' }, updatedAt: 5 } }),
    );
    const before = localStorage.getItem(BLOB);
    server.writes = [];
    const allow = refuse(matches);

    await loadOnce(B);
    assert.equal(localStorage.getItem(BLOB), before);
    assert.equal(reloads, 0);
    assert.deepEqual(server.writes, []);
    assert.equal(auth.getAuthUser(), null);
    assert.equal(auth.isSignedOut(), false);
    assert.equal(prefs.prefsWriteFailed(), true);

    allow();
    await load(B);
    assert.deepEqual(localLists(), ['b1']);
    assert.equal(server.prefs[B][`note:${B}:620`].value.text, 'n');
    assert.deepEqual(listIds(JSON.parse(localStorage.getItem(aside(A))).lists.value), ['a1']);
  });

test('stopped between the copy and the swap, then replayed: the copy only grows', async (t) => {
  await aWasHere(t);
  // Richer than the blob on one key, older on the other.
  localStorage.setItem(
    aside(A),
    JSON.stringify({ [RANKING]: { value: { order: [2] }, updatedAt: 1 }, lists: { value: [], updatedAt: 1 } }),
  );
  await load(B);
  const copy = JSON.parse(localStorage.getItem(aside(A)));
  assert.deepEqual(listIds(copy.lists.value), ['a1']);
  assert.deepEqual(copy[RANKING].value, { order: [2] });
  assert.equal(copy.region.value, 'FR');
});

test('stopped before the returned copy was removed: a later edit wins over it, then it goes', async (t) => {
  await aWasHere(t);
  await load(B);
  const copy = localStorage.getItem(aside(A));
  await load(A);
  localStorage.setItem(aside(A), copy);
  prefs.setPref('lists', [list('a1'), list('later')]);
  await load(A);
  assert.deepEqual(localLists(), ['a1', 'later']);
  assert.equal(localStorage.getItem(aside(A)), null);
});

test('a leftover copy as old as the stored value loses to it', async (t) => {
  await aWasHere(t);
  const { region } = prefs.getAllPrefEntries();
  localStorage.setItem(aside(A), JSON.stringify({ region: { ...region, value: 'copy' } }));
  await load(A);
  assert.equal(prefs.getPref('region'), 'FR');
});

test('an edit is dated after the value it replaces, whatever this clock says', () => {
  prefs.replacePrefEntries({ region: { value: 'GB', updatedAt: 99_000 } });
  prefs.setPref('region', 'FR');
  assert.equal(prefs.getAllPrefEntries().region.updatedAt, 99_001);
});

test('an empty browser, and one whose other account had no list: no notice', async (t) => {
  assert.equal(await load(A), 1);
  prefs.setPref('region', 'FR');
  await auth.signOut();
  await load(B);
  assert.equal(owner.getAsideNotice(), null);
  assert.equal(prefs.getPref('region'), undefined);
});

// ── Another tab ──────────────────────────────────────────────────────────────

// Another tab signs `who` in: only storage changes, this page's state doesn't.
function otherTabSignsIn(who, entries = {}) {
  localStorage.setItem(
    BLOB,
    JSON.stringify({ schemaVersion: 3, prefsOwner: { value: who, updatedAt: time }, ...entries }),
  );
  localStorage.setItem('steam.isonoe.net:signed-in-as', who);
  server.session = who;
}

test("a tab left open as A writes and sends nothing once B's prefs are in, but still saves A's note", async (t) => {
  await load(A);
  prefs.setPref('lists', [list('a1')]); // its push waits
  const draftOwner = notes.noteOwner(620);
  server.writes = [];
  reloads = 0;
  otherTabSignsIn(B);
  const before = localStorage.getItem(BLOB);

  assert.equal(prefs.setPref('region', 'FR'), false);
  t.mock.timers.tick(120_000);
  prefs.flushPendingPushes();
  assert.equal(localStorage.getItem(BLOB), before);
  assert.equal(reloads, 1);
  assert.equal(prefs.prefsWriteFailed(), false);

  assert.equal(notes.setNote(620, 'draft', 'Portal 2', undefined, draftOwner), true);
  assert.ok(prefs.getAllPrefEntries()[`note:${A}:620`]);
  assert.deepEqual(server.writes, []);
});

test("a note opened in A's expired session stays A's once B signs in elsewhere", async () => {
  await load(A);
  await load(null);
  const draftOwner = notes.noteOwner(620);
  otherTabSignsIn(B);
  notes.setNote(620, 'draft', 'Portal 2', undefined, draftOwner);
  assert.deepEqual(
    Object.keys(prefs.getAllPrefEntries()).filter((key) => key.startsWith('note:')),
    [`note:${A}:620`],
  );
});

for (const [name, browser] of Object.entries({
  'last signed in as A': { signedInAs: A },
  'where several accounts had synced': { synced: [A, B] },
}))
  test(`a tab open on an existing browser ${name} is reloaded by B's sign-in elsewhere`, async (t) => {
    legacy(t, browser);
    await loadOnce(null);
    otherTabSignsIn(B);
    assert.equal(prefs.setPref('region', 'FR'), false);
    assert.equal(reloads, 1);
  });

test('a page the browser kept while someone else signed in reloads when Back shows it', async () => {
  await load(A);
  reloads = 0;
  otherTabSignsIn(B);
  prefs.onPageShow({ persisted: false });
  assert.equal(reloads, 0);
  prefs.onPageShow({ persisted: true });
  assert.equal(reloads, 1);
});

test("a stale tab still saves a note nobody owns, for the sign-in's claim to take", async () => {
  await load(A);
  await auth.signOut();
  notes.setNote(620, 'old', 'Portal 2');
  otherTabSignsIn(B, { 'note:620': { value: { text: 'old', name: 'Portal 2' }, updatedAt: time } });
  assert.equal(notes.noteOwner(620, null), null, 'not yet claimed: still the note the editor opened');
  assert.equal(notes.setNote(620, 'old, and more', 'Portal 2', undefined, null), true);
  assert.equal(prefs.getAllPrefEntries()['note:620'].value.text, 'old, and more');
  prefs.replacePrefEntries({ prefsOwner: { value: B, updatedAt: time } }); // claimed
  assert.equal(notes.noteOwner(620, null), B);
});

test("the storage event alone reloads a tab open as someone else, not one open before anyone's sign-in", async () => {
  const event = () => ({ key: BLOB, oldValue: null, newValue: localStorage.getItem(BLOB), storageArea: localStorage });
  prefs._resetPrefsState();
  reloads = 0;
  otherTabSignsIn(A);
  prefs.onStorage(event());
  assert.equal(reloads, 0);
  assert.equal(prefs.setPref('region', 'FR'), true);
  otherTabSignsIn(B);
  prefs.onStorage(event());
  prefs.onStorage(event());
  assert.equal(reloads, 1);
});

test("a first sign-in's page is that account's at once: someone else signing in while it sends reloads it", async () => {
  prefs._resetPrefsState();
  prefs.setPref('region', 'FR'); // only here, so it is sent
  server.session = A;
  reloads = 0;
  const send = global.fetch;
  const { promise: held, resolve: release } = Promise.withResolvers();
  let sending = false;
  global.fetch = async (url, opts) => {
    if (opts?.method === 'PUT') {
      sending = true;
      await held;
    }
    return send(url, opts);
  };
  const loaded = auth.initAuth();
  while (!sending) await settle();
  otherTabSignsIn(B, { lists: { value: [list('b1')], updatedAt: 1 } });
  const stored = localStorage.getItem(BLOB);
  prefs.onStorage({ key: BLOB, oldValue: null, newValue: stored, storageArea: localStorage });
  release();
  await loaded;
  assert.equal(reloads, 1);
  assert.equal(localStorage.getItem(BLOB), stored);
});

for (const [before, who] of [
  ['A', A],
  ['nobody', null],
])
  test(`an /api/me answer about A, B having signed in elsewhere meanwhile, changes nothing (prefs were ${before}'s)`, async () => {
    await load(who);
    server.session = A;
    let answer;
    server.me = new Promise((resolve) => (answer = resolve));
    prefs._resetPrefsState();
    reloads = 0;
    const loaded = auth.initAuth();
    otherTabSignsIn(B, { lists: { value: [list('b1')], updatedAt: 1 } });
    const stored = localStorage.getItem(BLOB);
    answer();
    await loaded;
    assert.equal(reloads, 1);
    assert.equal(localStorage.getItem(BLOB), stored);
    assert.equal(localStorage.getItem('steam.isonoe.net:signed-in-as'), B);
  });

test("a push refused as another account's stops syncing without an expired notice", async () => {
  await load(A);
  server.session = B; // signed in from another tab, whose prefs aren't in yet
  server.writes = [];
  prefs.setPref('region', 'FR');
  await settle();
  assert.equal(auth.getAuthUser(), null);
  assert.equal(auth.isSessionExpired(), false);
  prefs.setPref('region', 'DE');
  assert.equal(server.writes.length, 1);
  assert.equal(prefs.getPref('region'), 'DE', 'kept here');
});

// ── Edits made while the sign-in sends (C342) ────────────────────────────────

test('what a reader or the user writes while a sign-in still sends reaches the account too', async () => {
  await load(null);
  prefs.setPref('region', 'FR');
  let release;
  server.held = new Promise((resolve) => (release = resolve));
  server.session = A;
  prefs._resetPrefsState();
  const loaded = auth.initAuth();
  await settle();
  assert.ok(server.writes.length > 0, 'sending');
  prefs.setPref('recentAccounts', [slot(FRIEND)]);
  notes.setNote(620, 'meanwhile', 'Portal 2');
  release();
  server.held = null;
  await loaded;
  assert.ok(server.prefs[A].recentAccounts);
  assert.equal(server.prefs[A][`note:${A}:620`].value.text, 'meanwhile');
});

// ── A 429 (C168) ─────────────────────────────────────────────────────────────

test('a push refused with 429 goes again every minute with the newest value, and only then', async (t) => {
  await load(A);
  server.writes = [];
  server.status = 429;
  prefs.setPref('region', 'FR');
  await settle();
  prefs.flushPendingPushes(); // a hidden tab
  t.mock.timers.tick(59_999);
  await settle();
  assert.equal(server.writes.length, 1);
  t.mock.timers.tick(1);
  await settle();
  assert.equal(server.writes.length, 2);
  server.status = null;
  prefs.replacePrefEntries({ ...prefs.getAllPrefEntries(), region: { value: 'DE', updatedAt: time + 1 } });
  t.mock.timers.tick(60_000);
  await settle();
  assert.equal(server.prefs[A].region.value, 'DE');
  t.mock.timers.tick(120_000);
  assert.equal(server.writes.length, 3);
});

test("a sign-in's own refused push is retried too", async (t) => {
  await load(null);
  prefs.setPref('region', 'FR');
  server.status = 429;
  await load(A);
  server.status = null;
  t.mock.timers.tick(60_000);
  await settle();
  assert.equal(server.prefs[A].region.value, 'FR');
});

test('no retry of a 413, nor of a 429 once signed out', async (t) => {
  await load(A);
  for (const status of [413, 429]) {
    server.writes = [];
    server.status = status;
    prefs.setPref('region', `after ${status}`);
    await settle();
    if (status === 429) await auth.signOut();
    t.mock.timers.tick(120_000);
    await settle();
    assert.equal(server.writes.length, 1, String(status));
  }
});

// ── The ★ on a first sign-in (U277) ──────────────────────────────────────────

const star = () => prefs.getPref('myAccount')?.members;

test('a friend starred before any sign-in gives the ★ to the account', async () => {
  prefs.setPref('myAccount', slot(FRIEND));
  prefs.setPref('currentAccount', slot(FRIEND));
  await load(A);
  assert.deepEqual(star(), [A]);
  assert.deepEqual(server.prefs[A].myAccount.value.members, [A]);
  assert.deepEqual(prefs.getPref('currentAccount').members, [FRIEND]);
});

test('the account not resolving leaves no ★, and the next load sets it', async (t) => {
  t.mock.method(console, 'error', () => {});
  prefs.setPref('myAccount', slot(FRIEND));
  server.resolveFails = true;
  await load(A);
  assert.equal(star(), undefined);
  server.resolveFails = false;
  await load(A);
  assert.deepEqual(star(), [A]);
});

test("a ★ removed in the account counts as none: a friend's doesn't stay", async () => {
  prefs.setPref('myAccount', slot(FRIEND));
  server.prefs[A].myAccount = { value: null, updatedAt: 9000 };
  await load(A);
  assert.deepEqual(star(), [A]);
});

test("the ★ stays on a Family holding the account, and on the account's own synced one", async () => {
  prefs.setPref('myAccount', slot(A, FRIEND));
  await load(A);
  assert.deepEqual(star(), [A, FRIEND]);

  global.localStorage = makeMemoryLocalStorage();
  prefs._resetPrefsState();
  prefs.setPref('myAccount', slot(FRIEND));
  server.prefs[B].myAccount = { value: slot(B, FRIEND), updatedAt: 1 };
  await load(B);
  assert.deepEqual(star(), [B, FRIEND]);
});

test('signing in again as the same account leaves the ★ on a friend', async () => {
  await load(A);
  prefs.setPref('myAccount', slot(FRIEND));
  await auth.signOut();
  await load(A);
  assert.deepEqual(star(), [FRIEND]);
});
