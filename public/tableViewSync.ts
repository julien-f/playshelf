// Comparing table views: what a stored layout leaves out (page, search) and which parts of two views
// differ, for the unsaved-changes banner (tableViewPrefs.ts's layoutDraft).
import type { TableViewState } from '@vates/data-table-solid';
import { PERSONAL_COLUMNS } from './tableViewKeys.ts';

// Pagination and an in-progress search aren't a setting: never stored, synced or diffed.
const TRANSIENT_VIEW_FIELDS = ['page', 'searchQuery'] as const;

export function stripTransientViewFields(view: unknown): TableViewState {
  const v: TableViewState = { ...((view as TableViewState) ?? {}) };
  for (const f of TRANSIENT_VIEW_FIELDS) delete v[f];
  return v;
}

// Every other TableViewState field, grouped under the label its "Save/Revert" banner shows — one
// entry can map several raw fields to the same label (filters/excludeFilters/filterModes/
// rangeFilters are all just "Filters" to a person reading the banner) without losing which of
// them actually changed for the JSON-diff below.
const FIELD_LABELS: readonly (readonly [keyof TableViewState, string])[] = [
  ['visibleCols', 'Columns'],
  ['columnOrder', 'Column order'],
  ['sorts', 'Sort'],
  ['filters', 'Filters'],
  ['excludeFilters', 'Filters'],
  ['filterModes', 'Filters'],
  ['rangeFilters', 'Filters'],
  ['groupBy', 'Grouping'],
  ['collapsedGroups', 'Grouping'],
  ['pageSize', 'Page size'],
];

// The labels (deduped, in FIELD_LABELS order) of whatever differs between a stored layout and the current one,
// e.g. "Sort, Columns". Empty when there's nothing to save.
export function diffViewLabels(savedValue: unknown, currentValue: unknown): string[] {
  const saved = stripTransientViewFields(savedValue);
  const current = stripTransientViewFields(currentValue);
  const labels: string[] = [];
  for (const [field, label] of FIELD_LABELS) {
    if (JSON.stringify(current[field]) !== JSON.stringify(saved[field]) && !labels.includes(label)) {
      labels.push(label);
    }
  }
  return labels;
}

const isPersonal = (key: string): boolean => Object.hasOwn(PERSONAL_COLUMNS, key);

// Labels of the user's own columns a view shows, filters, sorts or groups by: what sharing it leaves out.
export function personalColumnsUsed(view: TableViewState): string[] {
  const used = new Set([
    ...(view.visibleCols ?? []),
    ...(view.sorts ?? []).map((s) => s.key),
    ...(view.groupBy ?? []),
    ...Object.keys({ ...view.filters, ...view.excludeFilters, ...view.rangeFilters }),
  ]);
  return Object.keys(PERSONAL_COLUMNS).flatMap((key) => (used.has(key) ? [PERSONAL_COLUMNS[key]] : []));
}

// `view` as a link may carry it: nothing of the user's own columns, a field left empty or at `defaults` dropped.
export function withoutPersonalColumns(view: TableViewState, defaults: TableViewState = {}): TableViewState {
  const v = { ...view };
  // Folded groups are keyed by value alone, kept after a regrouping: a list's name can't be told from a genre's.
  delete v.collapsedGroups;
  const setList = <K extends 'visibleCols' | 'sorts' | 'groupBy'>(field: K, kept: TableViewState[K]) => {
    if (kept?.length === v[field]?.length) return;
    if (!kept?.length || JSON.stringify(kept) === JSON.stringify(defaults[field])) delete v[field];
    else v[field] = kept;
  };
  setList(
    'visibleCols',
    v.visibleCols?.filter((key) => !isPersonal(key)),
  );
  setList(
    'sorts',
    v.sorts?.filter((s) => !isPersonal(s.key)),
  );
  setList(
    'groupBy',
    v.groupBy?.filter((key) => !isPersonal(key)),
  );
  for (const field of ['filters', 'excludeFilters', 'filterModes', 'rangeFilters'] as const) {
    if (!v[field]) continue;
    const kept = Object.entries(v[field]).filter(([key]) => !isPersonal(key));
    if (kept.length) Object.assign(v, { [field]: Object.fromEntries(kept) });
    else delete v[field];
  }
  return v;
}
