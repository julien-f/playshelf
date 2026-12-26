// Steam sign-in status, as a signal so anything reading getAuthUser() reactively follows it. Backed by lib/auth.js's cookie-session endpoints
// (GET /api/me, POST /auth/logout); "signing in" itself is a plain page navigation to
// /auth/steam/login (AccountChip.tsx), not something this module drives.
import { createSignal } from 'solid-js';
import {
  getAllPrefEntries,
  pushPrefToServer,
  setSignedInSteamid,
  setOnSessionLost,
  dropPendingPushes,
  isStalePage,
  leaveStalePage,
  reportWriteRefused,
  storedOwner,
  type PrefEntry,
} from './prefs.ts';
import { isSyncedPrefKey, noteKeyOwner } from './syncedPrefKeys.ts';
import { claimUnownedNotes } from './noteClaim.ts';
import { recordOwner, takePrefs } from './prefsOwner.ts';
import { getMyAccount, setMyAccount, getCurrentAccount, setCurrentAccount } from './accountsStore.ts';
import { resolveAccountSlot } from './accountData.ts';
import { announce } from './announce.ts';
import { storageGet, storageSet } from './safeStorage.ts';

export interface AuthUser {
  steamid: string;
}

// undefined: not known yet, or the last check couldn't tell.
const [currentUser, setCurrentUser] = createSignal<AuthUser | null | undefined>();

export function getAuthUser(): AuthUser | null {
  return currentUser() ?? null;
}

// Nobody is signed in, for sure.
export const isSignedOut = (): boolean => currentUser() === null;

// The steamid last signed in on this browser, until Sign out or Stay signed out: what tells an expired
// session from never having signed in. Never synced.
const SIGNED_IN_AS_KEY = 'steam.isonoe.net:signed-in-as';

const [trackSignedInAs, notifySignedInAs] = createSignal(undefined, { equals: false });

function readSignedInAs(): string | null {
  trackSignedInAs();
  return storageGet('localStorage', SIGNED_IN_AS_KEY);
}

function writeSignedInAs(steamid: string | null): void {
  storageSet('localStorage', SIGNED_IN_AS_KEY, steamid || null);
  notifySignedInAs();
}

// Another tab signed in or out. Exported for test/gameNotes.test.js, as prefs.ts's onStorage.
export function onSignedInAsStorage(e: Pick<StorageEvent, 'key' | 'storageArea'>): void {
  if (e.storageArea === localStorage && (e.key === SIGNED_IN_AS_KEY || e.key === null)) notifySignedInAs();
}
if (typeof window !== 'undefined') window.addEventListener('storage', onSignedInAsStorage);

// Who this browser's edits belong to: also through an expired session and before /api/me answers.
export function lastSignedInSteamid(): string | null {
  return currentUser()?.steamid ?? readSignedInAs();
}

const [sessionExpired, setSessionExpired] = createSignal(false);

// Signed in on this browser before, signed out now without asking to: the account chip says so.
export function isSessionExpired(): boolean {
  return sessionExpired();
}

// "Stay signed out": forgets the expired sign-in, as an explicit Sign out would.
export function dismissSessionExpired(): void {
  writeSignedInAs(null);
  setSessionExpired(false);
}

// Bumped when a push finds the session gone, so a sign-in check still merging knows not to sign in after it.
let sessionEpoch = 0;
function handleSessionLost(expired: boolean): void {
  sessionEpoch++;
  // Someone else signed in from another tab, which reloads this one once their prefs are in.
  if (!expired) {
    console.warn("[auth] the session is another account's now; this page stops syncing");
    setCurrentUser(undefined);
    return;
  }
  setCurrentUser(null);
  if (readSignedInAs() && !sessionExpired()) {
    setSessionExpired(true);
    announce(`${SESSION_EXPIRED_TITLE}. ${SESSION_EXPIRED_DETAIL}`);
  }
}

export const SESSION_EXPIRED_TITLE = 'Your Steam sign-in expired';
export const SESSION_EXPIRED_DETAIL = 'Changes made on this device since then will sync when you sign in again.';

// Run on every sign-in check, so an account's devices converge. 'reload': the next load's check sends what is newer
// here; 'refused': storage kept nothing, so nothing is sent. Exported for test/authStore.test.js.
export async function syncPrefsWithServer(
  steamid: string,
  serverEntries: Record<string, PrefEntry>,
): Promise<'refused' | 'reload' | 'synced'> {
  const taken = takePrefs(steamid, serverEntries);
  if (taken === 'refused') return taken;
  // Before the pushes answer: an edit made meanwhile, or by a reader of what the merge changed, is the account's too.
  setCurrentUser({ steamid });
  writeSignedInAs(steamid);
  setSessionExpired(false);
  if (taken === 'reload') return taken;
  claimUnownedNotes(steamid, serverEntries);
  void setSignedInSteamid(steamid);
  const newer = Object.entries(getAllPrefEntries()).filter(
    ([key, { updatedAt }]) =>
      isSyncedPrefKey(key) &&
      (noteKeyOwner(key) ?? steamid) === steamid &&
      !(updatedAt <= (serverEntries[key]?.updatedAt ?? -1)),
  );
  await Promise.all(newer.map(([key, { value, updatedAt }]) => pushPrefToServer(key, value, updatedAt)));
  return 'synced';
}

// A verified login is a resolved identity: fills only an unset myAccount/currentAccount, so a failed resolve
// retries on the next load. Exported for test/authStore.test.js.
export async function autoPopulateAccountFromLogin(steamid: string): Promise<void> {
  if (getMyAccount() && getCurrentAccount()) return;
  try {
    const account = await resolveAccountSlot([steamid]);
    if (!getMyAccount()) setMyAccount(account);
    if (!getCurrentAccount()) setCurrentAccount(account);
  } catch (err) {
    console.error('[auth] failed to resolve your account after Steam sign-in', err);
  }
}

// Settles once this page's first sign-in check has merged the account's prefs (or found none to merge):
// a list's first-visit seen time (arrivals.ts) waits for it, or it would overwrite one the account already has.
let prefsSynced = Promise.withResolvers<void>();
export const whenPrefsSynced = (): Promise<void> => prefsSynced.promise;
export function _resetPrefsSynced(): void {
  prefsSynced = Promise.withResolvers<void>();
}

const [signInOff, setSignInOff] = createSignal(false);
// The server said it offers no Steam sign-in; false while unknown, so the link stays.
export const isSignInOff = signInOff;

interface Me {
  steamid: string | null;
  prefs: Record<string, PrefEntry> | null;
  signInConfigured?: boolean;
}

// Null when the answer can't tell (offline, a 429 or 5xx, a proxy's HTML page).
async function fetchMe(): Promise<Me | null> {
  try {
    const res = await fetch('/api/me');
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.json();
  } catch (err) {
    console.warn("[auth] couldn't check sign-in status; signed out for this page load", err);
    return null;
  }
}

// Fire-and-forget from AppShell's onMount — checks whether a session cookie is already signed
// in (e.g. returning from /auth/steam/callback, or just a normal page load while signed in) and
// merges prefs with the server every time, not just the first.
export async function initAuth(): Promise<void> {
  setOnSessionLost(handleSessionLost);
  recordOwner(readSignedInAs());
  const owner = storedOwner();
  try {
    const me = await fetchMe();
    if (!me) {
      // Unknown, not signed out: no expired notice, and the next page load asks again.
      setCurrentUser(undefined);
      setSignedInSteamid(null);
      return;
    }
    const { steamid, prefs, signInConfigured } = me;
    setSignInOff(signInConfigured === false);
    if (!steamid) {
      setCurrentUser(null);
      setSignedInSteamid(null);
      setSessionExpired(readSignedInAs() !== null);
      return;
    }
    // Another tab signed someone else in since the question was sent: this answer may be about the previous session.
    if (isStalePage()) return;
    if (storedOwner() !== owner && storedOwner() !== steamid) return leaveStalePage();
    const epoch = sessionEpoch;
    const outcome = await syncPrefsWithServer(steamid, prefs ?? {});
    if (outcome === 'refused') {
      console.warn("[auth] this browser's storage refused your account's prefs: signed out for this page load");
      reportWriteRefused();
      setCurrentUser(undefined);
      return;
    }
    if (outcome === 'reload') return leaveStalePage();
    if (epoch !== sessionEpoch || isStalePage()) return;
    prefsSynced.resolve(); // before the account resolve, which a list's rows needn't wait for
    await autoPopulateAccountFromLogin(steamid);
  } catch (err) {
    console.error('[auth] failed to check sign-in status', err);
    setCurrentUser(undefined);
  } finally {
    prefsSynced.resolve();
  }
}

export const SYNCED_COPY_DELETED = 'Synced copy deleted. This browser keeps its lists.';

// Deletes the account's synced copy from the server and signs every device out; this browser keeps its own.
const [deletingSyncedCopy, setDeletingSyncedCopy] = createSignal(false);
export const isDeletingSyncedCopy = deletingSyncedCopy;

// Resolves to null once deleted, else to what to tell the user.
export async function deleteSyncedData(): Promise<string | null> {
  const steamid = currentUser()?.steamid ?? null;
  if (!steamid || deletingSyncedCopy()) return null;
  setDeletingSyncedCopy(true);
  // Before the request: a push answering 401 meanwhile then reads as signed out, not as an expired session,
  // here or in another tab; dropped edits keep their newer `updatedAt`, so the next sign-in pushes them.
  dropPendingPushes();
  void setSignedInSteamid(null);
  writeSignedInAs(null);
  sessionEpoch++;
  let status = 0;
  try {
    const body = JSON.stringify({ steamid });
    const headers = { 'Content-Type': 'application/json' };
    status = (await fetch('/api/me', { method: 'DELETE', headers, body })).status;
  } catch (err) {
    console.warn("[auth] couldn't delete the synced copy", err);
  } finally {
    setDeletingSyncedCopy(false);
  }
  if (status >= 200 && status < 300) {
    setCurrentUser(null);
    setSessionExpired(false);
    announce(SYNCED_COPY_DELETED);
    return null;
  }
  // No answer: the delete may have gone through, so restoring the sign-in could raise a false expired notice.
  if (!status) {
    setCurrentUser(undefined);
    return "Couldn't reach the server, so your synced copy may still be there. Sign in again to check.";
  }
  if (status === 403) {
    setCurrentUser(undefined);
    return 'Your synced copy is still there: this page is out of date. Reload it and try again.';
  }
  writeSignedInAs(steamid);
  if (status === 401) {
    handleSessionLost(true);
    return 'Sign in again to delete your synced copy.';
  }
  void setSignedInSteamid(steamid);
  console.warn(`[auth] the server refused to delete the synced copy (${status})`);
  return "Couldn't delete your synced copy. Try again later.";
}

export async function signOut(): Promise<void> {
  dismissSessionExpired();
  // Pending pushes go first, while the session still accepts them.
  await setSignedInSteamid(null);
  try {
    await fetch('/auth/logout', { method: 'POST' });
  } catch (err) {
    console.error('[auth] sign-out request failed', err);
  }
  setCurrentUser(null);
}
