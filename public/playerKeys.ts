// A list's players and their per-player column keys, apart from listTable.ts so listsStore.ts can remap a
// stored layout without loading the table's columns (which import listsStore.ts).
import type { TableViewState } from '@vates/data-table-solid';
import type { GameList, ListRef } from './types.ts';

// Keyed by position, not account, so a comparison's shared layout fits the next one compared.
export const playedByKey = (i: number) => `playtime:${i}`;
export const recentPlayedByKey = (i: number) => `recentPlaytime:${i}`;
const PLAYER_KEY = /^(playtime|recentPlaytime):(\d+)$/;

// The players a formula compares: its top-level Owned sources, deduplicated; a nested list's never count.
export function listPlayers(list: GameList | null): string[] {
  if (list?.kind !== 'dynamic') return [];
  const ids = [
    ...new Set(
      (list.sources ?? []).flatMap((ref) => (ref.kind === 'account-owned' && ref.accountId ? [ref.accountId] : [])),
    ),
  ];
  return ids.length >= 2 ? ids : [];
}

// A comparison: a formula over players' Owned lists alone.
export function isComparison(sources: readonly ListRef[]): boolean {
  const ids = sources.map((ref) => ref.kind === 'account-owned' && ref.accountId);
  return ids.every(Boolean) && new Set(ids).size >= 2;
}

const isEmpty = (value: unknown) =>
  Array.isArray(value) ? value.length === 0 : value != null && typeof value === 'object' && !Object.keys(value).length;

// A layout's per-player keys moved to each player's new position, a removed player's dropped.
export function remapPlayerKeys(
  view: TableViewState,
  oldIds: readonly string[],
  newIds: readonly string[],
): TableViewState {
  if (oldIds.length === newIds.length && oldIds.every((id, i) => newIds[i] === id)) return view;
  // null: the key's player is gone; a key that isn't per-player is kept as is.
  const remap = (key: string): string | null => {
    const m = PLAYER_KEY.exec(key);
    if (!m) return key;
    const at = newIds.indexOf(oldIds[Number(m[2])]);
    return at === -1 ? null : `${m[1]}:${at}`;
  };
  const keys = (list: string[] | undefined) => list?.flatMap((k) => remap(k) ?? []);
  function record<T>(map: Record<string, T> | undefined) {
    if (!map) return map;
    return Object.fromEntries(
      Object.entries(map).flatMap(([k, v]) => {
        const key = remap(k);
        return key == null ? [] : [[key, v] as const];
      }),
    );
  }
  const groupBy = keys(view.groupBy);
  const next: TableViewState = {
    ...view,
    visibleCols: keys(view.visibleCols),
    columnOrder: keys(view.columnOrder),
    sorts: view.sorts?.flatMap((s) => {
      const key = remap(s.key);
      return key == null ? [] : [{ ...s, key }];
    }),
    filters: record(view.filters),
    excludeFilters: record(view.excludeFilters),
    filterModes: record(view.filterModes),
    rangeFilters: record(view.rangeFilters),
    groupBy,
    // Collapsed groups are keyed by the grouped columns' values: stale once a grouped column is dropped.
    collapsedGroups: groupBy?.length === view.groupBy?.length ? view.collapsedGroups : undefined,
  };
  // A field emptied by a removed player goes, so the table falls back to its default (an empty `sorts` reads as unsorted).
  for (const field of Object.keys(next) as (keyof TableViewState)[]) {
    const value = next[field];
    if (value === undefined || (isEmpty(value) && !isEmpty(view[field]))) delete next[field];
  }
  return next;
}
