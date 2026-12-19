// When each game arrived in a list, as the server observed it, and when the viewer last marked them seen
// (docs/dev/lists-and-accounts.md#arrivals).
import { getAllPrefEntries, getPref, setPref } from './prefs.ts';

// `account-owned:<accountId>`, `account-wishlist:<accountId>` or `game-pass:<region>`.
export type ArrivalsSource = string;

// /api/common-games' and /api/game-pass' `arrivals` (lib/arrivals.js), in UTC days: games in `at` arrived
// between their two days; the others were there before `since`, except `unseen` ones, whose arrival nobody knows.
export interface ArrivalDates {
  since: string;
  at: Record<string, [arrived: string, after: string]>;
  unseen?: number[];
}

// Seen times sync, and the prefs blob is rewritten on every setPref: each kind of source keeps this many.
export const ARRIVALS_MAX = 12;

const seenKey = (source: ArrivalsSource) => `arrivals-seen:${source}`;

// `ids`: the games dated its day or later when it was marked (seenOf).
export interface Seen {
  at: string;
  ids?: number[];
}

export const getSeen = (source: ArrivalsSource): Seen | undefined => getPref<Seen | null>(seenKey(source)) ?? undefined;
export const getSeenAt = (source: ArrivalsSource): string | undefined => getSeen(source)?.at;

// `keep`: sources whose seen time is never evicted (the ★ and current accounts', the region's catalog).
export function markSeen(source: ArrivalsSource, seen: Seen, keep: readonly ArrivalsSource[] = []): void {
  setPref(seenKey(source), seen);
  evict(seenKey(source.slice(0, source.indexOf(':') + 1)), new Set([source, ...keep].map(seenKey)));
}

// Past ARRIVALS_MAX live keys under `prefix`, the least recently seen go.
function evict(prefix: string, spared: ReadonlySet<string>): void {
  const live = Object.entries(getAllPrefEntries())
    .filter(([key, entry]) => key.startsWith(prefix) && entry.value)
    .map(([key, entry]) => ({ key, at: (entry.value as Seen).at }));
  const evictable = live.filter(({ key }) => !spared.has(key)).sort((a, b) => (a.at < b.at ? -1 : 1));
  // null, not deleted: the sign-in merge would bring a missing key back from the server.
  for (const { key } of evictable.slice(0, Math.max(0, live.length - ARRIVALS_MAX))) setPref(key, null);
}

// A row's Arrived fields: `arrived` its arrival's UTC day, null for a game there from the first fetch (read
// "before `arrivedBefore`"); none for an unseen game ("—").
export interface ArrivedFields {
  arrived?: string | null;
  arrivedAfter?: string;
  arrivedBefore?: string;
}

export function arrivedFieldsOf(dates: ArrivalDates | undefined): (appid: number) => ArrivedFields {
  if (!dates) return () => ({});
  const unseen = new Set(dates.unseen);
  return (appid) => {
    if (unseen.has(appid)) return {};
    const at = dates.at[appid];
    return at
      ? { arrived: at[0], arrivedAfter: at[1], arrivedBefore: dates.since }
      : { arrived: null, arrivedBefore: dates.since };
  };
}

// The day it arrived when its two fetches fall on the same or consecutive days, else the range between them.
// UTC days, shown as they are: the server's, the same for every viewer.
export function arrivedLabel(row: ArrivedFields | undefined): string {
  if (!row?.arrived) return row?.arrivedBefore ? `before ${row.arrivedBefore}` : '—';
  if (!row.arrivedAfter || Date.parse(row.arrived) - Date.parse(row.arrivedAfter) <= 86_400_000) return row.arrived;
  return `${row.arrivedAfter} – ${row.arrived}`;
}

// Arrival days and Steam's Added are UTC days: a seen time keeps the games dated its day or later when marked (later:
// a device clock behind the server's), so New is a game dated from that day on that wasn't among them.
export function seenOf<T extends { appid: number }>(
  rows: readonly T[],
  dayOf: (row: T) => string | null | undefined,
  now = new Date(),
): Seen {
  const day = now.toISOString().slice(0, 10);
  return { at: now.toISOString(), ids: rows.filter((r) => (dayOf(r) ?? '') >= day).map((r) => r.appid) };
}

export function newAppids<T extends { appid: number }>(
  rows: readonly T[],
  dayOf: (row: T) => string | null | undefined,
  seen: Seen,
): Set<number> {
  const day = seen.at.slice(0, 10);
  const kept = new Set(seen.ids);
  return new Set(rows.filter((r) => (dayOf(r) ?? '') >= day && !kept.has(r.appid)).map((r) => r.appid));
}
