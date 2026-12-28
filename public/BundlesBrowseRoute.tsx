// /bundles — browse/discover current Steam bundles via IsThereAnyDeal (see
// docs/dev/frontend.md). Opening a bundle
// here always navigates to /lists/bundle/:bundleId (ListRoute.tsx's `bundle` kind) rather than
// rendering the resolved game table inline — this route
// is only ever the "which bundle do you want" picker, not the bundle detail view too.
//
// The bundle list itself is a real @vates/data-table-solid table, the same viewer every list of
// games in the app already goes through. Sorting and filtering are the table's own; only "include
// expired" round-trips to the server (see load()).
//
// A bundle row is not a Game, so this route has its own small column set rather than anything
// from gameColumns.ts — but it reuses that file's generic bucket/compare helpers (price tiers,
// missing-value grouping) so a price/date/count column here groups and sorts the same way its
// counterpart does in a game table.
import {
  createSignal,
  createComputed,
  createEffect,
  createMemo,
  createRenderEffect,
  on,
  onMount,
  onCleanup,
  Show,
  untrack,
  type Accessor,
} from 'solid-js';
import { useLocation, useNavigate } from '@solidjs/router';
import { withAccountParam } from './urlState.ts';
import { createTableState, DataTableView, datePartGroup, numericRangeGroup } from '@vates/data-table-solid';
import { createMinuteClock } from './minuteClock.ts';
import { cascadeFirstRows, slideRowsOnViewChange } from './motion.ts';
import type { ColumnDef } from '@vates/data-table-solid';
import { fmt, compareDateMissingLast, compareNumMissingLast, priceTierGroup } from './gameColumns.ts';
import { fmtDateTime, renderDateTime } from './dateTime.ts';
import { fadeInOnLoad, fmtAge, formatMoney, isPlainClick, oldestFetchedAt, scoreColor } from './utils.ts';
import { wishlistHeart } from './wishlistMark.ts';
import {
  toBundleRow,
  bundleUrgency,
  bundleEndsIn,
  compareEndsIn,
  ENDS_IN,
  bundleAge,
  compareBundleAge,
  BUNDLE_AGE,
  bundleOwnership,
  leftOutText,
  wantedGids,
  wishlistLowsDetail,
  wishlistLowsText,
  wishlistVsLows,
  type BundleListItem,
  type BundleUrgency,
  type GameLow,
  type WishlistLows,
  type BundleOwnership,
  type BundleRow,
  type GidAppids,
} from './bundleRows.ts';
import { currentRegion, regionCurrency, regionLabel } from './region.ts';
import { setBrowsedBundles } from './bundleBrowseStore.ts';
import { openPrefsPopover } from './prefsPopover.tsx';
import { shareTableView, resetTableView, prefViewStore, layoutDraft } from './tableViewPrefs.ts';
import { createStaleGuard } from './staleGuard.ts';
import { SharedViewBanner } from './SharedViewBanner.tsx';
import { UnsavedChangesBanner, ViewActions } from './TableViewControls.tsx';
import { useBaseTitle } from './pageTitle.ts';
import { convert, formatWithEstimate } from './currency.ts';
import { ListHero, refreshTileValue, type HeroTile } from './ListHero.tsx';
import { fetchBundlePage, isUnavailable, loadErrorText, resolveBundleAppids } from './bundleData.ts';
import { accountDisplayLabel, getEffectiveCurrentAccount } from './accountsStore.ts';
import { peekMyOwnership } from './myOwnership.ts';
import { BUNDLES_UNAVAILABLE, ITAD_NO_ANSWER, postPrices, priceChunks } from './priceLoading.ts';
import { isItadOff } from './panelData.ts';

const PAGE_SIZE = 50; // ITAD's own max per page (lib/itad.js's getBundles `limit`)
// How many pages load() fetches back-to-back before handing over to the "Load more" button. The
// active list is ~30-40 bundles in practice (one page, so it always loads in full — which is what
// makes client-side filtering/sorting over the *whole* set meaningful rather than over an
// arbitrary first page); only "Include expired" reaches ITAD's much larger archive, which is what
// this cap and the button exist for.
const MAX_AUTO_PAGES = 4;
// Fixed — the table owns user-facing ordering now, so this only needs to be a stable order for
// paging through. Newest-first also means a capped expired load keeps the most recent archive.
const FETCH_SORT = '-publish';

const VIEW_PREF_KEY = 'bundlesBrowseView';
// /api/bundles/resolve's cap (server.js MAX_BUNDLE_RESOLVE_GAMES).
const RESOLVE_CHUNK = 500;

// ── Cell rendering ────────────────────────────────────────────────────────────────────────────

// A 2×2 block of the bundle's first four game banners, standing in for the bundle cover ITAD
// doesn't have (see bundleCovers). Same shape as the game tables' own capsule column — an
// unlabelled, unsortable/unfilterable/ungroupable leading identity column whose images hide
// themselves rather than showing a broken-image icon if a URL 404s. A bundle with fewer than four
// games carrying artwork simply fills fewer cells; the grid's own tracks keep every row's block
// the same size regardless, so the column stays aligned.
function renderCovers(_value: unknown, row: BundleRow): Node {
  const wrap = document.createElement('div');
  wrap.className = 'bundle-covers';
  for (const src of row.covers) {
    const img = document.createElement('img');
    img.className = 'bundle-cover';
    img.alt = '';
    img.loading = 'lazy';
    img.width = 80;
    img.height = 30;
    img.src = src;
    fadeInOnLoad(img);
    img.addEventListener('error', () => {
      img.style.visibility = 'hidden';
    });
    wrap.appendChild(img);
  }
  return wrap;
}

// A link to the bundle, so it can be opened in a new tab or copied; a plain click is left to the row's.
function renderBundleTitle(value: unknown, row: BundleRow): Node {
  const a = document.createElement('a');
  a.className = 'bundle-title';
  // Rendered under the table's owner: the href follows `?u=` without the rows re-rendering.
  const location = useLocation();
  createRenderEffect(() => (a.href = withAccountParam(`/lists/bundle/${row.id}`, location.search)));
  // The row is the keyboard stop: a link per row would add one each.
  a.tabIndex = -1;
  a.textContent = value == null || value === '' ? '—' : String(value);
  a.addEventListener('click', (e) => {
    if (isPlainClick(e)) e.preventDefault();
    else e.stopPropagation();
  });
  return a;
}

// A neutral label chip: a hue per shop could land on amber, which says owned or a warning. Doubles as
// the group header when grouping by Shop — the table falls
// back to a column's own `render` for a group with no `groupFormat`, which is what's wanted here.
function renderShop(value: unknown): Node {
  const span = document.createElement('span');
  if (value == null || value === '') {
    span.textContent = '—';
    return span;
  }
  const name = String(value);
  span.className = 'chip--label chip--label-shop';
  span.textContent = name;
  return span;
}

// The above, plus — for a bundle actually about to go — a colored relative countdown, the one
// column on a bundle *browse* page where "act now" is real information rather than trivia. Colors
// are scoreColor's own tiers, the same scale every other urgency/quality signal in the app uses
// (Best Deal's record badges, Price Status), rather than a second palette meaning the same thing.
function renderEnds(value: unknown, urgency: BundleUrgency | null): Node {
  // `later`'s empty label deliberately renders nothing at all — see bundleUrgency.
  let rel: HTMLSpanElement | undefined;
  if (urgency && urgency.label) {
    rel = document.createElement('span');
    rel.className = 'bundle-ends-rel';
    rel.textContent = urgency.tier === 'ended' ? urgency.label : `⏳ ${urgency.label}`;
    rel.style.color =
      urgency.tier === 'urgent' ? scoreColor(20) : urgency.tier === 'soon' ? scoreColor(55) : 'var(--muted)';
  }
  // An expired row is dimmed as a whole (the table's rowClass), so nothing further here.
  return renderDateTime(value, rel);
}

function inRegionCurrency(amount: number, currency: string | null | undefined): number {
  return convert(amount, currency ?? regionCurrency(), regionCurrency()) ?? amount;
}

const COLUMNS: ColumnDef<BundleRow>[] = [
  {
    key: 'covers',
    label: 'Image',
    width: 188,
    sortable: false,
    filterable: false,
    groupable: false,
    value: () => null,
    render: renderCovers,
  },
  // Not groupable: a title is unique per bundle.
  { key: 'title', label: 'Bundle', type: 'string', groupable: false, format: fmt.str, render: renderBundleTitle },
  { key: 'shop', label: 'Shop', type: 'string', groupable: true, format: fmt.str, render: renderShop },
  {
    key: 'games',
    label: 'Games',
    type: 'number',
    groupable: true,
    format: fmt.num,
    defaultSortDir: 'desc',
    compare: compareNumMissingLast,
    ...numericRangeGroup(10, '', '—'),
  },
  {
    // Bucketed against the same PRICE_TIERS staircase every game-table price column uses, and
    // "Varies" (not "—") for a null price, matching the bundle detail table's own Tier Price
    // column — a pick-and-mix bundle genuinely has no single tier price, which is not the same as
    // missing data. compareNumMissingLast for the same reason it carries one there: under the
    // default numeric comparator `null` coerces to 0 and sorts as the cheapest thing in the table.
    key: 'price',
    label: 'Cheapest Tier',
    type: 'number',
    groupable: true,
    // Sorted, filtered and bucketed in the region's currency (currency.ts's approximate rates):
    // some shops only price in USD, and "$6 < €10" is not an order. Shown in the shop's own.
    value: (row) => (row.price == null ? null : inRegionCurrency(row.price, row.currency)),
    format: (v, row) =>
      // no row for a standalone value (filter chip, range bound): `v` is already in region currency
      !row
        ? v == null
          ? 'Varies'
          : formatMoney(v as number, regionCurrency())
        : row.price == null
          ? 'Varies'
          : `${row.pickQuantity ? `${row.pickQuantity} for ` : ''}${formatWithEstimate(row.price, row.currency ?? regionCurrency(), regionCurrency())}`,
    compare: compareNumMissingLast,
    ...priceTierGroup(() => regionCurrency(), 'Varies'),
  },
  { key: 'tierCount', label: 'Tiers', type: 'number', groupable: true, format: fmt.num },
  // Published before Ends — a bundle's own life order, and the default sort's column sits next to
  // the ones it's read against rather than at the far end of the row.
  {
    key: 'publish',
    label: 'Published',
    type: 'date',
    groupable: true,
    format: (v) => fmtDateTime(v as string | null),
    render: (v) => renderDateTime(v),
    compare: compareDateMissingLast,
    defaultSortDir: 'desc',
    defaultValueSort: { by: 'alpha', dir: 'desc' },
    ...datePartGroup('month', '—'),
  },
];

// The columns read against the clock: `value()` accessors rather than fields on BundleRow, so each
// pass over the rows recomputes them.
const clockColumns = (clock: Accessor<number>): ColumnDef<BundleRow>[] => [
  // Hidden by default, the publish-side counterpart of "Ends in" below, and what the hero's "New"
  // tile toggles.
  {
    key: 'age',
    label: 'Age',
    type: 'string',
    groupable: true,
    value: (row) => bundleAge(row.publish, clock()),
    format: fmt.str,
    compare: compareBundleAge,
  },
  {
    key: 'expiry',
    label: 'Ends',
    type: 'date',
    groupable: true,
    format: (v) => fmtDateTime(v as string | null),
    // Its own memo, so a tick redraws only the countdowns it changed.
    render: (v) => {
      const urgency = createMemo(() => bundleUrgency(v as string | null, clock()), null, {
        equals: (a, b) => a?.label === b?.label,
      });
      // eslint-disable-next-line solid/reactivity -- a cell's render runs in the table's own effect
      return renderEnds(v, urgency());
    },
    compare: compareDateMissingLast,
    defaultValueSort: { by: 'alpha', dir: 'asc' },
    ...datePartGroup('month', '—'),
  },
  // Hidden by default: the Ends column already carries each row's own countdown, so this one
  // exists to filter/group *by* urgency — and it's what the hero card's "Ending soon" tile
  // toggles. Its `Ended` bucket is also how Active and Expired rows are told apart under "Include expired".
  {
    key: 'endsIn',
    label: 'Ends in',
    type: 'string',
    groupable: true,
    value: (row) => bundleEndsIn(row.expiry, clock()),
    format: fmt.str,
    compare: compareEndsIn,
  },
];

// A count against the current account: "…" while loading, "—" when unknown (no account, a failed lookup, an expired bundle).
function ownershipColumn(
  key: string,
  label: string,
  ownershipOf: (row: BundleRow) => BundleOwnership | null | undefined,
  count: (o: BundleOwnership) => number | null,
  text: (n: number) => string,
  // Said on hover: the cell's base is the bundle's Steam games, not the Games column's count.
  what: (o: BundleOwnership) => string,
  color?: string,
  // The wishlist's heart before a count, drawn rather than copied.
  heart = false,
): ColumnDef<BundleRow> {
  const valueOf = (row: BundleRow) => {
    const o = ownershipOf(row);
    return o ? count(o) : null;
  };
  const cellText = (row: BundleRow) => {
    const o = ownershipOf(row);
    if (o === undefined) return '…';
    const n = o && count(o);
    return n == null ? '—' : text(n);
  };
  return {
    key,
    label,
    type: 'number',
    groupable: true,
    searchable: false,
    defaultSortDir: 'desc',
    value: valueOf,
    format: (v, row) => (row ? cellText(row) : v == null ? '—' : String(v)),
    render: (_v, row) => {
      const span = document.createElement('span');
      span.textContent = cellText(row);
      const o = ownershipOf(row);
      const n = valueOf(row);
      if (o && n != null) span.title = `${n} of ${o.steam} Steam games ${what(o)}`;
      if (color && n) span.style.color = color;
      if (heart && n) span.prepend(wishlistHeart(), ' ');
      return span;
    },
    compare: compareNumMissingLast,
  };
}

// A bundle's wishlisted games against their 1-year lows: `undefined` while loading, null for "—" (no
// account, an expired bundle, an unknown wishlist), 'none' when nothing is wanted or nothing judges it.
type LowsCell = WishlistLows | 'none' | null | undefined;

const LOWS_GROUPS: Record<string, string> = {
  '1': 'Under 1-year lows',
  '0': 'Same as 1-year lows',
  '-1': 'Over 1-year lows',
};

function wishlistLowsColumn(lowsOf: (row: BundleRow) => LowsCell): ColumnDef<BundleRow> {
  const verdict = (row: BundleRow) => {
    const v = lowsOf(row);
    return v && v !== 'none' && v.state === 'verdict' ? v : null;
  };
  const valueOf = (row: BundleRow) => {
    const v = verdict(row);
    return v ? wishlistLowsText(v, regionCurrency()).diff : null;
  };
  const cellText = (row: BundleRow) => {
    const v = lowsOf(row);
    if (v === undefined) return '…';
    if (v === null) return '—';
    if (v === 'none') return '';
    if (v.state === 'loading') return '…';
    if (v.state === 'failed') return '⚠';
    if (v.state === 'missing') return `${v.missing} without a 1-year low`;
    return wishlistLowsText(v, regionCurrency()).text;
  };
  return {
    key: 'wishlistLows',
    label: 'Wishlist vs Lows',
    type: 'number',
    searchable: false,
    // By verdict: an exact saving is unique per bundle.
    groupable: true,
    groupValue: (v) => (typeof v === 'number' ? Math.sign(v) : null),
    groupFormat: (key) => LOWS_GROUPS[key] ?? '—',
    defaultSortDir: 'desc',
    value: valueOf,
    format: (v, row) => (row ? cellText(row) : v == null ? '—' : formatMoney(v as number, regionCurrency())),
    render: (_v, row) => {
      const span = document.createElement('span');
      span.textContent = cellText(row);
      const l = lowsOf(row);
      const v = verdict(row);
      if (v) {
        const { text, tone } = wishlistLowsText(v, regionCurrency());
        span.title = `${wishlistLowsDetail(v, regionCurrency())}: ${v.held} of ${v.wanted} wishlisted games, ${text}`;
        if (tone) span.className = `tone-${tone}`;
      } else if (l && l !== 'none' && l.state === 'failed') span.title = `${ITAD_NO_ANSWER} for prices`;
      return span;
    },
    compare: compareNumMissingLast,
  };
}

const DEFAULT_VISIBLE = [
  'covers',
  'title',
  'shop',
  'games',
  'wishlist',
  'newToYou',
  'wishlistLows',
  'price',
  'publish',
  'expiry',
];
// Newest first. This is a discovery page — "what's new since I last looked" is the browsing
// question — and a publish date never changes, so the order is stable between visits rather than
// reshuffling daily the way an ending-soonest sort does as deadlines approach and rows drop off.
// "What's about to go" is covered without the sort: renderEnds colors anything inside a week, so
// an expiring bundle catches the eye wherever it happens to sit.
const DEFAULT_SORT = [{ key: 'publish', dir: 'desc' as const }];

export default function BundlesBrowseRoute() {
  const navigate = useNavigate();
  const [rows, setRows] = createSignal<BundleRow[]>([]);
  const [statusText, setStatusText] = createSignal('');
  const [unavailable, setUnavailable] = createSignal(isItadOff());
  const [includeExpired, setIncludeExpired] = createSignal(false);
  const [moreAvailable, setMoreAvailable] = createSignal(false);
  const [loading, setLoading] = createSignal(false);
  // Toggling "Include expired" mid-load would otherwise let the old request's pages append
  // themselves onto the new list — the whole point of this route reloading from offset 0.
  const loadGuard = createStaleGuard();
  let offset = 0;

  // gid → Steam appid(s), shared by every load: a game's appid doesn't depend on the region or the list.
  const [appidsByGid, setAppidsByGid] = createSignal<ReadonlyMap<string, GidAppids>>(new Map());
  const [failedGids, setFailedGids] = createSignal<ReadonlySet<string>>(new Set());
  const requested = new Set<string>();
  const account = createMemo(getEffectiveCurrentAccount);
  // A memo, so writing the same region again doesn't reload.
  const regionCode = createMemo(currentRegion);
  // Expired bundles aren't resolved: ITAD's archive is unbounded, each page ~600 lookups on a cold cache.
  createEffect(
    on([rows, () => !!account()], async ([list, hasAccount]) => {
      if (!hasAccount) return;
      const gids = [...new Set(list.flatMap((r) => (r.status === 'Expired' ? [] : r.gids)))].filter(
        (g) => !requested.has(g),
      );
      for (const g of gids) requested.add(g);
      for (let i = 0; i < gids.length; i += RESOLVE_CHUNK) {
        const chunk = gids.slice(i, i + RESOLVE_CHUNK);
        let failed: string[];
        try {
          const res = await resolveBundleAppids(chunk);
          setAppidsByGid((prev) => new Map([...prev, ...Object.entries(res.appids)]));
          failed = res.failed;
        } catch {
          failed = chunk;
        }
        if (failed.length) setFailedGids((prev) => new Set([...prev, ...failed]));
      }
    }),
  );
  // One ownership peek per pass, as myOwnership.ts asks.
  const ownership = createMemo(() => {
    if (!account()) return new Map(rows().map((r) => [r.id, null]));
    const peek = peekMyOwnership();
    const map = appidsByGid();
    const failed = failedGids();
    return new Map(
      rows().map((r) => [r.id, r.status === 'Expired' ? null : bundleOwnership(r.gids, map, failed, peek.status)]),
    );
  });
  const ownershipOf = (row: BundleRow) => ownership().get(row.id);

  // Each active bundle's wanted gids once ownership is known (wantedGids), and their 1-year lows.
  const wanted = createMemo(() => {
    if (!account()) return new Map<number, Set<string> | null | undefined>(rows().map((r) => [r.id, null]));
    const peek = peekMyOwnership();
    const map = appidsByGid();
    const failed = failedGids();
    return new Map(
      rows().map((r) => [r.id, r.status === 'Expired' ? null : wantedGids(r.gids, map, failed, peek.status)]),
    );
  });
  // Joined, so an ownership peek that changes nothing doesn't refire the request.
  const wantedGidsKey = createMemo(() =>
    [...new Set([...wanted().values()].flatMap((s) => (s ? [...s] : [])))].sort().join(','),
  );
  const [lowByGid, setLowByGid] = createSignal<ReadonlyMap<string, GameLow>>(new Map());
  const lowsRequested = new Set<string>();
  const lowsGuard = createStaleGuard();
  let lowsScope = '';
  async function requestLows(gids: string[], country: string): Promise<void> {
    for (const g of gids) lowsRequested.add(g);
    const gen = lowsGuard.current();
    for (const chunk of priceChunks(gids)) {
      let found: [string, GameLow][];
      try {
        const { prices } = await postPrices({ gids: chunk, country });
        found = chunk.map((g) => [g, prices[g]?.lowY1 ?? null]);
      } catch (err) {
        console.warn('[prices]', err);
        found = chunk.map((g) => [g, 'failed']);
      }
      if (lowsGuard.isStale(gen)) return;
      setLowByGid((prev) => new Map([...prev, ...found]));
    }
  }
  createEffect(
    on([wantedGidsKey, regionCode, () => account()?.id], ([key, country, accountId]) => {
      const scope = `${country}|${accountId ?? ''}`;
      if (scope !== lowsScope) {
        lowsScope = scope;
        lowsGuard.next();
        lowsRequested.clear();
        setLowByGid(new Map());
      }
      const gids = key ? key.split(',').filter((g) => !lowsRequested.has(g)) : [];
      if (gids.length) void requestLows(gids, country);
    }),
  );
  const failedLowGids = createMemo(() => [...lowByGid()].flatMap(([g, l]) => (l === 'failed' ? [g] : [])));
  function retryLows(): void {
    const failed = failedLowGids();
    setLowByGid((prev) => new Map([...prev].filter(([g]) => !failed.includes(g))));
    void requestLows(failed, regionCode());
  }
  const lows = createMemo(() => {
    const byGid = lowByGid();
    const out = new Map<number, LowsCell>();
    for (const r of rows()) {
      const want = wanted().get(r.id);
      if (!want) {
        out.set(r.id, want);
        continue;
      }
      const v = wishlistVsLows(r.tierGames, want, (g) => byGid.get(g), r.tiers, r.picks);
      out.set(r.id, v ?? 'none');
    }
    return out;
  });
  const lowsOf = (row: BundleRow) => lows().get(row.id);
  const ownershipNote = () => {
    if (!rows().length) return '';
    if (!account()) return 'Pick an account on Home to see which bundles hold wishlisted or owned games';
    if (rows().some((r) => ownership().get(r.id) === null && r.status !== 'Expired'))
      return "Steam didn't answer for some bundles' games: their Wishlist, New to you and Wishlist vs Lows read —";
    return '';
  };

  const now = createMinuteClock();
  // What a row shows of the clock; `clock` moves only when that changes for one, so an idle tick redraws nothing.
  const clockText = (r: BundleRow, at: number) => `${bundleAge(r.publish, at)}|${bundleUrgency(r.expiry, at)?.label}`;
  const clock = createMemo((prev: number) => {
    const t = now();
    return rows().every((r) => clockText(r, prev) === clockText(r, t)) ? prev : t;
  }, untrack(now));

  const table = createTableState<BundleRow>(
    rows,
    [
      ...COLUMNS.slice(0, 4),
      ownershipColumn(
        'wishlist',
        'Wishlist',
        ownershipOf,
        (o) => o.wishlist,
        (n) => (n ? String(n) : ''),
        () => 'on the wishlist',
        'var(--wishlisted)',
        true,
      ),
      ownershipColumn(
        'newToYou',
        'New to you',
        ownershipOf,
        (o) => o.fresh,
        String,
        (o) => ['not owned', leftOutText(o.steam - o.owned! - o.fresh!)].filter(Boolean).join(' · '),
      ),
      wishlistLowsColumn(lowsOf),
      ownershipColumn(
        'owned',
        'Owned',
        ownershipOf,
        (o) => o.owned,
        (n) => (n ? `✓ ${n}` : ''),
        () => 'owned',
        'var(--owned)',
      ),
      ...COLUMNS.slice(4),
      ...clockColumns(clock),
    ],
    {
      initialViewState: { pageSize: 50, visibleCols: DEFAULT_VISIBLE, sorts: DEFAULT_SORT },
      getRowId: (row) => row.id,
    },
  );
  let tableContainer: HTMLDivElement | undefined;
  cascadeFirstRows(
    () => table.processedData().length,
    () => tableContainer,
  );
  slideRowsOnViewChange(table, () => tableContainer);
  // A tick that regroups or reorders the rows redraws them, which can shorten the page mid-way and drops or scrolls
  // to the focused row: the scroll and focus are given back.
  let before: { rowKey?: string; gkey?: string; scrolled: { el: Element; top: number }[] } | undefined;
  createComputed(
    on(clock, () => {
      if (!tableContainer) return;
      const active = document.activeElement;
      const { rowKey, gkey } = (tableContainer.contains(active) && active?.closest('tr')?.dataset) || {};
      // The page's scroller: `.app-scroll`, or the document on a phone (AppShell.tsx's pageScrollTop).
      const scrollers = [tableContainer.closest('.app-scroll'), document.scrollingElement];
      before = { rowKey, gkey, scrolled: scrollers.flatMap((el) => (el ? [{ el, top: el.scrollTop }] : [])) };
    }),
  );
  createEffect(
    on(clock, () => {
      if (!before) return;
      const { rowKey, gkey, scrolled } = before;
      const find = (selector: string) => tableContainer?.querySelector<HTMLElement>(selector);
      const header = (key: string | undefined) =>
        key === undefined ? null : find(`tr[data-gkey="${CSS.escape(key)}"] .dt-group-toggle`);
      if (rowKey !== undefined || gkey !== undefined) {
        // A row now in a collapsed group leaves its focus to the group's header.
        const target =
          rowKey === undefined
            ? header(gkey)
            : (find(`tr[data-row-key="${CSS.escape(rowKey)}"]`) ??
              header(table.groupedData().find((g) => g.rows.some((r) => String(r.id) === rowKey))?.key ?? undefined));
        // Its group gone or its row on another page: the table's own keyboard stop.
        const to = target ?? (document.activeElement === document.body ? find('tbody [tabindex="0"]') : null);
        if (!to?.contains(document.activeElement)) to?.focus({ preventScroll: true });
      }
      // Last: the table scrolls to a row it sees focused.
      queueMicrotask(() => scrolled.forEach(({ el, top }) => el.scrollTo({ top, behavior: 'instant' })));
    }),
  );
  // The layout as a draft until Save; a 🔗 Share layout link's layout is shown but not saved until kept.
  const layout = layoutDraft(table, VIEW_PREF_KEY, prefViewStore(VIEW_PREF_KEY));
  layout.restore();
  onCleanup(layout.bind());
  // Feeds /lists/bundle/:bundleId's prev/next nav (see bundleBrowseStore.ts) — off processedData,
  // not the raw row list, so ‹/› steps through exactly what's on screen in the order it's shown,
  // including whatever filter/sort/search the user has applied here.
  createEffect(() => setBrowsedBundles(table.processedData().map((b) => ({ id: b.id, title: b.title }))));

  // Oldest page write time across this load (a load pulls several pages); undefined = nothing
  // loaded yet, which renders no readout rather than a premature "just now".
  const [fetchedAt, setFetchedAt] = createSignal<number | null | undefined>(undefined);
  async function fetchPage(refresh = false): Promise<BundleListItem[]> {
    const { bundles, fetchedAt: at } = await fetchBundlePage({
      country: currentRegion(),
      sort: FETCH_SORT,
      expired: includeExpired(),
      offset,
      limit: PAGE_SIZE,
      refresh,
    });
    setFetchedAt((prev) => oldestFetchedAt(prev, at));
    return bundles;
  }

  async function load({
    append = false,
    refresh = false,
  }: { append?: boolean; refresh?: boolean } = {}): Promise<void> {
    const gen = loadGuard.next();
    if (!append) {
      offset = 0;
      setRows([]);
      setFetchedAt(undefined);
    }
    setLoading(true);
    setStatusText(append ? 'Loading more bundles…' : 'Loading bundles…');
    try {
      const collected: BundleRow[] = [];
      let reachedEnd = false;
      for (let page = 0; page < (append ? 1 : MAX_AUTO_PAGES); page++) {
        const bundles = await fetchPage(refresh);
        if (loadGuard.isStale(gen)) return;
        collected.push(...bundles.map((b) => toBundleRow(b, undefined, regionCurrency())));
        offset += bundles.length;
        if (bundles.length < PAGE_SIZE) {
          reachedEnd = true;
          break;
        }
      }
      setRows(append ? [...rows(), ...collected] : collected);
      setMoreAvailable(!reachedEnd);
      setUnavailable(false);
      // The table renders its own row count, so there's nothing left to say once rows exist.
      setStatusText(rows().length ? '' : 'No current bundles');
    } catch (err) {
      if (loadGuard.isStale(gen)) return;
      setUnavailable(isUnavailable(err));
      setStatusText(loadErrorText(err));
    } finally {
      if (!loadGuard.isStale(gen)) setLoading(false);
    }
  }

  createEffect(on(regionCode, () => void load(), { defer: true }));

  // The hero's "Ending soon" tile as a filter toggle over the hidden "Ends in" column — same
  // include-set-only shape as ListRoute.tsx's panel pills, so it never touches the table filter
  // dropdown's separate exclude state, and clearing it from there clears the tile's pressed state
  // with it.
  const endingSoonOnly = () => table.filter.include().endsIn?.has(ENDS_IN.urgent) ?? false;
  const toggleEndingSoonOnly = () => table.filter.setValues('endsIn', [ENDS_IN.urgent], !endingSoonOnly());
  // Same, over the Age column — the other half of the browsing question this page exists for.
  // A week rather than the tile below's 48h, and both of the column's own sub-week buckets at
  // once (its checklist is OR within a column): bundles publish in waves, so a 24h window is
  // empty most days — observed live, the newest of 43 active bundles was 62 hours old.
  const NEW_WINDOW: string[] = [BUNDLE_AGE.fresh, BUNDLE_AGE.week];
  const newOnly = () => NEW_WINDOW.every((v) => table.filter.include().age?.has(v));
  const toggleNewOnly = () => table.filter.setValues('age', NEW_WINDOW, !newOnly());
  // A range rather than a value checklist: "at least one", and an unknown count (null) never matches.
  const wishlistOnly = () => table.filter.ranges().wishlist?.min === '1';
  const toggleWishlistOnly = () => table.filter.setRange('wishlist', 'min', wishlistOnly() ? '' : '1');

  // The same hero card every list route now opens with (ListHero.tsx) — this route is the one you
  // arrive at a bundle *from*, so a loose toolbar here next to a real card there was a visible
  // seam between two adjacent screens. Deliberately thin: no bundle count (the table's own
  // toolbar already renders "37 / 37 rows", and unlike a fixed tile it follows the filters) and
  // no derived stats beyond the one below, since the Ends/Shop columns already group and filter.
  function heroTiles(): HeroTile[] {
    const tiles: HeroTile[] = [];
    // A count that filters the table to its rows when clicked; kept while its filter is on even at zero, so the
    // control that emptied the table doesn't vanish with its last row.
    const filterTile = (tile: HeroTile & { value: number; sub: string; title: string; active: boolean }) => {
      if (tile.value > 0 || tile.active)
        tiles.push({
          ...tile,
          sub: tile.active ? `${tile.sub} · only these` : tile.sub,
          title: tile.active ? 'Showing only these — click to clear' : tile.title,
        });
    };
    // Always rendered, unlike the other tiles: this one *is* the ↻ Refresh control, so it has to
    // be there on the paths that have no age to report — mid-load, and after a load that failed
    // before it ever fetched, which is precisely when a retry is wanted.
    tiles.push({
      label: 'Updated',
      value: refreshTileValue(loading() ? 'Refreshing…' : fetchedAt() === undefined ? '—' : fmtAge(fetchedAt(), now())),
      title:
        "How old the server's cached copy of this list is — a bundle can go live or expire at any time. Click to re-fetch",
      onClick: () => load({ refresh: true }),
      disabled: loading(),
    });
    tiles.push({
      label: 'Prices',
      value: regionLabel(regionCode()),
      title: 'Prices are shown for this region — click to change it in Preferences',
      onClick: openPrefsPopover,
    });
    // The publish-side twin of the tile below: this is a discovery page, and its default sort is
    // newest-first precisely because "what appeared since I last looked" is the question — but
    // nothing counted it. Same rules as that one throughout (processedData, absent at zero unless
    // its own filter is what emptied it).
    const fresh = table.processedData().filter((row) => NEW_WINDOW.includes(bundleAge(row.publish, clock()))).length;
    filterTile({
      label: 'New',
      value: fresh,
      valueColor: scoreColor(80),
      sub: 'in the last 7 days',
      title: 'Show only the bundles published in the last 7 days',
      active: newOnly(),
      onClick: toggleNewOnly,
    });
    // The one thing this page can say that nothing else does at a glance: the Ends column shows
    // each row's own countdown, but finding the ones about to go means sorting by it first — which
    // is also why this tile is the one that clicks (toggleEndingSoonOnly).
    // Counted off processedData rather than the raw list, so it agrees with whatever filter/search
    // is applied — a "3 ending soon" that includes rows the table isn't showing is worse than
    // nothing. Absent at zero rather than showing a reassuring "0" nobody asked about.
    // Counted off processedData like the tiles around it; absent without an account or wishlisted game.
    const acct = account();
    const wished = table.processedData().filter((row) => (ownershipOf(row)?.wishlist ?? 0) > 0).length;
    if (acct)
      filterTile({
        label: 'Wishlist',
        value: wished,
        valueColor: 'var(--wishlisted)',
        sub: 'bundles with wishlisted games',
        title: `Show only the bundles holding games on ${accountDisplayLabel(acct)}'s wishlist`,
        active: wishlistOnly(),
        onClick: toggleWishlistOnly,
      });
    const endingSoon = table
      .processedData()
      .filter((row) => bundleUrgency(row.expiry, clock())?.tier === 'urgent').length;
    filterTile({
      label: 'Ending soon',
      value: endingSoon,
      valueColor: scoreColor(20),
      sub: 'within 48h',
      title: 'Show only the bundles ending within 48h',
      active: endingSoonOnly(),
      onClick: toggleEndingSoonOnly,
    });
    return tiles;
  }

  onMount(() => {
    if (!unavailable()) void load();
  });
  useBaseTitle(() => 'Bundles');

  return (
    <div class="bundles-browse-route">
      <ListHero
        title="Bundles"
        actions={
          unavailable() ? undefined : (
            <>
              {/* A data-scope control, not a view one — it round-trips to ITAD (see load()) — so it
                sits here rather than with the table-view buttons in the toolbar. */}
              <label class="bundles-expired-toggle">
                <input
                  type="checkbox"
                  checked={includeExpired()}
                  onChange={(e) => {
                    setIncludeExpired(e.currentTarget.checked);
                    load();
                  }}
                />
                Include expired
              </label>
            </>
          )
        }
        tiles={unavailable() ? undefined : heroTiles()}
        note={
          unavailable()
            ? `${BUNDLES_UNAVAILABLE} Whoever runs it can turn Bundles and prices on with a free IsThereAnyDeal API key.`
            : undefined
        }
      />
      <Show when={!unavailable()}>
        <Show when={layout.viewingShared()}>
          <SharedViewBanner
            edited={layout.sharedEdited()}
            onKeep={() => layout.keepShared()}
            onDiscard={() => layout.discardShared()}
          />
        </Show>
        <Show when={!layout.viewingShared()}>
          <UnsavedChangesBanner
            name="your bundles layout"
            changes={layout.changes()}
            note="kept in this tab until you save or discard."
            onSave={() => layout.save()}
            onDiscard={() => layout.discard()}
          />
        </Show>
        <Show when={statusText() || ownershipNote()}>
          <div class="bundles-status">{statusText() || ownershipNote()}</div>
        </Show>
        <Show when={failedLowGids().length}>
          <div class="bundles-status">
            {ITAD_NO_ANSWER} for some wishlisted games' 1-year lows.{' '}
            <button type="button" class="btn--text" aria-label="Retry 1-year lows" onClick={retryLows}>
              Retry
            </button>
          </div>
        </Show>
        <div class="table-container" ref={tableContainer}>
          <DataTableView<BundleRow>
            table={table}
            rowClass={(row) =>
              bundleEndsIn(row.expiry, clock()) === ENDS_IN.ended ? 'bundle-row--expired' : undefined
            }
            onRowClick={(row) => navigate(withAccountParam(`/lists/bundle/${row.id}`))}
            toolbarEnd={
              <ViewActions
                onShare={(btn) => shareTableView(table, btn)}
                onReset={() => resetTableView(table, layout.store)}
              />
            }
          />
        </div>
        <Show when={moreAvailable()}>
          <button type="button" class="btn" disabled={loading()} onClick={() => load({ append: true })}>
            Load more
          </button>
        </Show>
      </Show>
    </div>
  );
}
