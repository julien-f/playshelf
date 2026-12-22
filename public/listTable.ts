// A list's table — its columns, default-visible columns, sort and grouping — as a pure function of what
// the list is (docs/dev/game-table.md). No Solid here: reactive values come in as thunks.
import { datePartGroup, numericRangeGroup } from '@vates/data-table-solid';
import type { ColumnDef, SortEntry } from '@vates/data-table-solid';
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
  OWNERSHIP_STATUS_COLUMN,
  PICK_OWNERSHIP_COLUMN,
  failedGroups,
} from './gameColumns.ts';
import { formatMoney, hoursFromMinutes } from './utils.ts';
import { STATUS_LABELS, getStatus } from './gameStatuses.ts';
import { convert, formatWithEstimate } from './currency.ts';
import { membershipColumn, MEMBERSHIP_KEY } from './membershipColumn.ts';
import { showingMyAccount } from './accountsStore.ts';
import { arrivedLabel } from './arrivals.ts';
import type { GameOwner } from './accountData.ts';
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
import type { ListKind } from './tableViewKeys.ts';
import { listPlayers, playedByKey, recentPlayedByKey } from './playerKeys.ts';
import type { Game, GameList } from './types.ts';

// ── Columns — ported verbatim from library.tsx's own (see its comments for the full reasoning
// behind each column's grouping/format/category choices) ──────────────────────────────────────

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
    label: `Played (h) · ${player.label}`,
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
    label: `Last 2 weeks (h) · ${player.label}`,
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
  label: string | null; // null: no current account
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
function groupFitColumn(fits: () => PlayerFits | null, labels: string[]): ColumnDef<Record<string, any>> {
  const scores = (appid: number) => fits()?.byGame.get(appid) ?? null;
  const least = (appid: number) => {
    let found: { score: number; label: string } | null = null;
    for (const [i, score] of (scores(appid) ?? []).entries())
      if (score != null && (!found || score < found.score)) found = { score, label: labels[i] };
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
      cell.textContent = l ? `${l.score}% · ${l.label}` : '—';
      const s = scores(row.appid);
      if (s)
        cell.title = s
          .map((x, i) => (x == null ? `${labels[i]}: too few games played to tell` : `${labels[i]} ${x}%`))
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

// The viewer's own status (gameStatuses.ts), on their own account's games only; its label is the
// value, which Play next's exclusion filter matches.
const STATUS_COLUMN: ColumnDef<Record<string, any>> = {
  key: 'status',
  label: 'Status',
  groupable: true,
  value: (row) => {
    const status = showingMyAccount() ? getStatus(row.appid) : null;
    return status && STATUS_LABELS[status];
  },
  format: fmt.str,
  keepVisibleWhenGrouped: true,
  category: 'Play Time & Dates',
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

const OWNED_COLUMNS = insertColumnsAfter(
  CORE_COLUMNS,
  'hltbCompletionist',
  PLAYTIME_COLUMN,
  LAST_PLAYED_COLUMN,
  STATUS_COLUMN,
);
const OWNED_DEFAULT_VISIBLE = ['capsule', 'name', 'steamdbRating', 'hltbAll', 'releaseDate', 'genres', 'playtime'];

// 'recent' (the "Recently Looked Up" system list) is CORE_COLUMNS plus OWNERSHIP_STATUS_COLUMN
// (gameColumns.ts) — a recent lookup isn't necessarily owned or wishlisted (that's exactly the
// point of the column), so none of owned's Played/Last Played or wishlist's price cluster apply
// here. Hidden by default (not in RECENT_DEFAULT_VISIBLE below) — CORE_COLUMNS' own Name column
// already renders the same status inline (color + a ✓/♥ badge, see gameColumns.ts's
// renderNameCell), so this dedicated column is there for sort/group/filter, not a default-visible
// restatement of what the Name column right next to it already shows.
const RECENT_COLUMNS = insertColumnsAfter(CORE_COLUMNS, 'name', OWNERSHIP_STATUS_COLUMN);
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
const LOOKED_UP_COLUMNS = insertColumnsAfter(RECENT_COLUMNS, 'capsule', LOOKED_UP_COLUMN);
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
const LOOKED_UP_DEFAULT_VISIBLE = ['lookedUp', ...RECENT_DEFAULT_VISIBLE];
const LOOKED_UP_DEFAULT_SORT: SortEntry[] = [{ key: 'lookedUp', dir: 'desc' }];
// A user list also gets the current account's Played/Last Played (stamped from myOwnership.ts,
// the same fetch as the ✓/♥ markers) — hidden by default, there to filter/sort on.
const USER_COLUMNS = insertColumnsAfter(
  RECENT_COLUMNS,
  'hltbCompletionist',
  PLAYTIME_COLUMN,
  LAST_PLAYED_COLUMN,
  STATUS_COLUMN,
);

const WISHLIST_COLUMNS = insertColumnsAfter(
  insertColumnsAfter(insertColumnsAfter(CORE_COLUMNS, 'name', WISHLIST_RANK_COLUMN), 'priority', ...PRICE_COLUMNS),
  'releaseDate',
  WISHLIST_DATE_ADDED_COLUMN,
);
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

// OWNERSHIP_STATUS_COLUMN hidden by default here too, same reasoning as RECENT_DEFAULT_VISIBLE
// above — the Name column right next to it already shows the same status inline.
const BUNDLE_COLUMNS = insertColumnsAfter(
  insertColumnsAfter(CORE_COLUMNS, 'name', OWNERSHIP_STATUS_COLUMN, TIER_PRICE_COLUMN, ADDON_COLUMN),
  'addon',
  ...PRICE_COLUMNS,
);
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
// A pick-and-mix bundle: one rate for every game (in the hero and the selection bar), so no Per pick
// column; grouped by what to pick first.
const PICK_BUNDLE_COLUMNS = BUNDLE_COLUMNS.map((c) =>
  c.key === 'ownershipStatus' ? PICK_OWNERSHIP_COLUMN : c.key === 'tierPrice' ? { ...c, label: 'Per pick' } : c,
);
// A tiered or fixed-price bundle: grouped by its exact tiers, each header saying what the tier costs over
// the one below (static, from the bundle), its price then left out of the rows.
function bundleColumns(
  meta: { tiers: BundleTierSummary[]; model: BundlePricingModel },
  games: readonly ResolvedGame[],
  values: () => ReadonlyMap<number, TierValue> | null,
): ColumnDef<Record<string, any>>[] {
  const rangeMax = new Map(
    games.flatMap((g) =>
      !g.addon && g.tierPrice != null && g.tierPriceMax != null ? [[g.tierPrice, g.tierPriceMax]] : [],
    ),
  );
  const target = regionCurrency();
  const currency = games.find((g) => g.tierCurrency)?.tierCurrency;
  // Keyed so an add-on sorts after the base tiers and a pressed tier's `<= price` range leaves it out.
  const column: ColumnDef<Record<string, any>> = {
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
  return BUNDLE_COLUMNS.map((c) => (c.key === 'tierPrice' ? column : c));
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
const RANKED_COLUMNS = insertColumnsAfter(USER_COLUMNS, 'capsule', RANK_COLUMN);
const RANKED_DEFAULT_VISIBLE = ['rank', ...RECENT_DEFAULT_VISIBLE];
// A user list built from a wishlist or a bundle keeps the price columns of its source.
const USER_PRICED_COLUMNS = insertColumnsAfter(USER_COLUMNS, 'ownershipStatus', ...PRICE_COLUMNS);
const USER_TIERED_COLUMNS = insertColumnsAfter(USER_COLUMNS, 'ownershipStatus', TIER_PRICE_COLUMN, ...PRICE_COLUMNS);
const RANKED_PRICED_COLUMNS = insertColumnsAfter(RANKED_COLUMNS, 'ownershipStatus', ...PRICE_COLUMNS);
const PRICED_DEFAULT_VISIBLE = ['bestDealPrice', 'bestDealCut'];
// A shared formula with a bundle source ("What does this add?") keeps that bundle's Tier Price too.
const SHARED_PRICED_COLUMNS = insertColumnsAfter(RECENT_COLUMNS, 'ownershipStatus', ...PRICE_COLUMNS);
const SHARED_TIERED_COLUMNS = insertColumnsAfter(
  RECENT_COLUMNS,
  'ownershipStatus',
  TIER_PRICE_COLUMN,
  ...PRICE_COLUMNS,
);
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
const WISHLIST_NOPRICE_COLUMNS = WISHLIST_COLUMNS.filter((c) => !PRICE_KEYS.has(c.key));
const RANKED_DEFAULT_SORT: SortEntry[] = [{ key: 'rank', dir: 'asc' }];

const DEFAULT_SORT: SortEntry[] = [{ key: 'steamdbRating', dir: 'desc' }];

// ── What a list is ────────────────────────────────────────────────────────────────────────────

// The one source a route kind shows, when it has no formula of its own: each has its own column set.
export type ListSource = 'owned' | 'wishlist' | 'recent' | 'bundle' | 'creator' | 'game-pass';
const KIND_SOURCES: Partial<Record<ListKind, ListSource>> = {
  owned: 'owned',
  wishlist: 'wishlist',
  recent: 'recent',
  bundle: 'bundle',
  creator: 'creator',
  'game-pass': 'game-pass',
};

export interface ListTraits {
  source: ListSource | null; // null: a formula (a saved, shared or compared list)
  stored: boolean; // a saved list: the current account's Played, Last Played and Status columns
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
  sourceNames: Map<string, string>; // each source's key and label, in source order
  players: readonly TablePlayer[]; // traits.players' as collected by the load, in their order
  // Read inside the table's own memos.
  tierValues: () => ReadonlyMap<number, TierValue> | null;
  groupFits: () => PlayerFits | null;
  newGames: () => ReadonlySet<number> | null;
  selectedTags: () => ReadonlySet<string> | undefined;
  allTags: () => boolean;
  similarityScores: () => ReadonlyMap<number, number> | null;
  tasteFitSource: () => TasteSource | null;
}

export interface ListTable {
  columns: ColumnDef<Game>[];
  defaultVisible: string[];
  sort: SortEntry[];
  groupBy: string[] | null;
}

export function listTable(traits: ListTraits, inputs: ListTableInputs): ListTable {
  const { source, stored, ranked, tiered, pickBundle } = traits;
  const { players } = inputs;
  const pricesShown = traits.priced && inputs.itad;
  const pricedColumns = tiered ? SHARED_TIERED_COLUMNS : SHARED_PRICED_COLUMNS;
  const listColumns = ranked
    ? pricesShown
      ? RANKED_PRICED_COLUMNS
      : RANKED_COLUMNS
    : source === 'wishlist'
      ? pricesShown
        ? WISHLIST_COLUMNS
        : WISHLIST_NOPRICE_COLUMNS
      : source === 'bundle'
        ? pickBundle
          ? PICK_BUNDLE_COLUMNS
          : bundleColumns(inputs.bundleMeta!, inputs.bundleGames, inputs.tierValues)
        : source === 'recent'
          ? LOOKED_UP_COLUMNS
          : source === 'owned'
            ? OWNED_COLUMNS
            : players.length
              ? // Each player's Played instead of the current account's own.
                insertColumnsAfter(
                  pricesShown ? pricedColumns : RECENT_COLUMNS,
                  'hltbCompletionist',
                  ...players.map(playedByColumn),
                  ...players.map(recentPlayedByColumn),
                  groupFitColumn(
                    inputs.groupFits,
                    players.map((p) => p.label),
                  ),
                  ...(stored ? [STATUS_COLUMN] : []),
                )
              : stored
                ? pricesShown
                  ? tiered
                    ? USER_TIERED_COLUMNS
                    : USER_PRICED_COLUMNS
                  : USER_COLUMNS
                : pricesShown
                  ? pricedColumns
                  : RECENT_COLUMNS;
  const gids = new Map(inputs.bundleGames.map((g) => [g.appid, g.gid]));
  const keyOf = (row: Record<string, any>) => gids.get(row.appid) ?? row.appid;
  // A Pick & mix bundle's picks are a choice, not a tier to cost.
  const totalledColumns = pickBundle
    ? listColumns
    : listColumns.map((c) => (TOTALLED_PRICE_KEYS.has(c.key) ? { ...c, ...priceTotal(c.key, keyOf) } : c));
  const columns = insertColumnsAfter(
    insertColumnsAfter(
      inputs.arrivals ? insertColumnsAfter(totalledColumns, 'releaseDate', ARRIVED_COLUMN) : totalledColumns,
      'releaseDate',
      ...(inputs.newSource ? [newColumn(inputs.newGames)] : []),
      failedColumn(),
    ),
    'tags',
    tagMatchColumn(inputs.selectedTags, inputs.allTags),
    similarityColumn(inputs.similarityScores),
    tasteFitColumn(inputs.tasteFitSource),
  ) as unknown as ColumnDef<Game>[];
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
        : DEFAULT_SORT;
  const { groups, sourceNames } = inputs;
  return {
    columns: groups
      ? [...columns, membershipColumn(groups, [...sourceNames.keys()], sourceNames, players.length > 0)]
      : columns,
    defaultVisible,
    sort,
    groupBy: groups ? [MEMBERSHIP_KEY] : source === 'bundle' ? [pickBundle ? 'ownershipStatus' : 'tierPrice'] : null,
  };
}
