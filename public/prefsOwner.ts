// Whose prefs this browser holds, when several people sign in on it: the account prefs in the blob are one owner's,
// and every other account's wait in a key of their own (docs/dev/lists-and-accounts.md#shared-browser).
import {
  getAllPrefEntries,
  getPref,
  isCopiedPref,
  isStalePage,
  OWNER_KEY,
  replacePrefEntries,
  setPref,
  storedOwner,
  type PrefEntry,
} from './prefs.ts';
import { isAccountPref, isSyncedPrefKey, noteKeyOwner } from './syncedPrefKeys.ts';
import { storageGet, storageSet } from './safeStorage.ts';
import { setItemMakingRoom } from './tasteCache.ts';
import type { AccountSlot, Folder, GameList } from './types.ts';

type Entries = Record<string, PrefEntry>;

const ASIDE_PREFIX = 'steam.isonoe.net:prefs-aside:';
// Several accounts had synced here before owners were recorded: whose prefs these are can't be told.
const UNKNOWN_OWNER = 'unknown';
// Written before owners were recorded, one per account that had synced here; only read, to tell the owner once.
const SYNCED_FLAG_PREFIX = 'steam.isonoe.net:prefs-synced:';

// ── The owner ────────────────────────────────────────────────────────────────

function accountsSyncedBefore(): string[] {
  try {
    return Array.from({ length: localStorage.length }, (_, i) => localStorage.key(i) ?? '')
      .filter((key) => key.startsWith(SYNCED_FLAG_PREFIX))
      .map((key) => key.slice(SYNCED_FLAG_PREFIX.length));
  } catch {
    return [];
  }
}

// null: nobody ever signed in here, so the first account to do it takes these prefs.
export function prefsOwner(): string | null {
  const owner = getPref<string>(OWNER_KEY);
  if (owner) return owner;
  const synced = accountsSyncedBefore();
  return synced.length > 1 ? UNKNOWN_OWNER : (synced[0] ?? null);
}

export const isOwnerUnknown = (): boolean => prefsOwner() === UNKNOWN_OWNER;

// A browser from before owners were recorded: `lastSignedIn` is lost once its user stays signed out.
export function recordOwner(lastSignedIn: string | null): void {
  if (storedOwner()) return;
  const owner = lastSignedIn ?? prefsOwner();
  if (!owner) return;
  replacePrefEntries({ ...getAllPrefEntries(), [OWNER_KEY]: { value: owner, updatedAt: Date.now() } });
  isStalePage(); // this page now shows that owner's
}

// ── The notice on Home ───────────────────────────────────────────────────────

const NOTICE_KEY = 'asideNotice'; // device-only

// Whether a sign-in set someone else's lists aside, and whether they can come back.
export const getAsideNotice = (): 'returning' | 'unknown' | null =>
  getPref<'returning' | 'unknown' | null>(NOTICE_KEY, null);
export const dismissAsideNotice = (): void => void setPref(NOTICE_KEY, null);

const holdsLists = (entries: Entries): boolean =>
  Object.entries(entries).some(([key, { value }]) =>
    key === 'lists'
      ? ((value ?? []) as GameList[]).some((l) => !l.deletedAt)
      : key === 'folders'
        ? ((value ?? []) as Folder[]).length > 0
        : key.startsWith('ranking:') && value !== null,
  );

// ── Merging ──────────────────────────────────────────────────────────────────

const pick = (entries: Entries, keep: (key: string) => boolean): Entries =>
  Object.fromEntries(Object.entries(entries).filter(([key]) => keep(key)));

// Per key, the newer; `base`'s on a tie. A synced pref is emptied, never deleted, so the newer always tells.
function newest(base: Entries, other: Entries): Entries {
  const merged = { ...base };
  for (const [key, entry] of Object.entries(other))
    if (!merged[key] || entry.updatedAt > merged[key].updatedAt) merged[key] = entry;
  return merged;
}

function readAside(owner: string): Entries {
  try {
    return (JSON.parse(storageGet('localStorage', ASIDE_PREFIX + owner) ?? 'null') as Entries | null) ?? {};
  } catch {
    return {}; // corrupted
  }
}

const byId = <T extends { id: string }>(theirs: T[], ours: T[]): T[] => [
  ...theirs,
  ...ours.filter(({ id }) => !theirs.some((item) => item.id === id)),
];
const byKey = (theirs: object, ours: object): object => ({ ...ours, ...theirs });

// What prefs made before any sign-in add to the account's own value: lists, with what they are read and named from.
const ADDED: Record<string, (theirs: never, ours: never) => unknown> = {
  lists: byId<GameList>,
  folders: byId<Folder>,
  recentAccounts: byId<AccountSlot>,
  bundleSnapshots: byKey,
  gameStatuses: byKey,
};

// Prefs made before any sign-in, into the account's: anything else both have is likely just a new device's default.
function claimed(steamid: string, ours: Entries, theirs: Entries): Entries {
  const merged = { ...ours, ...theirs };
  const bump = (key: string, value: unknown) => {
    merged[key] = { value, updatedAt: Math.max(Date.now(), theirs[key].updatedAt + 1) };
  };
  for (const [key, add] of Object.entries(ADDED)) {
    if (!ours[key]?.value || !theirs[key]) continue;
    const value = theirs[key].value ? add(theirs[key].value as never, ours[key].value as never) : ours[key].value;
    if (JSON.stringify(value) !== JSON.stringify(theirs[key].value)) bump(key, value);
  }
  // The ★ says who "me" is: a friend looked up first isn't (authStore.ts then stars the account), a Family with the account is.
  const star = ours.myAccount?.value as AccountSlot | null | undefined;
  if (star && !theirs.myAccount?.value) {
    if (!star.members.includes(steamid)) {
      if (theirs.myAccount) merged.myAccount = theirs.myAccount;
      else delete merged.myAccount;
    } else if (theirs.myAccount) bump('myAccount', star);
  }
  return merged;
}

// Makes this browser's prefs `steamid`'s, merged with the account's, in one write of the blob; safe to stop or replay
// at any step. 'refused': storage kept nothing. 'reload': the page can't show the new values as it is. 'kept': it can.
export function takePrefs(steamid: string, server: Entries): 'refused' | 'reload' | 'kept' {
  const owner = prefsOwner();
  const blob = getAllPrefEntries();
  const ours = pick(blob, isAccountPref);
  const rest = pick(blob, (key) => !isAccountPref(key));
  const ownNotes = (entries: Entries) => pick(entries, (key) => isSyncedPrefKey(key) && noteKeyOwner(key) === steamid);
  const aside = readAside(steamid);
  const theirs = newest(aside, pick(server, isAccountPref));
  const swap = owner !== null && owner !== steamid;

  // Stopped after this, the copy is a duplicate: the next try merges it with itself.
  if (swap) {
    if (Object.keys(ours).length) {
      const copy = JSON.stringify(newest(ours, readAside(owner)));
      if (!setItemMakingRoom(ASIDE_PREFIX + owner, copy)) return 'refused';
    }
    if (owner === UNKNOWN_OWNER)
      console.warn("[auth] several accounts had synced here: this browser's prefs are set aside, not sent to any");
    const updatedAt = Date.now();
    const notice = holdsLists(ours) ? (owner === UNKNOWN_OWNER ? 'unknown' : 'returning') : null;
    rest[NOTICE_KEY] = { value: notice, updatedAt };
  }

  const account = swap ? theirs : owner === null ? claimed(steamid, ours, theirs) : newest(ours, theirs);
  const next: Entries = {
    ...rest,
    ...newest(ownNotes(blob), ownNotes(server)),
    ...account,
    [OWNER_KEY]: storedOwner() === steamid ? blob[OWNER_KEY] : { value: steamid, updatedAt: Date.now() },
  };
  if (JSON.stringify(sorted(next)) !== JSON.stringify(sorted(blob)) && !replacePrefEntries(next)) {
    if (storedOwner() !== steamid) return 'refused';
    console.warn("[auth] couldn't store the account's newer prefs; this device keeps its own values for now");
    return 'kept'; // its own prefs: safe to go on with
  }
  // Now in the blob; stopped before this, it is merged again, and any later edit is newer.
  if (Object.keys(aside).length) storageSet('localStorage', ASIDE_PREFIX + steamid, null);
  const shown = (key: string) => key !== OWNER_KEY && key !== NOTICE_KEY;
  const changed = Object.keys({ ...blob, ...next }).filter(
    (key) => shown(key) && JSON.stringify(blob[key]?.value) !== JSON.stringify(next[key]?.value),
  );
  // A first sign-in with something to adopt reloads too: owner, notes and lists change hands. Once per browser.
  if (swap || changed.some((key) => owner === null || isCopiedPref(key))) return 'reload';
  isStalePage(); // this page now shows that owner's
  return 'kept';
}

const sorted = (entries: Entries) => Object.entries(entries).sort(([a], [b]) => (a < b ? -1 : 1));
