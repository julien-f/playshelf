// The panel's open game and everything the panel fetches for it, a resource each keyed on that game, plus ↻'s state.
// Fetching and caching is panelData.ts; this is the reactive wiring.
import { createMemo, createResource, createRoot, createSignal } from 'solid-js';
import { accountDisplayLabel, getEffectiveCurrentAccount } from './accountsStore.ts';
import { getMyOwnershipStatus, getOwnersFor, myOwnershipVersion, peekMemberNames } from './myOwnership.ts';
import type { OwnershipStatus } from './myOwnership.ts';
import {
  achievementsAccountKey,
  fetchAchievements,
  fetchCritics,
  fetchDlc,
  fetchNews,
  fetchOffers,
  fetchPrice,
} from './panelData.ts';
import type {
  DlcEntry,
  PanelAchievements,
  PanelCritics,
  PanelDlc,
  PanelNews,
  PanelOffers,
  PanelPrice,
} from './panelData.ts';
import { isPanelCardOpen } from './panelOpenCards.ts';
import type { OwnerPlayer } from './panelSummaries.ts';
import { listPriced } from './priceLoading.ts';
import { currentRegion } from './region.ts';
import type { ReadonlyGame } from './types.ts';

export const [panelGame, setPanelGame] = createSignal<ReadonlyGame | null>(null);
const [refreshingAppid, setRefreshingAppid] = createSignal<number | null>(null);
export const panelRefreshing = () => refreshingAppid() !== null;

export interface RouteOwners {
  // The route's own owners for a game (a comparison's players), over the current account's.
  getOwners: (appid: number) => OwnerPlayer[] | null;
  hasOwners: () => boolean; // known from the route's list before its owners load, so the Owned by tile never appears late
}

let routeOwners: RouteOwners;
export function setRouteOwners(source: RouteOwners): void {
  routeOwners = source;
}

// Synchronous, so the Owned by tile never appears late (a cold comparison's players resolve later).
export const hasOwnerSource = () => routeOwners.hasOwners() || currentMembers().length > 0;

// The current account's members as Owned by's players, each owning the game or not; null when its library didn't answer.
async function accountOwnerPlayers(appid: number): Promise<OwnerPlayer[] | null> {
  const owners = await getOwnersFor(appid);
  const account = getEffectiveCurrentAccount();
  if (!owners || !account) return owners && [];
  if (account.members.length === 1) return [{ label: accountDisplayLabel(account), owners }];
  const names = peekMemberNames();
  return (names.length ? names : account.members).map((label) => ({
    label,
    owners: owners.filter((o) => o.name === label),
  }));
}

// Bumped by a route whose `getOwners` answer changed (a comparison resolved, or was left).
const [ownersRev, setOwnersRev] = createSignal(0);
export function notifyOwnersChanged(): void {
  setOwnersRev((n) => n + 1);
}

// The account the panel answers for; reactive, so switching accounts re-keys the account-specific resources below.
export function currentMembers(): string[] {
  return getEffectiveCurrentAccount()?.members ?? [];
}

// What retryPrice passes its refetch: unforced, but past the session's cached failure.
const PRICE_RETRY = 'retry';
// The DLC card resolves this many entries at a time (see panelData.ts's fetchDlc).
export const DLC_PAGE = 20;

// In a root never disposed: the panel is a singleton whose data outlives every render of it. Each source is a
// primitive, since `createResource` compares it with `===`: an object would refetch whenever it recomputed.
export const panelResources = createRoot(() => {
  const openAppid = createMemo(() => panelGame()?.appid ?? null);
  // Shared by the three account-specific resources — achievementsAccountKey is just "sort the
  // member ids and join them", which is as much the right cache key for owners/ownership as it
  // is for achievements.
  const appidAndAccount = createMemo(() => {
    const appid = openAppid();
    return appid == null ? null : `${appid}:${achievementsAccountKey(currentMembers())}`;
  });

  // A plain `refetch()` from the refresh button is always a forced one; the source-driven initial
  // load passes `refetching: false`. That's the only distinction any of these fetchers needs.
  const isForced = (info: { refetching: boolean | unknown }) => info.refetching !== false;

  const [news, { refetch: refetchNews }] = createResource<PanelNews, number>(openAppid, (appid, info) => {
    // A cached value comes back synchronously, so reopening a game paints its real News card
    // instead of flashing the loading skeleton at it again.
    return fetchNews(appid, { refresh: isForced(info), settled: () => openAppid() === appid });
  });

  const [critics, { refetch: refetchCritics }] = createResource<PanelCritics, number>(openAppid, (appid, info) =>
    fetchCritics(appid, { refresh: isForced(info), settled: () => openAppid() === appid }),
  );

  const [achievements, { refetch: refetchAchievements }] = createResource<PanelAchievements, string>(
    appidAndAccount,
    (key, info) => {
      // Read off the current game rather than packed into the source key: the key only has to
      // change when the *identity* of what's being fetched changes (this appid, this account), and
      // a resource fetcher runs untracked, so reading the game here subscribes to nothing.
      const g = panelGame();
      if (!g) return null;
      return fetchAchievements(g.appid, currentMembers(), {
        refresh: isForced(info),
        settled: () => appidAndAccount() === key,
        achievementCount: g.details?.meta?.achievementCount,
      });
    },
  );

  // Both of these are free in practice — myOwnership.ts already holds the current account's
  // owned/wishlist sets (and per-member playtimes) from one fetch shared with the ✓/♥ markers on
  // every table row, so these await a resolved promise rather than making a request.
  // A ↻ of the account anywhere moves myOwnershipVersion, so an open panel follows it.
  const ownershipKey = createMemo(() => {
    const key = appidAndAccount();
    return key == null ? null : `${key}:${myOwnershipVersion()}`;
  });
  const ownersKey = createMemo(() => {
    const key = ownershipKey();
    return key == null ? null : `${key}:${ownersRev()}`;
  });
  // undefined (Owned by loading) while the route's own owners haven't resolved: never the account's in their place.
  const [owners] = createResource<OwnerPlayer[] | null | undefined, string>(ownersKey, () => {
    const appid = openAppid();
    if (appid == null) return [];
    return routeOwners.getOwners(appid) ?? (routeOwners.hasOwners() ? undefined : accountOwnerPlayers(appid));
  });

  const [ownership] = createResource<OwnershipStatus | null, string>(ownershipKey, () => {
    const appid = openAppid();
    return appid == null ? null : getMyOwnershipStatus(appid);
  });

  // Only for a game whose price nothing else has already loaded: a wishlist/bundle list batches
  // every row's prices in one call, and those rows carry the result in their own price fields
  // (which is what `listPriced` detects) for the table's price columns to render
  // — the panel reads those directly instead of duplicating the request. Checked as the resource
  // *source*, so a row that gets priced by its list later simply stops being a candidate.
  const priceSource = createMemo(() => {
    const g = panelGame();
    if (!g || listPriced(g)) return null;
    return `${g.appid}:${currentRegion()}`;
  });

  const [price, { refetch: refetchPrice }] = createResource<PanelPrice, string>(priceSource, (key, info) => {
    const [appid, region] = key.split(':');
    const retry = info.refetching === PRICE_RETRY;
    return fetchPrice(Number(appid), region, {
      refresh: isForced(info) && !retry,
      retry,
      settled: () => priceSource() === key,
    });
  });

  const offersSource = createMemo(() => (openAppid() == null ? null : `${openAppid()}:${currentRegion()}`));
  const [offers, { refetch: refetchOffers }] = createResource<PanelOffers, string>(offersSource, (key, info) => {
    const [appid, region] = key.split(':');
    return fetchOffers(Number(appid), region, { refresh: isForced(info), settled: () => offersSource() === key });
  });

  // DLC's fetch waits for its card to be open (part of the source), the same for every game.
  // `shown` is how many entries the card asks for: DLC_PAGE, plus DLC_PAGE per "Show more".
  const [dlcMore, setDlcMore] = createSignal<{ appid: number; shown: number } | null>(null);
  // The number shown rides along as an `appid:shown` string, so "Show more" re-runs the fetch.
  const dlcShown = (): number => {
    const g = panelGame();
    const ids = g?.details?.meta?.dlc;
    if (!g || !ids?.length || !isPanelCardOpen('dlc')) return 0;
    const more = dlcMore();
    return Math.min(ids.length, more?.appid === g.appid ? more.shown : DLC_PAGE);
  };
  const dlcSource = createMemo(() => (dlcShown() ? `${panelGame()!.appid}:${dlcShown()}` : null));

  // The in-progress list, streamed in one entry at a time (see fetchDlc's `onPartial`) — a
  // resource is one value per fetch, so the partial state is its own signal alongside it rather
  // than something forced through `mutate`. Tagged with the appid it belongs to, so a partial
  // list can never be shown under a different game.
  const [dlcPartial, setDlcPartial] = createSignal<{ appid: number; entries: (DlcEntry | undefined)[] } | null>(null);

  const [dlc] = createResource<PanelDlc, string>(dlcSource, (key) => {
    const [appid, shown] = key.split(':').map(Number);
    const ids = (panelGame()?.details?.meta?.dlc ?? []).slice(0, shown);
    return fetchDlc(ids, {
      onPartial: (entries) => setDlcPartial({ appid, entries }),
      settled: () => dlcSource() === key,
    });
  });
  const showMoreDlc = (appid: number) => setDlcMore({ appid, shown: dlcShown() + DLC_PAGE });

  return {
    news,
    refetchNews,
    critics,
    refetchCritics,
    achievements,
    refetchAchievements,
    owners,
    ownership,
    price,
    refetchPrice,
    retryPrice: () => void refetchPrice(PRICE_RETRY), // a bare refetch() forces (isForced)
    offers,
    refetchOffers,
    dlc,
    dlcPartial,
    dlcShown,
    showMoreDlc,
  };
});

// While ↻ runs, a resource keeps the value shown; another game's load (the same resource, re-keyed) shows none,
// also when ↻ is still running for the game left.
export function shownValue<T>(r: { loading: boolean; latest: T }): T | undefined {
  const refreshingThis = panelRefreshing() && refreshingAppid() === panelGame()?.appid;
  return r.loading && !refreshingThis ? undefined : r.latest;
}

// ↻: re-fetches the open game's details (`refreshDetails`, the route's) and what the panel fetched for itself,
// past every cache. DLC isn't refetched: forcing every one of a game's DLC would cost one store lookup each.
export async function refreshPanel(refreshDetails: (game: ReadonlyGame) => void): Promise<void> {
  const game = panelGame();
  if (!game || panelRefreshing()) return;
  setRefreshingAppid(game.appid);
  try {
    await Promise.all([
      refreshDetails(game),
      panelResources.refetchNews(),
      panelResources.refetchCritics(),
      panelResources.refetchPrice(), // a no-op for a game its list already priced: its source is null
      panelResources.refetchOffers(),
      panelResources.refetchAchievements(),
    ]);
  } finally {
    setRefreshingAppid(null);
  }
}
