// Shares, persists and resets a @vates/data-table-solid view, through prefs.ts and a one-shot URL param (see
// docs/dev/game-table.md for the "share on demand, not live-synced" reasoning).
import { batch, createEffect, createRoot, createSignal, on, untrack } from 'solid-js';
import type { SortEntry, TableViewState, ViewStateApi } from '@vates/data-table-solid';
import { getPref, setPref } from './prefs.ts';
import { diffViewLabels, stripTransientViewFields, withoutPersonalColumns } from './tableViewSync.ts';
import { absoluteUrl, currentAddress, takeParam, urlWithParams } from './urlState.ts';
import { announce } from './announce.ts';
import { copyWithFeedback, type CopyFeedback } from './clipboard.ts';
import { storageGet, storageSet } from './safeStorage.ts';

// Where a table's own view is kept: a prefs.ts key, or a user list's own tableView.
export interface ViewStore {
  load(): TableViewState;
  save(view: TableViewState): void;
}

export function prefViewStore(key: string): ViewStore {
  return { load: () => getPref<TableViewState>(key, {}), save: (view) => setPref(key, view) };
}

// The URL param a "🔗 Share layout" link carries the view in — one for every table, since a route
// only ever has one on screen (see urlState.ts's own comment on `tv`).
export const VIEW_PARAM = 'tv';

// The incoming view param, parsed and stripped from the URL (malformed too); null when absent or malformed.
function takeSharedView(): TableViewState | null {
  const raw = takeParam(VIEW_PARAM);
  if (!raw) return null;
  let view: unknown;
  try {
    view = JSON.parse(raw);
  } catch {
    return null; // malformed — fall back to the stored default
  }
  // A wrongly typed field inside is data-table's to ignore; the rest of the view still applies.
  return isRecord(view) ? (view as TableViewState) : null;
}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
// Snapshots the table's current view into VIEW_PARAM and copies the resulting link to the
// clipboard — deliberately does NOT write it to the page's own address bar (no
// `history.replaceState`): a param left sitting in the visible URL goes stale the moment the
// user makes one more change to the table, silently showing a snapshot that no longer matches
// what's on screen. The layout draft (layoutDraft's bind) already captures live state on
// every change; this link is only for handing the *current* view to someone else.
// `extraParams` are added only where the URL doesn't already set them; `dropParams` mean nothing to the recipient,
// nor do `temporary` filters (a pressed New) and the columns they show; a temporary range (a bundle's pressed tier) is shared.
// The user's own columns (PERSONAL_COLUMNS) never leave either.
export function shareTableView(
  table: ViewStateApi,
  btn: HTMLElement,
  extraParams: Record<string, string> = {},
  dropParams: string[] = [],
  temporary: TemporaryKeys = {},
  defaults: TableViewState = {},
  feedback: CopyFeedback = {},
): void {
  const params = new URLSearchParams(currentAddress().search);
  for (const key of dropParams) params.delete(key);
  for (const [key, value] of Object.entries(extraParams)) if (!params.has(key)) params.set(key, value);
  const { cols, filters: temporaryFilters, shown } = temporary;
  const view = withoutPersonalColumns(
    withoutTemporary(table.getViewState(), { cols, filters: temporaryFilters, shown }, defaults),
    defaults,
  );
  // An unchanged view is the defaults: sending `{}` would only show the recipient a "shared layout" banner.
  if (Object.keys(view).length) params.set(VIEW_PARAM, JSON.stringify(view));
  else params.delete(VIEW_PARAM);
  const url = absoluteUrl(urlWithParams(params));
  copyWithFeedback(btn, url, feedback);
}

// ── Layout drafts ─────────────────────────────────────────────────────────────────────────────

const DRAFT_PREFIX = 'steam.isonoe.net:layout-draft:';

function readDraft(id: string): TableViewState | null {
  try {
    const raw = sessionStorage.getItem(DRAFT_PREFIX + id);
    return raw ? (JSON.parse(raw) as TableViewState) : null;
  } catch {
    return null; // unavailable storage, or a corrupted value
  }
}

function writeDraft(id: string, view: TableViewState | null): void {
  storageSet('sessionStorage', DRAFT_PREFIX + id, view && JSON.stringify(view)); // refused: the draft lives on screen
}

// The stored layout a draft's changes began from, as JSON: a different one now was saved elsewhere since.
const basisKey = (id: string) => `${DRAFT_PREFIX}basis:${id}`;

export function dropDraft(id: string): void {
  writeDraft(id, null);
  storageSet('sessionStorage', basisKey(id), null);
}

// Whether `id` has a draft of more than a page or a search.
export const hasDraftLayout = (id: string): boolean => Object.keys(stripTransientViewFields(readDraft(id))).length > 0;

// Rewrites this tab's draft under `id`, if it has one, and what it began from, as the stored layout was.
export function updateDraft(id: string, update: (view: TableViewState) => TableViewState): void {
  const draft = readDraft(id);
  if (!draft) return;
  writeDraft(id, update(draft));
  const basis = storageGet('sessionStorage', basisKey(id));
  if (basis) storageSet('sessionStorage', basisKey(id), JSON.stringify(update(JSON.parse(basis))));
}

// What a route manages itself, kept out of the layout: `cols` entirely (a similarity sort), `ranges`
// only as range filters (a bundle's pressed tier, which means nothing on another bundle).
export interface TemporaryKeys {
  cols?: readonly string[];
  ranges?: readonly string[];
  filters?: readonly string[]; // value filters a control on the page sets, never part of a layout
  shown?: () => readonly string[]; // columns such a control shows while on: hidden in the layout
}

function without<T>(map: Record<string, T> | undefined, keys: readonly string[]): Record<string, T> | undefined {
  return map && Object.fromEntries(Object.entries(map).filter(([k]) => !keys.includes(k)));
}

// A shown column can make the visible ones the default, which the view then leaves out: read them from `defaults`.
const visibleWithout = (view: TableViewState, shown: readonly string[], defaults: TableViewState) =>
  shown.length ? (view.visibleCols ?? defaults.visibleCols)?.filter((key) => !shown.includes(key)) : view.visibleCols;

// `view` as a draft, a link or a new view carries it. The route puts sorted `cols` back beside Name: an order or visible
// columns written out for them alone would read as the user's own where the columns differ.
export const withoutTemporary = (
  view: TableViewState,
  { cols = [], ranges = [], filters = [], shown = () => [] }: TemporaryKeys,
  defaults: TableViewState = {},
): TableViewState => {
  const { columnOrder, visibleCols: _, ...rest } = view;
  const keep = (key: string) => !cols.includes(key);
  const sorted = (key: string) => !!view.sorts?.some((s) => s.key === key);
  const visibleCols = visibleWithout(view, shown(), defaults);
  const ownVisible = visibleCols?.filter((key) => keep(key) || !sorted(key));
  const ownColumns = visibleCols && JSON.stringify(ownVisible) !== JSON.stringify(defaults.visibleCols);
  const order = columnOrder?.filter(keep);
  const ownOrder = order && JSON.stringify(order) !== JSON.stringify(defaults.columnOrder?.filter(keep));
  return {
    ...rest,
    ...(ownOrder ? { columnOrder: order } : {}),
    ...(view.rangeFilters && ranges.length ? { rangeFilters: without(view.rangeFilters, ranges) } : {}),
    ...(view.filters && filters.length ? { filters: without(view.filters, filters) } : {}),
    ...(ownColumns ? { visibleCols } : {}),
  };
};

// What Save stores and the banner compares: no page, search or temporary keys, and a field back to
// the table's default dropped, as getViewState drops it.
function layoutOf(view: TableViewState, temporary: TemporaryKeys, defaults: TableViewState): TableViewState {
  const { cols = [], ranges = [], filters = [] } = temporary;
  const shown = temporary.shown?.() ?? [];
  const v = stripTransientViewFields(view);
  if (!cols.length && !ranges.length && !filters.length && !shown.length) return v;
  const keep = (key: string) => !cols.includes(key);
  const keepRange = (key: string) => keep(key) && !ranges.includes(key);
  const ofDefaultGroup = (e: SortEntry) =>
    !!defaults.groupBy?.includes(e.key) && !!defaults.sorts?.some((d) => d.key === e.key && d.dir === e.dir);
  const sorts = v.sorts?.filter((e) => keep(e.key));
  // Sorted by temporary columns alone, over the default grouping: they replaced the default sort.
  if (sorts && sorts.length < v.sorts!.length && sorts.every(ofDefaultGroup)) delete v.sorts;
  const fields: Partial<TableViewState> = {
    sorts: v.sorts && sorts,
    visibleCols: visibleWithout(v, shown, defaults)?.filter(keep),
    columnOrder: v.columnOrder?.filter(keep),
    rangeFilters: v.rangeFilters && Object.fromEntries(Object.entries(v.rangeFilters).filter(([k]) => keepRange(k))),
    filters: without(v.filters, filters),
  };
  for (const [field, value] of Object.entries(fields) as [keyof TableViewState, unknown][]) {
    if (value === undefined) continue;
    // Emptied by the filter: it held only temporary columns, over the default.
    if (Array.isArray(value) && !value.length && (v[field] as unknown[] | undefined)?.length) {
      delete v[field];
      continue;
    }
    const empty = Array.isArray(value) ? [] : {};
    const byDefault = field === 'columnOrder' ? defaults.columnOrder?.filter(keep) : defaults[field];
    const isDefault = JSON.stringify(value) === JSON.stringify(byDefault ?? empty);
    if (isDefault) delete v[field];
    else (v as Record<string, unknown>)[field] = value;
  }
  return v;
}

// Runs when something else (another tab, a sign-in's merge) wrote the stored layout; `apply` puts it on screen, under
// the user's unsaved one if any. Not calling it leaves the table as it is.
type FollowLayout = (apply: () => void) => void;

export interface LayoutDraft {
  // Applies the stored layout (the baseline), then a shared link's layout or this tab's draft over
  // it; viewingShared when a shared one applied (which pauses persistence).
  restore(): void;
  // Writes every future view change to `store`, the only ongoing side effect table interaction has (the URL stays
  // untouched until explicitly shared); paused while viewingShared. Returns the dispose function.
  bind(follow?: FollowLayout): () => void;
  // A 🔗 Share layout link's layout is on screen, not saved (SharedViewBanner); sharedEdited: Keep would now save
  // something else than the link's. keepShared saves it, discardShared applies the draft or stored layout instead.
  viewingShared(): boolean;
  sharedEdited(): boolean;
  // Whether discardShared has a layout of the viewer's to go back to, not just the default one.
  hasOwn(): boolean;
  // The column order of the layout applied (the link's, else the stored one), where a temporary column goes back.
  columnOrder(): readonly string[] | undefined;
  keepShared(): void;
  discardShared(): void;
  // Back to the table's defaults, as a draft; leaves a shared link's layout, for a viewer with none of their own.
  reset(): void;
  // What bind and reset write through: every change goes to the draft.
  store: ViewStore;
  // The labels of what differs from the stored layout (diffViewLabels'), empty when nothing.
  changes(): string[];
  // Whether `stored` was written by something else since these changes began: Save would replace that.
  savedElsewhere(): boolean;
  save(): void;
  discard(): void;
}

// A change stays a draft in this tab (sessionStorage, under `id`) until Save writes `stored` or Discard drops
// it; the baseline is `stored` as this table applies it, so an untouched table reads as unchanged.
export function layoutDraft(
  table: ViewStateApi,
  id: string,
  stored: ViewStore,
  temporary: TemporaryKeys = {},
  defaults: TableViewState = {},
): LayoutDraft {
  const [baseline, setBaseline] = createSignal<TableViewState>({});
  const layout = (view: TableViewState) => layoutOf(view, temporary, defaults);
  // A temporary range or filter saved before it was one (a pressed tier) isn't restored.
  const storedLayout = () => withoutTemporary(stored.load(), temporary);
  const current = () => layout(table.getViewState());
  const capture = () => setBaseline(untrack(current));
  let sharedView: TableViewState | null = null;
  const [viewingShared, setViewingShared] = createSignal(false);
  const [sharedEdited, setSharedEdited] = createSignal(false);
  // The stored layout as last applied or saved here, telling another's write apart, and as it was when the unsaved
  // changes began.
  const [lastStored, setLastStored] = createSignal('');
  const [basis, setBasis] = createSignal('');
  let saving = false;
  const readStored = () => untrack(() => JSON.stringify(stored.load()));
  const storedOver = (view: TableViewState): TableViewState => {
    const { page, searchQuery } = view;
    return { ...storedLayout(), ...(page && { page }), ...(searchQuery && { searchQuery }) };
  };
  function followStored(): void {
    setLastStored(readStored());
    const view = table.getViewState();
    const edited = draft.changes().length > 0;
    if (viewingShared() ? !hasDraftLayout(id) : !edited) setBasis(lastStored());
    batch(() => {
      table.setViewState(storedOver(view));
      capture();
      if (edited || viewingShared()) table.setViewState(view);
    });
    if (!edited && !viewingShared()) announce('Table layout updated: it was saved in another tab or device.');
  }
  const store: ViewStore = {
    load: () => readDraft(id) ?? storedLayout(),
    save: (view) => {
      const { page, searchQuery } = view;
      const changed = diffViewLabels(untrack(baseline), layout(view)).length > 0;
      if (!changed) setBasis(lastStored());
      if (!changed && !page && !searchQuery) return dropDraft(id);
      writeDraft(id, withoutTemporary(view, temporary, defaults));
      storageSet('sessionStorage', basisKey(id), basis());
    },
  };
  const draft: LayoutDraft = {
    restore() {
      setLastStored(readStored());
      setBasis(storageGet('sessionStorage', basisKey(id)) ?? lastStored());
      table.setViewState(storedLayout());
      capture();
      sharedView = takeSharedView();
      const applied = sharedView ?? readDraft(id);
      if (applied) table.setViewState(applied);
      setViewingShared(sharedView != null);
    },
    // An effect re-reading getViewState() (tracking every signal it touches), in its own root since a route can bind
    // it from an async load.
    bind: (follow = (apply) => apply()) =>
      createRoot((dispose) => {
        let pausedLayout: TableViewState | undefined;
        createEffect(() => {
          const view = table.getViewState();
          if (!viewingShared()) {
            pausedLayout = undefined;
            untrack(() => store.save(view)); // a store's save reads its own pref back
            return;
          }
          const shared = layout(view);
          pausedLayout ??= shared;
          setSharedEdited(diffViewLabels(pausedLayout, shared).length > 0);
        });
        createEffect(
          on(
            () => JSON.stringify(stored.load()),
            (now) => !saving && now !== lastStored() && follow(followStored),
            { defer: true },
          ),
        );
        return dispose;
      }),
    viewingShared,
    sharedEdited,
    hasOwn: () => [storedLayout(), readDraft(id) ?? {}].some((view) => Object.keys(layout(view)).length > 0),
    columnOrder: () => (viewingShared() ? sharedView : storedLayout())?.columnOrder,
    keepShared() {
      setViewingShared(false);
      draft.save();
    },
    discardShared() {
      table.setViewState(store.load());
      setViewingShared(false);
    },
    // A blank view state resolves to the table's own `initialViewState` (default sort included), not to nothing.
    reset() {
      table.setViewState({});
      store.save({});
      setViewingShared(false);
    },
    store,
    changes: () => diffViewLabels(baseline(), current()),
    savedElsewhere: () => draft.changes().length > 0 && basis() !== lastStored(),
    save() {
      const view = untrack(() => table.getViewState());
      saving = true;
      stored.save(layout(view));
      saving = false;
      setLastStored(readStored());
      setBasis(lastStored());
      capture();
      store.save(view);
    },
    discard() {
      dropDraft(id);
      setBasis(lastStored());
      table.setViewState(storedOver(untrack(() => table.getViewState())));
      capture();
    },
  };
  return draft;
}
