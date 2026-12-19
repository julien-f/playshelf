// When each game arrived in a list, as the server observed it, and when the viewer last marked them seen
// (docs/dev/lists-and-accounts.md#arrivals).
import { getAllPrefEntries, getPref, setPref } from './prefs.ts';
import { fmtDatePart, parseIsoDate } from './dateTime.ts';

// `account-owned:<accountId>`, `account-wishlist:<accountId>` or `game-pass:<region>`.
export type ArrivalsSource = string;

// /api/common-games' and /api/game-pass' `arrivals` (lib/arrivals.js), in epoch ms: games in `at` arrived
// between their two times; the others were there before `since`, except `unseen` ones, whose arrival nobody knows.
export interface ArrivalDates {
  since: number;
  at: Record<string, [arrived: number, after: number]>;
  unseen?: number[];
}

// Seen times sync, and the prefs blob is rewritten on every setPref: each kind of source keeps this many.
export const ARRIVALS_MAX = 12;

const seenKey = (source: ArrivalsSource) => `arrivals-seen:${source}`;

// `ids`: a Wishlist's games added the day it was marked, since Steam dates them by the day only.
export interface Seen {
  at: string;
  ids?: number[];
}

export const getSeen = (source: ArrivalsSource): Seen | undefined => getPref<Seen | null>(seenKey(source)) ?? undefined;
export const getSeenAt = (source: ArrivalsSource): string | undefined => getSeen(source)?.at;

// `keep`: sources whose seen time is never evicted (the ★ and current accounts', the region's catalog).
export function markSeen(
  source: ArrivalsSource,
  now = new Date(),
  ids?: number[],
  keep: readonly ArrivalsSource[] = [],
): void {
  setPref(seenKey(source), { at: now.toISOString(), ...(ids ? { ids } : {}) });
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

// A row's Arrived fields: `arrived` its arrival's ISO time, null for a game there from the first fetch (read
// "before `arrivedBefore`"); none for an unseen game ("—").
export interface ArrivedFields {
  arrived?: string | null;
  arrivedAfter?: string;
  arrivedBefore?: string;
}

const iso = (ms: number) => new Date(ms).toISOString();

export function arrivedFieldsOf(dates: ArrivalDates | undefined): (appid: number) => ArrivedFields {
  if (!dates) return () => ({});
  const unseen = new Set(dates.unseen);
  const before = iso(dates.since);
  return (appid) => {
    if (unseen.has(appid)) return {};
    const at = dates.at[appid];
    return at
      ? { arrived: iso(at[0]), arrivedAfter: iso(at[1]), arrivedBefore: before }
      : { arrived: null, arrivedBefore: before };
  };
}

// Calendar days from `a` to `b` in the viewer's time zone (Math.round: a DST day is 23 or 25 hours).
function localDaysBetween(a: Date, b: Date): number {
  const day = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  return Math.round((day(b) - day(a)) / 86_400_000);
}

// The day it arrived when its two fetches fall on the same or consecutive days, else the range between them.
export function arrivedLabel(row: ArrivedFields | undefined): string {
  if (!row?.arrived) return row?.arrivedBefore ? `before ${fmtDatePart(row.arrivedBefore)}` : '—';
  const arrived = parseIsoDate(row.arrived);
  const after = parseIsoDate(row.arrivedAfter);
  if (!arrived || !after || localDaysBetween(after, arrived) <= 1) return fmtDatePart(row.arrived);
  return `${fmtDatePart(row.arrivedAfter)} – ${fmtDatePart(row.arrived)}`;
}

// Arrived after both the first fetch and `seenAt`.
export function newAppids(dates: ArrivalDates, seenAt: string): Set<number> {
  const after = Math.max(dates.since, Date.parse(seenAt));
  const appids = new Set<number>();
  for (const [appid, [arrived]] of Object.entries(dates.at)) if (arrived > after) appids.add(Number(appid));
  return appids;
}
