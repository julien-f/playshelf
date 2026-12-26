// Generic, per-key user-preference store — the single localStorage-backed mechanism every
// global preference and every persisted table view reads and writes through, so there's one place the
// signed-in server sync (authStore.ts) attaches to.
//
// One JSON blob under one key (rather than one localStorage key per preference) so the whole
// set can be enumerated at once later (e.g. a settings page, or the initial payload a synced
// account pulls down) without needing to know every individual key up front. This is purely a
// local-storage convenience, though — it does NOT mean sync itself works on the whole blob (see
// setPref below).
import { batch, createSignal } from 'solid-js';
import { TABLE_VIEW_PREF_KEYS } from './tableViewKeys.ts';
import { isSyncedPrefKey, noteKeyOwner } from './syncedPrefKeys.ts';
import { setItemMakingRoom } from './tasteCache.ts';

export const PREFS_STORAGE_KEY = 'steam.isonoe.net:prefs';

export interface PrefEntry {
  value: unknown;
  updatedAt: number; // ms epoch — this device's clock, used for last-write-wins merges (authStore.ts)
}

// v2: per-key {value, updatedAt}. v3: a v2 blob's never-pushed table layouts read as `updatedAt: 0`: the account's wins.
// Never raised for a dropped key: a tab on older code reads a higher version as v1 and rewrites the blob wrapped.
const SCHEMA_VERSION = 3;
// The server dates arrivals now (lib/arrivals.js): a browser's own `arrivals:` records go on every read, since a tab
// still on the old code writes them back; seen times (`arrivals-seen:`) stay.
const DROPPED_PREFIX = 'arrivals:';

function readRawBlob(raw: string | null): Record<string, unknown> {
  try {
    if (!raw) return {};
    const parsed: unknown = JSON.parse(raw);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : {};
  } catch {
    return {};
  } // a corrupted/foreign value
}

function isPrefEntry(value: unknown): value is PrefEntry {
  return !!value && typeof value === 'object' && 'value' in (value as object) && 'updatedAt' in (value as object);
}

// A v1 blob's values are never {value, updatedAt}-shaped themselves (none of this app's actual
// pref values happen to have both those keys), so schemaVersion alone is enough to tell the two
// formats apart. `updatedAt: 0` for everything migrated this way — v1 never tracked write times,
// so it's treated as older than literally anything with a real one, local or server-side.
function parseEntries(raw: string | null): Record<string, PrefEntry> {
  const { schemaVersion, ...rest } = readRawBlob(raw);
  const entries: Record<string, PrefEntry> = {};
  for (const [key, value] of Object.entries(rest)) {
    if (key.startsWith(DROPPED_PREFIX)) continue;
    const entry = (schemaVersion === 2 || schemaVersion === SCHEMA_VERSION) && isPrefEntry(value);
    entries[key] = !entry
      ? { value, updatedAt: 0 }
      : schemaVersion === 2 && TABLE_VIEW_PREF_KEYS.includes(key)
        ? { value: value.value, updatedAt: 0 }
        : value;
  }
  return entries;
}

// The last parse, reused while storage holds the same string: any write (this tab, another, a seed) changes it.
// Never handed out: readers get a copy (`json`, each key's value serialized once), writers a new map.
let cache: { raw: string | null; entries: Record<string, PrefEntry>; json: Map<string, string> } | null = null;

function readCache(): NonNullable<typeof cache> {
  let raw: string | null;
  try {
    raw = localStorage.getItem(PREFS_STORAGE_KEY);
  } catch {
    return { raw: null, entries: {}, json: new Map() }; // unavailable storage
  }
  if (cache?.raw !== raw) cache = { raw, entries: parseEntries(raw), json: new Map() };
  return cache;
}

// A key's stored value as JSON, serialized once per parse.
function storedJson(c: NonNullable<typeof cache>, key: string): string {
  let json = c.json.get(key);
  if (json === undefined) c.json.set(key, (json = JSON.stringify(c.entries[key].value)));
  return json;
}

// False when not persisted: private browsing, storage unavailable, or full even without the cached tastes.
function writeEntries(entries: Record<string, PrefEntry>): boolean {
  return setItemMakingRoom(PREFS_STORAGE_KEY, JSON.stringify({ schemaVersion: SCHEMA_VERSION, ...entries }));
}

// Per key, not one for the blob: table views and rankings are written on every edit, and would rerun every reader.
const versions = new Map<string, { track: () => void; notify: () => void }>();

function version(key: string, map = versions): { track: () => void; notify: () => void } {
  let v = map.get(key);
  if (!v) {
    const [track, notify] = createSignal(undefined, { equals: false });
    map.set(key, (v = { track, notify: () => notify() }));
  }
  return v;
}

// Readers of a whole family of keys (getPrefEntriesByPrefix), by prefix.
const prefixVersions = new Map<string, ReturnType<typeof version>>();

function notifyChanged(key: string): void {
  batch(() => {
    versions.get(key)?.notify();
    for (const [prefix, v] of prefixVersions) if (key.startsWith(prefix)) v.notify();
  });
}

// Another tab wrote the blob: rerun the readers of each key it changed (all of them on a clear).
// Exported for test/prefs.test.js: the module loads once there, before any `window` stub.
export function onStorage(e: Pick<StorageEvent, 'key' | 'oldValue' | 'newValue' | 'storageArea'>): void {
  if (e.storageArea !== localStorage) return;
  if (e.key === null) return batch(() => [versions, prefixVersions].forEach((map) => map.forEach((v) => v.notify())));
  if (e.key !== PREFS_STORAGE_KEY) return;
  const [before, after] = [parseEntries(e.oldValue), parseEntries(e.newValue)];
  const changed = (key: string) => JSON.stringify(before[key]?.value) !== JSON.stringify(after[key]?.value);
  batch(() => {
    for (const [key, v] of versions) if (changed(key)) v.notify();
    for (const [prefix, v] of prefixVersions) {
      const keys = Object.keys({ ...before, ...after });
      if (keys.some((key) => key.startsWith(prefix) && changed(key))) v.notify();
    }
  });
}

if (typeof window !== 'undefined') window.addEventListener('storage', onStorage);

// Whether storage refused setPref's last write; AppShell.tsx's banner says so.
const [writeFailing, setWriteFailing] = createSignal(false);
const [dismissed, setDismissed] = createSignal(false);
export const prefsWriteFailed = (): boolean => writeFailing() && !dismissed();
// Until a write succeeds again: the next edits would most likely fail too.
export function dismissPrefsWriteFailure(): void {
  setDismissed(true);
}

// Returns `fallback` when the key was never set, storage is unavailable (private browsing,
// cleared site data), or the stored blob itself is corrupted — never throws.
export function getPref<T = unknown>(key: string): T | undefined;
export function getPref<T>(key: string, fallback: T): T;
export function getPref<T = unknown>(key: string, fallback?: T): T | undefined {
  version(key).track();
  const c = readCache();
  if (!(key in c.entries)) return fallback as T;
  return JSON.parse(storedJson(c, key)) as T;
}

// Every stored entry whose key starts with `prefix`, tracked as one: a table reads it once, not a signal per key.
export function getPrefEntriesByPrefix(prefix: string): Record<string, PrefEntry> {
  version(prefix, prefixVersions).track();
  const entries = Object.entries(readCache().entries).filter(([key]) => key.startsWith(prefix));
  return structuredClone(Object.fromEntries(entries));
}

// The user's own edit: a refusal raises the banner.
function writeEdit(entries: Record<string, PrefEntry>, key: string): boolean {
  const written = writeEntries(entries);
  setWriteFailing(!written);
  if (written) setDismissed(false);
  else console.warn(`[prefs] storage refused "${key}": the change isn't saved on this device`);
  notifyChanged(key);
  return written;
}

// Returns whether the value is stored on this device.
export function setPref(key: string, value: unknown): boolean {
  // Unchanged: no write, push or restarted debounce. Retried after a refusal, so a success clears the banner.
  const c = readCache();
  if (!writeFailing() && key in c.entries && storedJson(c, key) === JSON.stringify(value)) return true;
  const entries = { ...c.entries };
  const updatedAt = Date.now();
  entries[key] = { value, updatedAt };
  // Not pushed either: the edit snaps back here, and a debounced push would send the stored value.
  if (!writeEdit(entries, key)) return false;
  // Per-key push to the server once signed in (authStore.ts calls setSignedInSteamid on
  // sign-in/out) — deliberately never a whole-blob PUT, so two preferences changing around the
  // same time (different tabs/devices) can't race each other's writes.
  // A device-only key (panelOpenCards) stays here: the server refuses it.
  if (!signedInSteamid || !isSyncedPrefKey(key)) return true;
  if (DEBOUNCED_PUSH_PREFIXES.some((p) => key.startsWith(p))) schedulePush(key);
  // A note may be saved by the tab closing.
  else pushPrefToServer(key, value, updatedAt, { keepalive: noteKeyOwner(key) !== null });
  return true;
}

// Forgets a device-only key; a synced one would come back at the next merge. Returns whether it is gone.
export function removePref(key: string): boolean {
  const { [key]: removed, ...rest } = readCache().entries;
  return !removed || writeEdit(rest, key);
}

// Replaces each `from` with its `to`, all in one write, so none is lost if storage refuses it. Not pushed: for the merge.
export function movePrefEntries(moves: readonly { from: string; to: string; entry: PrefEntry }[]): boolean {
  const entries = { ...readCache().entries };
  for (const { from, to, entry } of moves) {
    delete entries[from];
    entries[to] = entry;
  }
  const written = writeEntries(entries);
  if (written) batch(() => moves.forEach(({ from, to }) => [from, to].forEach(notifyChanged)));
  return written;
}

// Written per compare answer, list view change, lookup, status or list load: pushing each would trip PUT /api/me/prefs/:key's per-minute limit.
const DEBOUNCED_PUSH_PREFIXES = ['ranking:', 'lists', 'recentGames', 'gameStatuses'];
const PUSH_DEBOUNCE_MS = 3000;
const pendingPushes = new Map<string, ReturnType<typeof setTimeout>>();

function schedulePush(key: string): void {
  clearTimeout(pendingPushes.get(key));
  pendingPushes.set(
    key,
    setTimeout(() => flushPush(key), PUSH_DEBOUNCE_MS),
  );
}

function flushPush(key: string, keepalive = false): Promise<void> | undefined {
  clearTimeout(pendingPushes.get(key));
  pendingPushes.delete(key);
  const entry = readCache().entries[key];
  if (entry && signedInSteamid) return pushPrefToServer(key, entry.value, entry.updatedAt, { keepalive });
}

// keepalive so a push flushed as the tab is hidden/closed still completes.
export function flushPendingPushes(): void {
  for (const key of [...pendingPushes.keys()]) flushPush(key, true);
}

if (typeof document !== 'undefined') {
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') flushPendingPushes();
  });
}

// Set by authStore.ts once GET /api/me resolves (and cleared on sign-out) — kept here, rather
// than importing authStore.ts, so this module doesn't need to know about auth beyond "should
// setPref also sync". authStore.ts is the one importing from this file (for the prefs merge),
// not the other way around.
let signedInSteamid: string | null = null;
// Resolves once the pending pushes it sent have answered.
export function setSignedInSteamid(steamid: string | null): Promise<void> {
  // Pending pushes belong to the account they were written under: send them before it changes.
  const flushed = steamid !== signedInSteamid ? [...pendingPushes.keys()].map((key) => flushPush(key)) : [];
  signedInSteamid = steamid;
  return Promise.all(flushed).then(() => undefined);
}

// authStore.ts's, registered rather than imported for the same reason as signedInSteamid above.
let onSessionLost = (): void => {};
export function setOnSessionLost(callback: () => void): void {
  onSessionLost = callback;
}

// A push answered 401: the session ended. Pending pushes are dropped, not sent into more 401s: their
// local `updatedAt` stays newer than the server's, so the next sign-in's merge pushes them.
function sessionLost(): void {
  dropPendingPushes();
  signedInSteamid = null;
  onSessionLost();
}

// Cancels the debounced pushes without sending them; their keys keep their newer local `updatedAt`.
export function dropPendingPushes(): void {
  for (const timer of pendingPushes.values()) clearTimeout(timer);
  pendingPushes.clear();
}

// Test-only (see test/prefs.test.js) — a test can't reload a TS-stripped ESM file to reset its
// module-level `let` (same caveat myOwnership.ts/accountOverride.ts document), and unlike
// those this little state didn't seem worth a whole factory-function rewrite for. Same `_reset`
// naming convention as lib/cache.js/lib/metrics.js's own test-only resets.
export function _resetPrefsState(): void {
  signedInSteamid = null;
  onSessionLost = () => {};
  cache = null;
  prefixVersions.forEach((v) => v.notify());
  setWriteFailing(false);
  setDismissed(false);
}

// Fire-and-forget — a failed sync leaves the change on this device only, in localStorage.
// Not retried here: authStore.ts's merge, which
// runs on every sign-in check (not just the first), pushes any key whose local `updatedAt` still
// beats the server's, so a failed push is naturally retried the next time this device checks in.
const KEEPALIVE_MAX_BYTES = 60_000;

export function pushPrefToServer(
  key: string,
  value: unknown,
  updatedAt: number,
  { keepalive = false } = {},
): Promise<void> {
  const body = JSON.stringify({ value, updatedAt });
  return fetch(`/api/me/prefs/${encodeURIComponent(key)}`, {
    method: 'PUT',
    // Browsers reject keepalive bodies past 64 KiB (in flight, in total): a big `lists` goes plain.
    keepalive: keepalive && body.length <= KEEPALIVE_MAX_BYTES,
    headers: { 'Content-Type': 'application/json' },
    body,
  })
    .then((res) => {
      if (res.status === 401) sessionLost();
      else if (!res.ok) console.warn(`[prefs] the server refused "${key}" (${res.status}); it stays on this device`);
    })
    .catch((err) => console.error(`[prefs] failed to sync "${key}" to the server`, err));
}

// Every locally stored key, with its value and last-write time — authStore.ts's merge diffs this
// against the server's own per-key map to decide, key by key, which side is newer.
export function getAllPrefEntries(): Record<string, PrefEntry> {
  return structuredClone(readCache().entries);
}

// Writes one key's value locally without pushing it back to the server — used when a merge finds
// the server's copy of that key is newer than this device's own. Bypasses setPref specifically to
// avoid that echo. Returns whether the write was persisted.
export function adoptPrefEntry(key: string, value: unknown, updatedAt: number): boolean {
  const c = readCache();
  const same = key in c.entries && storedJson(c, key) === JSON.stringify(value);
  const written = writeEntries({ ...c.entries, [key]: { value, updatedAt } });
  if (written && !same) notifyChanged(key);
  return written;
}
