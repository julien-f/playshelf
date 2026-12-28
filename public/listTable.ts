// A list's table — its columns, default-visible columns, sort and grouping — as a pure function of what
// the list is (docs/dev/game-table.md). No Solid here: reactive values come in as thunks.
import { compareMissingLast, datePartGroup, numericRangeGroup } from '@vates/data-table-solid';
import type { ColumnDef, SortEntry, TableViewState } from '@vates/data-table-solid';
import { fitTo, type PlayerFits, type Taste } from './tagTaste.ts';
import {
  fmt,
  insertColumnsAfter,
  similarityColumn,
  tagMatchColumn,
  CORE_COLUMNS,
  PRICE_COLUMNS,
  compareDateMissingLast,
  halfDecadeBucket,
  formatHalfDecadeBucket,
  priceTierGroup,
  compareNumMissingLast,
  compareTextMissingLast,
  OWNERSHIP_STATUS_COLUMN,
  PICK_OWNERSHIP_COLUMN,
  failedGroups,
} from './gameColumns.ts';
import { formatMoney, hoursFromMinutes, isGiveaway } from './utils.ts';
import { STATUS_LABELS, ownStatus } from './gameStatuses.ts';
import { convert, formatWithEstimate } from './currency.ts';
import { membershipColumn, MEMBERSHIP_KEY } from './membershipColumn.ts';
import { arrivedLabel } from './arrivals.ts';
import type { GameOwner } from './accountData.ts';
import { getNote } from './gameNotes.ts';
import { fmtDateTime, renderDateTime } from './dateTime.ts';
import { TIER_RANGE_TITLE, type ResolvedGame } from './bundleData.ts';
import {
  onePerGid,
  tierGroupKey,
  tierGroupLabel,
  tierKeyPrice,
  type BundlePackage,
  type BundlePricingModel,
  type BundleTierSummary,
  type TierValue,
} from './bundleRows.ts';
import { regionCurrency } from './region.ts';
import type { MembershipGroup } from './combine.ts';
import { listHasGamePassSource, listHasPriceSource } from './listsStore.ts';
import { PERSONAL_COLUMNS, type ListKind } from './tableViewKeys.ts';
import { listPlayers, playedByKey, recentPlayedByKey } from './playerKeys.ts';
import type { Game, GameList } from './types.ts';

// ── Columns ──────────────────────────────────────────────────────────────────────────────────

const PLAYTIME_COLUMN: ColumnDef<Record<string, any>> = {
  key: 'playtime',
  label: 'Played (h)',
  type: 'number',
  groupable: true,
  format: (v) => ((v as number) > 0 ? Number(v).toFixed(1) : '—'),
  rangePresets: [{ label: 'never played', max: 0 }],
  defaultSortDir: 'desc',
  groupValue: halfDecadeBucket,
  groupFormat: formatHalfDecadeBucket('h', 'Not played'),
  keepVisibleWhenGrouped: true,
  category: 'Play Time & Dates',
};

// A comparison's per-player Played columns, keyed by position (playerKeys.ts).
function playedByColumn(
  player: { label: string; owners: Map<number, GameOwner[]> },
  i: number,
): ColumnDef<Record<string, any>> {
  return {
    ...PLAYTIME_COLUMN,
    key: playedByKey(i),
    get label() {
      return `Played (h) · ${player.label}`;
    },
    // Summed over a Family's members, like myOwnership.ts's own Played; null: this player doesn't own it.
    value: (row) => {
      const minutes = playedMinutes(player.owners.get(row.appid));
      return minutes == null ? null : hoursFromMinutes(minutes);
    },
  };
}

// A player's hours in Steam's last two weeks, as of their library's copy (none once that's older too).
export const recentMinutes = (owners: GameOwner[] | undefined) => owners?.reduce((sum, o) => sum + o.recentMinutes, 0);
export const playedMinutes = (owners: GameOwner[] | undefined) => owners?.reduce((sum, o) => sum + o.minutes, 0);
function recentPlayedByColumn(
  player: { label: string; owners: Map<number, GameOwner[]> },
  i: number,
): ColumnDef<Record<string, any>> {
  return {
    key: recentPlayedByKey(i),
    get label() {
      return `Last 2 weeks (h) · ${player.label}`;
    },
    type: 'number',
    value: (row) => {
      const minutes = recentMinutes(player.owners.get(row.appid));
      return minutes == null ? null : hoursFromMinutes(minutes);
    },
    format: (v) => ((v as number) > 0 ? Number(v).toFixed(1) : '—'),
    compare: compareNumMissingLast,
    defaultSortDir: 'desc',
    groupable: true,
    groupValue: halfDecadeBucket,
    groupFormat: formatHalfDecadeBucket('h', 'Not played'),
    keepVisibleWhenGrouped: true,
    category: 'Play Time & Dates',
  };
}

const fmtPercent = (v: unknown) => (v == null ? '—' : `${v}%`);

export const TASTE_FIT_KEY = 'tasteFit';
// What Taste Fit is scored against; said in the list status (tasteFitNote), not only on hover.
export interface TasteSource {
  name: (() => string) | null; // null: no current account
  taste: Taste | null; // null: its Owned list not opened on this device yet
  linked: boolean; // someone else's account from a `?u=` link, whose Owned the viewer has no reason to open
}

// How close a game is to the current account's taste.
function tasteFitColumn(source: () => TasteSource | null): ColumnDef<Record<string, any>> {
  const taste = () => source()?.taste;
  return {
    key: TASTE_FIT_KEY,
    label: 'Taste Fit',
    type: 'number',
    value: (row) => {
      const t = taste();
      return t ? fitTo(t, row) : null;
    },
    format: fmtPercent,
    compare: compareNumMissingLast,
    defaultSortDir: 'desc',
    searchable: false,
    groupable: true,
    ...numericRangeGroup(10, '%', '—'),
    keepVisibleWhenGrouped: true,
    category: 'Classification',
  };
}

export const GROUP_FIT_KEY = 'groupFit';
// How well a game suits the comparison's least suited player, by each one's play profile.
function groupFitColumn(
  fits: () => PlayerFits | null,
  players: readonly { label: string }[],
): ColumnDef<Record<string, any>> {
  const scores = (appid: number) => fits()?.byGame.get(appid) ?? null;
  const least = (appid: number) => {
    let found: { score: number; player: number } | null = null; // not their label, read from storage each time
    for (const [player, score] of (scores(appid) ?? []).entries())
      if (score != null && (!found || score < found.score)) found = { score, player };
    return found;
  };
  return {
    key: GROUP_FIT_KEY,
    label: 'Group Fit',
    type: 'number',
    align: 'start', // its cells read as text
    value: (row) => least(row.appid)?.score ?? null,
    format: fmtPercent,
    // Names the least suited player; the title has everyone's score.
    render: (_v, row) => {
      const cell = document.createElement('span');
      const l = least(row.appid);
      cell.textContent = l ? `${l.score}% · ${players[l.player].label}` : '—';
      const s = scores(row.appid);
      if (s)
        cell.title = s
          .map((x, i) =>
            x == null ? `${players[i].label}: too few games played to tell` : `${players[i].label} ${x}%`,
          )
          .join(' · ');
      return cell;
    },
    compare: compareNumMissingLast,
    defaultSortDir: 'desc',
    searchable: false,
    groupable: true,
    ...numericRangeGroup(10, '%', '—'),
    keepVisibleWhenGrouped: true,
    category: 'Classification',
  };
}

const LAST_PLAYED_COLUMN: ColumnDef<Record<string, any>> = {
  key: 'lastPlayed',
  label: 'Last Played',
  type: 'date',
  groupable: true,
  format: fmt.str,
  compare: compareDateMissingLast,
  defaultSortDir: 'desc',
  defaultValueSort: { by: 'alpha', dir: 'desc' },
  ...datePartGroup('year', '—'),
  keepVisibleWhenGrouped: true,
  category: 'Play Time & Dates',
};

// Named, as the library's filter chip and checklist show an empty value as nothing.
const UNMARKED = 'Not marked';

// The viewer's own status (gameStatuses.ts), on their own account only; its label is the
// value, which Play next's exclusion filter matches.
const STATUS_COLUMN: ColumnDef<Record<string, any>> = {
  key: 'status',
  label: 'Status',
  groupable: true,
  value: (row) => {
    const status = ownStatus(row.appid);
    return status ? STATUS_LABELS[status] : UNMARKED;
  },
  // With a row it's a cell, a group or the search's text, where "not" must not find every unmarked game.
  format: (v, row) => (row && v === UNMARKED ? '—' : fmt.str(v)),
  compare: compareMissingLast(undefined, (v) => v === UNMARKED),
  keepVisibleWhenGrouped: true,
  category: 'Play Time & Dates',
};

// A layout stored, or shared by link, before unmarked games had a name filtered them by an empty value.
export function namingUnmarked(view: TableViewState): TableViewState {
  const named = (filters: Record<string, string[]> | undefined) =>
    filters?.status?.includes('') ? { ...filters, status: filters.status.map((v) => v || UNMARKED) } : filters;
  const filters = named(view.filters);
  const excludeFilters = named(view.excludeFilters);
  return filters === view.filters && excludeFilters === view.excludeFilters
    ? view
    : { ...view, filters, excludeFilters };
}

// The user's manual lists holding the game, whoever's list is on screen. Not searched: a search is part of a shared
// layout, and would carry a list's name.
function myListsColumn(names: () => ReadonlyMap<number, string[]>): ColumnDef<Record<string, any>> {
  return {
    key: 'myLists',
    label: PERSONAL_COLUMNS.myLists,
    value: (row) => names().get(row.appid) ?? [],
    format: fmt.arr,
    searchable: false,
    groupable: true,
    defaultValueSort: { by: 'count', dir: 'desc' },
    keepVisibleWhenGrouped: true,
    category: 'Classification',
  };
}

// The user's note on the game. No filter: its checklist would be one entry per note.
const NOTE_COLUMN: ColumnDef<Record<string, any>> = {
  key: 'note',
  label: PERSONAL_COLUMNS.note,
  value: (row) => getNote(row.appid)?.text ?? null,
  format: fmt.str,
  render: (v) => {
    if (!v) return document.createTextNode('—');
    const text = document.createElement('span');
    text.className = 'note-cell';
    text.textContent = text.title = String(v);
    return text;
  },
  compare: compareTextMissingLast,
  filterable: false,
  groupable: false,
  category: 'Classification',
};

const WISHLIST_RANK_COLUMN: ColumnDef<Record<string, any>> = {
  key: 'priority',
  label: 'Wishlist Rank',
  type: 'number',
  groupable: false, // unique per game

  format: fmt.num,
};

const WISHLIST_DATE_ADDED_COLUMN: ColumnDef<Record<string, any>> = {
  key: 'dateAdded',
  label: 'Added',
  type: 'date',
  groupable: true,
  format: fmt.str,
  compare: compareDateMissingLast,
  defaultSortDir: 'desc',
  defaultValueSort: { by: 'alpha', dir: 'desc' },
  ...datePartGroup('year', '—'),
  keepVisibleWhenGrouped: true,
  category: 'Play Time & Dates',
};

const OWNED_DEFAULT_VISIBLE = ['capsule', 'name', 'steamdbRating', 'hltbAll', 'releaseDate', 'genres', 'playtime'];

// Without the Ownership Status column, there to sort, group and filter on: Name shows the same status inline
// (gameColumns.ts's renderNameCell).
const RECENT_DEFAULT_VISIBLE = ['capsule', 'name', 'steamdbRating', 'hltbAll', 'releaseDate', 'genres'];
// When each game was last looked up (recentGames.ts); — for entries recorded before that was kept.
const LOOKED_UP_COLUMN: ColumnDef<Record<string, any>> = {
  key: 'lookedUp',
  label: 'Looked up',
  type: 'date',
  groupable: true,
  format: (v) => fmtDateTime(v as string | null),
  render: (v) => renderDateTime(v),
  compare: compareDateMissingLast,
  defaultSortDir: 'desc',
  ...datePartGroup('day', '—'),
};
// When each game's note was last changed, stamped at load: an edit doesn't move the row being read.
const NOTED_COLUMN: ColumnDef<Record<string, any>> = { ...LOOKED_UP_COLUMN, key: 'notedAt', label: 'Noted' };
// When each game appeared in Owned or PC Game Pass, as the server saw it (arrivals.ts): a day or a range; the
// first fetch's games read "before" its date. The value is the arrival's UTC day, the same for every viewer.
const ARRIVED_COLUMN: ColumnDef<Record<string, any>> = {
  ...LOOKED_UP_COLUMN,
  key: 'arrived',
  label: 'Arrived',
  format: (_, row) => arrivedLabel(row),
  render: (_, row) => document.createTextNode(arrivedLabel(row)),
  category: 'Play Time & Dates',
};
// The New tile's filter (newOnly), also set from the header; never part of a layout: New means nothing to a recipient.
export const NEW_KEY = 'arrivalNew';
export const NEW_VALUE = 'New';
function newColumn(newGames: () => ReadonlySet<number> | null): ColumnDef<Record<string, any>> {
  return {
    key: NEW_KEY,
    label: 'Arrival',
    type: 'string',
    value: (row) => (newGames()?.has(row.appid) ? NEW_VALUE : 'Seen'),
    format: fmt.str,
    searchable: false,
    groupable: true,
    category: 'Play Time & Dates',
  };
}
// Show only these on a failure line: its group's rows, read in the table's own memo; never part of a layout.
export const FAILED_KEY = 'failedLookup';
function failedColumn(): ColumnDef<Record<string, any>> {
  return {
    key: FAILED_KEY,
    label: "Didn't answer",
    value: (row) => failedGroups(row),
    format: fmt.arr,
    searchable: false,
    sortable: false,
    groupable: false,
    filterable: false, // filtered from the status line only, which also shows the failing sources' columns
    category: 'Extras',
  };
}
// The Free now tile's filter; never part of a layout, and apart from Price Status so it narrows Bargains and hands it back.
export const FREE_KEY = 'freeNow';
export const FREE_VALUE = 'Free now';
const FREE_COLUMN: ColumnDef<Record<string, any>> = {
  key: FREE_KEY,
  label: 'Giveaway',
  value: (row) => (isGiveaway(row) ? FREE_VALUE : null),
  format: fmt.str,
  searchable: false,
  sortable: false,
  groupable: false,
  filterable: false,
  category: 'Pricing',
};
const LOOKED_UP_DEFAULT_VISIBLE = ['lookedUp', ...RECENT_DEFAULT_VISIBLE];
const LOOKED_UP_DEFAULT_SORT: SortEntry[] = [{ key: 'lookedUp', dir: 'desc' }];
const NOTES_DEFAULT_VISIBLE = ['note', 'notedAt', ...RECENT_DEFAULT_VISIBLE];
const NOTES_DEFAULT_SORT: SortEntry[] = [{ key: 'notedAt', dir: 'desc' }];
const WISHLIST_DEFAULT_VISIBLE = [
  'capsule',
  'name',
  'dateAdded',
  'steamdbRating',
  TASTE_FIT_KEY,
  'hltbAll',
  'releaseDate',
  'genres',
  'hasDemo',
  'bestDealPrice',
  'bestDealCut',
];

function renderAddonBadge(v: unknown): Node {
  if (v === undefined) return document.createTextNode('…');
  const span = document.createElement('span');
  span.className = 'chip--label chip--label-neutral';
  span.textContent = v ? 'Add-on' : 'Base';
  return span;
}

// A `null` tier price means "no single fixed price" (in practice, a pick-and-mix "Build Your
// Own" tier), not free — an actual free/pay-what-you-want tier is a real `{amount: 0}`.
function renderTierPrice(v: unknown, row: Record<string, any>): Node {
  const price =
    v === undefined
      ? '…'
      : v == null
        ? 'Varies'
        : v === 0
          ? 'Free'
          : row.tierPriceMax != null
            ? `${formatMoney(Number(v), row.tierCurrency)}–${formatWithEstimate(row.tierPriceMax, row.tierCurrency, regionCurrency())}`
            : formatWithEstimate(Number(v), row.tierCurrency, regionCurrency(), row.tierPerGame ? '/game' : '');
  const pkg: BundlePackage | null | undefined = row.bundlePackage;
  // A package-mate's pick is its lead row's, so only the lead carries the per-game rate.
  const included = pkg && row.tierPerGame && !pkg.lead;
  const title = [included && `Included in the ${pkg.title} pick`, row.tierPriceMax != null && TIER_RANGE_TITLE].filter(
    Boolean,
  );
  if (!title.length) return document.createTextNode(price);
  const span = document.createElement('span');
  span.title = title.join('. ');
  span.textContent = included ? 'included' : price;
  return span;
}

const TIER_PRICE_COLUMN: ColumnDef<Record<string, any>> = {
  key: 'tierPrice',
  label: 'Tier Price',
  type: 'number',
  groupable: true,
  format: (v) => (v == null ? 'Varies' : v === 0 ? 'Free' : Number(v).toFixed(2)),
  render: renderTierPrice,
  compare: compareNumMissingLast,
  defaultSortDir: 'asc',
  ...priceTierGroup((row) => row.tierCurrency, 'Varies'),
  keepVisibleWhenGrouped: true,
  category: 'Pricing',
};
const ADDON_COLUMN: ColumnDef<Record<string, any>> = {
  key: 'addon',
  label: 'Add-on',
  groupable: true,
  format: (v) => (v ? 'Add-on' : 'Base'),
  render: renderAddonBadge,
  category: 'Classification',
};

const BUNDLE_DEFAULT_VISIBLE = [
  'capsule',
  'name',
  'tierPrice',
  'bestDealPrice',
  'bestDealCut',
  'steamdbRating',
  TASTE_FIT_KEY,
  'hltbAll',
  'releaseDate',
  'genres',
];
const BUNDLE_DEFAULT_SORT: SortEntry[] = [
  { key: 'tierPrice', dir: 'asc' },
  { key: 'steamdbRating', dir: 'desc' },
];
// A pick-and-mix bundle: one rate for every game (in the hero and the selection bar), so hidden by default.
const PICK_PRICE_COLUMN = { ...TIER_PRICE_COLUMN, label: 'Per pick' };
// A tiered or fixed-price bundle's Tier Price: grouped by its exact tiers, each header saying what the tier
// costs over the one below (static, from the bundle), its price then left out of the rows.
function bundleTierColumn(
  meta: { tiers: BundleTierSummary[]; model: BundlePricingModel },
  games: readonly ResolvedGame[],
  values: () => ReadonlyMap<number, TierValue> | null,
): ColumnDef<Record<string, any>> {
  const rangeMax = new Map(
    games.flatMap((g) =>
      !g.addon && g.tierPrice != null && g.tierPriceMax != null ? [[g.tierPrice, g.tierPriceMax]] : [],
    ),
  );
  const target = regionCurrency();
  const currency = games.find((g) => g.tierCurrency)?.tierCurrency;
  // Keyed so an add-on sorts after the base tiers and a pressed tier's `<= price` range leaves it out.
  return {
    ...TIER_PRICE_COLUMN,
    value: (row) => (row.tierPrice == null ? null : tierGroupKey(row)),
    // In the bundle's currency, so a filter chip reads "≤ €5.00", not "≤ 5.00".
    format: (v) => {
      const price = v == null ? null : tierKeyPrice(Number(v)).price;
      return price ? formatMoney(price, currency) : TIER_PRICE_COLUMN.format!(price);
    },
    render: (_v, row) => renderTierPrice(row.tierPrice, row),
    groupValue: (_v, row) => tierGroupKey(row),
    groupFormat: (key) =>
      tierGroupLabel(Number(key), meta.tiers, meta.model, rangeMax, target, values()?.get(Number(key))),
    keepVisibleWhenGrouped: false,
  };
}
const PICK_BUNDLE_DEFAULT_VISIBLE = BUNDLE_DEFAULT_VISIBLE.filter((key) => key !== 'tierPrice');
const PICK_BUNDLE_DEFAULT_SORT: SortEntry[] = [
  { key: 'ownershipStatus', dir: 'asc' },
  { key: 'steamdbRating', dir: 'desc' },
];

// A ranked list's own order (ranking.ts) — unranked/excluded games have no rank and sort last.
const RANK_COLUMN: ColumnDef<Record<string, any>> = {
  key: 'rank',
  label: 'Rank',
  type: 'number',
  groupable: false, // unique per game
  format: fmt.num,
  compare: compareNumMissingLast,
  defaultSortDir: 'asc',
};
const RANKED_DEFAULT_VISIBLE = ['rank', ...RECENT_DEFAULT_VISIBLE];
const PRICED_DEFAULT_VISIBLE = ['bestDealPrice', 'bestDealCut'];
export const PRICE_KEYS = new Set(PRICE_COLUMNS.map((c) => c.key));

// The price columns a group header totals: what its games cost at that price.
const TOTALLED_PRICE_KEYS = new Set(['steamRegular', 'bestDealPrice', 'lowAll', 'lowY1', 'lowM3']);
type PriceTotal = 'loading' | { amount: number; estimated: boolean; incomplete: boolean };

// A group's total of `key` in the region currency, each game once (`keyOf`: a Steam package's rows
// each carry the whole package's price); a game every player owns isn't priced, so not missing.
function priceTotal(
  key: string,
  keyOf: (row: Record<string, any>) => string | number,
): Pick<ColumnDef<Record<string, any>>, 'aggregate' | 'aggregateFormat'> {
  return {
    aggregate: (rows): PriceTotal | null => {
      const target = regionCurrency();
      let amount = 0;
      let priced = 0;
      let estimated = false;
      let incomplete = false;
      for (const row of onePerGid(rows, keyOf)) {
        if (row.pricesNotAsked) continue;
        const v = row[key];
        if (v === undefined) return 'loading';
        const currency = row.priceCurrency ?? target;
        const converted = v == null ? null : convert(Number(v), currency, target);
        if (converted == null) incomplete = true;
        else {
          amount += converted;
          priced++;
          estimated ||= currency !== target;
        }
      }
      return priced ? { amount, estimated, incomplete } : null;
    },
    aggregateFormat: (value) => {
      const total = value as PriceTotal;
      if (total === 'loading') return '…';
      const money = formatMoney(total.amount, regionCurrency());
      return total.incomplete ? `≥ ${money}` : total.estimated ? `≈ ${money}` : money;
    },
  };
}
const RANKED_DEFAULT_SORT: SortEntry[] = [{ key: 'rank', dir: 'asc' }];

const DEFAULT_SORT: SortEntry[] = [{ key: 'steamdbRating', dir: 'desc' }];

// ── What a list is ────────────────────────────────────────────────────────────────────────────

// The one source a route kind shows, when it has no formula of its own: each has its own column set.
export type ListSource = 'owned' | 'wishlist' | 'recent' | 'bundle' | 'creator' | 'game-pass' | 'notes';
const KIND_SOURCES: Partial<Record<ListKind, ListSource>> = {
  owned: 'owned',
  wishlist: 'wishlist',
  recent: 'recent',
  bundle: 'bundle',
  creator: 'creator',
  'game-pass': 'game-pass',
  notes: 'notes',
};

export interface ListTraits {
  source: ListSource | null; // null: a formula (a saved, shared or compared list)
  stored: boolean; // a saved list: the current account's Played and Last Played columns
  players: string[]; // account ids, one per top-level Owned source when there are 2+, a Family once
  priced: boolean; // its rows are priced by appid
  pricedByPlayers: boolean; // priced only for what a player lacks: no priced source
  tiered: boolean; // rows carry a bundle source's Tier Price, as loaded
  gamePass: boolean;
  ranked: boolean;
  pickBundle: boolean; // a pick-and-mix bundle, as loaded
}

// What a list is, from its kind and, for a saved, shared or compared list, its formula.
export function listTraits(
  kind: ListKind,
  list: GameList | null,
  get: (id: string) => GameList | undefined,
  loaded: { tiered?: boolean; pickBundle?: boolean } = {},
): ListTraits {
  const source = KIND_SOURCES[kind] ?? null;
  const players = listPlayers(list);
  // A bundle page prices its games by their own ITAD ids, not by appid.
  const pricedSource =
    source === 'wishlist' ||
    source === 'creator' ||
    source === 'game-pass' ||
    (!!list && listHasPriceSource(list, get));
  // What a player would buy; an Intersect's rows every player owns.
  const playersBuy = players.length > 0 && list?.op !== 'intersect';
  return {
    source,
    stored: !!list?.id,
    players,
    priced: pricedSource || playersBuy,
    pricedByPlayers: !pricedSource && playersBuy,
    tiered: !!loaded.tiered,
    gamePass: source === 'game-pass' || (!!list && listHasGamePassSource(list, get)),
    ranked: list?.kind === 'ranked',
    pickBundle: !!loaded.pickBundle,
  };
}

// The rows a list with players prices: those a player lacks. A player whose owners aren't loaded yet is left out.
export function rowsToPrice<T extends { appid: number }>(
  rows: readonly T[],
  owners: readonly (ReadonlyMap<number, unknown> | undefined)[],
): T[] {
  const loaded = owners.filter((o) => o !== undefined);
  return rows.filter((row) => loaded.some((o) => !o.has(row.appid)));
}

// ── A list's table ────────────────────────────────────────────────────────────────────────────

// A player, as their per-player columns read them.
export interface TablePlayer {
  label: string;
  owners: Map<number, GameOwner[]>;
}

export interface ListTableInputs {
  itad: boolean; // IsThereAnyDeal configured: no price columns without it
  bundleMeta: { tiers: BundleTierSummary[]; model: BundlePricingModel } | null;
  bundleGames: readonly ResolvedGame[];
  arrivals: boolean;
  newSource: boolean;
  tastePresent: boolean; // a stored taste for Taste Fit to score against
  groups: MembershipGroup[] | null;
  sourceNames: () => ReadonlyMap<string, string>; // each source's key and label, in source order
  players: readonly TablePlayer[]; // traits.players' as collected by the load, in their order
  // Read inside the table's own memos.
  tierValues: () => ReadonlyMap<number, TierValue> | null;
  groupFits: () => PlayerFits | null;
  newGames: () => ReadonlySet<number> | null;
  selectedTags: () => ReadonlySet<string> | undefined;
  allTags: () => boolean;
  similarityScores: () => ReadonlyMap<number, number> | null;
  tasteFitSource: () => TasteSource | null;
  myLists: () => ReadonlyMap<number, string[]>; // listsStore.ts's manualListNames
}

// The column in `order` that `key` goes back after: its nearest predecessor in `home`, the `lead` columns aside since
// they may be away too; the last one when `home` doesn't list it (a saved order leaves the lead columns out).
export function columnBefore(
  key: string,
  home: readonly string[],
  order: readonly string[],
  lead: readonly string[],
): string | undefined {
  const others = order.filter((k) => !lead.includes(k));
  const predecessors = home.slice(0, Math.max(home.indexOf(key), 0));
  return predecessors.reverse().find((k) => others.includes(k)) ?? others.at(-1);
}

export interface ListTable {
  columns: ColumnDef<Game>[];
  defaultVisible: string[];
  sort: SortEntry[];
  groupBy: string[] | null;
}

// CORE_COLUMNS, with what the list adds inserted where it belongs.
function listColumns(traits: ListTraits, inputs: ListTableInputs, pricesShown: boolean): ColumnDef<Game>[] {
  const { source, stored, ranked, tiered, pickBundle } = traits;
  const { players, bundleMeta, bundleGames } = inputs;
  const gids = new Map(bundleGames.map((g) => [g.appid, g.gid]));
  const keyOf = (row: Record<string, any>) => gids.get(row.appid) ?? row.appid;
  // A Pick & mix bundle's picks are a choice, not a tier to cost.
  const priceColumns = pickBundle
    ? PRICE_COLUMNS
    : PRICE_COLUMNS.map((c) => (TOTALLED_PRICE_KEYS.has(c.key) ? { ...c, ...priceTotal(c.key, keyOf) } : c));
  // The current account's own columns; with players, each one's Played replaces its own.
  const ownColumns = source === 'owned' || stored;

  let columns = CORE_COLUMNS;
  // At one place, the last added comes first.
  const add = (afterKey: string, ...added: ColumnDef<Record<string, any>>[]) => {
    columns = insertColumnsAfter(columns, afterKey, ...added);
  };
  if (ranked) add('capsule', RANK_COLUMN);
  if (source === 'recent') add('capsule', LOOKED_UP_COLUMN);
  if (source === 'notes') add('name', NOTE_COLUMN, NOTED_COLUMN); // the note first: a phone shows one column past the name

  if (pricesShown) add('name', ...priceColumns, FREE_COLUMN);
  if (source === 'bundle')
    add(
      'name',
      pickBundle ? PICK_PRICE_COLUMN : bundleTierColumn(bundleMeta!, bundleGames, inputs.tierValues),
      ADDON_COLUMN,
    );
  else if (tiered && pricesShown && !ranked) add('name', TIER_PRICE_COLUMN);
  if (source === 'wishlist') add('name', WISHLIST_RANK_COLUMN);
  else if (source !== 'owned') add('name', pickBundle ? PICK_OWNERSHIP_COLUMN : OWNERSHIP_STATUS_COLUMN);

  add('hltbCompletionist', STATUS_COLUMN);
  if (players.length)
    add(
      'hltbCompletionist',
      ...players.map(playedByColumn),
      ...players.map(recentPlayedByColumn),
      groupFitColumn(inputs.groupFits, players),
    );
  else if (ownColumns) add('hltbCompletionist', PLAYTIME_COLUMN, LAST_PLAYED_COLUMN);

  if (source === 'wishlist') add('releaseDate', WISHLIST_DATE_ADDED_COLUMN);
  if (inputs.arrivals) add('releaseDate', ARRIVED_COLUMN);
  add('releaseDate', failedColumn());
  if (inputs.newSource) add('releaseDate', newColumn(inputs.newGames));

  add(
    'tags',
    tagMatchColumn(inputs.selectedTags, inputs.allTags),
    similarityColumn(inputs.similarityScores),
    tasteFitColumn(inputs.tasteFitSource),
    myListsColumn(inputs.myLists),
    ...(source === 'notes' ? [] : [NOTE_COLUMN]),
  );
  const { groups, sourceNames } = inputs;
  const listed = columns as unknown as ColumnDef<Game>[];
  return groups
    ? [...listed, membershipColumn(groups, [...sourceNames().keys()], sourceNames, players.length > 0)]
    : listed;
}

export function listTable(traits: ListTraits, inputs: ListTableInputs): ListTable {
  const { source, ranked, tiered, pickBundle } = traits;
  const { players } = inputs;
  // A bundle page prices its games by their own ITAD ids; it isn't shown at all without IsThereAnyDeal.
  const pricesShown = source === 'bundle' || (traits.priced && inputs.itad);
  const listDefaultVisible = ranked
    ? [...RANKED_DEFAULT_VISIBLE, ...(pricesShown ? PRICED_DEFAULT_VISIBLE : [])]
    : source === 'wishlist'
      ? WISHLIST_DEFAULT_VISIBLE.filter((key) => pricesShown || !PRICE_KEYS.has(key))
      : source === 'bundle'
        ? pickBundle
          ? PICK_BUNDLE_DEFAULT_VISIBLE
          : BUNDLE_DEFAULT_VISIBLE
        : players.length
          ? // Best Deal only: the per-player columns fill the width.
            [
              ...RECENT_DEFAULT_VISIBLE,
              ...players.map((_, i) => playedByKey(i)),
              GROUP_FIT_KEY,
              ...(pricesShown ? ['bestDealPrice'] : []),
            ]
          : pricesShown
            ? [...RECENT_DEFAULT_VISIBLE, ...(tiered ? ['tierPrice'] : []), ...PRICED_DEFAULT_VISIBLE]
            : source === 'recent'
              ? LOOKED_UP_DEFAULT_VISIBLE
              : source === 'notes'
                ? NOTES_DEFAULT_VISIBLE
                : source === 'owned'
                  ? OWNED_DEFAULT_VISIBLE
                  : source === 'creator' || source === 'game-pass'
                    ? [...RECENT_DEFAULT_VISIBLE, TASTE_FIT_KEY]
                    : RECENT_DEFAULT_VISIBLE;
  // A Taste Fit with no taste on this device would be a column of "—": hidden until there is one.
  const defaultVisible = listDefaultVisible.filter((key) => key !== TASTE_FIT_KEY || inputs.tastePresent);
  const sort = ranked
    ? RANKED_DEFAULT_SORT
    : source === 'bundle'
      ? pickBundle
        ? PICK_BUNDLE_DEFAULT_SORT
        : BUNDLE_DEFAULT_SORT
      : source === 'recent'
        ? LOOKED_UP_DEFAULT_SORT
        : source === 'notes'
          ? NOTES_DEFAULT_SORT
          : DEFAULT_SORT;
  const { groups } = inputs;
  return {
    columns: listColumns(traits, inputs, pricesShown),
    defaultVisible,
    sort: groups ? [{ key: MEMBERSHIP_KEY, dir: 'asc' }, ...sort] : sort,
    groupBy: groups ? [MEMBERSHIP_KEY] : source === 'bundle' ? [pickBundle ? 'ownershipStatus' : 'tierPrice'] : null,
  };
}
