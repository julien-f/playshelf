// Loads a list of each kind for ListRoute.tsx: async functions returning the rows and what came with them, holding no
// signal. What's known before the rows (title, account, formula) is reported on the way.
import { ApiError, DETAIL_SOURCES, fmtLastPlayed, hoursFromMinutes, NO_DETAILS, oldestFetchedAt } from './utils.ts';
import { type ListKind } from './tableViewKeys.ts';
import { isComparison, listPlayers } from './playerKeys.ts';
import { membershipKey } from './membershipColumn.ts';
import {
  getEffectiveCurrentAccount,
  accountDisplayLabel,
  getMyAccount,
  followAccount,
  keepAccountForLists,
  refreshAccountInfo,
} from './accountsStore.ts';
import { arrivedFieldsOf } from './arrivals.ts';
import { getAccountOverrideState, accountOverrideStatusText } from './accountOverride.ts';
import {
  accountInfoFrom,
  accountSlotFrom,
  fetchAccountOverview,
  fetchAccountWishlist,
  membersFromAccountId,
  type AccountPlayer,
  type GameOwner,
} from './accountData.ts';
import { settleEarlyList } from './earlyList.ts';
import { loadRecentGames, lookedUpValue } from './recentGames.ts';
import { notedGames } from './gameNotes.ts';
import { fetchBundleById, loadErrorText, resolveBundleGames, type ResolvedGame } from './bundleData.ts';
import {
  bundlePricingModel,
  bundleTierSummary,
  pickTiers,
  pickRate,
  bundlePackages,
  type BundlePricingModel,
  type BundleTierSummary,
  type PickTier,
} from './bundleRows.ts';
import { currentRegion, regionCurrency } from './region.ts';
import {
  describeSources,
  createDefaultNaming,
  listDisplayName,
  OP_SYMBOLS,
  type RefDescription,
  type ListNaming,
} from './listLabels.ts';
import { decodeListFormula, inMemoryDynamicList } from './listShare.ts';
import type { AccountSlot, Game, GameList } from './types.ts';
import { getList, getRanking } from './listsStore.ts';
import { ranks } from './ranking.ts';
import { accountSearches, resolveListWithSources, flattenCombineResult, createDefaultFetchers } from './listResolve.ts';
import { type MembershipGroup } from './combine.ts';
import { creatorTitle, fetchCreatorGames, type CreatorRole } from './creatorData.ts';
import { searchesPerMinute } from './searchLimit.ts';
import { fetchGamePass, GAME_PASS_TITLE, xboxStoreUrl } from './gamePassData.ts';

// A bundle's games' Tier Price fields by appid; with `picks`, pick-and-mix starts at the entry rate (see the effect by pickPlan).
function bundleTierFields(
  resolved: ResolvedGame[],
  picks: PickTier[],
): Map<
  number,
  Pick<Game, 'tierPrice' | 'tierCurrency' | 'tierPerGame' | 'tierPriceMax' | 'bundlePackage' | 'addon' | 'tierIndex'>
> {
  const entryRate = pickRate(picks, 0);
  const packages = bundlePackages(resolved);
  return new Map(
    resolved.map((g) => [
      g.appid,
      {
        tierPrice: g.tierPrice ?? (entryRate ? entryRate.amount : null),
        tierCurrency: g.tierPrice == null && entryRate ? entryRate.currency : g.tierCurrency,
        tierPerGame: g.tierPrice == null && !!entryRate,
        tierPriceMax: g.tierPriceMax,
        bundlePackage: packages.get(g.appid) ?? null,
        addon: g.addon,
        tierIndex: g.tierIndex,
      },
    ]),
  );
}

export interface BundleInfo {
  details: string | null; // ITAD's own page
  url: string | null; // the shop link, as ITAD returned it (docs/dev/bundles-and-prices.md says why)
  fanaticalNames: Record<string, string> | null; // gid -> Fanatical's name, pick-and-mix only
  shop: string | null;
  publish: string | null;
  expiry: string | null;
  note: string | null;
  itadCount: number | null; // ITAD's own game count, not the table's row count
  tiers: BundleTierSummary[];
  model: BundlePricingModel;
  picks: PickTier[]; // Fanatical pick-and-mix tiers, when known
  fetchedAt: number | null;
}

// Which list this is, set as soon as known, before its games are in. Names here and in LoadedList are getters where they
// come from the stores, so that a renamed account's reaches the screen without a load.
export interface ListIdentity {
  title: string; // the hero's and the document's; empty: no hero
  dead?: 'list' | 'bundle'; // a link to a list this browser doesn't have, or a bundle the server can't find
  account?: AccountSlot; // Owned and Wishlist
  needsAccount?: boolean; // Owned and Wishlist with no account at all
  list?: GameList; // a saved list, or a shared formula's in-memory one
  nested?: Map<string, GameList>; // a shared formula's own nested formulas, as synthetic lists
  bundle?: BundleInfo;
}

export interface ListPlayer {
  id: string;
  label: string;
  avatarUrl?: string; // a Family's: its first member's
  account?: AccountSlot; // unset for one whose Owned didn't answer
  family: boolean;
  owners: Map<number, GameOwner[]>;
}

interface ListSource {
  key: string; // combine.ts's, which a membership group's own keys map back to
  appids: ReadonlySet<number>;
  desc: RefDescription;
  groupName: string; // a player's Owned source is named as the player
  leftOut?: number; // a bundle's or PC Game Pass's games with no Steam listing, which no list can hold
  capped?: number; // a developer/publisher source holding only Steam's first page: its total
}

// What a load produced beside its rows, replaced whole when the next one lands.
export interface LoadedList {
  fetchedAt?: number | null; // null: fetched fresh; undefined: no server-cached data. The oldest source's.
  accountsFetchedAt?: number | null; // the oldest library's or wishlist's
  players?: ListPlayer[]; // in the formula's order (listTable.ts' traits)
  sources?: ListSource[];
  groups?: MembershipGroup[];
  tiered?: boolean; // rows carry a bundle source's Tier Price
  sourceBundles?: { id: string; title: string }[]; // for a link back to each
  bundleGames?: ResolvedGame[]; // a bundle's games on Steam
  notOnSteam?: { title: string; href: string; type?: string }[];
  failed?: number; // games whose Steam lookup errored: neither listed nor "not on Steam"
  creator?: { total: number; capped: boolean };
  arrivals?: boolean; // the server dates its games' arrival
  newSource?: string; // where its New count reads from (arrivals.ts)
}

export interface LoadRun {
  refresh: boolean;
  isStale: () => boolean; // a newer load took over: identify and setStatus then do nothing
  identify: (identity: ListIdentity) => void;
  setStatus: (text: string, isPrivate?: boolean) => void; // isPrivate: with SteamPrivacyLink
}

// null: nothing to show, which the identity or the status says. A failure throws (loadFailureText).
export type LoadResult = { rows: Game[]; list: LoadedList } | null;

const placeholder = (appid: number): Game => ({ appid, name: '', loading: true, details: null });

export function loadFailureText(kind: ListKind, err: unknown): string {
  const { message } = err as Error;
  if (kind === 'creator') return `Steam's store search didn't answer (${message}). Click Updated to retry.`;
  if (kind === 'game-pass')
    return err instanceof ApiError && err.status === 503
      ? "PC Game Pass isn't available on this instance: it isn't connected to IsThereAnyDeal."
      : `The PC Game Pass catalog didn't answer (${message}). Click Updated to retry.`;
  return loadErrorText(err);
}

// A shared formula's nested ones read as an unnamed stored list does, parenthesized.
function sharedNaming(nested: Map<string, GameList>): ListNaming {
  const base = createDefaultNaming();
  const naming: ListNaming = {
    ...base,
    list: (id) => {
      const list = nested.get(id);
      return list ? { name: `(${listDisplayName(list, naming)})`, deleted: false } : base.list(id);
    },
  };
  return naming;
}

// A saved list's account may be stored nowhere (saved before its players were kept, from a shared
// link, a `?u=` one, or dropped by another device's sync): store it, else refresh its name.
function nameListAccount(accountId: string, players: AccountPlayer[]): void {
  if (!keepAccountForLists(accountSlotFrom(players, membersFromAccountId(accountId))))
    refreshAccountInfo(accountId, accountInfoFrom(players));
}

// A saved or shared list's games, with what its sources reported on the way. `compared`: a comparison's
// sources are all players' Owned lists, so each reads "Alice", not "Alice — Owned" over and over.
async function resolveFormula(
  { refresh }: LoadRun,
  list: GameList,
  opts: {
    naming: ListNaming;
    get: (id: string) => GameList | undefined;
    compared?: boolean;
    onPlayers?: (accountId: string, players: AccountPlayer[]) => void;
  },
): Promise<{ rows: Game[]; list: LoadedList }> {
  let fetchedAt: number | undefined;
  let accountsFetchedAt: number | undefined;
  const owners = new Map<string, Map<number, GameOwner[]>>();
  const members = new Map<string, AccountPlayer[]>();
  const tiers: ReturnType<typeof bundleTierFields> = new Map();
  const sourceBundles = new Map<string, string>();
  // By source key, as listResolve.ts makes them.
  const leftOut = new Map<string, number>();
  const capped = new Map<string, number>();
  const { result, sources } = await resolveListWithSources(list, {
    ...createDefaultFetchers({
      refresh,
      onFetchedAt: (at) => (fetchedAt = oldestFetchedAt(fetchedAt, at)),
      onAccountFetchedAt: (at) => (accountsFetchedAt = oldestFetchedAt(accountsFetchedAt, at)),
      onOwners: (byAppid, accountId) => owners.set(accountId, byAppid),
      onPlayers: (accountId, named) => {
        members.set(accountId, named);
        opts.onPlayers?.(accountId, named);
      },
      onBundleGames: (bundleId, bundle, games) => {
        sourceBundles.set(bundleId, bundle.title);
        // No picks: a pick-and-mix rate hangs on a pick count only the bundle page's selection gives.
        for (const [appid, f] of bundleTierFields(games, [])) if (!tiers.has(appid)) tiers.set(appid, f);
      },
      onBundleLeftOut: (bundleId, n) => leftOut.set(`bundle:${bundleId}`, n),
      onGamePassLeftOut: (n) => leftOut.set('game-pass', n),
      onCreatorCapped: (role, name, total) => capped.set(`${role}:${name}`, total),
    }),
    getList: opts.get,
  });

  const players = listPlayers(list).map((id): ListPlayer => {
    const named = members.get(id);
    const account = named && accountSlotFrom(named, membersFromAccountId(id));
    const followed = account && followAccount(account);
    return {
      id,
      get label() {
        return followed ? accountDisplayLabel(followed()) : (opts.naming.account(id)?.label ?? id);
      },
      account,
      get avatarUrl() {
        const now = followed?.();
        return now?.avatarUrl ?? now?.members.map((m) => now.memberAvatars?.[m]).find(Boolean);
      },
      family: membersFromAccountId(id).length > 1,
      owners: owners.get(id) ?? new Map(),
    };
  });

  const ranked = list.kind === 'ranked';
  const appids = flattenCombineResult(result);
  const rankOf = ranked ? ranks(getRanking(list.id), appids) : null;
  const groups = Array.isArray(result) ? result : undefined;
  const groupOf = new Map(groups?.flatMap((g) => g.appids.map((appid) => [appid, membershipKey(g)] as const)));
  return {
    rows: [...appids].map((appid) => ({
      ...placeholder(appid),
      ...(rankOf ? { rank: rankOf.get(appid) ?? null } : tiers.get(appid)),
      ...(groups && { membership: groupOf.get(appid) }),
    })),
    list: {
      fetchedAt,
      accountsFetchedAt,
      players,
      sources: sources.map((source, i) => {
        const ref = list.sources?.[i];
        const player = ref?.kind === 'account-owned' ? players.find((p) => p.id === ref.accountId) : undefined;
        const describe = () => describeSources(list, opts.naming)[i];
        return {
          ...source,
          get desc() {
            const desc = describe();
            return opts.compared && player ? { ...desc, label: player.label } : desc;
          },
          get groupName() {
            return player?.label ?? describe().label;
          },
          leftOut: leftOut.get(source.key),
          capped: capped.get(source.key),
        };
      }),
      groups,
      tiered: !ranked && [...appids].some((appid) => tiers.has(appid)),
      sourceBundles: [...sourceBundles].map(([id, title]) => ({ id, title })),
    },
  };
}

export async function loadSavedList(run: LoadRun, listId: string): Promise<LoadResult> {
  const list = getList(listId);
  if (!list) {
    // Also what a /lists/<id> link from someone else's browser lands on.
    run.identify({ title: '', dead: 'list' });
    return null;
  }
  const naming = createDefaultNaming();
  run.identify({
    get title() {
      return listDisplayName(list, naming);
    },
    list,
  });
  run.setStatus('Resolving list…');
  return resolveFormula(run, list, { naming, get: getList, onPlayers: nameListAccount });
}

// `formula`: another dynamic list's, straight from ?f= (listShare.ts).
export async function loadSharedList(run: LoadRun, formula: string): Promise<LoadResult> {
  const decoded = decodeListFormula(formula);
  if (!decoded) {
    run.setStatus("This link isn't a valid shared list.");
    return null;
  }
  const nested = decoded.synthetic;
  const list = inMemoryDynamicList(decoded.op, decoded.sources);
  const naming = sharedNaming(nested);
  const compared = isComparison(decoded.sources);
  const get = (id: string) => nested.get(id) ?? getList(id);
  const searches = accountSearches(list, get);
  const tooMany = searches > searchesPerMinute();
  if (tooMany && !compared) {
    run.setStatus(
      `This link combines ${searches} Owned and Wishlist lists, but only ${searchesPerMinute()} can be loaded per minute. Ask for a link that combines fewer.`,
    );
    return null;
  }
  // A comparison is titled by its players ("Alice vs. Bob"), by id until known here; a Subtract isn't symmetrical.
  const identify = (players: ListPlayer[] = []) => {
    const named = (id: string) => players.find((p) => p.id === id)?.label ?? naming.account(id)?.label ?? id;
    const versus = list.op === 'subtract' ? ` ${OP_SYMBOLS.subtract} ` : ' vs. ';
    run.identify({
      get title() {
        return compared ? listPlayers(list).map(named).join(versus) : listDisplayName(list, naming);
      },
      list,
      nested,
    });
  };
  if (!(compared && run.refresh)) identify(); // a refresh keeps the title naming its players
  if (tooMany) throw new Error('Too many players'); // CompareRoute.tsx says so, over its form
  run.setStatus(compared ? 'Comparing libraries…' : 'Resolving shared list…');
  const result = await resolveFormula(run, list, { naming, get, compared });
  if (compared) identify(result.list.players);
  return result;
}

export async function loadRecentList(run: LoadRun): Promise<LoadResult> {
  run.identify({ title: 'Recently Looked Up' });
  return {
    // A game looked up by appid or store URL has no name yet: left empty, so its details can fill it in.
    rows: loadRecentGames().map((g) => ({
      ...placeholder(g.appid),
      lookedUp: lookedUpValue(g),
      name: g.name,
      capsule: g.tinyImage || undefined,
    })),
    list: {},
  };
}

export async function loadNotesList(run: LoadRun): Promise<LoadResult> {
  run.identify({ title: 'Games with notes' });
  return {
    // Listed before their details: the note and its game's name are already here.
    rows: notedGames().map(({ appid, name, updatedAt }) => ({
      ...placeholder(appid),
      notedAt: new Date(updatedAt).toISOString(),
      ...(name && { name, loading: false, details: { ...NO_DETAILS }, pendingSources: [...DETAIL_SOURCES] }),
    })),
    list: {},
  };
}

export async function loadCreatorList(run: LoadRun, role: CreatorRole, name: string): Promise<LoadResult> {
  run.identify({ title: creatorTitle(role, name) });
  if (!name) {
    run.setStatus('This link names no developer or publisher.');
    return null;
  }
  run.setStatus(`Searching Steam for games by ${name}…`);
  const { appids, total, capped, fetchedAt } = await fetchCreatorGames(role, name, { refresh: run.refresh });
  return { rows: appids.map(placeholder), list: { fetchedAt, creator: { total, capped } } };
}

export async function loadGamePassList(run: LoadRun): Promise<LoadResult> {
  run.identify({ title: GAME_PASS_TITLE });
  run.setStatus('Reading the PC Game Pass catalog…');
  const region = currentRegion();
  const data = await fetchGamePass(region, { refresh: run.refresh });
  const arrivedFields = arrivedFieldsOf(data.arrivals);
  return {
    rows: data.appids.map((appid) => ({ ...placeholder(appid), ...arrivedFields(appid) })),
    list: {
      fetchedAt: data.fetchedAt,
      notOnSteam: data.notOnSteam.map((g) => ({ title: g.title ?? g.id, href: xboxStoreUrl(g.id) })),
      failed: data.failed,
      arrivals: !!data.arrivals,
      newSource: data.arrivals && `game-pass:${region}`,
    },
  };
}

// `from`: the /bundles page its link came from, where the server looks first.
export async function loadBundleList(run: LoadRun, bundleId: number, from: string | null): Promise<LoadResult> {
  run.setStatus('Resolving games to Steam…');
  const { bundle, fetchedAt } = await fetchBundleById(bundleId, { country: currentRegion(), from });
  if (run.isStale()) return null; // spares its games' lookup
  const picks = pickTiers(bundle.pickAndMix, regionCurrency());
  const tiers = bundleTierSummary(bundle, regionCurrency());
  run.identify({
    title: bundle.title,
    bundle: {
      details: bundle.details,
      url: bundle.url,
      fanaticalNames: bundle.pickAndMixNames ?? null,
      shop: bundle.page?.name || null,
      publish: bundle.publish,
      expiry: bundle.expiry,
      note: bundle.note,
      itadCount: bundle.counts?.games ?? null,
      tiers,
      model: bundlePricingModel(tiers),
      picks,
      fetchedAt,
    },
  });
  const { resolved, unresolved, failed } = await resolveBundleGames(bundle);
  if (!resolved.length)
    run.setStatus(failed.length ? '' : 'No games in this bundle could be matched to a Steam listing.');
  const fields = bundleTierFields(resolved, picks);
  return {
    rows: resolved.map((g) => {
      const tier = fields.get(g.appid)!;
      // A package's rows share ITAD's package title; each takes its own Steam name instead.
      return { ...placeholder(g.appid), name: tier.bundlePackage ? '' : g.title, ...tier };
    }),
    list: {
      bundleGames: resolved,
      notOnSteam: unresolved.map((g) => ({
        title: g.title,
        href: `https://isthereanydeal.com/game/${g.slug}/info/`,
        type: g.type,
      })),
      failed: failed.length,
    },
  };
}

export async function loadAccountList(run: LoadRun, kind: 'owned' | 'wishlist'): Promise<LoadResult> {
  // A `?u=` link is authoritative: while it resolves, or once it failed, the stored account isn't loaded in its
  // place, which would show someone else's library under a URL naming a specific account.
  const override = getAccountOverrideState();
  const linkPending = override.state === 'resolving' || override.state === 'error';
  const account = linkPending ? null : getEffectiveCurrentAccount();
  if (!account) {
    const overrideText = accountOverrideStatusText(override);
    run.identify({ title: kind === 'wishlist' ? 'Wishlist' : 'Owned', needsAccount: !overrideText });
    run.setStatus(overrideText ?? '', override.isPrivate);
    return null;
  }
  const followed = followAccount(account);
  run.identify({
    get title() {
      return `${accountDisplayLabel(followed())}'s ${kind === 'wishlist' ? 'Wishlist' : 'Owned games'}`;
    },
    get account() {
      return followed();
    },
  });
  run.setStatus(kind === 'wishlist' ? 'Fetching wishlist…' : 'Fetching library…');
  const { refresh } = run;
  await settleEarlyList(kind, account.id);
  if (kind === 'owned') {
    const { games, fetchedAt, arrivals } = await fetchAccountOverview(account.members, { refresh });
    const arrivedFields = arrivedFieldsOf(arrivals);
    return {
      rows: games.map((g) => ({
        ...placeholder(g.appid),
        ...arrivedFields(g.appid),
        name: g.name,
        playtime: hoursFromMinutes(g.playtimeMinutes),
        lastPlayed: fmtLastPlayed(g.lastPlayedUnix),
      })),
      list: {
        fetchedAt,
        accountsFetchedAt: fetchedAt,
        arrivals: !!arrivals,
        newSource: arrivals && `account-owned:${account.id}`,
      },
    };
  }
  const { items, fetchedAt } = await fetchAccountWishlist(account.members, { refresh });
  // A friend's Wishlist counts New from Steam's Added dates: the ★ account's own would list what you just added.
  const countsNew = items.length > 0 && account.id !== getMyAccount()?.id;
  return {
    rows: items.map(({ appid, priority, dateAdded }) => ({ ...placeholder(appid), priority, dateAdded })),
    list: {
      fetchedAt,
      accountsFetchedAt: fetchedAt,
      newSource: countsNew ? `account-wishlist:${account.id}` : undefined,
    },
  };
}
