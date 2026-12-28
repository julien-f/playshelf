// The generic list viewer: a list's table and docked panel, behind every /lists/* and /game/:appid? route (docs/dev/frontend.md).
// listLoad.ts fetches the list; this builds its table, streams its rows' details and prices, and fills the hero.
import {
  onMount,
  onCleanup,
  createSignal,
  createRoot,
  createEffect,
  createMemo,
  on,
  batch,
  untrack,
  For,
  Show,
  type JSX,
} from 'solid-js';
import { createStore, produce, unwrap } from 'solid-js/store';
import { render } from 'solid-js/web';
import { A, useParams, useLocation, useNavigate, useCurrentMatches } from '@solidjs/router';
import { createTableState, DataTableView } from '@vates/data-table-solid';
import { cascadeFirstRows, slideRowsOnViewChange } from './motion.ts';
import type { TableState, TableViewState } from '@vates/data-table-solid';
import { playerFits, similarGames, tasteOf } from './tagTaste.ts';
import {
  columnBefore,
  listTable,
  listTraits,
  namingUnmarked,
  FAILED_KEY,
  FREE_KEY,
  FREE_VALUE,
  GROUP_FIT_KEY,
  NEW_KEY,
  NEW_VALUE,
  PRICE_KEYS,
  TASTE_FIT_KEY,
  rowsToPrice,
  type ListTraits,
  type TasteSource,
} from './listTable.ts';
import { loadTaste, saveTaste } from './tasteCache.ts';
import { OwnedProfile, playtimeHidden } from './OwnedProfile.tsx';
import { playerHours, PlayersSection } from './PlayersSection.tsx';
import { SIMILARITY_KEY, TAG_MATCH_KEY, SOURCE_NAMES, sourceColumns, type FailedGroup } from './gameColumns.ts';
import {
  detailsFields,
  detailsPending,
  failedLookupFields,
  NO_DETAILS,
  FAST_DETAIL_SOURCES,
  STORE_DETAIL_SOURCES,
  fetchGameDetails,
  fetchJson,
  fmtAge,
  isOldAccountCopy,
  OLD_ACCOUNT_COPY,
  focusGameRow,
  gameRowEl,
  formatMoney,
  isGiveaway,
  isPhoneWidth,
  isPlainClick,
  pressOnSpace,
  oldestFetchedAt,
  scoreColor,
  fmtLocalDate,
  isPrivateLibrary,
  refusalMessage,
  noteLimitMessage,
  resetLimitMessage,
} from './utils.ts';
import { focusVisible, inViewport, keepFocus, type FocusCandidate } from './focusHandoff.ts';
import { declareCopiedPrefs, getPref, isStalePage, prefChanges, PREFS_STORAGE_KEY, setPref } from './prefs.ts';
import {
  shareTableView,
  prefViewStore,
  dropDraft,
  hasDraftLayout,
  layoutDraft,
  updateDraft,
  withoutTemporary,
  type LayoutDraft,
  type TemporaryKeys,
  type ViewStore,
} from './tableViewPrefs.ts';
import { personalColumnsUsed } from './tableViewSync.ts';
import { listPosition, renderPanelNav, stepGameList } from './panelNav.ts';
import { COMPARISON_LAYOUT, KIND_LAYOUTS, PICK_BUNDLE_LAYOUT, type ListKind } from './tableViewKeys.ts';
import { isComparison, listPlayers, remapPlayerKeys } from './playerKeys.ts';
import { createRowStore } from './rowStore.ts';
import { createStaleGuard } from './staleGuard.ts';
import { createStreamBatcher } from './streamBatcher.ts';
import { Popover } from './Popover.tsx';
import { openLightbox, isLightboxOpen, lightboxOpen } from './lightbox.tsx';
import { panelOpen, panelClose, isPanelOpen, getPanelGame } from './panel.tsx';
import { notifyOwnersChanged } from './panelResources.ts';
import { pickRandomFrom, clearRandomQueue, clearAllRandomQueues } from './randomPick.ts';
import { setPanelParam, withAccountParam, compareUrl, absoluteUrl, currentAddress, routerSettled } from './urlState.ts';
import { SharedViewBanner } from './SharedViewBanner.tsx';
import { SteamPrivacyLink } from './SteamPrivacyLink.tsx';
import { UnsavedChangesBanner, ViewActions } from './TableViewControls.tsx';
import { PLAY_NEXT, getListView, saveListViewTable } from './listViews.ts';
import { NewViewMenu, ViewTabs, viewHref } from './ViewTabs.tsx';
import { etaSeconds, formatEta, type LoadSample } from './loadProgress.ts';
import { measureLoadStep, startLoadTiming } from './loadTiming.ts';
import { formatWithEstimate } from './currency.ts';
import { withMembershipGrouping, withoutMembershipGrouping } from './membershipColumn.ts';
import {
  getEffectiveCurrentAccount,
  accountIdentifiers,
  accountDisplayLabel,
  getMyAccount,
  getAccountOverride,
  showingMyAccount,
  getCurrentAccount,
  followAccount,
  keepAccountForLists,
} from './accountsStore.ts';
import { getSeen, getSeenAt, markSeen, newAppids, seenOf } from './arrivals.ts';
import { isSignInOff, whenPrefsSynced } from './authStore.ts';
import { getAccountOverrideState } from './accountOverride.ts';
import { membersFromAccountId } from './accountData.ts';
import { fmtDatePart, fmtDateTime } from './dateTime.ts';
import { getNote, searchFindsNote } from './gameNotes.ts';
import { loadRecentGames, addRecentGame, renameRecentGame, MAX_RECENT_GAMES, lookedUpValue } from './recentGames.ts';
import { BundleNotFoundError } from './bundleData.ts';
import {
  activeTierPrice,
  atTier,
  bundleUrgency,
  filterTiers,
  isNewToYou,
  leftOutText,
  pickRate,
  selectionPicks,
  pickPlanDetail,
  wholePackages,
  onePerGid as onePerGidBy,
  savingsText,
  savingTier,
  sumBestDeals as sumBestDealsBy,
  tierValues,
  wantedGids,
  wishlistLowsText,
  wishlistVsLows,
  wishlistLowsDetail,
  type BundlePricingModel,
  type BundleTierSummary,
  type PickPlan,
  type WishlistLows,
} from './bundleRows.ts';
import { getBrowsedBundles } from './bundleBrowseStore.ts';
import { rememberBundle } from './bundleSnapshots.ts';
import { fanaticalBuyUrl, FANATICAL_BOOKMARKLET } from './fanaticalPicks.ts';
import {
  postPrices,
  applyPriceInfo,
  nullMissingPriceFields,
  setPricesNotAsked,
  listPriced,
  pricesFailedText,
  PRICES_KEPT,
  PRICES_UNAVAILABLE,
  ITAD_NO_ANSWER,
  priceChunks,
} from './priceLoading.ts';
import { isItadConfigured, isItadOff } from './panelData.ts';
import { currentRegion, regionCurrency, regionLabel } from './region.ts';
import { openPrefsPopover } from './prefsPopover.tsx';
import { registerRouteHandlers } from './AppShell.tsx';
import { ListHero, refreshTileValue, type HeroTile } from './ListHero.tsx';
import Chip from './Chip.tsx';
import type { CompareState } from './CompareRoute.tsx';
import { describeListRef, createDefaultNaming, listDisplayName, opLabel, OP_SYMBOLS } from './listLabels.ts';
import { comparisonUrl, encodeListFormula, shareListUrl } from './listShare.ts';
import { copyWithFeedback } from './clipboard.ts';
import { setBaseTitle } from './pageTitle.ts';
import type { Game, GameList, GameMeta, CombineOp, ListRef, ReadonlyGame, SavedView } from './types.ts';
import { applyDetailsEvent, type DetailsEvent } from './detailsEvent.ts';
import { recallDetails, rememberDetails } from './detailsMemory.ts';
import { holdThumbs } from './thumbHold.ts';
import {
  getList,
  getLists,
  manualListNames,
  getFolders,
  createList,
  updateDynamicList,
  updateRankedSource,
  addToManualList,
  removeAppidsFromList,
  setListTableView,
  getRanking,
  setRanking,
  listDefinition,
  listHasRefreshableSource,
  listHasBundleSource,
  rankingsOf,
} from './listsStore.ts';
import { ranks, progress, pendingFocus, rerank, exclude, type RankingState, type RankingProgress } from './ranking.ts';
import type { RankState } from './RankRoute.tsx';
import './RankRoute.tsx'; // AppRoot waits for it with this route: in its chunks, so preloaded with them
import {
  loadAccountList,
  loadBundleList,
  loadCreatorList,
  loadFailureText,
  loadGamePassList,
  loadNotesList,
  loadRecentList,
  loadSavedList,
  loadSharedList,
  type ListIdentity,
  type ListPlayer,
  type LoadedList,
  type LoadResult,
  type LoadRun,
} from './listLoad.ts';
import { CombineForm, sourceOptions, refKey, type SourceOption } from './CombineForm.tsx';
import { OP_LABELS } from './combine.ts';
import { peekMyOwnership, trackMyOwnership } from './myOwnership.ts';
import { steamSearchUrl, type CreatorRole } from './creatorData.ts';
import { GAME_PASS_TITLE } from './gamePassData.ts';
import ArrowLeft from 'lucide-solid/icons/arrow-left';
import Check from 'lucide-solid/icons/check';
import ChevronDown from 'lucide-solid/icons/chevron-down';
import ChevronLeft from 'lucide-solid/icons/chevron-left';
import ChevronRight from 'lucide-solid/icons/chevron-right';
import Dices from 'lucide-solid/icons/dices';
import Folder from 'lucide-solid/icons/folder';
import Link from 'lucide-solid/icons/link';
import Plus from 'lucide-solid/icons/plus';
import TriangleAlert from 'lucide-solid/icons/triangle-exclamation-point';
import Trophy from 'lucide-solid/icons/trophy';

// `byFitThenRating`: with no profile, Taste Fit leaves the order to the rating sorted next (Play next's).
function tasteFitNote({ name, taste, linked }: TasteSource, byFitThenRating: boolean): string | null {
  const label = name?.();
  if (!label) return 'Taste Fit needs an account: pick one on Home';
  if (!taste) return linked ? null : `Taste Fit needs ${label}'s Owned list opened on this device`;
  if (!taste.profile)
    return `Taste Fit: ${label} has too few games played${byFitThenRating ? ', so best rated first' : ''}`;
  return `Taste Fit: ${label}'s taste as of ${fmtLocalDate(new Date(taste.at))}`;
}

// The hero tile naming how a bundle prices its games.
const BUNDLE_MODEL_LABELS: Record<BundlePricingModel, string> = {
  tiered: 'Tiers',
  fixed: 'Price',
  pick: 'Pick & mix',
};

// The columns a page control adds as the lead sort, beside Name while they last.
const LEAD_COLUMNS: readonly string[] = [SIMILARITY_KEY, TAG_MATCH_KEY];

// A score column leads the sort, beside Name, while its source is set; unset, it goes, with its row-hiding range, and
// back to its place in `savedOrder` (unset: the table's own).
function syncLeadColumn(t: TableState<Game>, key: string, active: boolean, savedOrder?: readonly string[]): void {
  const sorted = t.sort.entries().some((e) => e.key === key);
  const shown = t.columns.visible().has(key);
  if (active) {
    if (!sorted) {
      const first = t.sort.entries()[0]?.key;
      t.sort.appendOrToggle(key);
      if (first) t.sort.move(key, first);
    }
    if (!shown) t.columns.toggleVisibility(key);
    t.columns.move(key, 'name', true);
  } else {
    if (sorted || shown) {
      const ownOrder = t.columns.list().map((c) => c.key);
      const order = t.getViewState().columnOrder ?? ownOrder;
      const before = columnBefore(key, savedOrder?.length ? savedOrder : ownOrder, order, LEAD_COLUMNS);
      if (before) t.columns.move(key, before, true);
    }
    if (sorted) t.sort.remove(key);
    if (shown) t.columns.toggleVisibility(key);
    if (t.filter.ranges()[key]) t.filter.clearColumn(key, 'range');
  }
}

interface PriceLoad {
  text: string;
  fetchedAt?: number; // the oldest price write time seen; unset until a lookup answers
  limited?: boolean; // refused for this client's spent share: retrying would be refused too
}
const NO_PRICES: PriceLoad = { text: '' };

// What a saved list's formula says of a game (listLoad.ts's resolveFormula), unset by one that doesn't.
const listFields = (row: Game): Partial<Game> => ({
  rank: row.rank,
  membership: row.membership,
  tierPrice: row.tierPrice,
  tierCurrency: row.tierCurrency,
  tierPerGame: row.tierPerGame,
  tierPriceMax: row.tierPriceMax,
  bundlePackage: row.bundlePackage,
  addon: row.addon,
  tierIndex: row.tierIndex,
});

// How far a list's details stream is: games with each part in (the store part trails, under Steam's cap) and with both.
const newProgress = () => ({
  total: 0,
  done: 0,
  fast: 0,
  store: 0,
  samples: [] as LoadSample[],
  samplePart: 'fast' as 'fast' | 'store',
  slow: false,
});

const NO_PLAYERS: ListPlayer[] = [];

// What a list of this kind reads only as it loads (listLoad.ts, Taste Fit's account); the rest it follows live.
function copiesPref(kind: ListKind, key: string): boolean {
  if (kind === 'notes') return true; // its rows also depend on who is signed in
  if (key === 'myAccount') return kind !== 'owned'; // whether a Wishlist counts New
  if (key === 'currentAccount') return kind !== 'owned' && kind !== 'wishlist';
  if (key === 'recentGames') return ['recent', 'user', 'shared'].includes(kind);
  return (
    (kind === 'user' || kind === 'shared') && (['lists', 'bundleSnapshots'].includes(key) || key.startsWith('ranking:'))
  );
}

// Whether the viewer last opened or folded Players: device-only, unset until their first click.
const PLAYERS_OPEN_KEY = 'playersOpen';

export default function ListRoute() {
  const params = useParams();
  const routerLocation = useLocation();
  const navigate = useNavigate();
  // Set per <Route> in AppRoot.tsx: the router ignores case and a trailing slash, so the path can't tell.
  const routeInfo = useCurrentMatches()().at(-1)!.route.info!;
  const kind = routeInfo.kind as ListKind;

  onCleanup(declareCopiedPrefs((key) => copiesPref(kind, key)));

  let tableContainer!: HTMLDivElement;
  // Which list this is, set as soon as known, and what its last load produced, replaced whole when one lands: a refresh
  // keeps both until then.
  const [identity, setIdentity] = createSignal<ListIdentity>({ title: '' });
  const [loaded, setLoaded] = createSignal<LoadedList | null>(null);
  const heroTitle = createMemo(() => identity().title);
  createEffect(() => {
    const { dead } = identity();
    const title = dead ? `${dead === 'list' ? 'List' : 'Bundle'} not found` : heroTitle();
    if (title) setBaseTitle(title); // none until a load knows it: the last list's stays
  });
  const heroAccount = createMemo(() => identity().account);
  // The saved or shared list on screen: what reads its formula applies to both.
  const combineList = createMemo(() => identity().list ?? null);
  // The saved one, which keys every store-backed behavior.
  const userList = (): GameList | null => (kind === 'user' ? combineList() : null);
  const sharedList = (): GameList | null => (kind === 'shared' ? combineList() : null);
  const getFormulaList = (id: string): GameList | undefined => identity().nested?.get(id) ?? getList(id);
  const bundleInfo = createMemo(() => identity().bundle);
  const fetchedAt = createMemo(() => loaded()?.fetchedAt);
  const players = createMemo(() => loaded()?.players ?? NO_PLAYERS);
  const sourceNames = createMemo(() => new Map((loaded()?.sources ?? []).map((s) => [s.key, s.groupName])));
  // Games whose Steam lookup errored: neither in the table nor under "not on Steam".
  const failedCount = () => loaded()?.failed ?? 0;
  const offSteamGames = () => loaded()?.notOnSteam ?? [];
  const [status, setStatus] = createSignal({ text: '', isPrivate: false });
  const setStatusText = (text: string, isPrivate = false) => setStatus({ text, isPrivate });
  const [priceLoad, setPriceLoad] = createSignal(NO_PRICES);
  // The details stream's `{ limited }` message: this client spent its share, said once for the load.
  const [detailsLimited, setDetailsLimited] = createSignal('');
  const [refreshing, setRefreshing] = createSignal(false);
  // The Prices tile's own refresh (wishlist/bundle kinds). Deliberately one control
  // for the whole list rather than per-game: pricing is fetched as a single batched ITAD call
  // anyway, so per-row refreshing would add friction with no matching benefit. Re-prices whatever
  // is currently loaded — no re-resolution and no re-streaming of ratings/HLTB/tags.
  const [refreshingPrices, setRefreshingPrices] = createSignal(false);
  // Which region's prices are on screen. Read-only here on purpose — the ⚙ Preferences popover
  // is the one place it's changed (a second control would be a second thing to keep in sync);
  // this just says which one is in effect, since the currency alone doesn't identify it.
  const regionCode = createMemo(currentRegion);
  async function handleRefreshPrices(): Promise<void> {
    setRefreshingPrices(true);
    try {
      const targets = priceTargets();
      if (targets) await loadPrices(targets, loadGuard.current(), true);
    } finally {
      setRefreshingPrices(false);
    }
  }
  // The price line's Retry: re-prices, unforced, only the games whose lookup didn't answer.
  const [retryingPrices, setRetryingPrices] = createSignal(false);
  async function retryFailedPrices(): Promise<void> {
    const targets = priceTargets();
    if (!targets || retryingPrices() || priceLoad().limited) return;
    const failed = targets.filter((t) => rowStore.getRow(t.appid)?.pricesFailed); // a bundle's keep their gid
    if (!failed.length) return;
    setRetryingPrices(true);
    try {
      await loadPrices(failed, loadGuard.current(), false, true);
    } finally {
      setRetryingPrices(false);
    }
  }
  // The Price card's Retry for one of this list's rows; one lookup per game at a time.
  const retryingPrice = new Set<number>();
  async function retryPrice(game: Game): Promise<void> {
    const target = priceTargets()?.find((t) => t.appid === game.appid);
    if (!target || retryingPrice.has(target.appid) || priceLoad().limited) return;
    retryingPrice.add(target.appid);
    try {
      await loadPrices([target], loadGuard.current(), false, true);
    } finally {
      retryingPrice.delete(target.appid);
    }
  }
  // A bundle's games are priced by their resolved ITAD gid, a priced list's rows by appid; with players, what one lacks.
  function priceTargets(): readonly { appid: number; gid?: string }[] | null {
    const games = loaded()?.bundleGames;
    if (games) return games;
    const t = traits();
    if (!t.priced) return null;
    if (!t.pricedByPlayers) return rowsStore;
    return rowsToPrice(
      rowsStore,
      t.players.map((id) => players().find((p) => p.id === id)?.owners),
    );
  }
  // The rows priceTargets leaves out say so rather than wait for a price.
  function markUnasked(targets: readonly { appid: number }[]): void {
    const asked = new Set(targets.map((t) => t.appid));
    batch(() => {
      for (const row of rowsStore) {
        const notAsked = !asked.has(row.appid);
        if (notAsked !== !!row.pricesNotAsked)
          rowStore.mutateRow(row.appid, (draft) => setPricesNotAsked(draft, notAsked));
      }
    });
  }

  let refreshRun = 0;
  async function refreshList(follow = false): Promise<void> {
    const run = ++refreshRun; // another tab's edit takes a refresh over: the last one ends it
    setRefreshing(true);
    try {
      await load({ refresh: true, follow });
    } finally {
      if (run === refreshRun) setRefreshing(false);
    }
  }
  function identify(next: ListIdentity): void {
    setIdentity(next);
    if (!next.dead) return;
    dropList(); // a refresh kept it until here
    setStatusText('');
  }
  // Nothing on screen until the next load lands.
  function dropList(): void {
    batch(() => {
      clearTable();
      setLoaded(null);
      setLoadedRows(null);
      setSelectedRows([]);
      setPriceLoad(NO_PRICES);
    });
  }
  // Said where the table would be, for a list that loaded and has no games.
  function emptyText(): string {
    if (!tableReady() || gameCount()) return '';
    const account = heroAccount();
    const whose = account ? `${accountDisplayLabel(account)}'s` : "This account's";
    // Steam answers a private wishlist or library with an empty one, so the two read the same here.
    if (kind === 'wishlist') return `${whose} wishlist is empty, or private on Steam.`;
    if (kind === 'owned') return `${whose} library is empty, or private on Steam.`;
    if (kind === 'creator') return `Steam's store has no games under the exact ${creatorRole} name "${creatorName()}".`;
    if (kind === 'game-pass') return 'None of the games in this PC Game Pass catalog are on Steam.';
    if (kind === 'notes') return 'No notes yet. Open any game, from a list or the search, and press Add a note.';
    return 'No games in this list.';
  }
  const [unresolvedOpen, setUnresolvedOpen] = createSignal(false);

  const [rowsStore, setRowsStore] = createStore<Game[]>([]);
  // The rows once every one's details are in, unwrapped (updateStatus): what's computed from them reads
  // ~10× faster than through store proxies, and later row writes (prices, a panel ↻) don't redo it.
  const [loadedRows, setLoadedRows] = createSignal<Game[] | null>(null);
  // The status line's Retry of the games whose details didn't answer: its progress while it runs.
  const [detailsRetry, setDetailsRetry] = createSignal<{ done: number; total: number } | null>(null);
  // How the last Retry ended: its stream's error, refused past this client's share, or no failure cleared.
  const [retryOutcome, setRetryOutcome] = createSignal<{ error?: string; limited?: boolean; still?: boolean } | null>(
    null,
  );
  let retryToken = 0; // a load or a newer Retry supersedes a running one
  // The list's own details streams in flight: Retry waits for them, since the server runs 2 per client at once.
  const [listStreams, setListStreams] = createSignal(0);
  // "HowLongToBeat didn't answer for 6 games", per source: a hidden column's failure still shows. `appids`: Retry's games.
  const failedSummary = createMemo(() => {
    const counts = new Map<string, number>();
    const appids: number[] = [];
    for (const row of rowsStore) {
      const failed = row.failedSources ?? [];
      if (failed.length) appids.push(row.appid);
      for (const s of failed) counts.set(s, (counts.get(s) ?? 0) + 1);
    }
    const still = retryOutcome()?.still ? ' still' : '';
    // Sources that failed for the same number of games share one phrase.
    const byCount = new Map<number, string[]>();
    for (const s of Object.keys(SOURCE_NAMES)) {
      const n = counts.get(s);
      if (n) byCount.set(n, [...(byCount.get(n) ?? []), SOURCE_NAMES[s]]);
    }
    const parts = [...byCount].map(([n, names]) => {
      const who = names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names.at(-1)}` : names[0];
      return `${who}${still} didn't answer for ${n} game${n === 1 ? '' : 's'}`;
    });
    // HowLongToBeat holds a failed lookup for minutes: a Retry at once fails again.
    const counted = parts.join(' · ') + (still && parts.length ? ' — try again in a few minutes' : '');
    const error = retryOutcome()?.error;
    // Refused for this client, not unanswered: one message, not a count per source.
    const text = [detailsLimited(), counted, error && `Retry failed: ${error}`].filter(Boolean).join(' · ');
    return text ? { text, appids } : null;
  });
  // The price line's count: games whose price lookup didn't answer.
  const priceFailedCount = createMemo(() => rowsStore.filter((r) => r.pricesFailed).length);
  // Not while the list's own stream runs, nor once a Retry was refused for this client.
  const canRetryDetails = () => !!failedSummary()?.appids.length && listStreams() === 0 && !retryOutcome()?.limited;
  const rowStore = createRowStore<Game>(rowsStore, (idx, updater) => setRowsStore(idx, updater));
  // Games opened as a standalone aside rather than as one of this list's own rows (a nav-bar
  // lookup, or a DLC/base-game hop out of the open panel — see openStandaloneInPlace). Their data
  // arrives asynchronously and the panel renders it per field, so they need to live in a store
  // just as much as a table row does: a plain `game.details = data` write would reach nothing.
  // Keyed by appid rather than an array — nothing lists or orders these, they're only ever looked
  // up by the one appid being opened.
  const [standaloneRows, setStandaloneRows] = createStore<Record<number, Game>>({});
  const loadGuard = createStaleGuard();
  // Ends a superseded load's streams at once, rather than at their next event, which can be long in coming.
  let streamAbort = new AbortController();
  function supersedeLoad(): number {
    streamAbort.abort();
    streamAbort = new AbortController();
    return loadGuard.next();
  }
  // A `{ limited }` reply marks only the load it was asked for, not one stepped to since.
  function noteLimited(gen: number, limited: string | undefined): void {
    noteLimitMessage(limited);
    if (limited && !loadGuard.isStale(gen)) setDetailsLimited(limited);
  }
  let table: TableState<Game> | null = null;
  let disposeTable: (() => void) | null = null;
  let unsyncView: (() => void) | null = null;
  // Every view applied goes through this, so a grouped table stays grouped and a flat one flat.
  function applyView(view: TableViewState): void {
    if (!table) return;
    table.setViewState(namingUnmarked(view));
    const applied = table.getViewState();
    const { groupBy, sorts } = tableDefaults; // getViewState leaves out what's at its default
    const adjusted = untrack(loaded)?.groups
      ? withMembershipGrouping({ groupBy, sorts, ...applied })
      : withoutMembershipGrouping(applied);
    if (adjusted !== applied) table.setViewState(adjusted);
  }
  const viewTable = { setViewState: applyView, getViewState: () => table?.getViewState() ?? {} };
  // The table whose tag filter the Tag Match column scores against; a signal so it re-sorts.
  const [filterTable, setFilterTable] = createSignal<TableState<Game> | null>(null);
  // The game the Similarity column ranks the list against (the panel's Sort list by similarity).
  const [similarTo, setSimilarTo] = createSignal<number | null>(null);
  const similarityScores = createMemo(() => {
    const appid = similarTo();
    if (appid == null) return null;
    const rows = loadedRows() ?? tableData();
    const target = rows.find((r) => r.appid === appid);
    if (!target) return null;
    const scores = new Map(similarGames(target, rows, Infinity).map((s) => [s.game.appid, s.score]));
    scores.set(target.appid, 100);
    for (const r of rows) if (!scores.has(r.appid) && r.details?.tagWeights) scores.set(r.appid, 0);
    return scores;
  });
  // kind === 'user', ranked lists only — its source's games and stored ranking, backing the Rank
  // column, the Ranked tile and the Re-rank/Exclude row actions.
  const rankedSource = createMemo(() =>
    userList()?.kind === 'ranked' ? new Set(rowsStore.map((r) => r.appid)) : null,
  );
  const [ranking, setRankingState] = createSignal<RankingState | null>(null);
  function rankingProgress(): RankingProgress | null {
    const source = rankedSource();
    const state = ranking();
    return source && state ? progress(state, source) : null;
  }
  // The games last chosen for comparing, while some are still to be placed — what Compare resumes.
  function chosenProgress(): RankingProgress | null {
    const source = rankedSource();
    const state = ranking();
    if (!source || !state) return null;
    const focus = pendingFocus(state, source);
    return focus ? progress(state, source, { focus }) : null;
  }
  // Rewrites the Rank column in place rather than reloading — nothing else about the rows changed.
  function applyRanking(state: RankingState): void {
    const list = userList();
    const source = rankedSource();
    if (!list || !source) return;
    setRanking(list.id, state);
    setRankingState(state);
    const rankOf = ranks(state, source);
    batch(() => {
      for (const row of rowsStore)
        rowStore.mutateRow(row.appid, (draft) => {
          draft.rank = rankOf.get(row.appid) ?? null;
        });
    });
  }
  const [editingRankedSource, setEditingRankedSource] = createSignal(false);
  function rankedSourceOptions(): SourceOption[] {
    const list = userList();
    return sourceOptions(list?.id, list?.source ? [list.source] : []);
  }
  function handleChangeRankedSource(key: string): void {
    const list = userList();
    const option = rankedSourceOptions().find((o) => o.key === key);
    if (!list || !option) return;
    try {
      updateRankedSource(list.id, option.ref);
    } catch (err) {
      setStatusText((err as Error).message);
      return;
    }
    void load();
  }
  // What "Rank this list" ranks — null where there's nothing stable to point at (an unsaved
  // comparison/shared link, or a ranked list itself).
  function rankSourceRef(): ListRef | null {
    if (kind === 'owned' || kind === 'wishlist') {
      const account = heroAccount();
      return account ? { kind: kind === 'owned' ? 'account-owned' : 'account-wishlist', accountId: account.id } : null;
    }
    if (kind === 'bundle') return params.bundleId ? { kind: 'bundle', bundleId: params.bundleId } : null;
    if (kind === 'game-pass') return { kind: 'game-pass' };
    const list = userList();
    return list && list.kind !== 'ranked' ? { kind: 'user', listId: list.id } : null;
  }
  // The rows a filter left visible; null when no filter hides any.
  function filteredRows(): Game[] | null {
    if (!tableReady() || !table) return null; // `table` isn't a signal; tableReady() is
    const visible = table.processedData();
    return visible.length < table.data().length ? visible : null;
  }
  // What "Rank this list" asks about first: the selection, else the filtered rows (null = all, [] = the filter hides every row).
  function rankThisListFocus(): number[] | null {
    const selected = selectedRows();
    if (selected.length) return selected.map((r) => r.appid);
    return filteredRows()?.map((r) => r.appid) ?? null;
  }
  function rankThisListLabel(): string {
    const focus = rankThisListFocus();
    if (!focus) return 'Rank this list';
    if (!focus.length) return 'Rank (none shown)';
    return `Rank ${focus.length} game${focus.length === 1 ? '' : 's'}`;
  }
  // Ranking compares games two at a time, so what it ranks needs 2 of them; none shown is disabled outright.
  function rankTooFew(): boolean {
    const focus = rankThisListFocus();
    if (focus) return focus.length === 1;
    return tableReady() && !!table && table.data().length < 2;
  }
  // `criterion` names a further ranking of the same list ("best JRPG"); the first one keeps the default name.
  function handleRankThisList(criterion = ''): void {
    const source = rankSourceRef();
    if (!source || rankTooFew() || rankThisListFocus()?.length === 0) return;
    const name = criterion.trim()
      ? `Ranking of ${describeListRef(source, createDefaultNaming()).label} (${criterion.trim()})`
      : undefined;
    openRanking(createList({ kind: 'ranked', source, name }).id);
  }
  function rankHref(listId: string): string {
    return withAccountParam(`/lists/${listId}/rank`, routerLocation.search);
  }
  function rankingState(): RankState {
    return {
      rankFocus: rankThisListFocus() ?? undefined,
      rankOrder: (table?.processedData() ?? []).map((r) => r.appid),
    };
  }
  function openRanking(listId: string): void {
    navigate(rankHref(listId), { state: rankingState() });
  }
  // A plain click hands over the table's focus and order as history state, which a new tab lacks:
  // `narrowed` (a selection or filter only that state carries) makes it a button, as a new tab would ask others.
  function RankLink(props: {
    listId: string;
    class: string;
    disabled: boolean;
    narrowed: boolean;
    title?: string;
    state: () => RankState;
    children: JSX.Element;
  }): JSX.Element {
    return (
      <Show
        when={!props.disabled && !props.narrowed}
        fallback={
          <button
            type="button"
            class={props.class}
            title={props.title}
            disabled={props.disabled}
            onClick={() => navigate(rankHref(props.listId), { state: props.state() })}
          >
            {props.children}
          </button>
        }
      >
        <a
          class={props.class}
          title={props.title}
          href={rankHref(props.listId)}
          onClick={(e) => {
            if (!isPlainClick(e)) return;
            e.preventDefault();
            navigate(rankHref(props.listId), { state: props.state() });
          }}
        >
          {props.children}
        </a>
      </Show>
    );
  }
  // Read when the menu renders; a ranking made here navigates away, so nothing goes stale on screen.
  function existingRankings(): GameList[] {
    const source = rankSourceRef();
    return source ? rankingsOf(source) : [];
  }
  function rankingProgressText(list: GameList): JSX.Element {
    const p = progress(getRanking(list.id), new Set(rowsStore.map((r) => r.appid)));
    const total = p.ranked + p.excluded + p.pending;
    return p.pending ? (
      `${p.ranked} of ${total} ranked`
    ) : (
      <>
        {p.ranked} ranked <Check />
      </>
    );
  }
  function RankMenu(): JSX.Element {
    let criterion!: HTMLInputElement;
    return (
      <div class={`rank-menu${kind === 'bundle' ? ' hero-secondary' : ''}`}>
        <Popover
          id="rank-menu-panel"
          class="btn"
          panelClass="rank-menu-panel"
          trigger={
            <>
              <Trophy /> {rankThisListLabel()} <ChevronDown />
            </>
          }
        >
          <h2 class="rank-menu-heading">Continue</h2>
          <For each={existingRankings()}>
            {(list) => (
              <RankLink
                listId={list.id}
                class="menu-item menu-item--rank"
                disabled={rankThisListFocus()?.length === 0}
                narrowed={rankThisListFocus() != null}
                state={rankingState}
              >
                <span>{listDisplayName(list, createDefaultNaming())}</span>
                <small>{rankingProgressText(list)}</small>
              </RankLink>
            )}
          </For>
          <form
            class="rank-menu-new"
            onSubmit={(e) => {
              e.preventDefault();
              handleRankThisList(criterion.value);
            }}
          >
            <input
              ref={criterion}
              type="text"
              aria-label="What are you ranking by?"
              placeholder="Ranked by… (optional)"
            />
            <button
              type="submit"
              class="btn btn-primary"
              disabled={rankThisListFocus()?.length === 0}
              aria-disabled={rankTooFew() ? 'true' : undefined}
              aria-describedby={rankTooFew() ? 'rank-reason' : undefined}
            >
              <Plus /> New ranking
            </button>
            <Show when={rankTooFew()}>
              <span id="rank-reason" class="rank-reason">
                Ranking needs at least 2 games
              </span>
            </Show>
          </form>
        </Popover>
      </div>
    );
  }
  function handleRerankSelected(): void {
    const list = userList();
    const state = ranking();
    if (!list || !state) return;
    const focus = selectedRows().map((r) => r.appid);
    applyRanking(focus.reduce((s, appid) => rerank(s, appid), state));
    table?.selection.clear();
    navigate(rankHref(list.id), { state: { rankFocus: focus, rankOrder: focus } });
  }
  // Those of `rows` neither ranked nor excluded yet.
  function unrankedOf(rows: readonly Game[]): number[] {
    const excluded = new Set(ranking()?.excluded ?? []);
    return rows.filter((r) => r.rank == null && !excluded.has(r.appid)).map((r) => r.appid);
  }
  // The selected games still to be ranked — what "Compare selected" asks about.
  function selectedUnranked(): number[] {
    return unrankedOf(selectedRows());
  }
  // The unranked games in the table's current sort (filters included — what's left out is asked
  // after, in source order), so whatever the user sorted first gets ranked first.
  function unrankedInTableOrder(): number[] {
    return (table?.processedData() ?? []).filter((r) => r.rank == null).map((r) => r.appid);
  }
  // Handed over as history state rather than in the URL, which a few hundred appids would bloat;
  // it survives a reload of the compare screen and is gone once it's navigated away from.
  // The shown games still to be ranked when a filter hides some — what "Compare" then asks about.
  function filteredUnranked(): number[] | null {
    const visible = filteredRows();
    return visible && unrankedOf(visible);
  }
  function compareLabel(): string {
    const focus = filteredUnranked();
    if (focus) return focus.length ? `Rank ${focus.length} shown` : 'All shown ranked';
    const chosen = chosenProgress();
    if (chosen) return `Continue: ${chosen.pending} chosen left`;
    // Not "Compare": the nav's Compare means comparing libraries.
    return rankingProgress()?.pending === 0 ? 'All ranked' : 'Continue ranking';
  }
  function compareState(): RankState {
    return { rankFocus: filteredUnranked() ?? undefined, rankOrder: unrankedInTableOrder() };
  }
  function handleCompareSelected(): void {
    const list = userList();
    const focus = selectedUnranked();
    if (!list || !focus.length) return;
    navigate(rankHref(list.id), { state: { rankFocus: focus, rankOrder: unrankedInTableOrder() } });
  }
  function handleExcludeSelected(): void {
    const state = ranking();
    if (!state) return;
    const rows = selectedRows();
    applyRanking(rows.reduce((s, row) => exclude(s, row.appid), state));
    showSelectionStatus(`Excluded ${rows.length} game${rows.length === 1 ? '' : 's'} from the ranking.`);
    void keepFocus(selectionBar, () => table?.selection.clear(), focusSelectedRow(rows.map((r) => r.appid)));
  }
  // ── kind === 'shared' ─────────────────────────────────────────────────────────────────────
  // A comparison: players' Owned lists alone. Its page reads as one, and its players are changed in CompareRoute.tsx.
  const comparison = (): GameList | null => {
    const list = sharedList();
    return list && isComparison(list.sources ?? []) ? list : null;
  };
  function editPlayersUrl(list: GameList, keep = ''): string {
    return compareUrl(listPlayers(list).map(membersFromAccountId), list.op, keep);
  }
  // A memo, so the load effect re-runs on a new formula only — not on Back dropping `?game=`
  // (overlayHistory.ts), which changes the rest of the query string.
  const sharedFormulaParam = createMemo(() => new URLSearchParams(routerLocation.search).get('f'));

  // ── kind === 'creator' ────────────────────────────────────────────────────────────────────
  // The name rides in ?name=, not the path: the SPA fallback 404s on a path like "indie.io".
  const creatorRole = routeInfo.role as CreatorRole;
  const creatorName = createMemo(() => (new URLSearchParams(routerLocation.search).get('name') ?? '').trim());
  // Turns a decoded formula's synthetic GameLists into real saved ones, bottom-up: each `g:`
  // group has to become a real listId before the list depending on it can be saved with a
  // `{ kind: 'user', listId }` source pointing at it. A comparison keeps its title, once it names its players.
  function handleSaveShared(): void {
    const list = sharedList();
    if (!list) return;
    // eslint-disable-next-line solid/reactivity -- false positive: read within this click. Remove once https://github.com/solidjs/eslint-plugin-solid/issues/268 is fixed
    const synthetic = identity().nested;
    const resolved = new Map<string, string>(); // synthetic id → real saved id
    function saveRef(ref: ListRef): ListRef {
      if (ref.kind !== 'user' || !ref.listId) return ref;
      const already = resolved.get(ref.listId);
      if (already) return { kind: 'user', listId: already };
      const group = synthetic?.get(ref.listId);
      if (!group) return ref; // not one of ours to reconstruct — leave as-is
      const saved = createList({ kind: 'dynamic', op: group.op, sources: (group.sources ?? []).map(saveRef) });
      resolved.set(ref.listId, saved.id);
      return { kind: 'user', listId: saved.id };
    }
    const name = comparison() && players().length ? heroTitle() : undefined;
    const saved = createList({ kind: 'dynamic', name, op: list.op, sources: (list.sources ?? []).map(saveRef) });
    // Players are rarely stored accounts; without this the saved list names them by steam64 id.
    for (const { account } of players()) if (account) keepAccountForLists(account);
    openSavedList(saved.id);
  }
  let editSourcesBtn: HTMLButtonElement | undefined;
  // kind === 'user', dynamic lists only — the hero's "Edit sources" action reopens the same
  // combine form used at creation, pre-filled from the list's own op/sources.
  const [editingSources, setEditingSources] = createSignal(false);
  const listDraftId = (id: string) => `list:${id}`;
  function handleUpdateDynamicList(input: { op: CombineOp; sources: ListRef[] }): void {
    const list = userList();
    if (!list) return;
    updateDynamicList(list.id, input.op, input.sources);
    // This tab's unsaved layout follows its players too, as updateDynamicList moves the stored one.
    const players = listPlayers({ ...list, ...input });
    updateDraft(listDraftId(list.id), (view) => remapPlayerKeys(view, listPlayers(list), players));
    void load();
  }
  // kind === 'user', dynamic lists only — "Share list" encodes this list's own formula (inlining
  // any `user` source, recursively — see listShare.ts) into a /lists/shared link and copies it.
  // `null` while sharing would work (mirrors encodeListFormula's own ok/fail result, computed live
  // off userList() rather than cached) so the button can disable itself with a reason instead of
  // failing silently on click — the same "why this source can't be shown as an ordinary one"
  // spirit describeListRef's own `problem` field already follows.
  function shareFailure(): string | null {
    const list = userList();
    if (!list || list.kind !== 'dynamic') return 'not a dynamic list';
    const result = encodeListFormula(list, getList);
    if (result.ok) return null;
    if (result.reason === 'manual-source') return "can't share — includes a manual list as one of its sources";
    if (result.reason === 'ranked-source') return "can't share — includes a ranked list as one of its sources";
    if (result.reason === 'empty') return "can't share — this list has no sources";
    return "can't share — its sources are too deeply/cyclically nested";
  }
  function handleShareList(btn: HTMLElement): void {
    const list = userList();
    if (!list) return;
    const result = encodeListFormula(list, getList);
    if (!result.ok) return; // heroActions disables the button in this case — see shareFailure
    copyWithFeedback(btn, absoluteUrl(shareListUrl(result.formula)));
  }
  // The Save button is gone on the saved list's page: focus would otherwise drop to <body>.
  function openSavedList(id: string): void {
    navigate(`/lists/${id}`);
    document.querySelector<HTMLElement>('main')?.focus();
  }

  // True once load() has built the table, false while loading. Gates the "🔗 Share layout"/"Default
  // view" toolbar's own <Show> rather than leaving it visible-but-broken against a `table` that
  // doesn't exist yet.
  const [tableReady, setTableReady] = createSignal(false);

  // ── Row-selection-based add/remove-to-list ────────────
  const [selectedRows, setSelectedRows] = createSignal<Game[]>([]);
  // getLists reads a tracked pref: a list made in the panel or synced in is offered at once.
  const manualLists = createMemo(() => getLists().filter((l) => l.kind === 'manual'));
  const myLists = createMemo(() => manualListNames());
  const NEW_LIST_OPTION = '__new__';
  const [addTarget, setAddTarget] = createSignal('');
  const [newListName, setNewListName] = createSignal('');
  const [selectionActionStatus, setSelectionActionStatus] = createSignal<{ text: string; listId?: string } | null>(
    null,
  );
  let selectionStatusTimer: ReturnType<typeof setTimeout> | undefined;
  onCleanup(() => clearTimeout(selectionStatusTimer));
  // A floating toast rather than a line in the page: the rows acted on are often scrolled far below it.
  function showSelectionStatus(text: string, listId?: string): void {
    setSelectionActionStatus({ text, listId });
    resumeSelectionStatus();
  }
  // Held while pointed at or focused, so its Open list link can't vanish mid-reach.
  function holdSelectionStatus(): void {
    clearTimeout(selectionStatusTimer);
  }
  function resumeSelectionStatus(): void {
    clearTimeout(selectionStatusTimer);
    selectionStatusTimer = setTimeout(() => setSelectionActionStatus(null), 6000);
  }

  async function handleAddSelectedToList(): Promise<void> {
    const target = addTarget();
    const rows = selectedRows();
    if (!target || rows.length === 0) return;
    const appids = rows.map((r) => r.appid);
    const name = newListName().trim();
    if (target === NEW_LIST_OPTION && !name) return;
    const added = addToManualList(target === NEW_LIST_OPTION ? { newName: name } : { listId: target }, appids);
    showSelectionStatus(added.message, added.listId);
    setAddTarget('');
    setNewListName('');
    // Back to a row it added, not the toast's Open list, which would hold the toast up while focused.
    void keepFocus(selectionBar, () => table?.selection.clear(), focusSelectedRow(appids));
  }
  // The selection bar unmounts once nothing is selected: focus it held goes to a row instead.
  let selectionBar: HTMLDivElement | undefined;
  // One the user can see, so focusing it doesn't scroll back to the first one.
  function focusSelectedRow(appids: number[]): FocusCandidate {
    return () => {
      const main = document.querySelector<HTMLElement>('main');
      const onScreen = appids.find((appid) => {
        const el = gameRowEl(main, appid);
        return el && inViewport(el);
      });
      return focusGameRow(main, onScreen ?? appids[0]);
    };
  }
  function handleClearSelection(): void {
    const appids = selectedRows().map((r) => r.appid);
    void keepFocus(selectionBar, () => table?.selection.clear(), focusSelectedRow(appids));
  }

  // Only ever called while viewing a manual list (`kind === 'user' && userList().kind ===
  // 'manual'` — see the JSX below), so `userList()` is always set here. Re-resolves the whole
  // route afterward (`load()`) rather than just splicing the removed rows out of `rowsStore`
  // directly — this is a genuine re-fetch-worthy state change (the list's own stored contents
  // changed), and `load()` already correctly handles every other piece of teardown/rebuild this
  // needs (table/rowsStore/stream), so re-deriving it by hand here would just be a second,
  // easier-to-drift-out-of-sync copy of that same logic. The status message is set *after*
  // `load()` resolves, not before — `load()`'s own reset (`setSelectionActionStatus(null)`, same
  // as `setSelectedRows([])`, right at its top) runs synchronously the moment it's called and
  // would otherwise wipe out this exact message in the same tick it was set, before Solid ever
  // gets a chance to render it (confirmed live: the message never appeared until this was fixed).
  async function handleRemoveSelectedFromList(): Promise<void> {
    const list = userList();
    const rows = selectedRows();
    if (!list || rows.length === 0) return;
    const appids = rows.map((r) => r.appid);
    // The row now where the first removed one was, so focus stays at the same place in the table.
    const at = table?.processedData().findIndex((r) => appids.includes(r.appid)) ?? -1;
    await keepFocus(
      selectionBar,
      async () => {
        removeAppidsFromList(list.id, appids);
        await load();
      },
      () => {
        const left = table?.processedData() ?? [];
        const next = left[Math.min(Math.max(at, 0), left.length - 1)];
        return !!next && focusGameRow(document.querySelector<HTMLElement>('main'), next.appid);
      },
    );
    showSelectionStatus(`Removed ${appids.length} game${appids.length === 1 ? '' : 's'} from "${list.name}".`);
  }
  let loadProgress = newProgress();
  // 0–1 while a list's game details stream in, null otherwise — the status line's progress bar.
  const [loadFraction, setLoadFraction] = createSignal<number | null>(null);
  // Set by a load or a stream; cleared once loadedRows is scheduled, so a later empty flush retakes nothing.
  let loadedRowsDue = false;
  let loadedRowsTimer: ReturnType<typeof setTimeout> | undefined;
  onCleanup(() => clearTimeout(loadedRowsTimer));
  // kind === 'recent' only: the one row addRecentGame should persist once its data streams in —
  // set by openOrAddRecentGame right before kicking off that row's own stream call, cleared once
  // the matching event lands (see the detailBatcher below). Every *other* 'recent' row (already
  // in the persisted list before this mount) deliberately does NOT get re-persisted just because
  // its rating/HLTB/etc. happened to stream in again — that would bump its recency/order on
  // every visit to /game, not only when it's the one actually just looked up.
  let pendingRecentFocus: number | null = null;
  // Guards a standalone-in-place lookup (openStandaloneInPlace): a slower earlier lookup resolving after
  // a faster later one started must not clobber it.
  let standaloneLookupToken = 0;

  const isListed = (r: Game): boolean => !r.loading;
  // Both parts of the details stream landed.
  const detailsIn = (r: Game): boolean => !!r.details && !r.pendingSources?.length;
  // A note deleted while its game is open drops the row; its data stays for the panel, and a new note brings it back.
  const hasNote = (r: Game): boolean => !!getNote(r.appid);
  function tableData(): Game[] {
    return rowsStore.filter((r) => isListed(r) && (kind !== 'notes' || hasNote(r)));
  }
  // Read while the table is empty: games are coming, none listed yet.
  const awaitingRows = (): boolean => (loadFraction() != null || !!detailsRetry()) && gameCount() > 0;
  const gameCount = (): number => (kind === 'notes' ? rowsStore.filter(hasNote).length : rowsStore.length);

  // Reads tableReady so a caller tracking this list (the panel's nav bar) follows a table rebuild.
  function getGameList(): Game[] {
    const t = table;
    return tableReady() && t ? t.processedData() : [];
  }

  // Scoped by specific id — kind/listId alone would collide between two different bundles/user
  // lists navigated between without a remount (see the createEffect below).
  function randomQueueKey(): string {
    if (kind === 'bundle') return `list-route:bundle:${params.bundleId}`;
    if (kind === 'user') return `list-route:user:${params.listId}`;
    if (kind === 'shared') return `list-route:shared:${sharedFormulaParam() ?? ''}`;
    if (kind === 'creator') return `list-route:creator:${creatorRole}:${creatorName()}`;
    return `list-route:${kind}`;
  }

  // ‹/› bundle-to-bundle nav (kind === 'bundle' only) — steps through whatever's currently in
  // bundleBrowseStore.ts (the last-loaded /bundles list): no auto-load-more, no wraparound,
  // disable at either end or when the open bundle isn't part of that list at all (e.g. a fresh
  // deep link). Re-reads the store fresh on every
  // call rather than caching the index, so it stays correct as the store itself changes (a
  // "Load more" on /bundles while this route is open elsewhere) — cheap, a bundle list is never
  // more than a few hundred entries.
  function bundleNavIndex(): number {
    return getBrowsedBundles().findIndex((b) => b.id === Number(params.bundleId));
  }
  function prevBundleId(): number | null {
    const idx = bundleNavIndex();
    return idx > 0 ? getBrowsedBundles()[idx - 1].id : null;
  }
  function nextBundleId(): number | null {
    const list = getBrowsedBundles();
    const idx = bundleNavIndex();
    return idx !== -1 && idx < list.length - 1 ? list[idx + 1].id : null;
  }

  // Progress only. A finished list says nothing here: its hero card's Games tile carries the
  // count (and, for a bundle, the "N of M on Steam" split — a bundle's table only holds the games
  // that resolved to a Steam listing). `.list-status:empty` is display:none, so this collapses rather than
  // leaving a gap.
  function clearTable(): void {
    setTableReady(false);
    if (disposeTable) {
      disposeTable();
      disposeTable = null;
    }
    unsyncView?.();
    unsyncView = null;
    table = null;
    setRowsStore([]);
    rowStore.reset();
    tableContainer.innerHTML = '';
  }

  // A refreshed row: the new list's own fields, over the details the kept one already had — not
  // its placeholder `loading`/`details`/empty name, since a row whose details are in isn't streamed again.
  function withKept(row: Game, old: Game | undefined): Game {
    if (!old) return row;
    const fresh = Object.entries(row).filter(
      ([key, v]) => v !== undefined && key !== 'loading' && key !== 'details' && !(key === 'name' && !v),
    );
    return { ...old, ...Object.fromEntries(fresh) } as Game;
  }

  // The rows of a list another tab changed: a game already on screen keeps its row object, so the panel and the
  // selection still hold it, and takes only what the list says of it.
  function followedRows(rows: Game[]): Game[] {
    const old = new Map(unwrap(rowsStore).map((r) => [r.appid, r]));
    batch(() => {
      for (const row of rows) rowStore.mutateRow(row.appid, (draft) => Object.assign(draft, listFields(row)));
    });
    return rows.map((row) => old.get(row.appid) ?? row);
  }

  // How far the page and the table are scrolled, for a table built again: the page's scroller is `.app-scroll`, or the
  // document on a phone (AppShell.tsx's pageScrollTop).
  function scrollPositions(): () => { el: Element; top: number; left: number }[] {
    const scrollers = () => [
      tableContainer.closest('.app-scroll'),
      document.scrollingElement,
      tableContainer.querySelector('.dt-table-wrap'),
    ];
    const at = scrollers().map((el) => ({ top: el?.scrollTop ?? 0, left: el?.scrollLeft ?? 0 }));
    return () => scrollers().flatMap((el, i) => (el ? [{ el, ...at[i] }] : []));
  }

  // What holds the focus in the table, for one built again: its row, or the toolbar's or header's control of the same
  // name, with its caret.
  function tableFocus(): () => void {
    const el = document.activeElement as HTMLElement;
    const row = el.closest<HTMLElement>('tr')?.dataset.rowKey;
    const options = { preventScroll: true };
    if (row) return () => gameRowEl(tableContainer, Number(row))?.focus(options);
    const nameOf = (e: Element) =>
      [
        e.getAttribute('aria-label'),
        e.getAttribute('placeholder'),
        e.closest<HTMLElement>('[data-col-key]')?.dataset.colKey,
        e.textContent,
      ].join('|');
    const name = nameOf(el);
    const caret =
      el instanceof HTMLInputElement && el.type === 'text' ? ([el.selectionStart, el.selectionEnd] as const) : null;
    return () => {
      const now = [...tableContainer.querySelectorAll<HTMLElement>(el.tagName)].find((e) => nameOf(e) === name);
      now?.focus(options);
      if (caret && now instanceof HTMLInputElement) now.setSelectionRange(...caret);
    };
  }

  function updateStatus(): void {
    // A Retry's rows land through the same flushes; the load's progress and status are not its.
    if (detailsRetry()) return;
    const { total } = loadProgress;
    if (loadProgress.done < total) {
      const now = Date.now();
      // Rows fill with the fast part; once all are in, what's left is the store part's columns.
      const part = loadProgress.fast < total ? 'fast' : 'store';
      if (part !== loadProgress.samplePart) [loadProgress.samplePart, loadProgress.samples] = [part, []];
      const done = loadProgress[part];
      loadProgress.samples = [...loadProgress.samples.filter((s) => s.t >= now - 30_000), { t: now, loaded: done }];
      const eta = etaSeconds(loadProgress.samples, total);
      const etaText = eta != null ? ` · ${formatEta(eta)}` : '…';
      if (part === 'fast') {
        // Past a minute, say why — and keep saying it for this load, rather than flicker at 60 s.
        if (eta != null && eta >= 60) loadProgress.slow = true;
        const why = loadProgress.slow ? ' — details for games not seen before are fetched a few at a time' : '';
        setStatusText(`${done} / ${total} games loaded${etaText}${why}`);
      } else
        setStatusText(
          `All ${total} games listed · genres, Metacritic, achievements still coming: ${done} / ${total}${etaText} — Steam limits these lookups`,
        );
      setLoadFraction(done / total);
      loadedRowsDue = true;
      return;
    }
    setStatusText('');
    setLoadFraction(null);
    if (total > 0) {
      measureLoadStep('list:listed');
      measureLoadStep('list:done');
    }
    snapshotLoadedRows();
  }

  function snapshotLoadedRows(): void {
    if (!loadedRowsDue) return;
    loadedRowsDue = false;
    clearTimeout(loadedRowsTimer);
    // A task of its own, so the stream's last flush paints first; a load started since retakes it.
    loadedRowsTimer = setTimeout(() => {
      if (!loadedRowsDue) setLoadedRows(unwrap(rowsStore).filter(isListed));
    });
  }

  // The game the lightbox closes on, revealed then: moving to each one stepped through unseen scrolled the list, loading
  // its rows' art and layout under the overlay.
  let revealOnClose = false;
  createEffect(
    on(
      lightboxOpen,
      (open) => {
        const game = getPanelGame();
        if (open || !revealOnClose || !game) return;
        revealOnClose = false;
        table?.focus.moveTo(rowStore.getRow(game.appid) ?? standaloneRows[game.appid] ?? game);
      },
      { defer: true },
    ),
  );

  function showPanelNav(game: ReadonlyGame): void {
    renderPanelNav({ hasList: !!table, game, getGameList, onStep: stepGame, onReroll: pickRandomGame });
  }

  // A game looked up before the list held it steps through it once it does, its panel left as it is.
  createEffect(
    on(tableReady, (ready) => {
      const game = getPanelGame();
      if (!ready || !game?.standalone || !rowStore.getRow(game.appid)) return;
      setStandaloneRows(game.appid, 'standalone', false);
      showPanelNav(game);
    }),
  );

  function openGame(game: Game, { isRandom = false }: { isRandom?: boolean } = {}): void {
    if (!isRandom) clearRandomQueue(randomQueueKey());
    const resolved = rowStore.getRow(game.appid) ?? standaloneRows[game.appid] ?? game;
    // No "keep the panel's DLC trail" flag to pass: panel.tsx tracks its own hops now (see
    // `pendingHopAppid` there), which is the only way the `/game/:appid` path — where the open
    // happens a whole route navigation later, from load() — could preserve one at all.
    panelOpen(resolved);
    showPanelNav(resolved);
    // Reveals the newly-open game in the table (expands its group, jumps to its page, scrolls it
    // into view) without stealing real DOM focus from the panel — `@vates/data-table-solid`'s
    // external focus API (>= 0.14), built for exactly this "external nav just changed the current
    // row" case. No-ops harmlessly for a standalone lookup not in `table`'s own data. Under the lightbox, on its close.
    if (isLightboxOpen()) revealOnClose = true;
    else table?.focus.moveTo(resolved);
    // 'recent' is the one kind whose address IS the focused game
    // (/game/:appid): a row click/prev-next/random pick here updates the path, not a `?game=` query
    // param, so the address bar always matches whatever the panel is actually showing. This
    // re-triggers load()'s own createEffect, but harmlessly: the panel is already open by the
    // time this runs (right above), and load()'s fast path (see its own comment) checks the
    // panel's current game before doing anything, so the re-entry is a no-op rather than a
    // second open. Every other kind keeps the existing `?game=` contextual param instead.
    if (kind === 'recent') {
      // The router writes its target over the address only once it settles, so carry the shot of a
      // lightbox open over the panel — deferred past this step, which re-points it at this game.
      // Not `routerLocation`: it lags behind that lightbox's replaceState.
      queueMicrotask(() => {
        // eslint-disable-next-line no-restricted-properties -- the lightbox's own write, maybe made mid-navigation, when currentAddress() gives the target
        const shot = isLightboxOpen() && new URLSearchParams(window.location.search).get('shot');
        navigate(withAccountParam(`/game/${resolved.appid}${shot ? `?shot=${shot}` : ''}`), { replace: true });
      });
    } else setPanelParam(resolved.appid);
    // A `&shot=` deep link into a row whose details are already loaded (a revisit, or this
    // route's own fast path for an appid-only navigation) never reaches the post-stream replay
    // below, so try here too — restorePendingShot is a no-op when there's nothing pending or no
    // media yet.
    restorePendingShot();
  }

  // Returns whether it actually picked, the same way `stepGame` does — the lightbox re-points
  // itself at the new game only if there was one (see AppShell's `onGameRandom`).
  function pickRandomGame(): boolean {
    if (!table || getPanelGame()?.standalone) return false;
    const pick = pickRandomFrom(getGameList(), randomQueueKey(), getPanelGame()?.appid ?? 0);
    if (!pick) return false;
    openGame(pick as Game, { isRandom: true });
    return true;
  }

  // Where the open game sits in this route's own processed row order, for the lightbox caption.
  // Null for a standalone lookup or a game that isn't one of these rows — the same "nothing to
  // page through here" cases `stepGameList` returns null for.
  function gamePosition(): { index: number; total: number } | null {
    const game = getPanelGame();
    if (!table || !game || game.standalone) return null;
    return listPosition(getGameList(), game.appid);
  }

  function stepGame(dir: 1 | -1): boolean {
    if (!table) return false;
    const next = stepGameList(getGameList(), getPanelGame(), dir);
    if (!next) return false;
    openGame(next);
    return true;
  }

  // Panel tag/genre/category/developer/publisher pills — click adds that
  // value to the table's own include filter for the matching column, re-clicking removes it.
  // `setValues` rather than `cycleValue` so a pill click only ever adds/removes from the include
  // set and never reaches the table filter dropdown's separate exclude state.
  function onTagClick(dim: string, value: string): void {
    const t = table;
    if (!t) return;
    t.filter.setValues(dim, [value], !t.filter.include()[dim]?.has(value));
  }
  function isTagActive(dim: string, value: string): boolean {
    return table?.filter.include()[dim]?.has(value) ?? false;
  }

  // Opens `appid` as a standalone panel docked to *this* route, without adding it to the route's
  // own table — used when a game looked up from here (nav search, a DLC/base-game link inside
  // the open panel) isn't one of this list's own rows. `openGame`
  // already resolves `rowStore.getRow(appid) ?? game` and no-ops the nav bar for
  // `game.standalone` (panelNav.ts), so there's no extra plumbing needed here beyond that.
  // A `&shot=<id>` deep link, captured at load time and applied once the open game actually has
  // media to index into. Two steps, because opening the panel is what *clears* `shot` from the
  // live URL (setPanelParam) and because a row's screenshots only exist once its media have
  // loaded — so the value is read up front and replayed afterwards.
  let pendingShot: { appid: number; shot: string } | null = null;
  function restorePendingShot(): void {
    if (!pendingShot) return;
    const game = getPanelGame();
    // Only on the link's own game, once its media can show — a later call (a ↻ too) replays it.
    if (!game || game.appid !== pendingShot.appid || detailsPending(game)) return;
    const { shot } = pendingShot;
    pendingShot = null;
    openLightbox(game, shot);
  }

  // The details stream leaves out each game's screenshots and trailers: a row loads them from the cached
  // GET /api/game-meta once opened. A failure only marks it; opening it again (`retry`) tries again.
  const mediaLoading = new Set<number>();
  function loadMedia(appid: number, retry: boolean): void {
    const row = rowStore.getRow(appid);
    const meta = row?.details?.meta;
    // Its store part still coming: the same answer fills it now, ahead of the stream's queue.
    const metaPending = !!row?.pendingSources?.includes('meta');
    if (!row || (!meta && !metaPending) || meta?.screenshots || mediaLoading.has(appid)) return; // no meta: none, or failed (↻ retries)
    if (row.mediaFailed && !retry) return;
    mediaLoading.add(appid);
    if (row.mediaFailed) rowStore.mutateRow(appid, (draft) => void (draft.mediaFailed = false));
    // Only onto this row: a reload of the list may have replaced it by the time the answer lands.
    const ours = (write: (draft: Game) => void) => rowStore.getRow(appid) === row && rowStore.mutateRow(appid, write);
    fetchJson<{ meta: GameMeta | null }>(`/api/game-meta/${appid}`, undefined, "Steam store didn't answer")
      .then(({ meta: loaded }) => {
        ours((draft) => {
          if (draft.pendingSources?.includes('meta')) {
            applyDetailsEvent(draft, { appid, part: 'store', meta: loaded });
            return;
          }
          const details = draft.details;
          if (!details?.meta || details.meta.screenshots) return; // a ↻ landed first
          const media = { screenshots: loaded?.screenshots ?? [], movies: loaded?.movies ?? [] };
          draft.details = { ...details, meta: { ...details.meta, ...media } };
        });
      })
      .catch((err) => {
        console.warn('[media]', appid, err);
        ours((draft) => void (draft.mediaFailed = true));
      })
      .finally(() => {
        mediaLoading.delete(appid);
        restorePendingShot(); // on the media, or the Cover if they failed
      });
  }
  // The open game's, then its neighbours' in list order, so ↑/↓ land on their media at once.
  function loadOpenGameMedia(opened = false): void {
    const game = getPanelGame();
    if (!game) return;
    loadMedia(game.appid, opened);
    for (const dir of [-1, 1] as const) {
      const near = stepGameList(getGameList(), game, dir);
      if (near) loadMedia(near.appid, false);
    }
  }
  // Keyed on the open game alone (`on` runs the load untracked), so a failed load can't loop.
  createEffect(
    on(
      () => getPanelGame()?.appid,
      () => loadOpenGameMedia(true),
    ),
  );

  // Says so in the status line when it isn't.
  function isValidAppid(appid: number): boolean {
    if (Number.isInteger(appid) && appid > 0) return true;
    setStatusText('Invalid game id.');
    return false;
  }

  async function openStandaloneInPlace(appid: number): Promise<void> {
    if (!isValidAppid(appid)) return;
    // No `App <appid>` placeholder in the data — panel.tsx's own title renders that fallback, so
    // the empty name here stays honest ("not resolved yet") for everything else that reads it.
    setStandaloneRows(appid, { appid, name: '', loading: true, details: null, standalone: true });
    openGame(standaloneRows[appid]);
    await lookUpStandalone(appid);
  }
  // Fills a standalone game's details.
  async function lookUpStandalone(appid: number): Promise<void> {
    const token = ++standaloneLookupToken;
    const gen = loadGuard.current();
    const game = standaloneRows[appid];
    try {
      const data = await fetchGameDetails(appid);
      if (token !== standaloneLookupToken) return; // a newer lookup has since taken over
      noteLimited(gen, data.limited);
      setStandaloneRows(
        appid,
        produce((draft) => {
          Object.assign(draft, detailsFields(data));
          if (data.name) draft.name = data.name;
        }),
      );
      // `data.name`, not `game.name` — the latter falls back to panel.tsx's own
      // `App <appid>` placeholder, which must never reach the stored recents list as if it were
      // a real title (see load()'s recents mapping below).
      addRecentGame(appid, data.name || '', data.meta?.capsule || null);
      restorePendingShot();
    } catch (err) {
      if (token !== standaloneLookupToken) return;
      setStandaloneRows(appid, failedLookupFields());
      if (getPanelGame() === game) setStatusText(`Lookup failed: ${(err as Error).message}`);
    }
  }

  // The open game, gone from the list: standalone from now on, looked up if its details weren't in. The same object,
  // so the panel isn't rebuilt: its focus, scroll, unsaved note and way back stay.
  function keepOpenGame(row: ReadonlyGame): void {
    const { appid } = row;
    const known = detailsIn(row);
    setStandaloneRows(
      produce((games) => {
        games[appid] = unwrap(row) as Game;
        Object.assign(games[appid], { standalone: true }, !known && { loading: true, pendingSources: [] });
      }),
    );
    void keepFocus(
      document.getElementById('panel-nav'),
      () => showPanelNav(row),
      () => focusVisible(document.getElementById('panel-title')),
    );
    if (!known) void lookUpStandalone(appid);
  }

  // kind === 'recent' only: opens `appid` within the recent-games list itself — an existing row
  // (full prev/next/random, same as clicking it) or, for a lookup not seen before, a freshly
  // prepended row that streams in alongside the rest of the list via the same batched
  // /api/game-details/stream every other row here uses (rather than the one-off single-game
  // fetch openStandaloneInPlace uses for every other kind) — since here the lookup IS meant to
  // become a real row, not a standalone aside. Used both by load()'s own params.appid handling
  // (a fresh /game/:appid navigation) and by handleOpenGameRequest (a lookup made while already
  // sitting on this route) — same behavior either way, since /game/:appid *is* this route now.
  // Refreshes the Looked up column after a lookup restamped a game, or pushed one past the cap.
  function restampLookedUp(): void {
    const order = new Map(loadRecentGames().map((g) => [g.appid, lookedUpValue(g)]));
    batch(() => {
      for (const { appid } of rowsStore) {
        rowStore.mutateRow(appid, (draft) => {
          draft.lookedUp = order.get(appid) ?? null;
        });
      }
    });
  }
  function openOrAddRecentGame(appid: number): void {
    const existing = rowStore.getRow(appid);
    if (existing) {
      restampLookedUp();
      openGame(existing);
      return;
    }
    if (!isValidAppid(appid)) return;
    const placeholder: Game = { appid, name: '', loading: true, details: null };
    const rows = [placeholder, ...rowsStore];
    setRowsStore(rows);
    rowStore.load(rows);
    restampLookedUp();
    loadProgress.total++;
    updateStatus();
    pendingRecentFocus = appid;
    openGame(rowStore.getRow(appid)!);
    // No ownership stamping call here — the row this just added is picked up by the rowsStore
    // effect above, which is the whole point of driving it off the row list rather than the
    // call sites that build one.
    streamGameDetails([{ appid }], loadGuard.current());
  }

  // Registered with the shell (see onMount below) so a game looked up from the nav-bar search
  // box, or a DLC/base-game link inside an already-open panel, opens right here instead of
  // navigating away — every kind can place it somewhere sensible, so this always returns true;
  // the shell's own fallback (navigating to /game/:appid) is only ever reached from a route with
  // no game/list context at all (Home, Bundles browse, About — see AppShell.tsx's own comment).
  function handleOpenGameRequest(appid: number): boolean {
    // 'recent' is the one kind whose address IS the focused game (/game/:appid, not a query
    // param) — navigating (rather than calling
    // openOrAddRecentGame directly) is what keeps the URL correct; load()'s own fast path below
    // is what keeps that navigation cheap; it re-runs load() but, once already
    // mounted on this kind, that just calls straight back into openOrAddRecentGame instead of
    // refetching the whole recents list.
    if (kind === 'recent') {
      navigate(withAccountParam(`/game/${appid}`), { replace: true });
      return true;
    }
    const existing = rowStore.getRow(appid);
    if (existing) openGame(existing);
    else openStandaloneInPlace(appid);
    return true;
  }

  // Registered with the shell too (see onMount below), called from `initPanel`'s own `onClose` —
  // the direct counterpart to handleOpenGameRequest's own navigate() above, so closing the panel
  // strips `:appid` back off the address the same way opening one put it there. kind === 'recent'
  // only; every other kind's `?game=` clearing is handled generically by the shell itself
  // (setPanelParam(null), called unconditionally alongside this).
  function handleGameClose(): void {
    if (kind === 'recent' && params.appid) navigate(withAccountParam('/game'), { replace: true });
  }

  const detailBatcher = createStreamBatcher<DetailsEvent>({
    apply: (event) => {
      const hadName = !!rowStore.getRow(event.appid)?.name;
      const row = rowStore.mutateRow(event.appid, (draft) => applyDetailsEvent(draft, event));
      if (!row) return;
      rememberDetails(row);
      const capsule = row.capsule ?? null;
      // Recorded once it has a name, or nothing more is coming to give it one.
      if (pendingRecentFocus === event.appid && (row.name || !row.pendingSources?.includes('meta'))) {
        addRecentGame(row.appid, row.name, capsule);
        pendingRecentFocus = null;
        if (kind === 'recent') restampLookedUp();
      } else if (kind === 'recent' && !hadName && row.name) {
        // This row was already in the stored recents list, but recorded without a name (a bare
        // appid/store-URL lookup — see load()'s own comment above). Now that store metadata has
        // resolved one, write it back so the next visit doesn't start out nameless again.
        // renameRecentGame, not addRecentGame: nothing was looked up here, so the entry must keep
        // its place in the list rather than jumping to the front on every visit.
        renameRecentGame(row.appid, row.name, capsule);
      }
      // The open panel reads this row straight off the store, and panelNav tracks the list itself.
      if (isPanelOpen() && getPanelGame()?.appid === row.appid) {
        // A `&shot=` deep link waits on *this* row's media, not the whole stream: replaying it
        // only once every game in the list had finished meant a 115-game wishlist sat for ~20
        // seconds with the panel open and the screenshot the link pointed at still closed.
        restorePendingShot();
      }
    },
    isStale: (gen) => loadGuard.isStale(gen),
    onFlush: () => {
      updateStatus();
      loadOpenGameMedia(); // the open game or a neighbour may have landed
    },
  });

  // `retry`: the status line's Retry, which leaves the load's progress, status and unanswered rows alone and
  // reports its games done and how it ended instead.
  async function streamGameDetails(
    games: { appid: number }[],
    gen: number,
    retry?: { onDone: (done: number) => void },
  ): Promise<{ failure: string | null; limited: boolean }> {
    // Per part: a game counts as loaded once neither is missing.
    const unanswered = {
      fast: new Set(games.map((g) => g.appid)),
      store: new Set(games.map((g) => g.appid)),
    };
    let failure: string | null = null;
    let limited = false;
    let retried = 0;
    const counts = loadProgress; // this load's: a newer one starts its own
    if (!retry) setListStreams((n) => n + 1);
    const releaseThumbs = retry ? null : holdThumbs();
    try {
      const resp = await fetch('/api/game-details/stream', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ games: games.map((g) => ({ appid: g.appid })) }),
        signal: streamAbort.signal,
      });
      if (!resp.ok) {
        const data = await resp.json().catch(() => null);
        throw new Error(data?.error || `HTTP ${resp.status}`);
      }
      const reader = resp.body!.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      while (true) {
        if (loadGuard.isStale(gen)) {
          reader.cancel();
          return { failure, limited };
        }
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const parts = buffer.split('\n\n');
        buffer = parts.pop() ?? '';
        for (const part of parts) {
          const line = part.trim();
          if (!line.startsWith('data: ')) continue;
          let event: DetailsEvent;
          try {
            event = JSON.parse(line.slice(6));
          } catch {
            continue;
          }
          if (event.done) continue;
          if (event.limited) {
            limited = true;
            noteLimited(gen, event.limited);
            continue;
          }
          const parts = event.part ? [event.part] : (['fast', 'store'] as const);
          const wasLoading = unanswered.fast.has(event.appid) || unanswered.store.has(event.appid);
          for (const part of parts) if (unanswered[part].delete(event.appid) && !retry) counts[part]++;
          // On receipt, not at a status update: one flush can bring the last fast and store parts together.
          if (!retry && counts.fast === counts.total) measureLoadStep('list:listed');
          detailBatcher.push(event, gen);
          if (wasLoading && !unanswered.fast.has(event.appid) && !unanswered.store.has(event.appid)) {
            if (retry) retry.onDone(++retried);
            else counts.done++;
          }
        }
      }
    } catch (err) {
      failure = (err as Error).message;
    } finally {
      if (!retry) setListStreams((n) => n - 1);
      releaseThumbs?.();
    }
    if (loadGuard.isStale(gen)) return { failure, limited };
    // A Retry cut short keeps its rows as they were: what it never answered still didn't answer.
    if (retry) {
      detailBatcher.flushNow();
      return { failure, limited };
    }
    // Rows the stream never answered (refused, dropped, cut short) would otherwise stay loading: only the
    // missing part's sources fail, not one the row already had (before a refresh, or from loadMedia).
    for (const appid of new Set([...unanswered.fast, ...unanswered.store])) {
      const row = rowStore.getRow(appid);
      const lacks = (sources: readonly string[]) =>
        !row?.details || sources.some((source) => row.pendingSources?.includes(source));
      const fast = unanswered.fast.has(appid) && lacks(FAST_DETAIL_SOURCES);
      const store = unanswered.store.has(appid) && lacks(STORE_DETAIL_SOURCES);
      const failed = [...(fast ? FAST_DETAIL_SOURCES : []), ...(store ? STORE_DETAIL_SOURCES : [])];
      const part = fast && store ? undefined : fast ? 'fast' : 'store';
      if (unanswered.fast.has(appid)) counts.fast++;
      if (unanswered.store.has(appid)) counts.store++;
      if (failed.length) detailBatcher.push({ appid, ...NO_DETAILS, basics: null, part, failed }, gen);
      counts.done++;
    }
    detailBatcher.flushNow();
    if (failure) setStatusText(`Details stream failed: ${failure}`);
    return { failure, limited };
  }

  // The status line's Retry: re-streams the games with a source that didn't answer, unforced, so only those
  // sources are asked again (failures aren't cached) and the rest are cache hits.
  async function retryDetails(games: { appid: number }[]): Promise<void> {
    if (!games.length || detailsRetry()) return;
    const token = ++retryToken;
    const gen = loadGuard.current();
    const failures = () => rowsStore.reduce((n, row) => n + (row.failedSources?.length ?? 0), 0);
    const before = failures();
    setRetryOutcome(null);
    setDetailsRetry({ done: 0, total: games.length });
    try {
      const { failure, limited } = await streamGameDetails(games, gen, {
        onDone: (done) => token === retryToken && setDetailsRetry({ done, total: games.length }),
      });
      if (token !== retryToken || loadGuard.isStale(gen)) return;
      setRetryOutcome(
        failure ? { error: failure } : limited ? { limited } : failures() >= before ? { still: true } : null,
      );
      // Similarity, profiles and fits read the snapshot: give them the new values.
      loadedRowsDue = true;
      snapshotLoadedRows();
    } finally {
      if (token === retryToken) setDetailsRetry(null);
    }
  }

  // A health check that didn't answer isn't "off": the price lookup itself says if ITAD is down.
  const itadConfiguredPromise = isItadConfigured().then(() => !isItadOff());
  const [itadOff, setItadOff] = createSignal(false);
  void itadConfiguredPromise.then((ok) => setItadOff(!ok));

  // The list-wide price lookup under way, or cut off by a load: the rows left on screen still need its answer.
  let pricing: { refresh: boolean } | null = null;
  // The prices a load that kept its rows owes them: all if it cut a list-wide lookup off, else those not asked for yet.
  function resumePrices(gen: number): void {
    const targets = priceTargets();
    if (!targets) return;
    if (pricing) return void loadPrices(targets, gen, pricing.refresh);
    const unpriced = targets.filter(({ appid }) => {
      const row = rowStore.getRow(appid);
      return row && !listPriced(row);
    });
    if (unpriced.length) void loadPrices(unpriced, gen, false, true);
  }

  // By appid, or a bundle's games by ITAD gid; chunked past the server's cap. `retry` keeps the line's text meanwhile.
  async function loadPrices(
    games: readonly { appid: number; gid?: string }[],
    gen: number,
    refresh = false,
    retry = false,
  ): Promise<void> {
    const lookup = { refresh };
    if (!retry) {
      pricing = lookup;
      setPriceLoad(NO_PRICES);
    }
    await askPrices(games, gen, refresh);
    if (pricing === lookup && !loadGuard.isStale(gen)) pricing = null;
  }
  async function askPrices(
    games: readonly { appid: number; gid?: string }[],
    gen: number,
    refresh: boolean,
  ): Promise<void> {
    const say = (text: string) => setPriceLoad((prev) => ({ ...prev, text }));
    const configured = await itadConfiguredPromise;
    if (loadGuard.isStale(gen)) return;
    if (!configured) {
      say(PRICES_UNAVAILABLE); // its columns are hidden, see load()
      return;
    }

    const country = currentRegion();
    // Another region since: its own lookup is under way, and this one's prices would land over it.
    const isStale = () => loadGuard.isStale(gen) || country !== currentRegion();
    const chunks = priceChunks(games);
    for (const [i, chunk] of chunks.entries()) {
      if (isStale()) return;
      const byGid = chunk[0].gid != null;
      try {
        const { prices, fetchedAt: at } = await postPrices(
          byGid
            ? { gids: chunk.map((g) => g.gid!), country, refresh }
            : { appids: chunk.map((g) => g.appid), country, refresh },
        );
        if (isStale()) return;
        // A wishlist is chunked across several calls, so the readout takes the oldest of them —
        // same "never claim data is fresher than its stalest part" rule as the account routes'.
        setPriceLoad((prev) => ({ ...prev, fetchedAt: oldestFetchedAt(prev.fetchedAt, at) }));
        batch(() => {
          for (const g of chunk) {
            const info = prices[byGid ? g.gid! : g.appid];
            rowStore.mutateRow(g.appid, (draft) => {
              applyPriceInfo(draft, info);
            });
          }
        });
      } catch (err) {
        if (isStale()) return;
        console.warn('[prices]', err);
        // Refused for this client's spent share: said once on the line, not counted as unanswered.
        const refusal = refusalMessage(err);
        noteLimitMessage(refusal); // before the rows: a cell's tooltip reads it once, at render
        let kept = false;
        // A refusal would refuse the next chunks too: they're not asked, and say so as refused.
        const unasked = refusal ? chunks.slice(i).flat() : chunk;
        batch(() => {
          for (const g of unasked)
            rowStore.mutateRow(g.appid, (draft) => {
              if (!nullMissingPriceFields(draft, { refused: !!refusal })) kept = true;
            });
        });
        if (kept && !refusal) say(PRICES_KEPT);
        if (refusal) {
          setPriceLoad((prev) => ({ ...prev, text: refusal, limited: true }));
          return;
        }
      }
    }
  }

  // Backs the side panel's own "↻ Refresh" button, registered with the shell (see AppShell.tsx's
  // `refreshGame`) — force-refetches this one game's rating/HLTB/store metadata/tags and writes
  // them onto its store-backed row. Not every open game is one of this route's rows: a standalone
  // lookup has its own store (see standaloneRows).
  async function refreshGame(game: Game): Promise<void> {
    const unresolved = !game.details?.meta;
    const gen = loadGuard.current();
    try {
      const data: DetailsEvent = { ...(await fetchGameDetails(game.appid, { refresh: true })), appid: game.appid };
      noteLimited(gen, data.limited);
      rowStore.mutateRow(game.appid, (draft) => applyDetailsEvent(draft, data));
      // Both, for a game looked up before the list held it: the panel still shows the lookup.
      if (standaloneRows[game.appid]) {
        setStandaloneRows(
          game.appid,
          produce((draft) => applyDetailsEvent(draft, data)),
        );
        // A lookup that failed lands only now.
        if (unresolved && data.name) addRecentGame(game.appid, data.name, data.meta?.capsule || null);
      }
      restorePendingShot();
    } catch (err) {
      if (!loadGuard.isStale(gen)) setStatusText(`Refresh failed: ${(err as Error).message}`);
    }
  }

  // Stamps ✓/♥ (and a saved list's playtime) onto every row in `rowsStore` from myOwnership.ts's cached sets; a still-loading peek is skipped.
  function stampMyOwnership(): void {
    const peek = peekMyOwnership();
    const { stored } = traits();
    batch(() => {
      for (const item of rowsStore) {
        const status = peek.status(item.appid);
        if (status) {
          rowStore.mutateRow(item.appid, (draft) => {
            draft.inLibrary = status.inLibrary;
            draft.onWishlist = status.onWishlist;
          });
        }
        if (!stored) continue;
        const played = peek.playtime(item.appid);
        if (played === undefined) continue;
        rowStore.mutateRow(item.appid, (draft) => {
          draft.playtime = played?.playtime;
          draft.lastPlayed = played?.lastPlayed;
        });
      }
    });
  }

  // Whether "do I own this" is a genuine question for this kind at all — an Owned/Wishlist list's
  // own rows are trivially owned/wishlisted, the same reason OWNERSHIP_STATUS_COLUMN is left out
  // of their columns (listTable.ts).
  const stampsOwnership = kind !== 'owned' && kind !== 'wishlist';

  // Re-stamps when a row appears after the load (openOrAddRecentGame), the sets land, or the account changes.
  createEffect(
    on([() => rowsStore.length, trackMyOwnership], () => {
      if (stampsOwnership) stampMyOwnership();
    }),
  );

  const kindLayout = () =>
    kind === 'bundle' && bundleInfo()?.model === 'pick'
      ? PICK_BUNDLE_LAYOUT
      : comparison()
        ? COMPARISON_LAYOUT
        : KIND_LAYOUTS[kind];
  // Owned/Wishlist's saved view (listViews.ts) in `?view=`, for whichever account is current.
  const viewKind = kind === 'owned' || kind === 'wishlist' ? kind : null;
  const viewId = createMemo(() => (viewKind ? new URLSearchParams(routerLocation.search).get('view') : null));
  const activeView = createMemo(() => {
    const id = viewId();
    return viewKind && id ? (getListView(viewKind, id) ?? null) : null;
  });
  // Where the layout on screen is stored: a saved view, a user list's own tableView, or the kind's
  // pref key. Owned/Wishlist drafts are per account shown, so a friend's stays with the friend.
  function storedLayout(): { id: string; store: ViewStore; lost?: boolean } {
    const saved = untrack(activeView);
    const account = viewKind ? `:${untrack(getEffectiveCurrentAccount)?.id ?? ''}` : '';
    if (saved && viewKind) {
      const store: ViewStore = {
        load: () => (getListView(viewKind, saved.id)?.tableView ?? {}) as TableViewState,
        save: (view) => saveListViewTable(viewKind, saved.id, view),
      };
      return { id: `view:${saved.id}${account}`, store };
    }
    const lostId = untrack(viewId);
    const lost = `view:${lostId}${account}`;
    if (lostId && hasDraftLayout(lost)) return { id: lost, store: { load: () => ({}), save: () => {} }, lost: true };
    const id = untrack(userList)?.id;
    if (id)
      return {
        id: listDraftId(id),
        store: { load: () => getList(id)?.tableView ?? {}, save: (view) => setListTableView(id, view) },
      };
    const key = untrack(kindLayout).prefKey;
    // A comparison's draft stays with its players: tonight's filter shouldn't open the next group's.
    const compared = untrack(comparison);
    const players = compared ? `:${listPlayers(compared).sort().join('|')}` : '';
    return { id: key + account + players, store: prefViewStore(key) };
  }
  // The columns New or a line's Show only these showed: hidden again when it's turned off.
  const [controlShown, setControlShown] = createSignal<Partial<Record<FailedGroup | 'new', string[]>>>({});
  // What the page's own controls set on the table, kept out of a saved or shared layout.
  const temporaryKeys: TemporaryKeys = {
    cols: LEAD_COLUMNS,
    ranges: kind === 'bundle' ? ['tierPrice'] : [],
    filters: [NEW_KEY, FAILED_KEY, FREE_KEY],
    shown: () => Object.values(controlShown()).flat(),
  };
  // Off while a stored layout is applied, so restoring a tag filter keeps its saved sort.
  let leadSortArmed = false;
  // The layout on screen as a draft over its stored one, rebound on each table build and view switch.
  let tableDefaults: TableViewState = {};
  const [layout, setLayout] = createSignal<LayoutDraft | null>(null);
  let boundId = '';
  function bindLayout(): void {
    unsyncView?.();
    const { id, store, lost = false } = storedLayout();
    setViewLost(lost);
    boundId = id;
    const l = layoutDraft(viewTable, id, store, temporaryKeys, tableDefaults);
    setLayout(l);
    setControlShown({}); // restoring a layout drops the temporary filter and the columns it showed
    l.restore();
    placeLeadColumns();
    unsyncView = l.bind((apply) => {
      // Rows about to be replaced, or another layout about to be bound: that reads the stored one itself.
      const reloading = kind === 'user' && listDefinition(params.listId!) !== shownDefinition;
      if (!reloading && storedLayout().id === id) followLayout(apply);
    });
  }
  // Puts a layout saved elsewhere on the table on screen: what the page's own controls set, and the place read, stay.
  function followLayout(apply: () => void): void {
    const t = table;
    if (!t) return;
    const isNew = newOnly();
    const isFree = freeOnly();
    const failed = (['details', 'prices'] as const).filter(failedOnly);
    const tier = kind === 'bundle' ? t.filter.ranges().tierPrice : undefined;
    const selectedOnly = t.filter.selectedOnly();
    const { page } = t.getViewState();
    const scrolled = scrollPositions();
    const focused = document.activeElement;
    const refocus = tableContainer.contains(focused) ? tableFocus() : null;
    batch(() => {
      if (isNew) setNewOnly(false);
      if (isFree) setFreeOnly(false);
      for (const group of failed) setFailedOnly(group, false);
      if (tier) t.filter.clearColumn('tierPrice', 'range');
      switchLayout(apply);
      if (isNew) setNewOnly(true);
      if (isFree) setFreeOnly(true);
      for (const group of failed) setFailedOnly(group, true);
      if (tier) for (const end of ['min', 'max'] as const) t.filter.setRange('tierPrice', end, tier[end]);
      if (similarTo() != null) syncLeadColumn(t, SIMILARITY_KEY, true, savedOrder());
      if (selectedOnly) t.filter.setSelectedOnly(true);
      if (page) t.pagination.setPage(page); // last: each filter goes back to the first
    });
    // Out of the effect this runs in, whose writes reach the page and other effects only once it ends.
    queueMicrotask(() => {
      if (table !== t) return;
      for (const { el, top, left } of scrolled()) el.scrollTo({ top, left, behavior: 'instant' });
      if (!refocus || document.activeElement === focused) return;
      if (focused!.isConnected)
        (focused as HTMLElement).focus({ preventScroll: true }); // its row moved
      else refocus();
    });
  }
  const savedOrder = () => layout()?.columnOrder();
  const tagFiltered = () => !!table?.filter.include().tags?.size;
  // A layout never holds a lead column's place, nor a sorted one over the default columns: back beside Name those in
  // use, the first to sort nearest.
  function placeLeadColumns(): void {
    if (!table) return;
    const { columns, sort } = table;
    const inUse: Record<string, boolean> = { [SIMILARITY_KEY]: similarTo() != null, [TAG_MATCH_KEY]: tagFiltered() };
    const sorted = sort.entries().map((e) => e.key);
    for (const key of [...LEAD_COLUMNS.filter((k) => !sorted.includes(k)), ...sorted.reverse()])
      if (inUse[key]) {
        if (sorted.includes(key) && !columns.visible().has(key)) columns.toggleVisibility(key);
        if (columns.visible().has(key)) columns.move(key, 'name', true);
      }
  }
  // Applies another layout to the table on screen. A saved one holds no Tag Match: one showing stays while tags are filtered.
  function switchLayout(apply: () => void): void {
    const showing = table?.columns.visible().has(TAG_MATCH_KEY);
    leadSortArmed = false;
    queueMicrotask(() => (leadSortArmed = true)); // once the effects of what is applied have run
    apply();
    if (table && showing && tagFiltered() && !table.columns.visible().has(TAG_MATCH_KEY))
      syncLeadColumn(table, TAG_MATCH_KEY, true);
    placeLeadColumns();
  }
  // Another tab of the same list, or its view deleted or synced meanwhile: no reload, only its view (and where it's kept)
  // changes. Unsaved changes to a view deleted elsewhere stay on screen, with nowhere to save them.
  const [viewLost, setViewLost] = createSignal(false);
  const shownViewId = createMemo(() => activeView()?.id); // a memo: a Save of the view isn't another view
  createEffect(
    on([viewId, shownViewId], ([id, shown], before) => {
      if (!table || !before) return; // not deferred: `on` would then lose the first `before`
      const gone = id && !shown && before[0] === id && before[1];
      if (gone && layout()?.changes().length) return void setViewLost(true);
      if (gone) dropDraft(boundId); // at most a page or a search
      switchLayout(bindLayout);
    }),
  );
  const exploringSomeoneElse = () => !!viewKind && !showingMyAccount() && !activeView();
  function layoutName(): string {
    const saved = activeView();
    if (saved) return saved.name;
    const list = userList();
    if (list) return `the layout of “${list.name}”`;
    return exploringSomeoneElse() ? 'this table' : `your ${kindLayout().name} layout`;
  }
  function layoutNote(): string {
    return exploringSomeoneElse()
      ? `Save makes it your ${kindLayout().name} layout.`
      : 'kept in this tab until you save or discard.';
  }
  // A view filtering on prices (Bargains) matches nothing until they arrive: say so, not "no match".
  const viewAwaitsPrices = createMemo(() => {
    if (!tableReady() || !activeView() || itadOff()) return false;
    const view = viewTable.getViewState();
    const keys = [...Object.keys(view.filters ?? {}), ...Object.keys(view.rangeFilters ?? {})];
    return keys.some((k) => PRICE_KEYS.has(k)) && tableData().some((row) => row.bestDealPrice === undefined);
  });
  // An Arrived filter on values no row has (a link built from a browser's own dates, a library whose dates were erased)
  // matches nothing: say so, with a way back, not "no match".
  const arrivedFilterUnmatched = createMemo(() => {
    const values = filterTable()?.filter.include().arrived;
    if (!tableReady() || !values?.size || !rowsStore.length) return false;
    return !rowsStore.some((row) => values.has(String(row.arrived ?? '')));
  });
  // "🔗 Share layout"/"Reset layout" — see tableViewPrefs.ts for the share-on-demand-only reasoning
  // (a link written to the live URL goes stale the moment the table changes again).

  // What the list on screen is, from its formula alone (listTable.ts).
  const traits = (asLoaded?: Parameters<typeof listTraits>[3]): ListTraits =>
    listTraits(kind, combineList(), getFormulaList, asLoaded);
  const hasPlayers = createMemo(() => traits().players.length > 0);
  // The panel's Owned by, see getOwners. hasPlayers too: a reload clears both, then knows its formula before its players.
  const playerNames = createMemo(() =>
    players()
      .map((p) => p.label)
      .join('\n'),
  );
  createEffect(on([players, hasPlayers, playerNames], () => notifyOwnersChanged(), { defer: true }));
  // Prices by appid: a priced source (Wishlist, bundle, developer/publisher, Game Pass) or players (listTraits).
  function hasPrices(): boolean {
    return traits().priced;
  }
  // Mid-load, from the definition alone: a region change then must still reload the Tier Price.
  function showsTierPrice(): boolean {
    if (traits().source === 'bundle') return true;
    const list = combineList();
    // Until a load says its rows carry none, a bundle source may bring one.
    const mayBeTiered = refreshing() || loaded()?.tiered !== false;
    return mayBeTiered && !!list && list.kind !== 'ranked' && listHasBundleSource(list, getFormulaList);
  }
  // The PC Game Pass catalog differs per region, so a list built from it reloads on a region change.
  function showsGamePass(): boolean {
    return traits().gamePass;
  }
  // A /lists/<id> link only opens here; a dynamic list's 🔗 Share list replaces Share layout outright.
  function isDynamicList(): boolean {
    return userList()?.kind === 'dynamic';
  }
  function shareViewFailure(): string | null {
    if (kind === 'notes') return "Your notes can't be shared: this list's link opens the recipient's own";
    const list = userList();
    if (!list || list.kind === 'dynamic') return null;
    return `${list.kind === 'ranked' ? 'Ranked' : 'Manual'} lists can't be shared yet: their link only opens in this browser`;
  }
  function handleShareView(btn: HTMLElement): void {
    if (!table) return;
    // Owned/Wishlist are whoever is current — without `u=` the recipient would get their own.
    const account = kind === 'owned' || kind === 'wishlist' ? getEffectiveCurrentAccount() : null;
    const u = account && accountIdentifiers(account).map((m) => m.identifier);
    const view = table.getViewState();
    const searchDropped = searchFindsNote(view.searchQuery);
    const dropped = [
      ...(newOnly() ? ['New'] : []),
      ...(freeOnly() ? ['Free now'] : []),
      ...(failedOnly('details') || failedOnly('prices') ? ['Show only these'] : []),
      ...personalColumnsUsed(view),
      ...(searchDropped ? ['the search'] : []),
    ];
    const copied = dropped.length ? `Copied, without ${dropped.join(' and ')}` : undefined;
    if (searchDropped) delete view.searchQuery;
    const shared = { getViewState: () => view, setViewState: table.setViewState };
    shareTableView(shared, btn, u ? { u: u.join(',') } : {}, ['view'], temporaryKeys, tableDefaults, { copied });
  }
  function handleResetView(): void {
    if (table) layout()?.reset();
  }

  function viewActions() {
    return (
      <>
        <button
          type="button"
          class="btn"
          aria-label="Pick a random game"
          title="Pick a random game (R)"
          onClick={() => pickRandomGame()}
        >
          <Dices />
        </button>
        <ViewActions
          onShare={handleShareView}
          onReset={handleResetView}
          shareDisabledReason={shareViewFailure()}
          hideShare={isDynamicList()}
          hideReset={!!activeView()}
        />
      </>
    );
  }

  // The UTC day New counts a row from: Steam's Added on a Wishlist, else when the server saw it arrive.
  type NewDated = { appid: number; dateAdded?: string | null; arrived?: string | null };
  const newDayOf = (r: NewDated) => (kind === 'wishlist' ? r.dateAdded : r.arrived);
  // Where this list's New count reads from (arrivals.ts), once its load set one.
  const newSource = () => loaded()?.newSource;
  const newGames = createMemo((): Set<number> | null => {
    const source = newSource();
    if (!source) return null;
    const seen = getSeen(source);
    // Hidden until the first visit's seen time is in (seedSeen): until then everything would count.
    return seen ? newAppids(rowsStore, newDayOf, seen) : null;
  });
  // The time New counts from: the last Mark as seen, else the first visit.
  const newSince = (): string | undefined => {
    const source = newSource();
    return source ? getSeenAt(source) : undefined;
  };
  const newOnly = () => filterTable()?.filter.include()[NEW_KEY]?.has(NEW_VALUE) ?? false;
  // Arrived shows with the New filter, and goes with it if that's what showed it: no layout change left behind.
  function setNewOnly(on: boolean): void {
    const t = filterTable();
    if (!t) return;
    const showArrived = on && t.columns.list().some((c) => c.key === 'arrived') && !t.columns.visible().has('arrived');
    if (showArrived) setControlShown((shown) => ({ ...shown, new: ['arrived'] })); // first: the layout then reads it as temporary
    t.filter.setValues(NEW_KEY, [NEW_VALUE], on);
    if (showArrived) t.columns.toggleVisibility('arrived');
    else if (!on) {
      for (const key of controlShown().new ?? []) if (t.columns.visible().has(key)) t.columns.toggleVisibility(key);
      setControlShown(({ new: _, ...shown }) => shown);
    }
  }
  const failedOnly = (group: FailedGroup) => filterTable()?.filter.include()[FAILED_KEY]?.has(group) ?? false;
  // While on, each failing source with no column showing gets its first one, as New shows Arrived.
  function setFailedOnly(group: FailedGroup, on: boolean): void {
    const t = filterTable();
    if (!t) return;
    if (on) {
      const listed = new Set(t.columns.list().map((c) => c.key));
      const visible = t.columns.visible();
      const sources = group === 'prices' ? ['prices'] : [...new Set(rowsStore.flatMap((r) => r.failedSources ?? []))];
      const keys = sources.flatMap((source) => {
        const cols = sourceColumns(source).filter((key) => listed.has(key));
        return cols.length && !cols.some((key) => visible.has(key)) ? [cols[0]] : [];
      });
      setControlShown((shown) => ({ ...shown, [group]: keys })); // first: the layout then reads them as temporary
      t.filter.setValues(FAILED_KEY, [group], true);
      for (const key of keys) t.columns.toggleVisibility(key);
    } else {
      t.filter.setValues(FAILED_KEY, [group], false);
      for (const key of controlShown()[group] ?? []) if (t.columns.visible().has(key)) t.columns.toggleVisibility(key);
      setControlShown(({ [group]: _, ...shown }) => shown);
    }
  }
  // Its games all answered (a Retry, a panel's Refresh details): nothing left to show only.
  createEffect(
    on(
      () => failedSummary()?.appids.length ?? 0,
      (n) => n === 0 && failedOnly('details') && setFailedOnly('details', false),
    ),
  );
  createEffect(on(priceFailedCount, (n) => n === 0 && failedOnly('prices') && setFailedOnly('prices', false)));
  function markListSeen(source: string, rows: readonly NewDated[] = rowsStore): void {
    markSeen(source, seenOf(rows, newDayOf), seenKept());
  }
  // The seen times never evicted: the ★ and current accounts', and the region's catalog.
  function seenKept(): string[] {
    const accounts = [getMyAccount(), getCurrentAccount()].flatMap((a) => (a ? [a.id] : []));
    return [
      ...accounts.flatMap((id) => [`account-owned:${id}`, `account-wishlist:${id}`]),
      `game-pass:${currentRegion()}`,
    ];
  }
  // A first visit's seen time, written once the sign-in merge is in (else it would overwrite one the account has on
  // the server) and after the rows show (a hung /api/me mustn't hold them). New stays hidden until then.
  function seedSeen(source: string, gen: number, rows: readonly NewDated[]): void {
    void whenPrefsSynced().then(() => {
      if (!loadGuard.isStale(gen) && !getSeenAt(source)) markListSeen(source, rows);
    });
  }
  function markArrivalsSeen(): void {
    const source = newSource();
    if (!source) return;
    markListSeen(source);
    setNewOnly(false);
  }

  // Disarms the ‹/› focus hand-back for a load stepBundle didn't start, and for one ending with no
  // title, else a later load (Back) would pull focus to the button.
  async function load(opts: { refresh?: boolean; follow?: boolean } = {}): Promise<void> {
    if (opts.refresh || bundleStepFocus?.id !== Number(params.bundleId)) bundleStepFocus = undefined;
    const step = bundleStepFocus;
    const run = loadList(opts);
    const gen = loadGuard.current(); // loadList takes its generation before its first await
    try {
      await run;
    } finally {
      if (bundleStepFocus === step && !heroTitle() && !loadGuard.isStale(gen)) bundleStepFocus = undefined;
    }
  }

  function fetchList(run: LoadRun): Promise<LoadResult> {
    if (kind === 'user') return loadSavedList(run, params.listId!);
    if (kind === 'shared') return loadSharedList(run, sharedFormulaParam() ?? '');
    if (kind === 'recent') return loadRecentList(run);
    if (kind === 'notes') return loadNotesList(run);
    if (kind === 'creator') return loadCreatorList(run, creatorRole, creatorName());
    if (kind === 'game-pass') return loadGamePassList(run);
    if (kind === 'bundle')
      return loadBundleList(run, Number(params.bundleId), new URLSearchParams(routerLocation.search).get('from'));
    return loadAccountList(run, kind);
  }

  // The open saved list's games and formula as this tab last read them, and as on screen.
  let definition = '';
  let shownDefinition = '';
  const readDefinition = () => {
    if (kind === 'user') definition = listDefinition(params.listId!);
  };
  // An edit changed them: only the rows follow. The list's name, layout and deletion don't touch what's on screen.
  function followEdit(): void {
    if (!getList(params.listId!) || listDefinition(params.listId!) === definition) return;
    void (refreshing() ? refreshList(tableReady()) : load({ follow: tableReady() })); // a ↻ under way isn't lost
  }
  function followOtherTab(e: StorageEvent): void {
    if (e.storageArea !== localStorage || e.key !== PREFS_STORAGE_KEY || isStalePage()) return;
    // A failed load is tried again on a list's edit, not on any preference's.
    if (prefChanges(e).changed('lists')) followEdit();
  }

  // `refresh` asks the sources again; `follow` is another tab's edit of the list. Both keep the list on screen meanwhile.
  async function loadList({
    refresh = false,
    follow = false,
  }: { refresh?: boolean; follow?: boolean } = {}): Promise<void> {
    // /game/:appid? is one route for every appid: a list already built only opens the one it names, unless openGame,
    // which navigates here too, already did.
    if (kind === 'recent' && tableReady()) {
      const focusAppid = params.appid ? Number(params.appid) : null;
      if (focusAppid != null && getPanelGame()?.appid !== focusAppid) openOrAddRecentGame(focusAppid);
      else if (focusAppid == null && isPanelOpen()) panelClose();
      return;
    }
    const gen = supersedeLoad();
    const isStale = () => loadGuard.isStale(gen);
    readDefinition();
    startLoadTiming();
    // Kept on screen until the new one is in; a failed load leaves it there.
    const keep = refresh || follow;
    if (!keep) {
      pricing = null;
      batch(() => {
        dropList();
        setIdentity({ title: '' });
        setRankingState(null);
        setUnresolvedOpen(false);
        setEditingSources(false);
        setEditingRankedSource(false);
      });
    }
    loadProgress = newProgress();
    loadedRowsDue = true;
    setLoadFraction(null);
    setDetailsLimited('');
    resetLimitMessage();
    retryToken++;
    setDetailsRetry(null);
    setRetryOutcome(null);
    setSelectionActionStatus(null);

    let result: LoadResult;
    // Followed, the new formula waits for its rows: until then the old ones are on screen.
    let followed: ListIdentity | undefined;
    try {
      result = await fetchList({
        refresh,
        isStale,
        identify: (next) => isStale() || (follow ? (followed = next) : identify(next)),
        setStatus: (text, isPrivate) => isStale() || setStatusText(text, isPrivate),
      });
    } catch (err) {
      if (isStale()) return;
      const compared = !refresh && comparison();
      // CompareRoute.tsx says which player can't be read.
      if (compared)
        navigate(editPlayersUrl(compared, currentAddress().search), {
          replace: true,
          state: { inOrder: true } satisfies CompareState,
        });
      else if (err instanceof BundleNotFoundError) identify({ title: '', dead: 'bundle' });
      else setStatusText(loadFailureText(kind, err), isPrivateLibrary(err));
      definition = shownDefinition; // so another tab's next write tries again
      // This load stopped the lookups of the rows it leaves on screen.
      if (keep) {
        resumePrices(gen);
        void retryDetails(rowsStore.filter((row) => !detailsIn(row)));
      }
      return;
    }
    if (followed && !isStale()) identify(followed);
    // Without IsThereAnyDeal, no price columns at all rather than a column of "—" (the status line says why).
    const itad = !!result && hasPrices() && (await itadConfiguredPromise);
    if (isStale() || !result) return;
    readDefinition(); // this load may have rewritten it (orphanBundle)
    shownDefinition = definition;

    // A refresh keeps its rows' details and the selection; any load streams only the games whose details aren't in.
    const { rows, list } = result;
    const kept = new Map(refresh ? rowsStore.map((r) => [r.appid, r]) : []);
    const keptSelection = new Set(keep ? selectedRows().map((r) => r.appid) : []);
    const initialRows = follow ? followedRows(rows) : rows.map((row) => withKept(row, kept.get(row.appid)));
    const scrolled = follow ? scrollPositions() : () => [];
    const freeWasOnly = follow && freeOnly();
    const failedWereOnly = (['details', 'prices'] as const).filter((group) => follow && failedOnly(group));
    const refocus = follow && tableContainer.contains(document.activeElement) ? tableFocus() : null;
    // A nameless recent entry is streamed anyway: its event is what names it for good.
    const toStream = initialRows.filter(
      (row) => !detailsIn(row) && ((kind === 'recent' && !row.name) || !recallDetails(row)),
    );
    loadProgress.total = rows.length;
    loadProgress.done = loadProgress.fast = loadProgress.store = rows.length - toStream.length;
    const [playersBefore, playersNow] = [players(), list.players ?? NO_PLAYERS].map((of) => of.map((p) => p.id));
    const playersChanged = !!loaded() && playersBefore.join() !== playersNow.join();
    batch(() => {
      clearTable();
      setLoaded(list);
      if (playersChanged) setLoadedRows(null); // the fits and profiles made from them are by player position
      const saved = userList();
      setRankingState(saved?.kind === 'ranked' ? getRanking(saved.id) : null);
      setRowsStore(initialRows);
      rowStore.load(initialRows);
    });
    // This tab's unsaved layout follows its players too, as updateDynamicList moves the stored one.
    if (kind === 'user' && playersChanged)
      updateDraft(listDraftId(params.listId!), (view) => remapPlayerKeys(view, playersBefore, playersNow));
    if (list.newSource) seedSeen(list.newSource, gen, rows);
    if (kind === 'bundle' && !rows.length) return; // the status says why; no table
    const tasteAccount = getEffectiveCurrentAccount();
    const followedTaste = tasteAccount && followAccount(tasteAccount);
    const tasteSource: TasteSource = {
      name: followedTaste && (() => accountDisplayLabel(followedTaste())),
      taste: tasteAccount && loadTaste(tasteAccount.id),
      linked:
        !!getAccountOverride() &&
        tasteAccount?.id !== getCurrentAccount()?.id &&
        tasteAccount?.id !== getMyAccount()?.id,
    };
    setTasteFitSource(tasteSource);
    const {
      columns: allColumns,
      defaultVisible,
      sort,
      groupBy,
    } = listTable(traits({ tiered: list.tiered, pickBundle: bundleInfo()?.model === 'pick' }), {
      itad,
      bundleMeta: bundleInfo() ?? null,
      bundleGames: list.bundleGames ?? [],
      arrivals: !!list.arrivals,
      newSource: !!list.newSource,
      tastePresent: !!tasteSource.taste,
      groups: list.groups ?? null,
      sourceNames,
      players: list.players ?? NO_PLAYERS,
      tierValues: tierValueMap,
      groupFits,
      newGames,
      selectedTags: () => filterTable()?.filter.include().tags,
      allTags: () => filterTable()?.filter.modes().tags === 'and',
      similarityScores,
      tasteFitSource,
      myLists,
    });
    leadSortArmed = false;

    let disposeTableState!: () => void;
    const ts = createRoot((dispose) => {
      disposeTableState = dispose;
      tableDefaults = {
        pageSize: 50,
        visibleCols: defaultVisible,
        columnOrder: allColumns.map((c) => c.key), // so a lead column back in its place reads as no change
        sorts: sort,
        ...(groupBy ? { groupBy } : {}),
      };
      const getRowId = (row: Game) => row.appid;
      const state = createTableState<Game>(tableData, allColumns, () => ({
        initialViewState: tableDefaults,
        // A collapsed group would hide its games.
        defaultGroupsCollapsed: false,
        getRowId,
        labels: awaitingRows() ? { noRows: 'Loading…' } : {},
      }));
      // A memo: any filter change makes a new include(), and only tags coming or going may move Tag Match.
      const tagged = createMemo(() => !!state.filter.include().tags?.size);
      createEffect(
        on(tagged, (active) => leadSortArmed && syncLeadColumn(state, TAG_MATCH_KEY, active, savedOrder()), {
          defer: true,
        }),
      );
      createEffect(
        on(similarTo, (appid) => leadSortArmed && syncLeadColumn(state, SIMILARITY_KEY, appid != null, savedOrder()), {
          defer: true,
        }),
      );
      // Mirrors this table's own selection into a component-level signal so the JSX selection
      // toolbar below stays correct regardless of which load() constructed the table it's
      // currently reading from — disposed alongside the table itself (same createRoot), so a
      // later reload's own fresh table doesn't fight this effect over who last wrote the signal.
      // A bundle's package rows are bought together, so they're selected together too.
      let prevSelection = new Set<Game>();
      createEffect(
        on(state.selection.rows, (rows) => {
          const whole = wholePackages(prevSelection, rows, tableData(), (r) => r.bundlePackage?.gid);
          if (whole) return state.selection.setAll(whole);
          prevSelection = new Set(rows);
          setSelectedRows(rows);
        }),
      );
      if (!keep)
        cascadeFirstRows(
          () => state.processedData().length,
          () => tableContainer,
        );
      slideRowsOnViewChange(state, () => tableContainer);
      return state;
    });
    table = ts;
    setFilterTable(ts);
    const disposeView = render(
      () =>
        DataTableView<Game>({
          table: ts,
          selectable: true,
          onRowClick: (row) => openGame(rowStore.getRow(row.appid) ?? row),
          get currentRow() {
            const appid = getPanelGame()?.appid;
            return appid == null ? null : (rowStore.getRow(appid) ?? null);
          },
          // In the toolbar's own line rather than a row above it, so a phone's table starts higher.
          toolbarEnd: viewActions(),
        }),
      tableContainer,
    );
    disposeTable = () => {
      disposeView();
      disposeTableState();
    };
    measureLoadStep('list:rows');
    bindLayout();
    // Off with the layout's restore: a followed list keeps them.
    if (freeWasOnly) setFreeOnly(true);
    for (const group of failedWereOnly) setFailedOnly(group, true);
    // A tier filter (a max alone) restored from another bundle's draft or view, matching none of this one's tiers, goes.
    const tierRange = table.filter.ranges().tierPrice;
    if (
      traits().source === 'bundle' &&
      tierRange?.min === '' &&
      tierRange.max !== '' &&
      activeTierPrice(tierRange, bundleInfo()?.tiers ?? []) == null
    )
      table.filter.clearColumn('tierPrice', 'range');
    // A similarity sort isn't kept, its target being this table's predecessor's, unless this is the same list followed
    // and still has it.
    if (!follow || !rowStore.getRow(similarTo()!)) setSimilarTo(null);
    syncLeadColumn(table, SIMILARITY_KEY, similarTo() != null, savedOrder());
    leadSortArmed = true;
    if (keptSelection.size) table.selection.setAll(tableData().filter((row) => keptSelection.has(row.appid)));
    setTableReady(true);
    for (const { el, top, left } of scrolled()) el.scrollTo({ top, left, behavior: 'instant' });
    refocus?.();

    updateStatus();

    await routerSettled();
    if (isStale()) return;
    // Opens whatever this load's own URL says should be open — params.appid (a /game/:appid
    // navigation) for 'recent', or a route-local ?game= query param for every other kind (see
    // handleOpenGameRequest's own comment for why these are two different mechanisms: 'recent'
    // rows come from the same path the game itself lives at, everything else is contextual state
    // layered on top of a route that already has its own identity). Placed after the table/rows
    // are built (openGame/openOrAddRecentGame both need rowStore/table to already exist) and
    // before the empty-list early return below, since a first-ever /game/:appid lookup
    // can arrive with an otherwise-empty recents list. Only the *first* load needs to do this
    // here — a later appid-only change is handled by load()'s own fast path above instead.
    // This list is being rebuilt, so its own random-pick history no longer describes its
    // contents — a re-roll should be able to land on anything in the new list again.
    clearRandomQueue(randomQueueKey());
    // Only ever *set* by a load, never cleared: opening the panel strips `shot` from the live
    // URL (setPanelParam), and this route re-runs load() for reasons of its own (an appid-only
    // navigation, an account change) — a later pass reading the by-then-stripped URL would
    // otherwise wipe a value the first pass hasn't replayed yet. Cleared only by the replay.
    const search = new URLSearchParams(routerLocation.search);
    const gameParam = search.get('game');
    // Not once another game was opened, or the panel closed, while the list loaded: the router's location lags that.
    const stillNamed = new URLSearchParams(currentAddress().search).get('game') === gameParam;
    const shotParam = search.get('shot');
    if (shotParam && stillNamed && !(follow && isPanelOpen()))
      pendingShot = { appid: Number(gameParam ?? params.appid), shot: shotParam };
    if (follow && isPanelOpen()) {
      const open = getPanelGame()!; // left as it is, but for its game gone from the list: then as looked up
      if (!open.standalone && !rowStore.getRow(open.appid)) keepOpenGame(open);
    } else if (kind === 'recent') {
      if (params.appid) openOrAddRecentGame(Number(params.appid));
    } else if (gameParam && stillNamed) handleOpenGameRequest(Number(gameParam));

    // rowsStore, not rows: a first /game/:appid lookup just added its row above. The server refuses an empty stream.
    if (!rowsStore.length) return;

    const targets = priceTargets();
    // Only a load changes the rows or the players' owners; Refresh, Retry and a region change re-price the same targets.
    // Followed, a formula that isn't priced by players any more asks for the rows it left out.
    if (targets && (traits().pricedByPlayers || follow)) markUnasked(targets);
    // Followed, only what's new has no price yet; the rest keep theirs, and the line its age. Not awaited.
    if (follow) resumePrices(gen);
    else if (targets) void loadPrices(targets, gen);
    if (stampsOwnership) stampMyOwnership(); // a reload can keep the row count
    if (toStream.length) await streamGameDetails(toStream, gen);
    if (loadGuard.isStale(gen)) return;
    restorePendingShot(); // now that the open game's details have arrived (its media, if any, replay it too)
  }

  // ── The hero card's content (see ListHero.tsx) ────────────────────────────────────────────
  // One accessor per piece rather than one big model object: `kind` is fixed for the whole mount,
  // so each is a straight switch on it, and every reactive read (the row count, the cache ages,
  // the resolved list/bundle) stays inside the accessor that actually needs it — the card is
  // rebuilt per piece as those land, not wholesale.

  // "Folder A / Folder B" for a user list that lives in one, null at the tree root. Walked here
  // rather than stored on the list: parentId is the only structural link listsStore.ts keeps (see
  // its own module comment on why the tree is flat arrays, not a nested structure).
  function folderPathLabel(list: GameList): string | null {
    const folders = getFolders();
    const names: string[] = [];
    let parentId = list.parentId;
    while (parentId) {
      const folder = folders.find((f) => f.id === parentId);
      if (!folder) break;
      names.unshift(folder.name);
      parentId = folder.parentId;
    }
    return names.length ? names.join(' / ') : null;
  }

  // Which region's prices are on screen and how stale they are (wishlist/bundle kinds) — the one
  // tile carrying two separate actions, one per fact. The region is still not *edited* here (the
  // ⚙ Preferences popover owns the setting, and a second control would be one more thing to keep
  // in sync); clicking the value just opens that popover rather than leaving its tooltip to send
  // the reader looking for it.
  function priceTile(): HeroTile {
    return {
      label: 'Prices',
      value: regionLabel(regionCode()),
      title: 'Prices are shown for this region — click to change it in Preferences',
      onClick: openPrefsPopover,
      // The tile's second control: prices are a different fetch from the list itself, so they keep their own age
      // and refresh, here beside it. Offered even before anything has priced, so a failed first load has a retry.
      sub: refreshingPrices()
        ? refreshTileValue('Refreshing prices…')
        : priceLoad().fetchedAt === undefined
          ? refreshTileValue('Refresh prices')
          : refreshTileValue(`Updated ${fmtAge(priceLoad().fetchedAt)}`),
      subTitle: `Re-fetch current prices and historical lows for ${traits().pricedByPlayers ? "the games a player here doesn't own" : 'every game in this list'}`,
      subOnClick: handleRefreshPrices,
      subDisabled: refreshingPrices(),
    };
  }

  const freeCount = createMemo(() => (hasPrices() && !itadOff() ? tableData().filter(isGiveaway).length : 0));
  const freeOnly = () => filterTable()?.filter.include()[FREE_KEY]?.has(FREE_VALUE) ?? false;
  const setFreeOnly = (on: boolean) => filterTable()?.filter.setValues(FREE_KEY, [FREE_VALUE], on);
  // Gone with its tile (the giveaway ended, another region): the table would be empty with nothing pressed.
  createEffect(() => {
    if (freeOnly() && !freeCount()) setFreeOnly(false);
  });
  function freeTiles(): HeroTile[] {
    if (!freeCount()) return [];
    return [
      {
        label: 'Free now',
        value: freeCount(),
        valueColor: scoreColor(90),
        sub: `given away${freeOnly() ? ' · only these' : ''}`,
        title: freeOnly()
          ? 'Showing only these — click to clear'
          : 'Show only the games a shop is giving away right now',
        onClick: () => setFreeOnly(!freeOnly()),
        active: freeOnly(),
      },
    ];
  }

  // The open bundle's appid -> ITAD gid.
  const gids = createMemo(() => new Map((loaded()?.bundleGames ?? []).map((g) => [g.appid, g.gid])));
  const gameKey = (r: Game) => gids().get(r.appid) ?? r.appid;
  // How many picks the selection takes in a pick-and-mix bundle — one per ITAD game, so a Steam
  // package spanning several rows counts once — and the cheapest way to buy them.
  function onePerGid(rows: readonly Game[]): Game[] {
    return onePerGidBy(rows, gameKey);
  }
  // What each tier's step buys for the current account, for its group header; once ownership is known.
  const tierValueMap = createMemo(() => {
    const meta = bundleInfo();
    if (kind !== 'bundle' || !meta || meta.model === 'pick' || !getEffectiveCurrentAccount()) return null;
    if (!rowsStore.length || rowsStore.some((r) => r.inLibrary == null)) return null;
    return tierValues(rowsStore, meta.tiers, gameKey);
  });
  function selectedPickCount(): number {
    return onePerGid(selectedRows()).length;
  }
  function pickPlan(): PickPlan | null {
    const picks = bundleInfo()?.picks;
    return kind === 'bundle' && picks?.length ? selectionPicks(picks, selectedPickCount()) : null;
  }
  createEffect(
    on(
      () => {
        const picks = bundleInfo()?.picks;
        return kind === 'bundle' && picks?.length ? pickRate(picks, selectedPickCount())?.amount : undefined;
      },
      (rate) => {
        if (rate == null) return;
        for (const r of rowsStore)
          if (r.tierPerGame && r.tierPrice !== rate)
            rowStore.mutateRow(r.appid, (draft) => {
              draft.tierPrice = rate;
            });
      },
    ),
  );
  // "What does this add?" / "What don't I own?": `ref` minus the current account's Owned, as an unsaved shared list.
  function notOwnedHref(ref: ListRef): string | null {
    const account = getEffectiveCurrentAccount();
    if (!account) return null;
    const sources: ListRef[] = [ref, { kind: 'account-owned', accountId: account.id }];
    const result = encodeListFormula({ op: 'subtract', sources }, () => undefined);
    return result.ok ? withAccountParam(shareListUrl(result.formula), routerLocation.search) : null;
  }
  // The selection under the names Fanatical's page shows, for "Buy on Fanatical"; `byHand` are the
  // picks matchPickAndMix couldn't name.
  function fanaticalPicks(): { url: string; names: string[]; byHand: string[] } | null {
    const { url, fanaticalNames } = bundleInfo() ?? {};
    if (!url || !fanaticalNames || !pickPlan()) return null;
    const names: string[] = [];
    const byHand: string[] = [];
    for (const r of onePerGid(selectedRows())) {
      const name = fanaticalNames[gids().get(r.appid) ?? ''];
      if (name) names.push(name);
      else byHand.push(r.bundlePackage?.title || r.name);
    }
    return names.length ? { url: fanaticalBuyUrl(url, names), names, byHand } : null;
  }
  function sumBestDeals(rows: readonly Game[], currency: string): number | null {
    return sumBestDealsBy(rows, currency, gameKey);
  }
  // The selected picks that add nothing (a package only when no row of it is new to you): they cost a pick, so the
  // saving leaves them out. Each says whether it's owned, or finished or abandoned.
  const selectedNotNew = createMemo(() => {
    const picks = new Map<string | number, { fresh: boolean; owned: boolean }>();
    for (const r of selectedRows()) {
      const key = gameKey(r);
      const pick = picks.get(key) ?? { fresh: false, owned: true };
      picks.set(key, { fresh: pick.fresh || isNewToYou(r), owned: pick.owned && !!r.inLibrary });
    }
    return new Map([...picks].filter(([, pick]) => !pick.fresh));
  });
  const notNewText = () => {
    const picks = [...selectedNotNew().values()];
    const owned = picks.filter((pick) => pick.owned).length;
    const marked = picks.length - owned;
    return [owned && `${owned} you own`, marked && `${marked} finished or abandoned`, 'not in the saving']
      .filter(Boolean)
      .join(' · ');
  };
  // What the plan saves over the picks new to you at their best deals; an object, so a 0 sum still shows.
  function pickSaving(plan: PickPlan): { amount: number; text: string; overpays: boolean } | null {
    const notNew = selectedNotNew();
    const amount = sumBestDeals(
      selectedRows().filter((r) => !notNew.has(gameKey(r))),
      plan.currency,
    );
    return amount == null ? null : { amount, ...savingsText(plan.cost, amount, plan.currency, regionCurrency()) };
  }

  // The pressed tier, read back from the filter so the table's own Clear filters unpresses it; a
  // memo, so another column's range doesn't rebuild the hero.
  const activeTier = createMemo(() => {
    const meta = bundleInfo();
    const t = tableReady() ? filterTable() : null;
    return meta && t ? activeTierPrice(t.filter.ranges().tierPrice, meta.tiers) : null;
  });
  // The account's wishlisted games here not owned, against their 1-year lows; the whole bundle, whatever tier is pressed.
  // 'pending' while ownership loads; 'unknown' once a game or the ownership failed; null for no tile.
  const wishlistLows = createMemo((): WishlistLows | 'pending' | 'unknown' | null => {
    const meta = bundleInfo();
    if (kind !== 'bundle' || !meta || itadOff() || !rowsStore.length) return null;
    if (failedCount() > 0) return 'unknown';
    const appidsByGid = new Map<string, number[]>();
    const byAppid = new Map<number, Game>();
    for (const r of rowsStore) {
      const gid = gids().get(r.appid);
      if (!gid) continue;
      appidsByGid.set(gid, [...(appidsByGid.get(gid) ?? []), r.appid]);
      byAppid.set(r.appid, r);
    }
    const status = (appid: number) => {
      const r = byAppid.get(appid);
      return r && r.inLibrary !== undefined ? { inLibrary: r.inLibrary, onWishlist: r.onWishlist ?? null } : null;
    };
    const wanted = wantedGids([...appidsByGid.keys()], appidsByGid, new Set(), status);
    if (wanted === undefined) return 'pending';
    if (!wanted) return 'unknown';
    const games = rowsStore.flatMap((r) => {
      const gid = gids().get(r.appid);
      return gid
        ? [
            {
              gid,
              tierPrice: r.tierPrice ?? null,
              tierPriceMax: r.tierPriceMax,
              addon: r.addon,
              tierIndex: r.tierIndex,
            },
          ]
        : [];
    });
    const lowOf = (gid: string) => {
      const r = byAppid.get(appidsByGid.get(gid)![0])!;
      if (r.pricesFailed || r.pricesRefused) return 'failed' as const; // not known, not "no low"
      if (r.lowY1 === undefined) return undefined;
      return r.lowY1 == null ? null : { amount: r.lowY1, currency: r.priceCurrency ?? regionCurrency() };
    };
    return wishlistVsLows(games, wanted, lowOf, meta.tiers, meta.picks);
  });
  function wishlistTile(pressed: boolean): HeroTile | null {
    const v = wishlistLows();
    if (!v) return null;
    const scope = pressed ? 'whole bundle · ' : '';
    const label = 'Wishlist';
    const title =
      "This account's wishlisted games here that it doesn't own, against their lowest price in the past year";
    if (v === 'pending') return { label, value: '…', sub: `${scope}loading the wishlist`, title };
    if (v === 'unknown')
      return {
        label,
        value: '—',
        sub: `${scope}Steam didn't answer for ${failedCount() > 0 ? "some of this bundle's games" : 'the library or wishlist'}`,
        title,
      };
    if (v.state === 'loading') return { label, value: '…', sub: `${scope}loading 1-year lows`, title };
    if (v.state === 'failed' && priceLoad().limited)
      return { label, value: '—', sub: `${scope}1-year lows not looked up`, title: priceLoad().text };
    if (v.state === 'failed')
      return {
        label,
        value: '⚠',
        sub: `${scope}${ITAD_NO_ANSWER}`,
        title: `${ITAD_NO_ANSWER} for prices — click to retry`,
        onClick: () => void handleRefreshPrices(),
        disabled: refreshingPrices(),
      };
    if (v.state === 'missing')
      return { label, value: `${v.held} of ${v.wanted}`, sub: `${scope}${v.missing} without a 1-year low`, title };
    const target = regionCurrency();
    const verdict = wishlistLowsText(v, target);
    return {
      label,
      value: `${v.held} of ${v.wanted}`,
      sub: (
        <>
          {scope}
          {wishlistLowsDetail(v, target)}
          <span
            class="wishlist-lows-verdict"
            classList={{ 'tone-bad': verdict.tone === 'bad', 'tone-good': verdict.tone === 'good' }}
          >
            {verdict.short}
          </span>
        </>
      ),
      title,
    };
  }
  function bundleHeroTiles(): HeroTile[] {
    const meta = bundleInfo();
    if (!meta) return [];
    const tiles: HeroTile[] = [];
    // Until this bundle's table is ready, a chip would act on the previous one's (or none).
    const t = tableReady() ? filterTable() : null;
    const toggles = t ? filterTiers(meta.tiers) : [];
    const tierPrice = activeTier();
    const tierText = (tier: BundleTierSummary) =>
      tier.price == null
        ? 'Varies'
        : `${tier.quantity ? `${tier.quantity} for ` : ''}${formatWithEstimate(tier.price, tier.currency ?? regionCurrency(), regionCurrency())}`;
    // Price first, then what it adds, then the deadline: a phone's swipeable row shows only the first few.
    if (meta.tiers.length > 0) {
      const ratesUnknown = meta.model === 'pick' && !meta.picks.length;
      tiles.push({
        label: BUNDLE_MODEL_LABELS[meta.model],
        sub:
          meta.model === 'tiered'
            ? 'each includes the cheaper ones'
            : ratesUnknown
              ? 'priced by how many you pick, on the shop'
              : meta.model === 'pick'
                ? 'the more you pick, the less each'
                : undefined,
        chips: meta.tiers.map((tier) => {
          const text = tier.addon ? `${tierText(tier)} add-on` : tierText(tier);
          if (tier.addon || !toggles.length)
            return {
              text,
              title: tier.addon
                ? `${tier.gameCount} game${tier.gameCount === 1 ? '' : 's'} bought on their own, apart from any tier`
                : tier.quantity
                  ? `Pick any ${tier.quantity} of the ${tier.gameCount} games`
                  : `${tier.gameCount} game${tier.gameCount === 1 ? '' : 's'} at this price`,
              active: !!tier.quantity && pickPlan()?.tier.quantity === tier.quantity,
            };
          const price = tier.price!;
          return {
            text,
            title: `Show only what the ${text} tier gets: its games and every cheaper tier's`,
            ariaLabel: `${text} tier`,
            active: tierPrice === price,
            onClick: () =>
              batch(() => {
                t?.filter.clearColumn('tierPrice', 'range');
                if (tierPrice !== price) t?.filter.setRange('tierPrice', 'max', String(price));
              }),
          };
        }),
      });
    }
    // What the bundle adds for the current account: its Steam games new to them (isNewToYou), and what
    // those cost at their best deal right now (summed in the region's currency, currency.ts) —
    // the "is it worth it" sum the table otherwise leaves to the reader. Once ownership is known.
    const account = getEffectiveCurrentAccount();
    if (account && rowsStore.length > 0 && rowsStore.every((r) => r.inLibrary != null)) {
      // Scoped to the pressed tier, so it answers "is this tier worth it" too.
      const rows = tierPrice == null ? rowsStore : rowsStore.filter((r) => atTier(r, tierPrice));
      const fresh = rows.filter(isNewToYou);
      const leftOut = rows.filter((r) => !r.inLibrary).length - fresh.length;
      const target = regionCurrency();
      const total = sumBestDeals(fresh, target);
      const tier = tierPrice == null ? null : (filterTiers(meta.tiers).find((x) => x.price === tierPrice) ?? null);
      // What the tier that gets every new base game saves over buying them apart (pick & mix: the selection does).
      const freshBase = fresh.filter((r) => !r.addon);
      const payTier = meta.model === 'pick' ? null : savingTier(freshBase, meta.tiers, tierPrice);
      const payDeals = payTier?.currency ? sumBestDeals(freshBase, payTier.currency) : null;
      const wholeTier = payTier && meta.model === 'tiered' ? tierText(payTier) : undefined;
      const saving =
        payTier && payDeals != null
          ? savingsText(payTier.price!, payDeals, payTier.currency!, target, wholeTier)
          : null;
      tiles.push({
        label: tier ? `New at ${tierText(tier)}` : 'New to you',
        value: `${fresh.length} of ${rows.length}`,
        sub:
          (fresh.length && total != null) || leftOut ? (
            <>
              <Show when={fresh.length && total != null}>≈ {formatMoney(total!, target)} at best deals</Show>
              <Show when={total != null && saving}>
                {(s) => (
                  <>
                    <span
                      class="bundle-tier-saving"
                      classList={{ 'tone-bad': s().overpays, 'tone-good': !s().overpays }}
                      title="Against the Steam games' best deals; games not on Steam aren't counted"
                    >
                      {s().text}
                    </span>
                  </>
                )}
              </Show>
              <Show when={leftOut}>
                <span class="new-left-out">{leftOutText(leftOut)}</span>
              </Show>
            </>
          ) : undefined,
        title: `Games here that aren't in ${accountDisplayLabel(account)}'s library — the ones that are carry a ✓ in the table${leftOut ? '. Games marked Finished or Abandoned are left out' : ''}`,
      });
    }
    const wishlist = account ? wishlistTile(tierPrice != null) : null;
    if (wishlist) tiles.push(wishlist);
    tiles.push(...freeTiles());
    if (meta.expiry) {
      const urgency = bundleUrgency(meta.expiry);
      const ended = urgency?.tier === 'ended';
      tiles.push({
        label: 'Ends',
        value: `${ended ? 'Ended ' : ''}${fmtDateTime(meta.expiry)}`,
        sub:
          urgency && urgency.label && !ended ? (
            <span
              class="bundle-ends-rel"
              style={{
                color:
                  urgency.tier === 'urgent'
                    ? scoreColor(20)
                    : urgency.tier === 'soon'
                      ? scoreColor(55)
                      : 'var(--muted)',
              }}
            >
              ⏳ {urgency.label}
            </span>
          ) : undefined,
      });
    }
    // "N of M" whenever some of the bundle's games have no Steam listing at all — the table only
    // holds the ones that do. M is what this route can actually enumerate (rows + the "not on
    // Steam" list below), which isn't necessarily ITAD's own counts.games: flattenBundleGames
    // dedupes a game listed in several tiers, and resolveBundleGames drops a second game mapping
    // to an appid already seen. ITAD's own number is the tile's tooltip rather than a second
    // visible count competing with this one.
    const onSteam = loaded()?.bundleGames?.length ?? 0;
    if (onSteam > 0) {
      const unresolved = offSteamGames().length;
      tiles.push({
        label: 'Games',
        value: unresolved > 0 ? `${onSteam} of ${onSteam + unresolved}` : onSteam,
        sub: unresolved > 0 ? 'on Steam' : undefined,
        title: meta.itadCount != null ? `IsThereAnyDeal lists ${meta.itadCount} in this bundle` : undefined,
      });
    }
    // Date only — the hour matters for a deadline, not for when a bundle went live, and the
    // browse table's own Published column still carries it.
    if (meta.publish) tiles.push({ label: 'Published', value: fmtDatePart(meta.publish) });
    // The one Updated tile in the app that isn't also its own refresh control: a bundle is found
    // by walking several cached list pages, so there is no force path to hang on it (see
    // bundleData.ts's fetchBundleById). Stated anyway — the tiers and the end date above are
    // read off this copy — with the tooltip naming what *can* be re-fetched here.
    tiles.push({
      label: 'Updated',
      value: fmtAge(meta.fetchedAt),
      title:
        "How old the server's cached copy of this bundle is. It can't be forced from here — but each game's own details can (the panel's Refresh details), and so can the prices",
    });
    tiles.push(priceTile());
    return tiles;
  }

  function heroTiles(): HeroTile[] {
    if (kind === 'bundle') return bundleHeroTiles();
    if (identity().needsAccount) return [];
    const tiles: HeroTile[] = [{ label: 'Games', value: gameCount() }];
    // Kept while its filter is on even at zero, so Mark as seen doesn't take its own control away.
    const fresh = newGames()?.size ?? 0;
    if (fresh > 0 || newOnly())
      tiles.push({
        label: 'New',
        value: fresh,
        valueColor: scoreColor(80),
        sub: `since ${fmtDatePart(newSince())}${newOnly() ? ' · only these' : ''}`,
        title: newOnly() ? 'Showing only these — click to clear' : 'Show only the games that arrived since',
        onClick: () => setNewOnly(!newOnly()),
        active: newOnly(),
      });
    // Owned/wishlist state their own fetch's age; a comparison or a dynamic list states the
    // oldest of the account fetches it was built from, which is why this is
    // gated on there *being* an age rather than on the kind — a manual list is assembled from
    // stored appids and has none, and neither does the recent list. A list built from account
    // fetches keeps it without one too: a first load that failed is when a retry is wanted.
    const list = combineList();
    if (
      fetchedAt() !== undefined ||
      refreshing() ||
      kind === 'owned' ||
      kind === 'wishlist' ||
      kind === 'creator' ||
      kind === 'game-pass' ||
      (!!list && listHasRefreshableSource(list, getFormulaList))
    ) {
      const old = !refreshing() && isOldAccountCopy(loaded()?.accountsFetchedAt);
      tiles.push({
        label: 'Updated',
        value: refreshTileValue(refreshing() ? 'Refreshing…' : fetchedAt() === undefined ? '—' : fmtAge(fetchedAt())),
        valueColor: old ? 'var(--warn)' : undefined,
        sub: old ? OLD_ACCOUNT_COPY : undefined,
        title:
          kind === 'owned' || kind === 'wishlist'
            ? "How old the server's cached copy of this account's list is — click to force a fresh fetch"
            : kind === 'creator'
              ? "How old the server's copy of Steam's search is — click to search again"
              : kind === 'game-pass'
                ? "How old the server's copy of the PC Game Pass catalog is — click to fetch it again"
                : 'How old the oldest source this list was built from is — click to re-fetch them all',
        // This tile *is* the list's ↻ Refresh: the staleness is stated
        // here, so this is where the reader already is when they decide to do something about it.
        // Prices keep their own age and refresh (a different fetch) on the Prices tile's own
        // sub-line, not here.
        onClick: () => void refreshList(),
        disabled: refreshing(),
      });
    }
    if (hasPrices() && !itadOff()) tiles.push(priceTile(), ...freeTiles());
    if (list) {
      if (list.kind === 'dynamic') {
        // A comparison names its sources "Players" — they're people, and calling them sources
        // would be the data model talking rather than the screen.
        tiles.push({ label: comparison() ? 'Players' : 'Sources', value: (list.sources ?? []).length });
        const groups = loaded()?.groups;
        if (groups?.length) tiles.push({ label: 'Groups', value: groups.length });
      }
      const p = list.kind === 'ranked' ? rankingProgress() : null;
      if (p) {
        // Measured against the chosen games while some are left: the whole source's estimate
        // (thousands of comparisons) says nothing about a session meant to rank five.
        const chosen = chosenProgress();
        const excluded = p.excluded ? `${p.excluded} excluded` : '';
        tiles.push({
          label: 'Ranked',
          value: `${p.ranked} / ${p.ranked + p.pending}`,
          sub: chosen
            ? `${chosen.pending} chosen left · ≈ ${chosen.remaining} comparison${chosen.remaining === 1 ? '' : 's'}`
            : p.pending
              ? `≈ ${p.remaining} comparison${p.remaining === 1 ? '' : 's'} left`
              : 'Complete',
          title:
            [chosen && p.pending ? `≈ ${p.remaining} comparison${p.remaining === 1 ? '' : 's'} for all` : '', excluded]
              .filter(Boolean)
              .join(' · ') || undefined,
        });
      }
    }
    // Folder/Edited are facts about a *stored* list — a comparison has neither.
    const stored = userList();
    if (stored) {
      const folder = folderPathLabel(stored);
      if (folder)
        tiles.push({
          label: 'Folder',
          value: (
            <>
              <Folder /> {folder}
            </>
          ),
        });
      // "Edited", not "Updated": this is when the list's own definition last changed, which for a
      // dynamic list says nothing about how fresh its resolved contents are (those are recomputed
      // on every open) — unlike the owned/wishlist tile above, which is exactly a data age.
      tiles.push({ label: 'Edited', value: fmtAge(stored.updatedAt), title: `Created ${fmtAge(stored.createdAt)}` });
    }
    return tiles;
  }

  // What sort of list this is, when the name/route doesn't already say — a user list's manual/
  // dynamic nature and, for a dynamic one, which combine op produced what's on screen. A bundle
  // shows its shop chip instead; owned/wishlist show whose account it is.
  function heroKindLabel(): string | null {
    const list = combineList();
    // A comparison's mode select, right beside the title, already says it.
    if (!list || comparison()) return null;
    if (list.kind === 'ranked') return 'Ranked list';
    return list.kind === 'manual' ? 'Manual list' : opLabel(list.op);
  }

  // A dynamic list's formula, as the sources that built it — each linked to its own address, each
  // carrying what it contributed ("Alice — Owned 343 ∪ Alice — Wishlist 115 = 458"). Nothing else
  // in the app says what a dynamic list is made of: its contents are recomputed on every open, so
  // a page showing 458 rows under a name someone chose months ago was otherwise unexplainable
  // without going back to Home and reading the combine form.
  function formulaNote(list: GameList): JSX.Element | undefined {
    const sources = loaded()?.sources ?? [];
    if (!sources.length) return undefined;
    const symbol = OP_SYMBOLS[list.op ?? 'union'];
    const problems = sources.filter((source) => source.desc.problem);
    const ranked = list.kind === 'ranked';
    return (
      <>
        <div class="list-formula">
          {ranked && <span class="list-formula-op">Ranking of</span>}
          <For each={sources}>
            {(source, i) => (
              <>
                {i() > 0 && <span class="list-formula-op">{symbol}</span>}
                <span class="list-formula-source" classList={{ 'has-problem': source.desc.problem != null }}>
                  <Show when={source.desc.href} fallback={<span>{source.desc.label}</span>}>
                    {(href) => <A href={withAccountParam(href())}>{source.desc.label}</A>}
                  </Show>
                  <span class="list-formula-count">{source.appids.size}</span>
                  <Show when={source.leftOut}>
                    {(n) => (
                      <span class="list-formula-leftout" title="Games in this bundle with no Steam listing">
                        ({n()} not on Steam, left out)
                      </span>
                    )}
                  </Show>
                  <Show when={source.capped}>
                    {(total) => (
                      <span
                        class="list-formula-leftout"
                        title="Steam's search returns its most relevant games first; only these count here"
                      >
                        (first {source.appids.size} of about {total()})
                      </span>
                    )}
                  </Show>
                </span>
              </>
            )}
          </For>
          {/* The result is this list's own row count — for group-by-membership that's the union
              across its groups, which is exactly what the ∪ join above claims. */}
          <Show when={!ranked}>
            <span class="list-formula-op">=</span>
            <span class="list-formula-result">{rowsStore.length}</span>
          </Show>
        </div>
        <Show when={problems.length > 0}>
          <ul class="list-formula-problems">
            <For each={problems}>
              {(problem) => (
                <li>
                  <TriangleAlert /> {problem.desc.label} — {problem.desc.problem}.
                  {problem.desc.countsAsEmpty && ' It counts as no games; the rest of the formula still applies.'}
                </li>
              )}
            </For>
          </ul>
        </Show>
      </>
    );
  }

  // For the panel. Players' libraries alone are left to its Owned by.
  function sourcesHolding(appid: number): string[] {
    const sources = loaded()?.sources ?? [];
    if (sources.length < 2 || isComparison(combineList()?.sources ?? [])) return [];
    return [...new Set(sources.filter((s) => s.appids.has(appid)).map((s) => s.desc.label))];
  }

  function heroNote(): JSX.Element | undefined {
    // ITAD's own editorial note ("Keys expire. Please redeem before …") — often the most human
    // thing on the page.
    if (kind === 'bundle') return bundleInfo()?.note || undefined;
    // Recently Looked Up is the viewer's own search history (recentGames.ts) — worth saying outright,
    // since every other list here is either someone's Steam data or a list they built on purpose.
    if (kind === 'recent')
      return `The last ${MAX_RECENT_GAMES} games you looked up, synced to your other devices when you're signed in with Steam.`;
    if (kind === 'notes')
      return "The games you wrote a note on, synced to your other devices when you're signed in with Steam.";
    const list = combineList();
    if (list?.kind === 'dynamic' || list?.kind === 'ranked') return formulaNote(list);
    if (kind === 'owned')
      return noPlaytime() ? "No playtime to profile: it's private, or nothing was played yet." : undefined;
    if (kind === 'creator') return creatorNote();
    if (kind === 'game-pass') return gamePassNote();
    return undefined;
  }

  function gamePassNote(): JSX.Element | undefined {
    if (!loaded()) return undefined;
    return (
      <>
        The Steam games in PC Game Pass's catalog for {regionLabel(regionCode())}. Game Pass plays them through the Xbox
        app, not Steam.{' '}
        <a href="https://www.xbox.com/xbox-game-pass/pc-game-pass" target="_blank" rel="noopener">
          PC Game Pass on Xbox ↗
        </a>
      </>
    );
  }

  function creatorNote(): JSX.Element | undefined {
    const result = loaded()?.creator;
    if (!result) return undefined;
    const name = creatorName();
    if (!result.total) {
      return (
        <a href={steamSearchUrl({ term: name })} target="_blank" rel="noopener">
          Search the Steam store for "{name}" ↗
        </a>
      );
    }
    const all = (
      <a href={steamSearchUrl({ [creatorRole]: name })} target="_blank" rel="noopener">
        All on Steam ↗
      </a>
    );
    return result.capped ? (
      <>
        Steam's {rowsStore.length} most relevant of about {result.total} — sorting ranks only these. {all}
      </>
    ) : (
      <>
        Every game on Steam whose {creatorRole} is exactly "{name}". {all}
      </>
    );
  }

  // Once every row's details are in: a refresh lands the players first.
  const groupFits = createMemo(
    on(loadedRows, (rows) => (rows && players().length ? playerFits(rows, players().map(playerHours)) : null)),
  );
  // Profiles need every player's whole library among the rows: Intersect and Subtract drop some.
  const wholeLibraries = () => combineList()?.op === 'group-by-membership' || combineList()?.op === 'union';
  const [playersOpen, setPlayersOpen] = createSignal(getPref(PLAYERS_OPEN_KEY, !isPhoneWidth()));
  // The table's score columns explained in the status line, since a cell's title is hover-only.
  const [tasteFitSource, setTasteFitSource] = createSignal<TasteSource | null>(null);
  const scoreNotes = createMemo(() => {
    const visible = filterTable()?.columns.visible();
    const notes: string[] = [];
    const source = tasteFitSource();
    const [first, next] = filterTable()?.sort.entries() ?? [];
    const byFitThenRating = first?.key === TASTE_FIT_KEY && next?.key === 'steamdbRating' && next.dir === 'desc';
    const tasteNote = source && visible?.has(TASTE_FIT_KEY) && tasteFitNote(source, byFitThenRating);
    if (tasteNote) notes.push(tasteNote);
    const fits = groupFits();
    // Players says who has no profile while open, or when nobody has one; folded (a phone's default), nothing would.
    const saidByPlayers = wholeLibraries() && (playersOpen() || !fits);
    if (hasPlayers() && visible?.has(GROUP_FIT_KEY) && loadedRows() && !saidByPlayers) {
      const left = players()
        .filter((_, i) => !fits?.profiled[i])
        .map((p) => p.label);
      if (left.length) notes.push(`Group Fit leaves out ${left.join(', ')}: too few games played here`);
    }
    return notes;
  });
  // Owned's profile alone (no other list renders it), once every row's details are in, so it doesn't reshuffle as they stream.
  const profileRows = () => (kind === 'owned' ? loadedRows() : null);
  // Owned learns its account's taste for Taste Fit elsewhere.
  createEffect(() => {
    const rows = profileRows();
    if (!rows) return;
    // Untracked: on an account switch the rows are still the previous account's until the reload.
    const account = untrack(getEffectiveCurrentAccount);
    const taste = account && tasteOf(rows, Date.now());
    const keep = untrack(() => [getMyAccount()?.id, getCurrentAccount()?.id]).filter((id) => id != null);
    if (!taste) return;
    saveTaste(account.id, taste, keep);
    // So Owned's own Taste Fit scores on a first visit, and not from a taste stored before a change.
    setTasteFitSource((source) => source && { ...source, taste });
  });
  const noPlaytime = createMemo(() => !!profileRows() && playtimeHidden(profileRows()!));
  function openNewView(view: SavedView): void {
    navigate(viewHref(currentAddress(), view.id));
    showSelectionStatus(`Saved view ${view.name}`);
  }
  // Built once per mount, as heroActions is: what they have open survives a load.
  const heroSection: JSX.Element =
    kind === 'owned' ? (
      <OwnedProfile
        rows={profileRows()}
        backlogShown={activeView()?.template === PLAY_NEXT}
        game={rowStore.getRow}
        onGame={(appid) => openGame(rowStore.getRow(appid)!)}
        isActive={(dim, value) => tableReady() && isTagActive(dim, value)}
        onFilter={onTagClick}
        onViewCreated={openNewView}
      />
    ) : (
      <Show when={hasPlayers()}>
        <PlayersSection
          players={players()}
          rows={loadedRows()}
          wholeLibraries={wholeLibraries()}
          anyProfile={!!groupFits()}
          comparison={comparison()}
          open={playersOpen()}
          onToggle={setPlayersOpen}
          onChoose={(open) => setPref(PLAYERS_OPEN_KEY, open)}
          game={rowStore.getRow}
          onGame={(appid) => openGame(rowStore.getRow(appid)!)}
          isTagActive={(tag) => tableReady() && isTagActive('tags', tag)}
          onTag={(tag) => onTagClick('tags', tag)}
        />
      </Show>
    );

  // A step reloads the hero (load() clears heroTitle), so the pressed ‹/› gets focus back once it's
  // back on screen, unless focus went elsewhere in the meantime.
  let bundleStepFocus: { btn: HTMLElement; id: number } | undefined;
  function stepBundle(e: MouseEvent, id: number | null): void {
    if (id == null || !isPlainClick(e)) return;
    e.preventDefault();
    bundleStepFocus = { btn: e.currentTarget as HTMLElement, id };
    navigate(withAccountParam(`/lists/bundle/${id}`));
  }
  const bundleHref = (id: number | null) =>
    id == null ? undefined : withAccountParam(`/lists/bundle/${id}`, routerLocation.search);
  createEffect(() => {
    if (!heroTitle() || !bundleStepFocus) return;
    if (document.activeElement === document.body) bundleStepFocus.btn.focus();
    bundleStepFocus = undefined;
  });

  // Built once per mount, not per render: `kind` never changes under a mounted route, and every
  // button/link inside reads its own signals, so nothing here needs rebuilding when they change.
  // `undefined` (rather than an empty fragment) for the kinds with no actions at all, so
  // ListHero renders no action row for them instead of an empty one.
  const heroLead: JSX.Element | undefined =
    kind !== 'bundle' ? undefined : (
      <div class="list-hero-nav">
        {/* Links to the bundle they step to. With none, still focusable at the list's ends, so the press that
            led there keeps focus; out of the Tab order off the list (a deep link), where no step could have led. */}
        <a
          class="btn"
          role="link"
          aria-label="Previous bundle"
          title="Previous bundle"
          ref={pressOnSpace}
          href={bundleHref(prevBundleId())}
          aria-disabled={prevBundleId() == null ? 'true' : undefined}
          tabindex={prevBundleId() == null && bundleNavIndex() !== -1 ? 0 : undefined}
          on:click={(e) => stepBundle(e, prevBundleId())}
        >
          <ChevronLeft />
        </a>
        <a
          class="btn"
          role="link"
          aria-label="Next bundle"
          title="Next bundle"
          ref={pressOnSpace}
          href={bundleHref(nextBundleId())}
          aria-disabled={nextBundleId() == null ? 'true' : undefined}
          tabindex={nextBundleId() == null && bundleNavIndex() !== -1 ? 0 : undefined}
          on:click={(e) => stepBundle(e, nextBundleId())}
        >
          <ChevronRight />
        </a>
        <A class="btn" href={withAccountParam('/bundles', routerLocation.search)}>
          <ArrowLeft /> All bundles
        </A>
      </div>
    );

  const heroActions: JSX.Element | undefined =
    kind === 'recent' || kind === 'notes' ? undefined : (
      <>
        <Show when={newOnly()}>
          <button type="button" class="btn" onClick={markArrivalsSeen}>
            Mark as seen
          </button>
        </Show>
        {/* userList() is still null at mount (set once load() resolves it below), so this has to be
          a reactive Show: heroActions itself is only built once. */}
        <Show when={isDynamicList()}>
          {/* Stays "Edit sources" while open: the form's own Cancel is the one way out it names. */}
          <button
            type="button"
            class="btn"
            ref={editSourcesBtn}
            aria-expanded={editingSources()}
            onClick={() => setEditingSources((v) => !v)}
          >
            Edit sources
          </button>
          {/* Not offered on a shared list, a comparison included: its own address is that link. */}
          <button
            type="button"
            class="btn"
            disabled={shareFailure() != null}
            title={shareFailure() ?? 'Copy a link anyone can open, live and without saving it themselves'}
            onClick={(e) => handleShareList(e.currentTarget)}
          >
            <Link /> Share list
          </button>
        </Show>
        <Show when={userList()?.kind === 'ranked'}>
          <RankLink
            listId={userList()!.id}
            class="btn btn-primary"
            title="Asks about unranked games in the table's current sort order (only the shown ones, when filtered)"
            disabled={filteredUnranked()?.length === 0}
            narrowed={filteredUnranked() != null}
            state={compareState}
          >
            {compareLabel()}
          </RankLink>
          <button type="button" class="btn" onClick={() => setEditingRankedSource((v) => !v)}>
            {editingRankedSource() ? 'Cancel' : 'Change source'}
          </button>
        </Show>
        <Show when={viewKind}>
          {(k) => (
            <NewViewMenu
              kind={k()}
              pricesShown={!itadOff()}
              currentView={() => withoutTemporary(viewTable.getViewState(), { cols: LEAD_COLUMNS }, tableDefaults)}
              onCreated={openNewView}
            />
          )}
        </Show>
        <Show when={rankSourceRef()}>
          <Show
            when={tableReady() && existingRankings().length > 0}
            fallback={
              <>
                {/* aria-disabled, not disabled: a press has to reach the button for its reason to be read. */}
                <button
                  type="button"
                  class={`btn${kind === 'bundle' ? ' hero-secondary' : ''}`}
                  title="Create a list ranking these games by comparing them two at a time, in the table's current order (only the selected or filtered games, if any)"
                  disabled={rankThisListFocus()?.length === 0}
                  aria-disabled={rankTooFew() ? 'true' : undefined}
                  aria-describedby={rankTooFew() ? 'rank-reason' : undefined}
                  onClick={() => handleRankThisList()}
                >
                  <Trophy /> {rankThisListLabel()}
                </button>
                <Show when={rankTooFew()}>
                  <span id="rank-reason" class="rank-reason">
                    Ranking needs at least 2 games
                  </span>
                </Show>
              </>
            }
          >
            <RankMenu />
          </Show>
        </Show>
        <Show when={comparison()}>
          {(list) => (
            <>
              <button
                type="button"
                class="btn hero-secondary"
                onClick={() => navigate(editPlayersUrl(list()), { state: { edit: true } satisfies CompareState })}
              >
                Edit players
              </button>
              {/* Changing how the comparison is combined is a navigation, not local state: the op is
                part of the URL, so a "just the games everyone owns" view is as shareable as the
                grouped one it came from. */}
              <select
                value={list().op}
                title="How to combine these players' libraries"
                aria-label="How to combine these players' libraries"
                onChange={(e) => navigate(comparisonUrl(e.currentTarget.value as CombineOp, listPlayers(list())))}
              >
                <For each={Object.keys(OP_LABELS) as CombineOp[]}>
                  {(op) => <option value={op}>{OP_LABELS[op]}</option>}
                </For>
              </select>
            </>
          )}
        </Show>
        {kind === 'shared' && (
          <Show when={sharedList()}>
            <button
              type="button"
              class="btn"
              classList={{ 'hero-secondary': !!comparison() }}
              title={`Keep this ${comparison() ? 'comparison as a list' : 'shared list as one'} of your own`}
              onClick={handleSaveShared}
            >
              Save as a list
            </button>
          </Show>
        )}
        {kind === 'shared' && (
          <For each={loaded()?.sourceBundles}>
            {(b) => (
              <A class="btn" href={withAccountParam(`/lists/bundle/${b.id}`, routerLocation.search)}>
                <ArrowLeft /> {b.title}
              </A>
            )}
          </For>
        )}
        {kind === 'bundle' && (
          <>
            <Show when={bundleInfo()?.details}>
              {(details) => (
                <a class="btn hero-secondary" href={details()} target="_blank" rel="noopener">
                  View on IsThereAnyDeal ↗
                </a>
              )}
            </Show>
            <Show when={bundleInfo()?.url}>
              {(url) => (
                <a
                  class="btn"
                  classList={{
                    // One primary per view: picks to buy on Fanatical take it.
                    'btn-primary': !fanaticalPicks(),
                  }}
                  href={url()}
                  target="_blank"
                  rel="noopener"
                >
                  Get this bundle ↗
                </a>
              )}
            </Show>
            <Show when={!!loaded()?.bundleGames?.length && notOwnedHref({ kind: 'bundle', bundleId: params.bundleId })}>
              {(href) => (
                <A
                  class="btn"
                  href={href()}
                  title="This bundle's games minus the ones you own — save it as a list from there"
                  onClick={() =>
                    rememberBundle(
                      params.bundleId!,
                      heroTitle(),
                      (loaded()?.bundleGames ?? []).map((g) => g.appid),
                    )
                  }
                >
                  What does this add?
                </A>
              )}
            </Show>
          </>
        )}
        {kind === 'creator' && (
          <Show when={!!loaded()?.creator?.total && notOwnedHref({ kind: creatorRole, name: creatorName() })}>
            {(href) => (
              <A
                class="btn"
                href={href()}
                title={`This ${creatorRole}'s games minus the ones you own — save it as a list from there`}
              >
                What don't I own?
              </A>
            )}
          </Show>
        )}
      </>
    );

  onMount(() => {
    const unregister = registerRouteHandlers({
      pickRandom: pickRandomGame,
      stepGame,
      gamePosition,
      openGame: handleOpenGameRequest,
      onGameClose: handleGameClose,
      refreshGame,
      retryPrice,
      canRetryPrice: () => !priceLoad().limited,
      // The panel changed the games of a list: this one, or one it is built from.
      onListChanged: () => {
        if (kind === 'user') untrack(followEdit);
      },
      onTagClick,
      isTagActive,
      getOwners: (appid) =>
        players().length
          ? players().map((player) => ({ label: player.label, owners: player.owners.get(appid) ?? [] }))
          : null,
      isOwnedList: kind === 'owned',
      hasOwners: hasPlayers,
      sourcesHolding,
      similarTo,
      setSimilarTo,
    });
    if (kind === 'user') window.addEventListener('storage', followOtherTab);
    onCleanup(() => {
      window.removeEventListener('storage', followOtherTab);
      unregister();
      if (players().length) notifyOwnersChanged();
    });
  });

  // A bundle (or a list with a bundle source) reloads: its Tier Price comes from the bundle fetch, not the price lookup.
  createEffect(
    on(
      regionCode,
      () => {
        if (showsTierPrice() || showsGamePass()) void load();
        else {
          const targets = priceTargets();
          if (targets) void loadPrices(targets, loadGuard.current());
        }
      },
      { defer: true },
    ),
  );

  // A plain createEffect, not onMount — /lists/bundle/:bundleId, the generic /lists/:listId, and
  // /game/:appid? are each one route *definition* shared across every id, so navigating from one
  // bundle/list/game to another under the same pattern reuses this component instance rather
  // than remounting it. params.bundleId/params.listId/params.appid are read reactively inside
  // load() itself (via the outer `params` object) — referencing them here is what makes this
  // effect re-run on a param-only navigation; 'owned'/'wishlist' have no such param and so only
  // ever run once.
  // Owned/Wishlist reload on another account, or a `?u=` link failing to resolve; no other kind depends on it.
  const accountKey = createMemo(() => `${getEffectiveCurrentAccount()?.id ?? ''}:${getAccountOverrideState().state}`);
  const accountId = createMemo(() => getEffectiveCurrentAccount()?.id);
  // Other kinds keep their rows, but their random-pick history belongs to the previous account.
  createEffect(on(accountId, clearAllRandomQueues, { defer: true }));

  createEffect(() => {
    params.bundleId;
    params.listId;
    params.appid;
    if (kind === 'owned' || kind === 'wishlist') accountKey();
    // A shared link's formula lives entirely in ?f=, not the path, so navigating
    // from one shared link to another (no param change, since /lists/shared has none) has to be
    // read here too, or this component instance would just keep showing the first one.
    if (kind === 'shared') sharedFormulaParam();
    if (kind === 'creator') creatorName();
    // Untracked: the reads above are the whole dependency list. load()'s fast path reads the open
    // game, so opening another one re-ran it against the not-yet-updated `params.appid`, reopening
    // the game being left.
    untrack(() => load());
  });

  onCleanup(() => {
    // The panel's own nav bar (renderPanelNav) points at *this* mount's table/getGameList —
    // leaving the route without closing it would leave the panel open on a stale game with a
    // prev/next list that no longer exists once disposeTable runs just below.
    if (isPanelOpen()) panelClose({ leavingRoute: true });
    setBaseTitle(null); // this route's own document.title context — see load()'s setBaseTitle calls
    supersedeLoad(); // invalidate any still-in-flight fetch/stream from this mount
    if (disposeTable) disposeTable();
    if (unsyncView) unsyncView();
  });

  return (
    <div class="list-route">
      {/* One card per list, whatever kind it is (ListHero.tsx) — identity + actions on top, then
          the facts this kind has as labelled tiles. Everything in it rides on fetches the route
          already makes; none of it costs a request. */}
      <Show when={identity().dead === 'list'}>
        <ListHero title="List not found" />
        <p>
          This list isn't in this browser: it was deleted, or it was made in another one.{' '}
          <Show when={!isSignInOff()}>
            Your own lists sync once you sign in with Steam in both browsers; the first sync can take a moment.{' '}
          </Show>
          For someone else's, ask for its Share list link (combined lists only, for now). <A href="/">Go to Home</A>.
        </p>
      </Show>
      <Show when={identity().dead === 'bundle'}>
        <ListHero title="Bundle not found" />
        <p>
          It may be older than what we search, or already fully expired.{' '}
          <A href={withAccountParam('/bundles', routerLocation.search)}>All bundles</A>.
        </p>
      </Show>
      <Show when={heroTitle()}>
        <ListHero
          title={heroTitle()}
          lead={heroLead}
          secondaryActions={kind === 'bundle' || !!comparison()}
          chips={
            <>
              {kind === 'bundle' && (
                <Show when={bundleInfo()?.shop}>
                  {/* The browse table's own shop chip, so a bundle reads the same here as in the picker. */}
                  {(shop) => (
                    <Chip kind="label" class="chip--label-shop">
                      {shop()}
                    </Chip>
                  )}
                </Show>
              )}
              <Show when={heroKindLabel()}>
                {(label) => (
                  <Chip kind="label" class="chip--label-kind">
                    {label()}
                  </Chip>
                )}
              </Show>
              <Show when={heroAccount()}>
                {(account) => (
                  <span class="list-hero-account">
                    <Show when={account().avatarUrl}>
                      {(url) => (
                        <span class="account-avatar-wrap">
                          <img class="account-avatar" src={url()} alt="" width="28" height="28" />
                        </span>
                      )}
                    </Show>
                    {/* /profiles/<steam64> rather than the vanity URL Steam itself returns: the
                        AccountSlot carries no profile URL, and
                        this form resolves for every account either way. A Family has no one
                        profile to link to, so it stays plain text with a merge count instead. */}
                    <Show
                      when={account().members.length === 1}
                      fallback={
                        <span>
                          {accountDisplayLabel(account())}{' '}
                          <span class="account-count">({account().members.length} accounts merged)</span>
                        </span>
                      }
                    >
                      <a
                        class="account-profile-link"
                        href={`https://steamcommunity.com/profiles/${account().members[0]}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        title={`Steam ID ${account().members[0]}`}
                      >
                        {accountDisplayLabel(account())} <span class="account-profile-arrow">↗</span>
                      </a>
                    </Show>
                  </span>
                )}
              </Show>
            </>
          }
          actions={heroActions}
          tiles={heroTiles()}
          note={heroNote()}
          section={heroSection}
        />
      </Show>
      <Show when={viewKind}>{(k) => <ViewTabs kind={k()} activeId={activeView()?.id ?? null} />}</Show>
      {/* The hero's "Edit sources" action reopens the same combine form used at creation
          (HomeRoute.tsx), pre-filled from this list's own op/sources, saving in place via
          updateDynamicList (same id/folder position — see docs/dev/lists-and-accounts.md). Name
          isn't editable here (renaming is Home's Rename action; updateDynamicList takes no name). */}
      <Show when={editingSources() && userList()?.kind === 'dynamic' && userList()}>
        {(list) => (
          <CombineForm
            initialOp={list().op}
            initialSources={list().sources}
            excludeListId={list().id}
            showName={false}
            submitLabel="Save sources"
            onCancel={() => {
              setEditingSources(false);
              editSourcesBtn?.focus();
            }}
            onSubmit={handleUpdateDynamicList}
          />
        )}
      </Show>
      <Show when={userList()?.kind === 'ranked' && editingRankedSource()}>
        <div class="combine-form">
          <label>
            Rank the games of{' '}
            <select
              value={refKey(userList()!.source!)}
              onChange={(e) => handleChangeRankedSource(e.currentTarget.value)}
            >
              <For each={rankedSourceOptions()}>{(o) => <option value={o.key}>{o.label}</option>}</For>
            </select>
          </label>
          <p>Answers already given are kept, and apply again to any game that's in the new source too.</p>
        </div>
      </Show>
      <div class="list-status">
        <Show
          when={identity().needsAccount}
          fallback={
            <Show when={status().text}>
              {(text) => (
                <span>
                  {text()}
                  <Show when={status().isPrivate}>
                    {' '}
                    <SteamPrivacyLink />
                  </Show>
                </span>
              )}
            </Show>
          }
        >
          No account selected — <A href="/">pick one on Home</A>.
        </Show>
        <Show when={loadFraction() != null}>
          <progress class="list-progress" value={loadFraction()!} max={1} aria-label="Loading game details" />
        </Show>
        <Show when={failedSummary()}>
          {(summary) => (
            <span class="list-failed">
              {summary().text}
              <Show when={summary().appids.length}>
                {' '}
                <span class="list-failed-actions">
                  <Show when={canRetryDetails()}>
                    <button
                      type="button"
                      class="btn--sm"
                      disabled={!!detailsRetry()}
                      onClick={() => void retryDetails(failedSummary()!.appids.map((appid) => ({ appid })))}
                    >
                      {detailsRetry() ? `Retrying… ${detailsRetry()!.done} / ${detailsRetry()!.total}` : 'Retry'}
                    </button>
                  </Show>
                  <button
                    type="button"
                    class="btn--sm"
                    aria-pressed={failedOnly('details')}
                    onClick={() => setFailedOnly('details', !failedOnly('details'))}
                  >
                    Show only these
                  </button>
                </span>
              </Show>
            </span>
          )}
        </Show>
        <For each={scoreNotes()}>{(note) => <span class="list-score-note">{note}</span>}</For>
        <Show when={failedCount()}>
          {(n) => (
            <span class="list-failed">
              Steam didn't answer for {n()} of {kind === 'bundle' ? "this bundle's" : "PC Game Pass's"} games — reload
              to retry
            </span>
          )}
        </Show>
      </div>
      <Show when={hasPrices() || traits().source === 'bundle'}>
        <div
          class="price-status"
          classList={{
            'list-failed': (!!priceLoad().text && priceLoad().text !== PRICES_UNAVAILABLE) || priceFailedCount() > 0,
          }}
        >
          {priceLoad().text}
          <Show when={priceFailedCount()}>
            {(n) => (
              <>
                {priceLoad().text ? ' · ' : ''}
                {pricesFailedText(n())}{' '}
                <span class="list-failed-actions">
                  <Show when={!priceLoad().limited}>
                    <button
                      type="button"
                      class="btn--sm"
                      disabled={retryingPrices() || refreshingPrices()}
                      onClick={() => void retryFailedPrices()}
                    >
                      {retryingPrices() ? 'Retrying…' : 'Retry'}
                    </button>
                  </Show>
                  <button
                    type="button"
                    class="btn--sm"
                    aria-pressed={failedOnly('prices')}
                    onClick={() => setFailedOnly('prices', !failedOnly('prices'))}
                  >
                    Show only these
                  </button>
                </span>
              </>
            )}
          </Show>
        </div>
      </Show>
      {/* Outside the selection-gated block below on purpose — "Add"/"Remove" both clear the
          selection right after acting (Add explicitly; Remove via load()'s own reset), and the
          whole point of this message is to confirm what just happened *after* that clears. */}
      <div
        class="selection-status"
        classList={{ 'is-visible': !!selectionActionStatus() }}
        role="status"
        onMouseEnter={holdSelectionStatus}
        onMouseLeave={(e) => e.currentTarget.contains(document.activeElement) || resumeSelectionStatus()}
        onFocusIn={holdSelectionStatus}
        onFocusOut={(e) => e.currentTarget.matches(':hover') || resumeSelectionStatus()}
      >
        {selectionActionStatus()?.text}
        <Show when={selectionActionStatus()?.listId}>{(listId) => <A href={`/lists/${listId()}`}>Open list</A>}</Show>
      </div>
      {/* A shared link's layout has its own banner. */}
      <Show when={tableReady() && !viewLost() && !layout()?.viewingShared() && layout()}>
        {(l) => (
          <UnsavedChangesBanner
            name={layoutName()}
            changes={l().changes()}
            note={layoutNote()}
            savedElsewhere={l().savedElsewhere()}
            onSave={() => l().save()}
            onDiscard={() => switchLayout(l().discard)}
          />
        )}
      </Show>
      <Show when={viewAwaitsPrices()}>
        <p class="list-note" role="status">
          Prices are still loading: this view filters on them.
        </p>
      </Show>
      <Show when={arrivedFilterUnmatched()}>
        <p class="list-note" role="status">
          No game here arrived at the times this layout's Arrived filter picks: those dates were kept by a browser, or
          have been erased.{' '}
          <button type="button" class="btn--text" onClick={() => filterTable()?.filter.clearColumn('arrived')}>
            Clear the Arrived filter
          </button>
        </p>
      </Show>
      <Show when={viewId() && !activeView()}>
        <p class="list-note" role="status">
          {viewLost()
            ? 'This view was deleted elsewhere. Your unsaved changes are still on the table: New view keeps them.'
            : "This view isn't in this browser: it was deleted, or it was made in another one. Showing the whole list."}
        </p>
      </Show>
      <Show when={tableReady() && layout()?.viewingShared() && layout()}>
        {(l) => (
          <SharedViewBanner
            edited={l().sharedEdited()}
            hasOwn={l().hasOwn()}
            onKeep={() => l().keepShared()}
            onDiscard={() => switchLayout(l().discardShared)}
          />
        )}
      </Show>
      <Show when={emptyText()}>
        <p class="list-empty">{emptyText()}</p>
      </Show>
      <div ref={tableContainer} class="table-container" classList={{ 'table-container--empty': !!emptyText() }} />
      {/* The bundle's games with no Steam listing at all (a course, an asset pack, a shop-exclusive
          key) — there's nothing for the table to show about them (no rating/HLTB/price/ownership),
          but dropping them silently made the table look like the whole bundle. Collapsed by
          default, with the count in the summary, so nothing is hidden even when it's closed —
          which matters: for a bundle of courses these can be the *majority* of what you're buying. */}
      <Show when={offSteamGames().length > 0}>
        <div class="unresolved-games">
          <button
            type="button"
            class="btn--text btn--text-unresolved"
            aria-expanded={unresolvedOpen()}
            onClick={() => setUnresolvedOpen(!unresolvedOpen())}
          >
            <ChevronRight class="unresolved-chevron" /> {offSteamGames().length} more in{' '}
            {kind === 'game-pass' ? GAME_PASS_TITLE : 'this bundle'}, not on Steam
          </button>
          <Show when={unresolvedOpen()}>
            <ul class="unresolved-list">
              <For each={offSteamGames()}>
                {(game) => (
                  <li>
                    <a href={game.href} target="_blank" rel="noopener">
                      {game.title}
                    </a>
                    <Show when={game.type}>
                      <span class="unresolved-type">{game.type}</span>
                    </Show>
                  </li>
                )}
              </For>
            </ul>
          </Show>
        </div>
      </Show>
      {/* Last, and stuck to the bottom: appearing above the table shifted every row under the pointer. */}
      <Show when={selectedRows().length > 0}>
        <div ref={selectionBar} class="selection-toolbar">
          <span class="selection-count">{selectedRows().length} selected</span>
          <Show when={pickPlan()}>
            {(plan) => (
              <>
                <span class="selection-pick-cost">
                  <output class="selection-pick-total" aria-live="polite">
                    {formatWithEstimate(plan().cost, plan().currency, regionCurrency())}
                  </output>
                  <span class="selection-pick-detail">
                    {pickPlanDetail(bundleInfo()?.picks ?? [], selectedPickCount())}
                  </span>
                </span>
                <Show when={pickSaving(plan())}>
                  {(saving) => (
                    <span
                      class="selection-pick-savings"
                      classList={{ 'tone-bad': saving().overpays, 'tone-good': !saving().overpays }}
                      title={`vs ${formatMoney(saving().amount, plan().currency)} for the games new to you at their best deals`}
                    >
                      {saving().text}
                    </span>
                  )}
                </Show>
                <Show when={selectedNotNew().size}>
                  <span class="selection-pick-owned tone-owned">{notNewText()}</span>
                </Show>
                <Show when={fanaticalPicks()}>
                  {(picks) => (
                    <span class="selection-fanatical">
                      <a
                        class="btn btn-primary"
                        href={picks().url}
                        target="_blank"
                        rel="noopener"
                        title="Opens the bundle on Fanatical through IsThereAnyDeal's link; click the Add to Fanatical bookmark there to add these games"
                      >
                        Buy {selectedPickCount()} on Fanatical ↗
                      </a>
                      <a
                        class="selection-fanatical-bookmarklet"
                        href={FANATICAL_BOOKMARKLET}
                        title="Drag to your bookmarks bar once, then click it on the Fanatical page to add the selected games"
                        onClick={(e) => {
                          e.preventDefault();
                          showSelectionStatus(
                            'Drag "Add to Fanatical" to your bookmarks bar, then click it on the Fanatical page.',
                          );
                        }}
                      >
                        Add to Fanatical
                      </a>
                      <Show when={picks().byHand.length}>
                        <span class="selection-fanatical-by-hand" title={picks().byHand.join('\n')}>
                          {picks().byHand.length} to pick by hand
                        </span>
                      </Show>
                    </span>
                  )}
                </Show>
              </>
            )}
          </Show>
          <select value={addTarget()} aria-label="Add to list" onChange={(e) => setAddTarget(e.currentTarget.value)}>
            <option value="">Add to list…</option>
            <For each={manualLists().filter((l) => l.id !== userList()?.id)}>
              {(l) => <option value={l.id}>{l.name}</option>}
            </For>
            <option value={NEW_LIST_OPTION}>Create new list…</option>
          </select>
          <Show when={addTarget() === NEW_LIST_OPTION}>
            <input
              type="text"
              class="selection-new-list-name"
              placeholder="New list name"
              aria-label="New list name"
              value={newListName()}
              ref={(el) => queueMicrotask(() => el.focus())}
              onInput={(e) => setNewListName(e.currentTarget.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') void handleAddSelectedToList();
              }}
            />
          </Show>
          <button
            type="button"
            disabled={!addTarget() || (addTarget() === NEW_LIST_OPTION && !newListName().trim())}
            onClick={handleAddSelectedToList}
          >
            Add
          </button>
          <Show when={userList()?.kind === 'manual'}>
            <button type="button" onClick={handleRemoveSelectedFromList}>
              Remove from this list
            </button>
          </Show>
          <Show when={userList()?.kind === 'ranked'}>
            <button
              type="button"
              disabled={!selectedUnranked().length}
              title={
                selectedUnranked().length
                  ? 'Ask only about the selected games that are still unranked'
                  : 'All selected games are ranked or excluded — Re-rank them first'
              }
              onClick={handleCompareSelected}
            >
              Rank {selectedUnranked().length} selected
            </button>
            <button
              type="button"
              title="Ask about it again, starting from its current place"
              onClick={handleRerankSelected}
            >
              Re-rank
            </button>
            <button type="button" title="Leave out of the ranking" onClick={handleExcludeSelected}>
              Exclude
            </button>
          </Show>
          <button type="button" onClick={handleClearSelection}>
            Clear selection
          </button>
        </div>
      </Show>
    </div>
  );
}
