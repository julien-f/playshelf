// When each game arrived in a list, and when the viewer last marked them seen (docs/dev/lists-and-accounts.md#arrivals).
import { getAllPrefEntries, getPref, setPref } from './prefs.ts';
import { whenPrefsSynced } from './authStore.ts';

// `account-owned:<accountId>` or `game-pass:<region>`; seen keys also take `account-wishlist:<accountId>`.
export type ArrivalsSource = string;

// The baseline's appids under `since`, each later arrival under the time of the load that saw it.
export interface ArrivalsRecord {
  since: string;
  at: Record<string, number[]>;
}

// Records sync, and the prefs blob is rewritten on every setPref: ~28 KB for a 4,000-game library.
export const ARRIVALS_MAX = 12;

const recordKey = (source: ArrivalsSource) => `arrivals:${source}`;
const seenKey = (source: ArrivalsSource) => `arrivals-seen:${source}`;

export const getArrivals = (source: ArrivalsSource): ArrivalsRecord | undefined =>
  getPref<ArrivalsRecord | null>(recordKey(source)) ?? undefined;

// `ids`: a Wishlist's games added the day it was marked, since Steam dates them by the day only.
export interface Seen {
  at: string;
  ids?: number[];
}

export const getSeen = (source: ArrivalsSource): Seen | undefined => getPref<Seen | null>(seenKey(source)) ?? undefined;
export const getSeenAt = (source: ArrivalsSource): string | undefined => getSeen(source)?.at;

// `keep`: sources whose seen time is never evicted (the current account's).
export function markSeen(
  source: ArrivalsSource,
  now = new Date(),
  ids?: number[],
  keep: readonly ArrivalsSource[] = [],
): void {
  setPref(seenKey(source), { at: now.toISOString(), ...(ids ? { ids } : {}) });
  // A Wishlist's seen times have no record to be evicted with: they get their own cap.
  if (source.startsWith('account-wishlist:'))
    evict('arrivals-seen:account-wishlist:', (value) => (value as Seen).at, new Set([source, ...keep].map(seenKey)));
}

export function arrivalTimes(record: ArrivalsRecord): Map<number, string> {
  const times = new Map<number, string>();
  for (const [time, appids] of Object.entries(record.at)) for (const appid of appids) times.set(appid, time);
  return times;
}

// Arrived after the baseline and after `seenAt`; ISO times in UTC compare as strings.
export function newAppids(record: ArrivalsRecord, seenAt: string | undefined): Set<number> {
  const after = seenAt && seenAt > record.since ? seenAt : record.since;
  const appids = new Set<number>();
  for (const [time, ids] of Object.entries(record.at)) if (time > after) for (const id of ids) appids.add(id);
  return appids;
}

// The record after a load holding `appids`, or undefined when nothing changed.
function nextRecord(
  prev: ArrivalsRecord | undefined,
  appids: readonly number[],
  now: Date,
): ArrivalsRecord | undefined {
  const time = now.toISOString();
  if (!prev) return { since: time, at: { [time]: [...new Set(appids)].sort((a, b) => a - b) } };
  const present = new Set(appids);
  const known = arrivalTimes(prev);
  const added = [...present].filter((id) => !known.has(id)).sort((a, b) => a - b);
  const departed = [...known.keys()].some((id) => !present.has(id));
  if (!added.length && !departed) return undefined;
  const at: Record<string, number[]> = {};
  for (const [t, ids] of Object.entries(prev.at)) {
    const kept = ids.filter((id) => present.has(id));
    if (kept.length) at[t] = kept;
  }
  if (added.length) at[time] = [...(at[time] ?? []), ...added];
  return { since: prev.since, at };
}

const lastChange = (record: ArrivalsRecord) => Object.keys(record.at).reduce((a, b) => (b > a ? b : a), record.since);

// Past ARRIVALS_MAX live keys under `prefix`, the least recently changed go; an evicted record takes its seen time.
function evict(prefix: string, last: (value: unknown) => string, spared: ReadonlySet<string>): void {
  const live = Object.entries(getAllPrefEntries())
    .filter(([key, entry]) => key.startsWith(prefix) && entry.value)
    .map(([key, entry]) => ({ key, last: last(entry.value) }));
  const evictable = live.filter(({ key }) => !spared.has(key)).sort((a, b) => (a.last < b.last ? -1 : 1));
  // null, not deleted: the sign-in merge would bring a missing key back from the server.
  for (const { key } of evictable.slice(0, Math.max(0, live.length - ARRIVALS_MAX))) {
    setPref(key, null);
    if (key.startsWith('arrivals:') && getPref(key.replace('arrivals:', 'arrivals-seen:')) != null)
      setPref(key.replace('arrivals:', 'arrivals-seen:'), null);
  }
}

// After a complete load only: an empty one is never recorded, since Steam answers a private library with one.
// `keep`: sources never evicted (the ★ and current account's).
export function recordArrivals(
  source: ArrivalsSource,
  appids: readonly number[],
  now = new Date(),
  keep: readonly ArrivalsSource[] = [],
): void {
  if (!appids.length) return;
  const next = nextRecord(getArrivals(source), appids, now);
  if (!next) return;
  setPref(recordKey(source), next);
  evict('arrivals:', (value) => lastChange(value as ArrivalsRecord), new Set([source, ...keep].map(recordKey)));
}

// How long a list waits for the sign-in check before showing its rows without recording this load.
export const SYNC_WAIT_MS = 5000;

// Whether the sign-in merge is in, waiting at most SYNC_WAIT_MS: a hung /api/me mustn't hold a list's rows.
export async function prefsSyncedInTime(): Promise<boolean> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timedOut = new Promise<false>((resolve) => (timer = setTimeout(resolve, SYNC_WAIT_MS, false)));
  const synced = await Promise.race([whenPrefsSynced().then(() => true), timedOut]);
  clearTimeout(timer);
  return synced;
}

// A list load's recording: after the sign-in merge, else it would diff against this device's stale record and
// overwrite the account's; skipped if the merge is late. Returns the record as it now stands.
export async function recordArrivalsWhenSynced(
  source: ArrivalsSource,
  appids: readonly number[],
  keep: readonly ArrivalsSource[],
): Promise<ArrivalsRecord | undefined> {
  if (await prefsSyncedInTime()) recordArrivals(source, appids, new Date(), keep);
  return getArrivals(source);
}
