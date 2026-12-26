// The pref keys a signed-in account syncs; the server refuses any other (lib/auth.js keeps its own
// copy, which test/server.test.js checks against this one).
import { TABLE_VIEW_PREF_KEYS } from './tableViewKeys.ts';

export const SYNCED_PREF_KEYS: readonly string[] = [
  'myAccount',
  'currentAccount',
  'recentAccounts',
  'recentGames',
  'gameStatuses',
  'bundleSnapshots',
  'region',
  'lists',
  'folders',
  'listViews',
  ...TABLE_VIEW_PREF_KEYS,
];
const RANKING_KEY_RE = /^ranking:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
// arrivals.ts's seen times: an account (up to a 10-member Family) or a Game Pass region.
const ARRIVALS_KEY_RE =
  /^arrivals-seen:account-(?:owned|wishlist):\d{17}(?:\+\d{17}){0,9}$|^arrivals-seen:game-pass:[A-Z]{2}$/;

// `note:<steamid>:<appid>`; one nobody has signed in for, `note:<appid>`, stays on this device.
const NOTE_KEY_RE = /^note:(\d{17}):[1-9]\d{0,9}$/;

export const isSyncedPrefKey = (key: string) =>
  SYNCED_PREF_KEYS.includes(key) || RANKING_KEY_RE.test(key) || ARRIVALS_KEY_RE.test(key) || NOTE_KEY_RE.test(key);

// The steamid a synced note belongs to; null for any other key.
export const noteKeyOwner = (key: string): string | null => NOTE_KEY_RE.exec(key)?.[1] ?? null;

// A synced pref whose key doesn't say whose it is: the blob's owner's (prefsOwner.ts).
export const isAccountPref = (key: string) => isSyncedPrefKey(key) && noteKeyOwner(key) === null;
