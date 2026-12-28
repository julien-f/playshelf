// Shapes one raw ITAD bundle-list item (GET /bundles/v1, via this app's own GET /api/bundles)
// into the flat row BundlesBrowseRoute.tsx's table sorts/filters/groups over. Its own module
// rather than a few functions inside that route specifically so it's importable from a Node unit
// test — the route is a .tsx, and Node's type stripping doesn't transform JSX.
//
// Flattened at fetch time rather than read through per-column `value()` accessors so every column
// operates on a plain scalar (`row.shop`, not `row.page?.name`), which is also what the table's
// own filter checklists/group keys are built from.

import { compareByOrder, formatMoney } from './utils.ts';
import { parseIsoDate } from './dateTime.ts';
import { convert, formatWithEstimate } from './currency.ts';
import type { PriceAmount } from './types.ts';
import { ownStatus } from './gameStatuses.ts';
import type { OwnershipStatus } from './myOwnership.ts';
import { flattenBundleGames } from './bundleData.ts';

// ITAD-hosted artwork for one game, as the bundle list itself returns it — `boxart` (300×450
// portrait) plus banners at 145/300/400/600 wide. Only `banner145` (145×55, ~7KB) is used: it's
// almost exactly the aspect of the game tables' own capsule thumbnails, so a strip of them reads
// as a bundle "cover" without growing the row. Every asset is optional — an entry ITAD has no
// artwork for (typically a non-game item: a course, a soundtrack) carries an empty object.
interface GameAssets {
  boxart?: string;
  banner145?: string;
  banner300?: string;
  banner400?: string;
  banner600?: string;
}

export interface BundleListGame {
  id: string;
  slug: string;
  title: string;
  type: string;
  assets?: GameAssets | null;
}

export interface BundleListTier {
  price: PriceAmount | null;
  games?: BundleListGame[] | null;
  addon?: boolean | null;
}

// Only the fields actually read — the real response carries more (url, details, note, isMature, …);
// opening a bundle re-fetches it in full via /lists/bundle/:bundleId (bundleData.ts's fetchBundleById).
export interface BundleListItem {
  id: number;
  title: string;
  page: { name?: string } | null;
  counts: { games?: number } | null;
  publish: string | null;
  expiry: string | null;
  tiers: BundleListTier[];
  pickAndMix?: PickAndMixTier[] | null;
}

// Fanatical's quantity tiers for a "Build your own" bundle ITAD prices as null — added by
// server.js from lib/fanatical.js: "pick any `quantity` games for `prices[currency]`".
export interface PickAndMixTier {
  quantity: number;
  prices: Record<string, number>;
}

export interface PickTier {
  quantity: number;
  price: PriceAmount;
}

// In `currency` when Fanatical prices every tier in it, else USD — the same fallback ITAD's own
// USD-only shops land on.
export function pickTiers(raw: PickAndMixTier[] | null | undefined, currency: string): PickTier[] {
  if (!raw?.length) return [];
  const cur = [currency, 'USD'].find((c) => raw.every((t) => typeof t.prices[c] === 'number'));
  return cur ? raw.map((t) => ({ quantity: t.quantity, price: { amount: t.prices[cur], currency: cur } })) : [];
}

export interface PickPlan {
  cost: number;
  currency: string;
  // The tier whose per-game rate is charged.
  tier: PickTier;
  // Picks paid for beyond the selection: rounding up to a tier can beat the rate below it.
  spare: number;
}

function planAt(tier: PickTier, n: number): PickPlan {
  const taken = Math.max(n, tier.quantity);
  const cost = Math.round((taken * Math.round(tier.price.amount * 100)) / tier.quantity) / 100;
  return { cost, currency: tier.price.currency, tier, spare: taken - n };
}

// What Fanatical charges for exactly `n` picks: each at the per-game rate of the largest tier
// reached (6 games at "5 for €5.99" = 6 × €1.198); below the smallest tier, that tier is the minimum.
export function selectionPicks(tiers: PickTier[], n: number): PickPlan | null {
  if (!tiers.length || n <= 0) return null;
  const sorted = [...tiers].sort((a, b) => a.quantity - b.quantity);
  return planAt(sorted.findLast((t) => t.quantity <= n) ?? sorted[0], n);
}

// The cheapest way to take `n` picks: the selection's own price, or a larger tier's with its
// unused picks free. On a cost tie, more picks win.
export function cheapestPicks(tiers: PickTier[], n: number): PickPlan | null {
  if (!tiers.length || n <= 0) return null;
  const sorted = [...tiers].sort((a, b) => a.quantity - b.quantity);
  let plan: PickPlan | null = null;
  sorted.forEach((tier, i) => {
    const next = planAt(tier, n);
    if (sorted[i + 1]?.quantity <= n + next.spare) return; // the larger tier's rate applies there
    if (!plan || next.cost < plan.cost || (next.cost === plan.cost && next.spare > plan.spare)) plan = next;
  });
  return plan;
}

// The lowest per-game rate any quantity tier reaches.
export function bestPickRate(tiers: PickTier[]): PriceAmount | null {
  return tiers.reduce<PriceAmount | null>((best, t) => {
    const amount = t.price.amount / t.quantity;
    return best && best.amount <= amount ? best : { amount, currency: t.price.currency };
  }, null);
}

// The per-game rate `n` picks are charged at; the smallest tier's for none.
export function pickRate(tiers: PickTier[], n: number): PriceAmount | null {
  const plan = selectionPicks(tiers, Math.max(n, 1));
  return plan && { amount: plan.tier.price.amount / plan.tier.quantity, currency: plan.currency };
}

// The line under the selection toolbar's cost: "7 picks · €1.20/game", "2 picks · 3-game tier ·
// 1 more free" below the smallest tier, plus "1 more: €9.99 in all" when a larger tier costs less.
export function pickPlanDetail(tiers: PickTier[], picks: number): string {
  const plan = selectionPicks(tiers, picks);
  if (!plan) return '';
  const how =
    picks + plan.spare === plan.tier.quantity
      ? `${plan.tier.quantity}-game tier`
      : `${formatMoney(plan.tier.price.amount / plan.tier.quantity, plan.currency)}/game`;
  const spare = plan.spare ? ` · ${plan.spare} more free` : '';
  const best = cheapestPicks(tiers, picks)!;
  const cheaper = best.cost < plan.cost ? ` · ${best.spare} more: ${formatMoney(best.cost, best.currency)} in all` : '';
  return `${picks} pick${picks === 1 ? '' : 's'} · ${how}${spare}${cheaper}`;
}

// What paying `cost` saves over the same games' `bestDeals` (both in `currency`), or `overpays`; estimated in `target` too.
// `tier`, a tier's price as text, says it's reckoned on that whole tier, not its step over the one below.
export function savingsText(
  cost: number,
  bestDeals: number,
  currency: string,
  target: string,
  tier?: string,
): { text: string; overpays: boolean } {
  const on = (preposition: string) => (tier ? ` ${preposition} the whole ${tier} tier` : '');
  const diff = Math.round((bestDeals - cost) * 100) / 100;
  if (diff === 0) return { text: `same as best deals${on('for')}`, overpays: false };
  const amount = formatWithEstimate(Math.abs(diff), currency, target);
  return diff > 0
    ? { text: `saves ${amount}${on('on')}`, overpays: false }
    : { text: `${amount} more${on('for')}`, overpays: true };
}

// A Steam package one bundle game expands to: its rows share one ITAD gid, price and pick.
export interface BundlePackage {
  gid: string;
  title: string;
  size: number;
  lead: boolean; // the package's first row, the one that carries its pick-and-mix rate
}

// Each ITAD gid spanning several resolved rows, keyed by the rows' appids.
export function bundlePackages(games: { gid: string; title: string; appid: number }[]): Map<number, BundlePackage> {
  const byGid = new Map<string, { title: string; appid: number }[]>();
  for (const g of games) byGid.set(g.gid, [...(byGid.get(g.gid) ?? []), g]);
  const out = new Map<number, BundlePackage>();
  for (const [gid, rows] of byGid)
    if (rows.length > 1)
      rows.forEach((r, i) => out.set(r.appid, { gid, title: rows[0].title, size: rows.length, lead: i === 0 }));
  return out;
}

// Widens a selection change to whole packages: a row ticked since `prev` brings its package-mates,
// one unticked takes them along. `null` when the selection is already whole.
export function wholePackages<T>(
  prev: ReadonlySet<T>,
  next: readonly T[],
  all: readonly T[],
  gidOf: (row: T) => string | undefined,
): T[] | null {
  const nextSet = new Set(next);
  const added = new Set<string>();
  const removed = new Set<string>();
  for (const r of next) if (!prev.has(r) && gidOf(r)) added.add(gidOf(r)!);
  for (const r of prev) if (!nextSet.has(r) && gidOf(r)) removed.add(gidOf(r)!);
  if (!added.size && !removed.size) return null;
  const out = all.filter((r) => {
    const gid = gidOf(r);
    if (gid && removed.has(gid)) return false;
    return nextSet.has(r) || (!!gid && added.has(gid));
  });
  return out.length === next.length && out.every((r) => nextSet.has(r)) ? null : out;
}

export interface BundleRow {
  id: number;
  title: string;
  shop: string | null;
  games: number | null;
  tierCount: number;
  price: number | null;
  currency: string | null;
  // Set when `price` is a pick-and-mix tier's: it buys this many of the bundle's games.
  pickQuantity: number | null;
  publish: string | null;
  expiry: string | null;
  status: string;
  covers: string[];
  // ITAD game ids, once each though ITAD lists a game in every tier above its own.
  gids: string[];
  // wishlistVsLows' inputs.
  tierGames: LowsGame[];
  tiers: BundleTierSummary[];
  picks: PickTier[];
}

// What `/api/bundles/resolve` maps a gid to: one appid, a Steam package's several, or null (not on Steam).
export type GidAppids = number | number[] | null;

// New to you, once ownership is known: neither in the account's library nor marked Finished or Abandoned. The one
// rule behind the bundle page's tile, tier headers and savings, and the /bundles column.
export function isNewToYou(game: { appid: number; inLibrary?: boolean | null }): boolean {
  return !game.inLibrary && !ownStatus(game.appid);
}

// A bundle's Steam games against the current account; a null count is a half whose fetch failed.
export interface BundleOwnership {
  steam: number;
  owned: number | null;
  fresh: number | null; // isNewToYou
  wishlist: number | null;
}

// Counted per appid, as the bundle page's New to you tile counts its rows (resolveBundleGames).
// `undefined` while a gid or the ownership is still loading; `null` when a gid's lookup failed.
export function bundleOwnership(
  gids: readonly string[],
  appidsByGid: ReadonlyMap<string, GidAppids>,
  failed: ReadonlySet<string>,
  status: (appid: number) => OwnershipStatus | null,
): BundleOwnership | null | undefined {
  const appids = new Set<number>();
  for (const gid of gids) {
    if (failed.has(gid)) return null;
    if (!appidsByGid.has(gid)) return undefined;
    const appid = appidsByGid.get(gid);
    if (appid) for (const id of Array.isArray(appid) ? appid : [appid]) appids.add(id);
  }
  let owned: number | null = 0;
  let fresh: number | null = 0;
  let wishlist: number | null = 0;
  for (const appid of appids) {
    const s = status(appid);
    if (!s) return undefined;
    owned = owned == null || s.inLibrary == null ? null : owned + (s.inLibrary ? 1 : 0);
    fresh = fresh == null || s.inLibrary == null ? null : fresh + (isNewToYou({ appid, ...s }) ? 1 : 0);
    wishlist = wishlist == null || s.onWishlist == null ? null : wishlist + (s.onWishlist ? 1 : 0);
  }
  return { steam: appids.size, owned, fresh, wishlist };
}

// A bundle's gids the account wants: any of its appids on the wishlist and not all of them owned.
// `undefined` while a gid or the ownership is still loading; `null` once a gid or the wishlist failed.
export function wantedGids(
  gids: readonly string[],
  appidsByGid: ReadonlyMap<string, GidAppids>,
  failed: ReadonlySet<string>,
  status: (appid: number) => OwnershipStatus | null,
): Set<string> | null | undefined {
  const wanted = new Set<string>();
  for (const gid of gids) {
    if (failed.has(gid)) return null;
    if (!appidsByGid.has(gid)) return undefined;
    const appid = appidsByGid.get(gid);
    const statuses = (appid == null ? [] : Array.isArray(appid) ? appid : [appid]).map(status);
    if (statuses.some((s) => !s)) return undefined;
    if (statuses.some((s) => s!.onWishlist == null || s!.inLibrary == null)) return null;
    if (statuses.some((s) => s!.onWishlist) && !statuses.every((s) => s!.inLibrary)) wanted.add(gid);
  }
  return wanted;
}

// One bundle game, as flattenBundleGames or a bundle page row carries it.
export interface LowsGame {
  gid: string;
  tierPrice: number | null;
  tierPriceMax?: number | null;
  addon?: boolean | null;
  tierIndex?: number;
}

// A game's 1-year low: `undefined` while loading, `null` when ITAD has none, 'failed' when it didn't answer.
export type GameLow = PriceAmount | null | undefined | 'failed';

// The best way into the bundle for its wanted games, against those games' 1-year lows (both in `currency`).
export type WishlistLows =
  | { state: 'loading'; wanted: number }
  | { state: 'failed'; wanted: number }
  // `held`: what the best option holds of the games that have a low, so the tile still reads "1 of 2".
  | { state: 'missing'; wanted: number; missing: number; held: number }
  | {
      state: 'verdict';
      wanted: number;
      held: number;
      cost: number;
      lows: number;
      currency: string;
      // What the cost buys: "tier", "tier + add-on", "add-on", "for 3 picks".
      what: string;
    };

const cents = (n: number) => Math.round(n * 100) / 100;

interface LowsOption {
  held: number;
  cost: number;
  lows: number;
}

// The option saving the most over its games' lows; a tie goes to the cheaper one.
function bestOption(options: LowsOption[]): LowsOption | null {
  return options.reduce<LowsOption | null>((best, o) => {
    if (!best) return o;
    const diff = cents(o.lows - o.cost) - cents(best.lows - best.cost);
    return diff > 0 || (diff === 0 && o.cost < best.cost) ? o : best;
  }, null);
}

// Best base tier (or k best-low picks) plus each add-on beating its games' lows; null if none holds a wanted game.
export function wishlistVsLows(
  games: readonly LowsGame[],
  wanted: ReadonlySet<string>,
  lowOf: (gid: string) => GameLow,
  tiers: readonly BundleTierSummary[],
  picks: readonly PickTier[],
): WishlistLows | null {
  const mine = onePerGid(games, (g) => g.gid).filter((g) => wanted.has(g.gid));
  if (!mine.length) return null;
  const model = bundlePricingModel(tiers);
  if (model === 'pick' && !picks.length) return null;
  const n = mine.length;
  const lows = mine.map((g) => lowOf(g.gid));
  if (lows.includes('failed')) return { state: 'failed', wanted: n };
  if (lows.includes(undefined)) return { state: 'loading', wanted: n };
  const currency =
    model === 'pick' ? picks[0].price.currency : tiers.find((t) => t.price != null && t.currency)?.currency;
  if (!currency) return null;
  const amounts = (lows as (PriceAmount | null)[]).map((l) => (l ? convert(l.amount, l.currency, currency) : null));
  const lowBy = new Map(mine.flatMap((g, i) => (amounts[i] == null ? [] : [[g.gid, amounts[i]!] as const])));
  const priced = mine.filter((g) => lowBy.has(g.gid));
  const sum = (gs: readonly LowsGame[]) => cents(gs.reduce((s, g) => s + lowBy.get(g.gid)!, 0));
  const base = priced.filter((g) => !g.addon);
  let options: LowsOption[];
  if (model === 'pick') {
    const ranked = base.map((g) => lowBy.get(g.gid)!).sort((a, b) => b - a);
    options = ranked.flatMap((_, i) => {
      const plan = cheapestPicks([...picks], i + 1);
      const cost = plan && convert(plan.cost, plan.currency, currency);
      return cost == null
        ? []
        : [{ held: i + 1, cost, lows: cents(ranked.slice(0, i + 1).reduce((s, l) => s + l, 0)) }];
    });
  } else {
    options = tiers
      .filter((t) => !t.addon && t.price != null && !t.quantity)
      .sort((a, b) => a.price! - b.price!)
      .flatMap((t) => {
        const cost = convert(t.price!, t.currency ?? currency, currency);
        const held = base.filter((g) => g.tierPrice != null && (g.tierPriceMax ?? g.tierPrice) <= t.price!);
        return held.length && cost != null ? [{ held: held.length, cost, lows: sum(held) }] : [];
      });
  }
  const addons = tiers
    .filter((t) => t.addon && t.price != null)
    .flatMap((t) => {
      const cost = convert(t.price!, t.currency ?? currency, currency);
      const held = priced.filter((g) => g.addon && g.tierIndex === t.index);
      return held.length && cost != null ? [{ held: held.length, cost, lows: sum(held) }] : [];
    });
  const tier = bestOption(options);
  const extras = addons.filter((a) => a.lows > a.cost);
  // With no base game wanted, the best add-on stands alone, so a verdict says when it's over.
  const chosen = tier ? [tier, ...extras] : extras.length ? extras : [bestOption(addons)].filter((o) => o != null);
  const held = chosen.reduce((s, o) => s + o.held, 0);
  const missing = n - priced.length;
  if (missing) return { state: 'missing', wanted: n, missing, held };
  if (!chosen.length) return null;
  const head = !tier ? 'add-on' : model === 'pick' ? `for ${tier.held} pick${tier.held === 1 ? '' : 's'}` : 'tier';
  const what = tier && chosen.length > 1 ? `${head} + add-on` : head;
  return {
    state: 'verdict',
    wanted: n,
    held,
    cost: cents(chosen.reduce((s, o) => s + o.cost, 0)),
    lows: cents(chosen.reduce((s, o) => s + o.lows, 0)),
    currency,
    what,
  };
}

// `amount` in the region currency, "≈" when converted; in its own when no rate is known.
export function regionMoney(amount: number, currency: string, target: string): string {
  const converted = convert(amount, currency, target);
  if (converted == null) return formatMoney(amount, currency);
  return currency === target ? formatMoney(amount, target) : `≈ ${formatMoney(converted, target)}`;
}

// "€5.00 tier vs €9.00 at 1-year lows", in the region currency.
export function wishlistLowsDetail(v: Extract<WishlistLows, { state: 'verdict' }>, target: string): string {
  return `${regionMoney(v.cost, v.currency, target)} ${v.what} vs ${regionMoney(v.lows, v.currency, target)} at 1-year lows`;
}

// A verdict's lows minus its cost in the region currency (null when no rate is known), and its sentence.
export function wishlistLowsText(
  v: Extract<WishlistLows, { state: 'verdict' }>,
  target: string,
): { diff: number | null; short: string; text: string; tone: 'good' | 'bad' | null } {
  const own = cents(v.lows - v.cost);
  const converted = convert(own, v.currency, target);
  const diff = converted == null ? null : cents(converted);
  if (own === 0) return { diff, short: 'same', text: 'same as 1-year lows', tone: null };
  const short = `${regionMoney(Math.abs(own), v.currency, target)} ${own > 0 ? 'under' : 'over'}`;
  return { diff, short, text: `${short} 1-year lows`, tone: own > 0 ? 'good' : 'bad' };
}

// Cheapest tier that actually has a price — `null` means no tier had one at all (a "Build Your
// Own N Bundle" pick-and-mix format, never a free bundle: a genuinely free/$0 tier still has a
// real, truthy price object, so it groups with the priced tiers rather than with this case).
export function cheapestTierPrice(bundle: BundleListItem): PriceAmount | null {
  const priced = (bundle.tiers || []).filter((t) => t.price);
  if (!priced.length) return null;
  return priced.reduce(
    (min, t) => ((t.price as PriceAmount).amount < min.amount ? (t.price as PriceAmount) : min),
    priced[0].price as PriceAmount,
  );
}

// The first `max` distinct game banners in the bundle (four, laid out 2×2 by the cover cell), in
// tier order — cheapest tier first, which
// is also the order the shop itself advertises. There is no bundle-level image anywhere in ITAD's
// data, so a bundle's "cover" can only ever be built out of its games' own artwork. Deduped by
// URL: a game unlocked at several tiers is listed in each of them (the same reason
// bundleData.ts's flattenBundleGames dedupes), and the same banner three times would read as
// three different games.
export function bundleCovers(bundle: BundleListItem, max = 4): string[] {
  const seen = new Set<string>();
  for (const tier of bundle.tiers || []) {
    for (const game of tier.games || []) {
      const url = game?.assets?.banner145;
      if (url) seen.add(url);
      if (seen.size >= max) return [...seen];
    }
  }
  return [...seen];
}

export interface BundleTierSummary {
  price: number | null;
  currency: string | null;
  gameCount: number;
  // Set on a Fanatical pick-and-mix tier: how many of the `gameCount` games this price picks.
  quantity?: number;
  // Bought on its own, beside the base tiers: not cumulative, and its games aren't in any base tier.
  addon?: boolean;
  // An add-on's index in `bundle.tiers`, matching its games' `tierIndex`.
  index?: number;
}

// One entry per tier, cheapest first (ITAD's tiers are observed to always be price-ascending), for
// the bundle detail card's "$5 · $15 · $25" line. `gameCount` is that tier's *own* game list as
// ITAD returns it — pricier tiers include everything the cheaper ones unlock, so these deliberately
// don't sum to the bundle's total; the card labels them as tiers, not as a partition. A `null`
// price is a pick-and-mix ("Build Your Own") tier, rendered "Varies" like everywhere else, never
// as free. Kept here (pure, unit-tested) rather than inline in ListRoute.tsx's JSX.
// Fanatical's quantity tiers stand in for ITAD's lone null-price tier when `currency` is given and they're known.
export function bundleTierSummary(
  bundle: {
    tiers?: { price?: PriceAmount | null; games?: unknown[] | null; addon?: boolean | null }[] | null;
    pickAndMix?: PickAndMixTier[] | null;
  },
  currency?: string,
): BundleTierSummary[] {
  // An unpriced tier with no games (seen as an empty add-on) prices nothing.
  const tiers = (bundle.tiers || [])
    .map((t, index) => ({ ...t, index }))
    .filter((t) => t.price || (t.games || []).length);
  const picks = currency ? pickTiers(bundle.pickAndMix, currency) : [];
  if (picks.length && tiers.every((t) => !t.price)) {
    const pool = Math.max(0, ...tiers.map((t) => (t.games || []).length));
    return picks.map((t) => ({
      price: t.price.amount,
      currency: t.price.currency,
      gameCount: pool,
      quantity: t.quantity,
    }));
  }
  return tiers.map((tier) => ({
    price: tier.price ? tier.price.amount : null,
    currency: tier.price ? tier.price.currency : null,
    gameCount: (tier.games || []).length,
    ...(tier.addon && { addon: true, index: tier.index }),
  }));
}

// From the base tiers (add-ons are bought apart): `tiered` (several, cumulative), `fixed` (one), or
// `pick` (Fanatical's pick any N by quantity, its rates unknown when Fanatical's feed lacks it).
export type BundlePricingModel = 'tiered' | 'fixed' | 'pick';

export function bundlePricingModel(tiers: readonly BundleTierSummary[]): BundlePricingModel {
  const base = tiers.filter((t) => !t.addon);
  if (base.some((t) => t.quantity)) return 'pick';
  const priced = base.filter((t) => t.price != null).length;
  if (base.length && !priced) return 'pick';
  return priced > 1 ? 'tiered' : 'fixed';
}

// The tiers that filter the table: a classic bundle's priced base tiers, when it has two or more.
export function filterTiers(tiers: readonly BundleTierSummary[]): BundleTierSummary[] {
  const base = tiers.filter((t) => !t.addon);
  const priced = base.filter((t) => t.price != null && !t.quantity);
  return priced.length > 1 && priced.length === base.length ? priced : [];
}

// The tier price a Tier Price range selects: a max alone, equal to one of `tiers`' prices.
export function activeTierPrice(
  range: { min: string; max: string } | undefined,
  tiers: readonly BundleTierSummary[],
): number | null {
  if (!range || range.min !== '' || range.max === '') return null;
  const max = Number(range.max);
  return filterTiers(tiers).some((t) => t.price === max) ? max : null;
}

// What paying `price` gets: a pricier tier includes every cheaper one's games, not an add-on's.
export function atTier(row: { tierPrice?: number | null; addon?: boolean | null }, price: number): boolean {
  return !row.addon && row.tierPrice != null && row.tierPrice <= price;
}

export interface BundleUrgency {
  tier: 'ended' | 'urgent' | 'soon' | 'later';
  label: string;
}

// How much time is left on a bundle, as the Ends cell renders it: a color tier plus a short
// relative label. `later` carries no label at all — past a week out, the date itself says
// everything, and a "in 23d" on every row would be noise competing with the rows that are
// genuinely about to go. `null` (no expiry at all) is an open-ended bundle, not a missing date.
//
// Inside the last day the label counts hours rather than saying "<1d" — that's the window where
// the difference between 20 hours and 2 hours actually changes what you do about it, and it's the
// only place this granularity is worth the extra text. Past 24h it goes back to whole days: "in
// 30h" is harder to read at a glance than "in 1d" and no more actionable.
export function bundleUrgency(expiry: string | null | undefined, now: number = Date.now()): BundleUrgency | null {
  if (!expiry) return null;
  const t = new Date(expiry).getTime();
  if (isNaN(t)) return null;
  const hours = (t - now) / 3600000;
  if (hours <= 0) return { tier: 'ended', label: 'ended' };
  // Floored, so "in 1h" always means at least an hour is genuinely left; under that there's no
  // whole hour to name, hence "<1h" rather than a rounded-up "in 1h" that overstates it.
  if (hours < 1) return { tier: 'urgent', label: '<1h' };
  if (hours < 24) return { tier: 'urgent', label: `in ${Math.floor(hours)}h` };
  if (hours < 48) return { tier: 'urgent', label: 'in 1d' };
  const days = Math.floor(hours / 24);
  if (hours < 24 * 7) return { tier: 'soon', label: `in ${days}d` };
  return { tier: 'later', label: '' };
}

// The urgency tier as a plain label — what the browse table's hidden "Ends in" column filters and
// groups on, and what its hero card's "Ending soon" tile toggles. `Open-ended` is a named bucket
// rather than the table's generic "(none)": a bundle with no end date is a real case, not missing
// data.
export const ENDS_IN = {
  urgent: 'Within 48h',
  soon: 'This week',
  later: 'Later',
  open: 'Open-ended',
  ended: 'Ended',
} as const;

// Soonest-first, for the column's own comparator: alphabetically these order Ended < Later <
// Open-ended < This week < Within 48h, which says nothing about urgency.
const ENDS_IN_ORDER: string[] = [ENDS_IN.urgent, ENDS_IN.soon, ENDS_IN.later, ENDS_IN.open, ENDS_IN.ended];

export function bundleEndsIn(expiry: string | null | undefined, now: number = Date.now()): string {
  const urgency = bundleUrgency(expiry, now);
  return urgency ? ENDS_IN[urgency.tier] : ENDS_IN.open;
}

// Values only, no rows — the shape `ColumnDef.compare` takes, which also orders the column's
// filter checklist and its group headers.
export const compareEndsIn = compareByOrder(ENDS_IN_ORDER);

// The publish-side counterpart of ENDS_IN, for the browse table's hidden "Age" column and the
// "New" tile that toggles it — "what appeared since I last looked" is the other half of the
// browsing question, and the Published column can only answer it by being sorted and read.
export const BUNDLE_AGE = {
  fresh: 'Last 24h',
  week: 'This week',
  older: 'Older',
  unknown: 'Unknown',
} as const;

const BUNDLE_AGE_ORDER: string[] = [BUNDLE_AGE.fresh, BUNDLE_AGE.week, BUNDLE_AGE.older, BUNDLE_AGE.unknown];

export function bundleAge(publish: string | null | undefined, now: number = Date.now()): string {
  const d = parseIsoDate(publish);
  if (!d) return BUNDLE_AGE.unknown;
  const hours = (now - d.getTime()) / 3600000;
  if (hours < 24) return BUNDLE_AGE.fresh;
  if (hours < 24 * 7) return BUNDLE_AGE.week;
  return BUNDLE_AGE.older;
}

// Newest-first, the direction this column is actually read in — see compareEndsIn.
export const compareBundleAge = compareByOrder(BUNDLE_AGE_ORDER);

// `now` is a parameter purely so the Active/Expired split is testable without freezing the clock.
// A bundle with no expiry at all counts as Active — that's how ITAD represents an open-ended one,
// not a missing date to guess at.
// `currency` picks which of Fanatical's pick-and-mix prices stands in for a null tier price.
export function toBundleRow(bundle: BundleListItem, now: number = Date.now(), currency = 'USD'): BundleRow {
  const firstPick = cheapestTierPrice(bundle) ? null : (pickTiers(bundle.pickAndMix, currency)[0] ?? null);
  const price = firstPick ? firstPick.price : cheapestTierPrice(bundle);
  const expired = !!bundle.expiry && new Date(bundle.expiry).getTime() < now;
  return {
    id: bundle.id,
    title: bundle.title,
    shop: bundle.page?.name || null,
    games: bundle.counts?.games ?? null,
    tierCount: (bundle.tiers || []).length,
    price: price ? price.amount : null,
    currency: price ? price.currency : null,
    pickQuantity: firstPick ? firstPick.quantity : null,
    publish: bundle.publish,
    expiry: bundle.expiry,
    status: expired ? 'Expired' : 'Active',
    covers: bundleCovers(bundle),
    gids: [...new Set((bundle.tiers || []).flatMap((t) => (t.games || []).map((g) => g.id)))],
    tierGames: flattenBundleGames(bundle).map(({ gid, tierPrice, tierPriceMax, addon, tierIndex }) => ({
      gid,
      tierPrice,
      tierPriceMax,
      addon,
      tierIndex,
    })),
    tiers: bundleTierSummary(bundle, currency),
    picks: pickTiers(bundle.pickAndMix, currency),
  };
}

// Numeric keys sorting base tiers by price, then add-ons, then unpriced games; the offsets sit far
// above any tier price in any currency (a ₩ tier runs to tens of thousands).
const ADDON_GROUP = 1e12;
const VARIES_GROUP = 2e12;
export function tierGroupKey(row: { tierPrice?: number | null; addon?: boolean | null }): number {
  if (row.tierPrice == null) return VARIES_GROUP;
  return row.addon ? ADDON_GROUP + row.tierPrice : row.tierPrice;
}

// A tier key's price, and whether it's an add-on's (tierGroupKey's inverse, unpriced aside).
export function tierKeyPrice(key: number): { price: number; addon: boolean } {
  return key >= ADDON_GROUP ? { price: key - ADDON_GROUP, addon: true } : { price: key, addon: false };
}

// A Tier Price group's header: the tier's price (or `rangeMax` range), its step over the tier below,
// and with `value` what that step buys the account and whether it beats those games' best deals.
export function tierGroupLabel(
  key: number,
  tiers: readonly BundleTierSummary[],
  model: BundlePricingModel,
  rangeMax: ReadonlyMap<number, number>,
  target: string,
  value?: TierValue,
): string {
  if (key >= VARIES_GROUP) return 'Varies';
  const { price, addon } = tierKeyPrice(key);
  const tier = tiers.find((t) => !!t.addon === addon && t.price === price);
  const currency = tier?.currency ?? target;
  const max = rangeMax.get(price);
  const money =
    max != null
      ? `${formatMoney(price, currency)}–${formatWithEstimate(max, currency, target)}`
      : formatWithEstimate(price, currency, target);
  const what = value && whatItBuys(value, currency, target);
  const worth = what ? ` · ${what.games}` : '';
  if (addon) return `${money} add-on${worth}`;
  if (max != null) return `${money} · which tier isn't listed${worth}`;
  const base = tiers.filter((t) => !t.addon && !t.quantity);
  const prev = base.filter((t) => t.price != null && t.price < price).at(-1);
  const head = model === 'fixed' && base.every((t) => t.price != null) ? `${money} · every game` : `${money} tier`;
  const step = prev ? price - prev.price! : price;
  const stepText = prev ? `+${formatMoney(step, currency)}` : '';
  if (!what) return prev ? `${head} · ${stepText} over ${formatMoney(prev.price!, currency)}` : head;
  // The verdict before its detail: on a phone the header wraps, to three lines or more.
  const verdict = what.deals == null ? null : verdictText(what.deals - step, currency, target, model === 'tiered');
  const detail = what.fresh ? [stepText && `${stepText} for`, what.games].filter(Boolean).join(' ') : stepText;
  return [head, verdict ?? (what.fresh ? null : 'nothing new'), detail].filter(Boolean).join(' · ');
}

// "1 finished or abandoned left out": what New to you doesn't count besides the owned games; '' for none.
export const leftOutText = (n: number): string => (n ? `${n} finished or abandoned left out` : '');

// A tier group's games new to the account (isNewToYou): how many, how many have no best deal, and their
// best deals summed in the tier's currency (null when any lacks one).
export interface TierValue {
  fresh: number;
  unpriced: number;
  deals: number | null;
}

// "2 new worth $24.38", "2 new · 1 unpriced", or "nothing new" (then no `deals` to judge).
function whatItBuys(
  value: TierValue,
  currency: string,
  target: string,
): { fresh: number; games: string; deals: number | null } {
  if (!value.fresh) return { fresh: 0, games: 'nothing new', deals: null };
  const games = `${value.fresh} new`;
  if (value.deals == null)
    return { fresh: value.fresh, games: value.unpriced ? `${games} · ${value.unpriced} unpriced` : games, deals: null };
  return {
    fresh: value.fresh,
    games: `${games} worth ${formatWithEstimate(value.deals, currency, target)}`,
    deals: value.deals,
  };
}

// What paying a step instead of buying its new games at their best deals saves (`diff` > 0) or costs;
// `ofStep` names the step, for a bundle whose hero gives the whole tier's figure.
function verdictText(diff: number, currency: string, target: string, ofStep: boolean): string {
  const cents = Math.round(diff * 100) / 100;
  if (cents === 0) return ofStep ? 'this step costs the same apart' : 'same as apart';
  const amount = formatWithEstimate(Math.abs(cents), currency, target);
  if (cents > 0) return `${ofStep ? 'this step ' : ''}saves ${amount}`;
  return `${ofStep ? 'this step is ' : ''}${amount} cheaper apart`;
}

// `rows` once per ITAD game (`keyOf`): a Steam package's rows each carry the whole package's deal.
export function onePerGid<T>(rows: readonly T[], keyOf: (row: T) => string | number): T[] {
  const seen = new Set<string | number>();
  return rows.filter((r) => {
    const key = keyOf(r);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

interface DealRow {
  bestDealPrice?: number | null;
  priceCurrency?: string | null;
}

// `rows`' summed best deals in `currency`, null until every one is priced (or convertible).
export function sumBestDeals<T extends DealRow>(
  rows: readonly T[],
  currency: string,
  keyOf: (row: T) => string | number,
): number | null {
  const deals = onePerGid(rows, keyOf).map((r) =>
    r.bestDealPrice == null ? null : convert(r.bestDealPrice, r.priceCurrency ?? currency, currency),
  );
  return deals.every((d) => d != null) ? deals.reduce((sum, d) => sum! + d!, 0)! : null;
}

// Each tier group's TierValue, by tierGroupKey; a group whose tier has no currency is left out.
export function tierValues<
  T extends DealRow & {
    appid: number;
    tierPrice?: number | null;
    addon?: boolean | null;
    inLibrary?: boolean | null;
  },
>(rows: readonly T[], tiers: readonly BundleTierSummary[], keyOf: (row: T) => string | number): Map<number, TierValue> {
  const byKey = new Map<number, T[]>();
  for (const r of rows) {
    if (r.tierPrice == null) continue;
    const key = tierGroupKey(r);
    byKey.set(key, [...(byKey.get(key) ?? []), ...(isNewToYou(r) ? [r] : [])]);
  }
  const out = new Map<number, TierValue>();
  for (const [key, fresh] of byKey) {
    const { price, addon } = tierKeyPrice(key);
    const currency = tiers.find((t) => !!t.addon === addon && t.price === price)?.currency;
    if (!currency) continue;
    const games = onePerGid(fresh, keyOf);
    out.set(key, {
      fresh: fresh.length,
      unpriced: games.filter((r) => r.bestDealPrice == null).length,
      deals: sumBestDeals(fresh, currency, keyOf),
    });
  }
  return out;
}

// The pressed tier, else the cheapest holding every game in `fresh` (new base games); null when
// unknown (a range past the pressed tier, an unpriced game) or nothing is new.
export function savingTier(
  fresh: readonly { tierPrice?: number | null; tierPriceMax?: number | null }[],
  tiers: readonly BundleTierSummary[],
  pressed: number | null,
): BundleTierSummary | null {
  const base = tiers.filter((t) => !t.addon && t.price != null && !t.quantity).sort((a, b) => a.price! - b.price!);
  if (!fresh.length || fresh.some((r) => r.tierPrice == null)) return null;
  const need = Math.max(...fresh.map((r) => r.tierPriceMax ?? r.tierPrice!));
  if (pressed != null) return need <= pressed ? (base.find((t) => t.price === pressed) ?? null) : null;
  return base.find((t) => t.price! >= need) ?? null;
}
