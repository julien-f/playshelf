'use strict';

const { test, beforeEach } = require('node:test');
const assert = require('node:assert/strict');

const { makeMemoryLocalStorage } = require('./memoryStorage.js');
const { withFetch } = require('./withFetch.js');

const A = '76561198000000401';
const B = '76561198000000402';
const SIGNED_IN_AS = 'steam.isonoe.net:signed-in-as';

// Loaded once, before any `window` stub.
const [notes, prefs, auth] = ['gameNotes', 'prefs', 'authStore'].map((name) => {
  const loaded = require(`../public/${name}.ts`);
  return () => loaded;
});

const key = (appid, owner) => `note:${owner}:${appid}`;
const textOf = (appid) => notes().getNote(appid)?.text ?? null;
const stored = () =>
  Object.fromEntries(
    Object.entries(prefs().getAllPrefEntries())
      .filter(([k]) => k.startsWith('note:'))
      .map(([k, entry]) => [k, entry.value.text]),
  );

// Accounts already picked, so signing in resolves none over the network.
const slot = { id: '1', members: ['1'], rawInputs: ['1'] };

// The server's side: one account's prefs per steamid, `session` naming the cookie's, `me` delaying /api/me's answer,
// `held` the pushes'.
let server;
beforeEach(async (t) => {
  global.localStorage = makeMemoryLocalStorage();
  prefs()._resetPrefsState();
  global.window = { dispatchEvent: () => {} };
  global.location = { reload: () => {} };
  global.document = { createElement: () => ({ setAttribute() {}, style: {} }), body: { append() {} } };
  t.after(() => {
    delete global.window;
    delete global.location;
    delete global.document;
  });
  server = { session: null, prefs: { [A]: {}, [B]: {} }, pushes: [], me: null };
  withFetch(t, async (url, opts = {}) => {
    const { session } = server;
    if (url === '/auth/logout') server.session = null;
    if (url === '/api/me') {
      await server.me;
      const answer = { steamid: session, prefs: session ? structuredClone(server.prefs[session]) : null };
      return { ok: true, status: 200, json: async () => answer };
    }
    if (url.startsWith('/api/me/prefs/')) {
      if (!session) return { ok: false, status: 401 };
      server.onPush?.();
      if (server.held) await server.held;
      const k = decodeURIComponent(url.slice('/api/me/prefs/'.length));
      server.pushes.push({ session, key: k, keepalive: opts.keepalive });
      const { value, updatedAt } = JSON.parse(opts.body);
      server.prefs[session][k] = { value, updatedAt };
    }
    return { ok: true, status: 200, json: async () => ({ ok: true }) };
  });
  await signIn(null); // authStore.ts's user outlives a test
  prefs().setPref('myAccount', slot);
  prefs().setPref('currentAccount', slot);
});

// A page load with this session, and the reload it may ask for.
async function signIn(steamid) {
  server.session = steamid;
  let reloaded = false;
  global.location.reload = () => (reloaded = true);
  await auth().initAuth();
  if (!reloaded) return;
  prefs()._resetPrefsState();
  await auth().initAuth();
}
const notePushes = () => server.pushes.filter((p) => p.key.startsWith('note:'));
const accountNote = (steamid, appid, text, updatedAt) => {
  server.prefs[steamid][key(appid, steamid)] = { value: { text, name: 'Portal 2' }, updatedAt };
};

test('setNote: stores a trimmed note, replaces it, and lists the newest first', (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: 1000 });
  const { getNote, setNote, notedGames } = notes();
  assert.equal(getNote(620), null);
  assert.equal(setNote(620, '  with Bob\n', 'Portal 2'), true);
  assert.deepEqual(getNote(620), { appid: 620, name: 'Portal 2', text: 'with Bob', updatedAt: 1000 });
  t.mock.timers.setTime(2000);
  setNote(400, 'short', 'Portal');
  t.mock.timers.setTime(3000);
  setNote(620, 'with Eve', 'Portal 2');
  assert.deepEqual(
    notedGames().map((n) => [n.appid, n.text]),
    [
      [620, 'with Eve'],
      [400, 'short'],
    ],
  );
});

test("setNote: cuts at NOTE_MAX_LENGTH, or at the editor's own limit whatever is stored by then", () => {
  const { setNote, NOTE_MAX_LENGTH } = notes();
  setNote(620, 'x'.repeat(NOTE_MAX_LENGTH + 5), 'Portal 2');
  assert.equal(textOf(620).length, NOTE_MAX_LENGTH);
  // An editor opened on a longer claimed note, its shortened draft saved, then taken back.
  const claimed = 'y'.repeat(NOTE_MAX_LENGTH + 50);
  setNote(620, 'short', 'Portal 2', claimed.length);
  setNote(620, claimed, 'Portal 2', claimed.length);
  assert.equal(textOf(620), claimed);
});

test("searchFindsNote: matches as the table's search does, without accents or case", () => {
  const { searchFindsNote, setNote } = notes();
  setNote(620, 'Idée cadeau pour Rémi', 'Portal 2');
  for (const query of ['idee cadeau', 'RÉMI', ' remi ', 'ide\u0301e'])
    assert.equal(searchFindsNote(query), true, query);
  for (const query of ['portal', ' ', '', undefined]) assert.equal(searchFindsNote(query), false, query);
});

test('setNote: the same text is not a new edit', (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: 1000 });
  const { getNote, setNote } = notes();
  setNote(620, 'a', 'Portal 2');
  t.mock.timers.setTime(2000);
  assert.equal(setNote(620, 'a ', 'Portal 2'), true);
  assert.equal(getNote(620).updatedAt, 1000);
});

test('setNote: says when storage refused the note or its removal', (t) => {
  t.mock.method(console, 'warn', () => {});
  const { setNote } = notes();
  setNote(400, 'kept', 'Portal');
  global.localStorage.setItem = () => {
    throw new DOMException('full', 'QuotaExceededError');
  };
  assert.equal(setNote(620, 'lost', 'Portal 2'), false);
  assert.equal(textOf(620), null);
  assert.equal(setNote(400, '', 'Portal'), false);
  assert.equal(textOf(400), 'kept');
  assert.equal(prefs().prefsWriteFailed(), true);
});

test("notes are reactive: an edit, another tab's write and a removal rerun the readers, another key doesn't", async () => {
  const { createRoot, createEffect } = await import('solid-js');
  const { setNote } = notes();
  const seen = [];
  const dispose = createRoot((dispose) => {
    createEffect(() => seen.push(textOf(620)));
    return dispose;
  });
  setNote(620, 'a', 'Portal 2');
  prefs().setPref('region', 'GB');

  const storageKey = prefs().PREFS_STORAGE_KEY;
  const oldValue = localStorage.getItem(storageKey);
  const newValue = oldValue.replace('"text":"a"', '"text":"b"');
  localStorage.setItem(storageKey, newValue); // what the other tab did
  prefs().onStorage({ key: storageKey, oldValue, newValue, storageArea: localStorage });

  setNote(620, '', 'Portal 2');
  dispose();
  assert.deepEqual(seen, [null, 'a', 'b', null]);
});

test('signed in: a note is the account’s, pushed at once, and its deletion is an empty text', async () => {
  await signIn(A);
  notes().setNote(620, 'a', 'Portal 2');
  assert.deepEqual(notePushes(), [{ session: A, key: key(620, A), keepalive: true }]);
  notes().setNote(620, '', 'Portal 2');
  assert.equal(textOf(620), null);
  assert.deepEqual(notes().notedGames(), []);
  assert.equal(server.prefs[A][key(620, A)].value.text, '');
});

test("shared browser: B sees and uploads nothing of A's, and A finds their note again", async () => {
  await signIn(A);
  notes().setNote(620, "A's", 'Portal 2');
  await auth().signOut();
  server.pushes = [];

  await signIn(B);
  assert.equal(textOf(620), null);
  assert.deepEqual(notePushes(), []);
  notes().setNote(620, "B's", 'Portal 2');
  assert.equal(textOf(620), "B's");
  await auth().signOut();

  await signIn(A);
  assert.equal(textOf(620), "A's");
  assert.equal(server.prefs[A][key(620, A)].value.text, "A's");
  assert.deepEqual(
    Object.keys(server.prefs[B]).filter((k) => k.includes(A)),
    [],
  );
});

test("an expired session: a note written then stays A's, whoever signs in next", async () => {
  await signIn(A);
  await signIn(null); // the cookie is gone
  assert.equal(auth().isSessionExpired(), true);
  notes().setNote(620, "A's", 'Portal 2');
  assert.deepEqual(stored(), { [key(620, A)]: "A's" });

  await signIn(B);
  assert.equal(textOf(620), null);
  assert.deepEqual(notePushes(), []);
  await signIn(A);
  assert.equal(server.prefs[A][key(620, A)].value.text, "A's");
});

test("signed out: A's note still shows, and an edit or a deletion of it stays A's", async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: 1000 });
  await signIn(A);
  notes().setNote(620, "A's", 'Portal 2');
  notes().setNote(400, "A's too", 'Portal');
  await auth().signOut();
  server.pushes = [];

  t.mock.timers.setTime(2000);
  assert.equal(textOf(620), "A's");
  notes().setNote(620, "A's, edited", 'Portal 2');
  notes().setNote(400, '', 'Portal');
  assert.deepEqual(stored(), { [key(620, A)]: "A's, edited", [key(400, A)]: '' });

  await signIn(B);
  assert.deepEqual(notePushes(), []);
  await signIn(A);
  assert.equal(server.prefs[A][key(620, A)].value.text, "A's, edited");
  assert.equal(server.prefs[A][key(400, A)].value.text, '');
});

test('signed out: two people’s notes on one game show the newest that has a text', (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: 1000 });
  prefs().setPref(key(620, A), { text: "A's", name: 'Portal 2' });
  t.mock.timers.setTime(2000);
  prefs().setPref(key(620, B), { text: "B's", name: 'Portal 2' });
  assert.equal(textOf(620), "B's");
  t.mock.timers.setTime(3000);
  prefs().setPref(key(620, B), { text: '', name: 'Portal 2' });
  assert.equal(textOf(620), "A's");
});

test("before /api/me answers on a reload, A's notes don't show to B and a note written then is B's", async () => {
  await signIn(A);
  notes().setNote(620, "A's", 'Portal 2');
  await auth().signOut();
  await signIn(B);

  // The reload: no user until /api/me answers.
  await signIn(null);
  let answer;
  server.me = new Promise((resolve) => (answer = resolve));
  const loaded = signIn(B);
  assert.equal(auth().getAuthUser(), null);
  assert.equal(textOf(620), null);
  notes().setNote(620, "B's", 'Portal 2');
  answer();
  await loaded;
  assert.deepEqual(stored(), { [key(620, A)]: "A's", [key(620, B)]: "B's" });
  assert.equal(server.prefs[B][key(620, B)].value.text, "B's");
});

test('the owner follows a sign-out made in another tab', async (t) => {
  await signIn(A);
  await signIn(null);
  assert.equal(auth().lastSignedInSteamid(), A);
  const { createRoot, createEffect } = await import('solid-js');
  const seen = [];
  t.after(
    createRoot((dispose) => {
      createEffect(() => seen.push(auth().lastSignedInSteamid()));
      return dispose;
    }),
  );
  localStorage.removeItem(SIGNED_IN_AS);
  auth().onSignedInAsStorage({ key: SIGNED_IN_AS, storageArea: localStorage });
  assert.deepEqual(seen, [A, null]);
});

test('signing in claims an unowned note, keeping its time; the next person finds none to claim', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: 1000 });
  notes().setNote(620, 'mine', 'Portal 2');
  assert.deepEqual(stored(), { 'note:620': 'mine' });
  t.mock.timers.setTime(5000);
  await signIn(A);
  assert.deepEqual(stored(), { [key(620, A)]: 'mine' });
  assert.deepEqual(server.prefs[A][key(620, A)], { value: { text: 'mine', name: 'Portal 2' }, updatedAt: 1000 });
  await auth().signOut();
  await signIn(B);
  assert.deepEqual(stored(), { [key(620, A)]: 'mine' });
});

test('a claimed note joins the one the account has, whatever their times, and wins the next merges', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: 1000 });
  notes().setNote(620, 'local', 'Portal 2');
  accountNote(A, 620, 'account', 9000); // this clock runs late
  await signIn(A);
  assert.equal(textOf(620), 'account\n\nlocal');
  assert.deepEqual(server.prefs[A][key(620, A)].value.text, 'account\n\nlocal');
  assert.deepEqual(stored(), { [key(620, A)]: 'account\n\nlocal' });
});

test('claiming many notes writes the storage once', (t) => {
  for (let appid = 1; appid <= 20; appid++) notes().setNote(appid, `note ${appid}`, 'Game');
  const setItem = t.mock.method(global.localStorage, 'setItem');
  require('../public/noteClaim.ts').claimUnownedNotes(A, {});
  assert.equal(setItem.mock.callCount(), 1);
  assert.equal(Object.keys(stored()).length, 20);
  assert.equal(stored()[key(20, A)], 'note 20');
});

test('a note written while a first sign-in uploads is claimed and pushed once it ends', async () => {
  notes().setNote(400, 'before', 'Portal');
  let release;
  server.held = new Promise((resolve) => (release = resolve));
  const uploading = new Promise((resolve) => (server.onPush = resolve));
  const loaded = signIn(A);
  await uploading;
  notes().setNote(620, 'written meanwhile', 'Portal 2');
  release();
  await loaded;
  assert.equal(textOf(620), 'written meanwhile');
  assert.deepEqual(stored(), { [key(400, A)]: 'before', [key(620, A)]: 'written meanwhile' });
  assert.equal(server.prefs[A][key(620, A)].value.text, 'written meanwhile');
});

test('a claimed note with the text the account has only drops the unowned copy', async () => {
  notes().setNote(620, 'same', 'Portal 2');
  accountNote(A, 620, 'same', 500);
  await signIn(A);
  assert.deepEqual(stored(), { [key(620, A)]: 'same' });
  assert.deepEqual(notePushes(), []);
});

test("a claimed note survives the account's newer deletion", async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: 1000 });
  notes().setNote(620, 'local', 'Portal 2');
  accountNote(A, 620, '', 9000);
  await signIn(A);
  assert.equal(textOf(620), 'local');
  assert.equal(server.prefs[A][key(620, A)].value.text, 'local');
});

test("an unowned note added then deleted leaves the account's note alone", async () => {
  notes().setNote(620, 'test', 'Portal 2');
  notes().setNote(620, '', 'Portal 2');
  assert.deepEqual(stored(), {});
  accountNote(A, 620, 'real', 500);
  await signIn(A);
  assert.equal(textOf(620), 'real');
  assert.deepEqual(notePushes(), []);
});

test("a claim storage refuses keeps the unowned note for the next sign-in, and doesn't push it", async (t) => {
  t.mock.method(console, 'warn', () => {});
  notes().setNote(620, 'local', 'Portal 2');
  const { setItem } = global.localStorage;
  global.localStorage.setItem = () => {
    throw new DOMException('full', 'QuotaExceededError');
  };
  await signIn(A);
  global.localStorage.setItem = setItem;
  assert.deepEqual(stored(), { 'note:620': 'local' });
  assert.deepEqual(notePushes(), []);
  await signIn(A);
  assert.deepEqual(stored(), { [key(620, A)]: 'local' });
});

test("a device's first sync: the newer side of an owned note wins, either way", async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: 1000 });
  prefs().setPref(key(620, A), { text: 'newer here', name: 'Portal 2' });
  prefs().setPref(key(400, A), { text: 'older here', name: 'Portal' });
  accountNote(A, 620, 'older there', 500);
  accountNote(A, 400, 'newer there', 2000);
  await signIn(A);
  assert.equal(server.prefs[A][key(620, A)].value.text, 'newer here');
  assert.equal(textOf(400), 'newer there');
});
