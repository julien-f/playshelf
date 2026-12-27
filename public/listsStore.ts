// Folder/GameList CRUD — the user's organizable list tree (see docs/dev/lists-and-accounts.md).
// Flat arrays keyed by parentId, not a nested structure, so rename/move/reorder is a single-item
// mutation rather than a tree walk. Backed by prefs.ts's 'folders'/'lists' keys, same one-blob
// convention every other preference here uses.
//
// This module also owns the two structural-cycle guards the design doc calls for:
//   - a dynamic list's sources[] can't (even transitively) depend back on itself, checked at
//     save/edit time rather than left to break at resolve time (see wouldCreateCycle below);
//   - a folder can't be moved into its own descendant, the same class of bug in the parentId
//     tree instead of the list-reference graph (see isDescendantFolder below) — not called out
//     explicitly in the doc, but the same "never let a structural cycle get saved" principle.
//
// accountsStore.ts calls isAccountReferenced() from here (rather than duplicating this file's
// source-scanning logic) to purge the removed accounts nothing references; this file calls its
// sweepRemovedAccounts() back from writeSwept().
import { batch } from 'solid-js';
import { getPref, setPref } from './prefs.ts';
import { union, subtract, isCombineOp } from './combine.ts';
import { EMPTY_RANKING, type RankingState } from './ranking.ts';
import { getBundleSnapshot, pruneBundleSnapshots } from './bundleSnapshots.ts';
import { sweepRemovedAccounts } from './accountsStore.ts';
import { stripTransientViewFields } from './tableViewSync.ts';
import { listPlayers, remapPlayerKeys } from './playerKeys.ts';
import type { TableViewState } from '@vates/data-table-solid';
import type { Folder, GameList, ListRef, CombineOp } from './types.ts';

const LISTS_KEY = 'lists';
const FOLDERS_KEY = 'folders';

const warnedOps = new Set<string>(); // list ids

// Repaired in the copy only, so a read never writes: the next edit of a list stores the repair.
function readLists(): GameList[] {
  const lists = getPref<GameList[]>(LISTS_KEY, []);
  for (const list of lists) {
    if (list.op === undefined || isCombineOp(list.op)) continue;
    if (!warnedOps.has(list.id))
      console.warn(`[lists] ${list.id} has an unknown combine op ("${list.op}"), read as a union`);
    warnedOps.add(list.id);
    list.op = 'union';
  }
  return lists;
}
function writeLists(lists: GameList[]): void {
  setPref(LISTS_KEY, lists);
}
function writeFolders(folders: Folder[]): void {
  setPref(FOLDERS_KEY, folders);
}

function nextOrder(parentId: string | null): number {
  const last = childrenOf(parentId).at(-1);
  return last ? last.item.order + 1 : 0;
}

// ── Reads ────────────────────────────────────────────────────────────────────────────────────

export function getFolders(): Folder[] {
  return getPref<Folder[]>(FOLDERS_KEY, []);
}

export type TreeEntry = { type: 'folder'; item: Folder } | { type: 'list'; item: GameList };

// The top level when the parent is gone: another device's late write of `lists` can bring back a deleted folder's id.
function shownParent(item: Folder | GameList, folders: Folder[]): string | null {
  return folders.some((f) => f.id === item.parentId) ? item.parentId : null;
}

// What a folder (null: the top level) holds, in order.
export function childrenOf(
  parentId: string | null,
  folders: Folder[] = getFolders(),
  lists: GameList[] = getLists(),
): TreeEntry[] {
  const here = (item: Folder | GameList) => shownParent(item, folders) === parentId;
  return [
    ...folders.filter(here).map((item) => ({ type: 'folder' as const, item })),
    ...lists.filter(here).map((item) => ({ type: 'list' as const, item })),
  ].sort((a, b) => a.item.order - b.item.order);
}

// Every folder with its full path ("Weekend / Friday"), in tree order — for pickers like Home's
// "Move to…".
export function folderPaths(folders: Folder[] = getFolders()): { id: string; path: string }[] {
  const out: { id: string; path: string }[] = [];
  const walk = (parentId: string | null, prefix: string) => {
    for (const f of folders.filter((x) => shownParent(x, folders) === parentId).sort((a, b) => a.order - b.order)) {
      const path = prefix ? `${prefix} / ${f.name}` : f.name;
      out.push({ id: f.id, path });
      walk(f.id, path);
    }
  };
  walk(null, '');
  return out;
}

// Excludes soft-deleted lists; getList still finds them.
export function getLists(): GameList[] {
  return readLists().filter((l) => !l.deletedAt);
}

export function getList(id: string): GameList | undefined {
  return readLists().find((l) => l.id === id);
}

// Each game's manual lists by name, in their stored order: the My lists column's index.
export function manualListNames(): Map<number, string[]> {
  const names = new Map<number, Set<string>>(); // two lists can share a name
  for (const l of getLists()) {
    if (l.kind !== 'manual') continue;
    for (const appid of l.appids ?? []) {
      const held = names.get(appid) ?? new Set();
      names.set(appid, held.add(l.name ?? 'list'));
    }
  }
  return new Map([...names].map(([appid, held]) => [appid, [...held]]));
}

// What a list is computed from — a dynamic list's sources, a ranked list's one source.
export function listDeps(list: Pick<GameList, 'kind' | 'sources' | 'source'>): ListRef[] {
  if (list.kind === 'dynamic') return list.sources ?? [];
  if (list.kind === 'ranked') return list.source ? [list.source] : [];
  return [];
}

const sameRef = (a: ListRef, b: ListRef): boolean =>
  a.kind === b.kind &&
  a.accountId === b.accountId &&
  a.bundleId === b.bundleId &&
  a.listId === b.listId &&
  a.name === b.name;

// The ranked lists ordering this source — several can, each by its own criterion.
export function rankingsOf(source: ListRef): GameList[] {
  return getLists().filter((l) => l.kind === 'ranked' && !!l.source && sameRef(l.source, source));
}

export function listReaches(
  list: GameList,
  match: (ref: ListRef) => boolean,
  get: (id: string) => GameList | undefined,
  seen = new Set<string>(),
): boolean {
  if (seen.has(list.id)) return false;
  seen.add(list.id);
  return listDeps(list).some((ref) => {
    if (match(ref)) return true;
    const dep = ref.kind === 'user' && ref.listId ? get(ref.listId) : undefined;
    return !!dep && listReaches(dep, match, get, seen);
  });
}

// A list's games or formula, its source lists' included, to compare: a name or a layout isn't part of it.
export function listDefinition(id: string): string {
  const lists = readLists();
  const seen = new Set<string>();
  const define = (listId: string): unknown => {
    const list = lists.find((l) => l.id === listId);
    if (!list || seen.has(listId)) return null;
    seen.add(listId);
    const deps = listDeps(list);
    return [list.kind, list.appids, list.op, deps, deps.map((ref) => (ref.listId ? define(ref.listId) : null))];
  };
  return JSON.stringify(define(id));
}

const isCreatorRef = (ref: ListRef): boolean => ref.kind === 'developer' || ref.kind === 'publisher';

// Whether a list is built, at any depth, from a source that has prices (a wishlist, a bundle, a store search, Game Pass); `get` as listHasRefreshableSource's.
export function listHasPriceSource(list: GameList, get: (id: string) => GameList | undefined): boolean {
  return listReaches(
    list,
    (ref) => ref.kind === 'account-wishlist' || ref.kind === 'bundle' || isCreatorRef(ref) || ref.kind === 'game-pass',
    get,
  );
}

// Whether a list is built, at any depth, from a bundle; `get` as listHasRefreshableSource's.
export function listHasBundleSource(list: GameList, get: (id: string) => GameList | undefined): boolean {
  return listReaches(list, (ref) => ref.kind === 'bundle', get);
}

// Whether a list is built, at any depth, from PC Game Pass, whose catalog depends on the region; `get` as listHasRefreshableSource's.
export function listHasGamePassSource(list: GameList, get: (id: string) => GameList | undefined): boolean {
  return listReaches(list, (ref) => ref.kind === 'game-pass', get);
}

// Whether a list is built, at any depth, from a fetch with an age and a forced refresh (an account, a store search, Game Pass); `get` finds its lists, a shared formula's inlined groups included.
export function listHasRefreshableSource(list: GameList, get: (id: string) => GameList | undefined): boolean {
  return listReaches(
    list,
    (ref) =>
      ref.kind === 'account-owned' || ref.kind === 'account-wishlist' || isCreatorRef(ref) || ref.kind === 'game-pass',
    get,
  );
}

// ── Cycle detection ──────────────────────────────────────────────────────────────────────────

function userListDeps(sources: ListRef[]): string[] {
  return sources.filter((s) => s.kind === 'user' && s.listId).map((s) => s.listId as string);
}

// Would giving `listId` these `sources` create a cycle (direct or transitive) in the
// user-list dependency graph? Walks the *proposed* sources for `listId` itself, then each
// other list's *currently stored* sources — so this also catches a cycle introduced by
// editing some other list further down the chain, not just a fresh self-reference.
function wouldCreateCycle(listId: string, sources: ListRef[], lists: GameList[] = readLists()): boolean {
  const visited = new Set<string>();
  const stack = [...userListDeps(sources)];
  while (stack.length) {
    const id = stack.pop() as string;
    if (id === listId) return true;
    if (visited.has(id)) continue;
    visited.add(id);
    const dep = lists.find((l) => l.id === id);
    if (!dep) continue;
    stack.push(...userListDeps(listDeps(dep)));
  }
  return false;
}

export class CycleError extends Error {
  constructor() {
    super('This would create a cycle between lists');
    this.name = 'CycleError';
  }
}

// Is a folder `candidateId` at or below `potentialAncestorId` in the parentId tree?
export function isDescendantFolder(candidateId: string, potentialAncestorId: string, folders: Folder[]): boolean {
  let current: Folder | undefined = folders.find((f) => f.id === candidateId);
  while (current) {
    if (current.id === potentialAncestorId) return true;
    current = current.parentId ? folders.find((f) => f.id === current!.parentId) : undefined;
  }
  return false;
}

// ── Referenced-by checks (soft-delete/restore) ──────────────────────────────────────────────

// Soft-deleted lists count: a kept list must still resolve; the sweep purges a deleted chain head-first.
export function isListReferenced(listId: string, lists: GameList[] = readLists()): boolean {
  return lists.some((l) => listDeps(l).some((s) => s.kind === 'user' && s.listId === listId));
}

// Any list, soft-deleted ones included: they're kept only while resolvable, so they resolve too.
export function isBundleReferenced(bundleId: string, lists: GameList[] = readLists()): boolean {
  return lists.some((l) => listDeps(l).some((s) => s.kind === 'bundle' && s.bundleId === bundleId));
}

// Soft-deleted lists count, as for bundles: they still resolve, and name the account by its slot.
export function isAccountReferenced(accountId: string): boolean {
  return readLists().some((l) =>
    listDeps(l).some((s) => (s.kind === 'account-owned' || s.kind === 'account-wishlist') && s.accountId === accountId),
  );
}

// ── Folder CRUD ──────────────────────────────────────────────────────────────────────────────

export function createFolder(name: string, parentId: string | null = null): Folder {
  const folder: Folder = { id: crypto.randomUUID(), name, parentId, order: nextOrder(parentId) };
  writeFolders([...getFolders(), folder]);
  return folder;
}

export function renameFolder(id: string, name: string): void {
  const folders = getFolders();
  const folder = folders.find((f) => f.id === id);
  if (!folder) return;
  folder.name = name;
  writeFolders(folders);
}

export function moveFolder(id: string, parentId: string | null): void {
  if (parentId === id) throw new Error('Cannot move a folder into itself');
  const folders = getFolders();
  if (parentId != null && isDescendantFolder(parentId, id, folders)) {
    throw new Error('Cannot move a folder into its own descendant');
  }
  const folder = folders.find((f) => f.id === id);
  if (!folder) return;
  folder.parentId = parentId;
  folder.order = nextOrder(parentId);
  writeFolders(folders);
}

// Deletes a folder, its contents taking its place in its own parent. Hidden (soft-deleted) lists move too.
export function deleteFolder(id: string): void {
  const folders = getFolders();
  const lists = readLists();
  const folder = folders.find((f) => f.id === id);
  if (!folder) return;
  const parentId = shownParent(folder, folders);
  const contents = childrenOf(id, folders, lists);
  const siblings = childrenOf(parentId, folders, lists).flatMap((e) => (e.item.id === id ? contents : [e]));
  contents.forEach(({ item }) => (item.parentId = parentId));
  if (contents.length) siblings.forEach(({ item }, i) => (item.order = i));
  batch(() => {
    writeLists(lists);
    writeFolders(folders.filter((f) => f.id !== id));
  });
}

// ── List CRUD ────────────────────────────────────────────────────────────────────────────────

export interface CreateListInput {
  name?: string; // omitted on a dynamic list = unnamed, labeled from its formula (listLabels.ts)
  parentId?: string | null;
  kind: 'manual' | 'dynamic' | 'ranked';
  appids?: number[];
  op?: CombineOp;
  sources?: ListRef[];
  source?: ListRef;
}

export function createList(input: CreateListInput): GameList {
  const id = crypto.randomUUID();
  const parentId = input.parentId ?? null;
  const lists = readLists();

  if (input.op !== undefined && !isCombineOp(input.op)) throw new Error('unknown op');
  if (wouldCreateCycle(id, listDeps(input), lists)) throw new CycleError();

  const now = Date.now();
  const list: GameList = {
    id,
    name: input.name,
    parentId,
    order: nextOrder(parentId),
    createdAt: now,
    updatedAt: now,
    kind: input.kind,
    ...(input.kind === 'manual'
      ? { appids: input.appids ?? [] }
      : input.kind === 'ranked'
        ? { source: input.source }
        : { op: input.op ?? 'union', sources: input.sources ?? [] }),
  };
  writeLists([...lists, list]);
  return list;
}

// `undefined` clears the name — a dynamic list falls back to being labeled by its own formula
// (listLabels.ts's listDisplayName). Stored as a deleted key rather than an explicit undefined,
// which JSON wouldn't keep anyway.
export function renameList(id: string, name: string | undefined): void {
  const lists = readLists();
  const list = lists.find((l) => l.id === id);
  if (!list) return;
  if (name == null) delete list.name;
  else list.name = name;
  list.updatedAt = Date.now();
  writeLists(lists);
}

export function moveList(id: string, parentId: string | null): void {
  const lists = readLists();
  const list = lists.find((l) => l.id === id);
  if (!list) return;
  list.parentId = parentId;
  list.order = nextOrder(parentId);
  list.updatedAt = Date.now();
  writeLists(lists);
}

// A manual list's own appids — no cycle concern, nothing to validate beyond existence; a missing
// or dynamic list is left alone.
function updateManualAppids(id: string, next: (appids: number[]) => number[]): void {
  const lists = readLists();
  const list = lists.find((l) => l.id === id);
  if (!list || list.kind !== 'manual') return;
  list.appids = next(list.appids ?? []);
  list.updatedAt = Date.now();
  writeLists(lists);
}

// Row-selection-based add/remove (ListRoute.tsx), with the same set arithmetic (combine.ts's
// union/subtract) a dynamic list's own resolve uses.
export function addAppidsToList(id: string, appids: number[]): void {
  updateManualAppids(id, (current) => [...union([new Set(current), new Set(appids)])]);
}

export function removeAppidsFromList(id: string, appids: number[]): void {
  updateManualAppids(id, (current) => [...subtract([new Set(current), new Set(appids)])]);
}

// Adds games to a manual list, or to a new one, and says so: the selection bar's and the panel's add.
export function addToManualList(
  target: { listId: string } | { newName: string },
  appids: number[],
): { listId: string; message: string } {
  const games = `${appids.length} game${appids.length === 1 ? '' : 's'}`;
  if ('newName' in target) {
    const list = createList({ name: target.newName, kind: 'manual', appids });
    return { listId: list.id, message: `Added ${games} to new list "${list.name}".` };
  }
  addAppidsToList(target.listId, appids);
  return { listId: target.listId, message: `Added ${games} to "${getList(target.listId)?.name ?? 'list'}".` };
}

// Edits a dynamic list's formula in place (same id/folder position) — the "Edit sources"
// action reopens the same setup dialog used at creation, pre-filled, and calls this to save.
export function updateDynamicList(id: string, op: CombineOp, sources: ListRef[]): void {
  const lists = readLists();
  const idx = lists.findIndex((l) => l.id === id);
  if (idx === -1 || lists[idx].kind !== 'dynamic') throw new Error('Dynamic list not found');
  if (wouldCreateCycle(id, sources, lists)) throw new CycleError();
  const old = lists[idx];
  const next = { ...old, op, sources, updatedAt: Date.now() };
  // Its layout's per-player columns follow their player to a new position.
  if (old.tableView)
    next.tableView = remapPlayerKeys(old.tableView as TableViewState, listPlayers(old), listPlayers(next));
  lists[idx] = next;
  writeSwept(lists);
}

// Changes a ranked list's source in place; its ranking is kept, filtered to the new source at
// read time (ranking.ts), so switching back restores it.
export function updateRankedSource(id: string, source: ListRef): void {
  const lists = readLists();
  const idx = lists.findIndex((l) => l.id === id);
  if (idx === -1 || lists[idx].kind !== 'ranked') throw new Error('Ranked list not found');
  if (wouldCreateCycle(id, [source], lists)) throw new CycleError();
  lists[idx] = { ...lists[idx], source, updatedAt: Date.now() };
  writeSwept(lists);
}

// A ranked list's progress, in its own pref key rather than on the list: it's written once per
// answer, and keeping it out of `lists` means neither those writes nor their (debounced, see
// prefs.ts) server pushes touch any other list.
function rankingKey(listId: string): string {
  return `ranking:${listId}`;
}

export function getRanking(listId: string): RankingState {
  return getPref<RankingState | null>(rankingKey(listId), null) ?? EMPTY_RANKING;
}

export function setRanking(listId: string, state: RankingState): void {
  setPref(rankingKey(listId), state);
}

// null rather than a delete: prefs has no key removal, and null syncs to other devices too.
function dropRanking(listId: string): void {
  if (getPref(rankingKey(listId)) != null) setPref(rankingKey(listId), null);
}

// Saved into the synced `lists` pref, so only the settings, and only when they changed.
export function setListTableView(id: string, tableView: object): void {
  const lists = readLists();
  const list = lists.find((l) => l.id === id);
  const view = stripTransientViewFields(tableView);
  if (!list) return;
  list.tableView = view;
  writeLists(lists);
}

// Hides the list while something still references it, else it's purged; says which, so a caller can tell the user.
export function deleteList(id: string): { softDeleted: boolean } {
  const lists = readLists();
  const list = lists.find((l) => l.id === id);
  if (!list) return { softDeleted: false };
  list.deletedAt = Date.now();
  return { softDeleted: writeSwept(lists).includes(list) };
}

// Writes `lists` less the soft-deleted ones nothing references any more, once: two writes could reach the server out of
// order. Then drops the rankings, bundle snapshots and soft-removed accounts only they used. Returns the lists kept.
function writeSwept(lists: GameList[]): GameList[] {
  let kept = lists;
  // Until stable: a purged list may have been the last reference to another.
  for (;;) {
    const next = kept.filter((l) => !l.deletedAt || isListReferenced(l.id, kept));
    if (next.length === kept.length) break;
    kept = next;
  }
  writeLists(kept);
  for (const l of lists) if (l.kind === 'ranked' && !kept.includes(l)) dropRanking(l.id);
  const bundles = new Set(
    kept.flatMap((l) => listDeps(l).flatMap((s) => (s.kind === 'bundle' && s.bundleId ? [s.bundleId] : []))),
  );
  pruneBundleSnapshots(bundles);
  sweepRemovedAccounts();
  return kept;
}

// For when ITAD no longer lists a bundle some saved list uses (GET /api/bundles/:id 404s): its
// last-known games become a hidden (soft-deleted) manual list that every such source is re-pointed
// at, so those lists keep their contents; the sweep purges it once nothing refers to it. Returns
// it, or nothing when there's no snapshot to keep or no list using the bundle.
export function orphanBundle(bundleId: string): GameList | undefined {
  const snapshot = getBundleSnapshot(bundleId);
  const lists = readLists();
  if (!snapshot || !isBundleReferenced(bundleId, lists)) return undefined;
  const now = Date.now();
  const orphan: GameList = {
    id: crypto.randomUUID(),
    name: `${snapshot.title} (no longer listed)`,
    parentId: null,
    order: nextOrder(null),
    createdAt: now,
    updatedAt: now,
    kind: 'manual',
    appids: snapshot.appids,
    orphanOf: { bundleId },
    deletedAt: now,
  };
  const repoint = (ref: ListRef): ListRef =>
    ref.kind === 'bundle' && ref.bundleId === bundleId ? { kind: 'user', listId: orphan.id } : ref;
  // updatedAt left alone: the list's contents didn't change, only where they're read from.
  const rewritten = lists.map((l) =>
    l.kind === 'dynamic'
      ? { ...l, sources: (l.sources ?? []).map(repoint) }
      : l.kind === 'ranked' && l.source
        ? { ...l, source: repoint(l.source) }
        : l,
  );
  writeSwept([...rewritten, orphan]);
  return orphan;
}
