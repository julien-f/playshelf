// Each panel card's one-line folded answer, as plain data: no JSX, no signals, so tests cover every case.

import {
  computeSteamdbRating,
  dealRecordTier,
  fmtH,
  fmtLastPlayed,
  fmtPlaytime,
  fmtReleaseDate,
  formatMoney,
  metaOrBasics,
  noStorePage,
  PROTON_TIER_COLORS,
  PROTON_TIER_UNKNOWN,
  scoreColor,
  tagNames,
} from './utils.ts';
import { fmtDatePart } from './dateTime.ts';
import { PRICES_UNAVAILABLE } from './priceLoading.ts';
import type {
  DlcEntry,
  PanelAchievements,
  PanelCritics,
  PanelNews,
  PanelOffers,
  PanelPrice,
  PastBundle,
} from './panelData.ts';
import type { GameOwner } from './accountData.ts';
import type { ReadonlyGame } from './types.ts';

export interface CardSummary {
  kind: 'figure' | 'text';
  state: 'loading' | 'failed' | 'empty' | 'ready';
  fig?: string;
  qualifier?: string; // under the figure; an empty card's reason
  text?: string; // a text card's line; an empty card's reason
  tone?: string; // the figure's (or a failed text's) CSS colour
  bar?: number; // a progress bar under the figure, 0–1
  whole?: boolean; // the line says all the body would, so the card doesn't open (a text card's: unless cut)
}

type SummaryGame = Pick<ReadonlyGame, 'loading' | 'details' | 'pendingSources' | 'failedSources' | 'refusedSources'>;

const loading = (kind: CardSummary['kind']): CardSummary => ({ kind, state: 'loading' });
const failed = (kind: CardSummary['kind']): CardSummary =>
  kind === 'figure'
    ? { kind, state: 'failed', fig: '⚠', qualifier: "didn't answer", tone: 'var(--warn)' }
    : { kind, state: 'failed', text: "didn't answer", tone: 'var(--warn)' };
// Not looked up (this client's spent share): muted, since no retry helps until later.
const refused = (kind: CardSummary['kind']): CardSummary =>
  kind === 'figure'
    ? { kind, state: 'failed', fig: '⊘', qualifier: 'not looked up', tone: 'var(--muted)' }
    : { kind, state: 'failed', text: 'not looked up', tone: 'var(--muted)' };
const empty = (kind: CardSummary['kind'], reason: string): CardSummary =>
  kind === 'figure' ? { kind, state: 'empty', qualifier: reason } : { kind, state: 'empty', text: reason };

// A details source with no value: still coming, errored, refused, or answered with nothing (null).
function missing(game: SummaryGame, sources: string[], kind: CardSummary['kind']): CardSummary | null {
  if (game.loading || !game.details || sources.some((s) => game.pendingSources?.includes(s))) return loading(kind);
  const isFailed = (s: string) => !!game.failedSources?.includes(s);
  const isRefused = (s: string) => !!game.refusedSources?.includes(s);
  if (!sources.every((s) => isFailed(s) || isRefused(s))) return null;
  // A retry can help once any of them merely didn't answer.
  return sources.some(isFailed) ? failed(kind) : refused(kind);
}

// Compact count, e.g. 465234 -> "465k", 2100000 -> "2.1m"; from what would round to "1000k", in millions.
export function fmtCompactCount(n: number) {
  if (n >= 999_500) return `${+(n / 1_000_000).toFixed(1)}m`;
  if (n >= 1_000) return `${Math.round(n / 1000)}k`;
  return String(n);
}

// The tier's badge colour, lightened to read as text on the panel's dark ground.
export function protonTierColor(tier: string) {
  return `color-mix(in srgb, ${PROTON_TIER_COLORS[tier] || PROTON_TIER_UNKNOWN} 60%, var(--text))`;
}

// ProtonDB's tier names are display words already: capitalised, not remapped, so a new tier still shows.
export const capitalize = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

export const spacedHours = (h: number) => fmtH(h).replace(/h$/, ' h');

export const plural = (n: number, word: string) => `${fmtCompactCount(n)} ${word}${n === 1 ? '' : 's'}`;

// `critics`: undefined while they load, null when there's no answer; `criticsMissed`: why, unless ITAD isn't configured.
export function ratingSummary(
  game: SummaryGame,
  critics: PanelCritics | undefined,
  criticsMissed?: 'failed' | 'refused',
): CardSummary {
  const r = game.details?.rating;
  if (!r) {
    const wait = missing(game, ['rating'], 'figure');
    if (wait?.state === 'loading') return wait;
    // With no Steam rating to show, a press average is the tile's only score.
    const metacritic = critics?.metacritic ?? game.details?.meta?.metacritic;
    const press = metacritic ?? critics?.opencritic;
    if (press)
      return {
        kind: 'figure',
        state: 'ready',
        fig: String(press.score),
        qualifier: metacritic ? 'Metacritic' : 'OpenCritic',
        tone: scoreColor(press.score),
      };
    if (critics === undefined) return loading('figure');
    if (wait) return wait;
    if (criticsMissed) return criticsMissed === 'failed' ? failed('figure') : refused('figure');
    return empty('figure', 'no rating');
  }
  const rating = Math.round(computeSteamdbRating(r.positive, r.total) ?? 0);
  return {
    kind: 'figure',
    state: 'ready',
    fig: String(rating),
    qualifier: `Weighted · ${plural(r.total, 'review')}`, // the tile is titled "Rating": "Weighted Rating" is cut at 390 px
    tone: scoreColor(rating),
  };
}

// ProtonDB only: the data carries no Deck verification.
export function linuxDeckSummary(game: SummaryGame): CardSummary {
  const pd = game.details?.protondb;
  if (!pd?.tier) return missing(game, ['protondb'], 'figure') ?? empty('figure', 'no reports');
  // A pending tier is ProtonDB's provisional one, too few reports to be confident (extractProtonDb, lib/steam.js).
  const qualifier = [pd.total ? plural(pd.total, 'report') : '', pd.pending ? 'provisional' : '']
    .filter(Boolean)
    .join(' · ');
  return {
    kind: 'figure',
    state: 'ready',
    fig: pd.pending ? `${capitalize(pd.tier)} ?` : capitalize(pd.tier),
    ...(qualifier && { qualifier }),
    tone: protonTierColor(pd.tier),
  };
}

export function toBeatSummary(game: SummaryGame): CardSummary {
  const h = game.details?.hltb;
  if (h?.main)
    return {
      kind: 'figure',
      state: 'ready',
      fig: spacedHours(h.main),
      qualifier: h.completionist ? `main · ${spacedHours(h.completionist)} for 100%` : 'main',
    };
  if (h?.all) return { kind: 'figure', state: 'ready', fig: spacedHours(h.all), qualifier: 'all playstyles' };
  return missing(game, ['hltb'], 'figure') ?? empty('figure', 'no times');
}

// `whose`: the account's label; several players' progress is what any of them unlocked (server.js).
export function achievementsSummary(data: PanelAchievements | undefined, whose: string | null): CardSummary {
  if (data === undefined) return loading('figure');
  if (data === null) return failed('figure');
  if (!data.total) return empty('figure', 'no achievements');
  // With no player, `unlocked` is 0 by construction, not a result.
  if (!data.playerCount) return { kind: 'figure', state: 'ready', fig: String(data.total), qualifier: 'achievements' };
  if (data.private) return { kind: 'figure', state: 'ready', fig: String(data.total), qualifier: 'progress private' };
  const done = data.unlocked / data.total;
  return {
    kind: 'figure',
    state: 'ready',
    fig: `${data.unlocked} / ${data.total}`,
    qualifier: !whose ? 'unlocked' : data.playerCount > 1 ? `${whose} combined` : whose,
    tone: scoreColor(Math.round(done * 100)),
    bar: done,
  };
}

// `price`: the row's price fields or the panel's own lookup (panelPriceFields); `itadOff`: isItadOff().
export function priceSummary(
  price: PanelPrice | undefined,
  offers: PanelOffers | undefined,
  itadOff: boolean,
): CardSummary {
  if (itadOff) return empty('figure', PRICES_UNAVAILABLE);
  if (price === undefined) return loading('figure');
  const sub = offers?.subscriptions?.[0];
  const bundles = offers?.bundles.length ?? 0;
  const deal = price?.bestDealPrice;
  const qualifier = [
    sub ? `in ${sub.name}${sub.leaving ? ` until ${fmtDatePart(sub.leaving)}` : ''}` : '',
    deal != null && price?.bestDealCut ? `-${price.bestDealCut}%` : '',
    bundles ? plural(bundles, 'bundle') : '',
  ]
    .filter(Boolean)
    .join(' · ');
  if (deal == null) {
    if (sub || bundles) return { kind: 'figure', state: 'ready', fig: '—', qualifier };
    if (price?.pricesRefused) return refused('figure');
    return price === null || price.pricesFailed ? failed('figure') : empty('figure', 'no price');
  }
  const rec = dealRecordTier(deal, price);
  return {
    kind: 'figure',
    state: 'ready',
    fig: formatMoney(deal, price!.priceCurrency) + (rec ? ` ${rec.icon}` : ''),
    ...(qualifier && { qualifier }),
    ...(rec && { tone: rec.color }),
  };
}

// The past-bundles line under the Price card's bundles; `past` is newest first (lib/itad.js's extractPastBundles).
export function pastBundlesSummary(past: readonly PastBundle[]): string | null {
  if (!past.length) return null;
  const ended = fmtDatePart(past[0]!.expiry);
  const latest = past.length === 1 ? `ended ${ended}` : `latest ended ${ended}`;
  return `In ${plural(past.length, 'past bundle')}, ${latest} — you may hold a key`;
}

// The past bundles by shop, each shop where its latest bundle falls, the unknown shop (null) last.
export function groupPastBundles(past: readonly PastBundle[]): { shop: string | null; bundles: PastBundle[] }[] {
  const groups = new Map<string | null, PastBundle[]>();
  for (const b of past) groups.set(b.shop, [...(groups.get(b.shop) ?? []), b]);
  return [...groups]
    .map(([shop, bundles]) => ({ shop, bundles }))
    .sort((a, b) => Number(a.shop === null) - Number(b.shop === null));
}

// `entries`: the DLC resolved so far; "latest" waits for every one, a partial list could miss it.
export function dlcSummary(game: SummaryGame, entries: readonly DlcEntry[] | null | undefined): CardSummary {
  const ids = game.details?.meta?.dlc;
  if (!ids) return missing(game, ['meta'], 'figure') ?? empty('figure', 'no DLC');
  if (!ids.length) return empty('figure', 'no DLC');
  const ready: CardSummary = { kind: 'figure', state: 'ready', fig: String(ids.length) };
  if (entries?.length !== ids.length) return ready;
  const latest = entries
    .filter((d) => !d.comingSoon && !Number.isNaN(Date.parse(d.releaseDate)))
    .reduce<DlcEntry | null>((a, d) => (a && Date.parse(a.releaseDate) >= Date.parse(d.releaseDate) ? a : d), null);
  return latest ? { ...ready, qualifier: `latest ${fmtReleaseDate(latest.releaseDate)}` } : ready;
}

// One of who Owned by counts (an account's member, a comparison's player) and its members owning the game.
export interface OwnerPlayer {
  label: string;
  owners: readonly GameOwner[];
}

// A player owns the game when any of its members does (a comparison's Family); null: the owners didn't answer.
export function ownedBySummary(players: readonly OwnerPlayer[] | null | undefined): CardSummary {
  if (players === undefined) return loading('figure');
  if (players === null) return failed('figure');
  const owners = players.flatMap((p) => p.owners);
  if (!owners.length)
    return players.length > 1
      ? { kind: 'figure', state: 'empty', fig: `0 / ${players.length}`, qualifier: 'not owned' }
      : empty('figure', 'not owned');
  if (owners.length === 1) {
    const [o] = owners;
    const qualifier = [fmtPlaytime(o.minutes), fmtLastPlayed(o.lastPlayedSec)].filter(Boolean).join(' · ');
    return { kind: 'figure', state: 'ready', fig: o.name, qualifier: qualifier || 'not played', whole: true };
  }
  const lacking = players.filter((p) => !p.owners.length).map((p) => p.label);
  return {
    kind: 'figure',
    state: 'ready',
    fig: `${players.length - lacking.length} / ${players.length}`,
    qualifier: lacking.length ? `not ${lacking.join(', ')}` : 'everyone',
  };
}

// `decode`: turns the store's HTML entities into text (the browser's DOMParser).
export function aboutSummary(game: SummaryGame, decode: (html: string) => string): CardSummary {
  const description = metaOrBasics(game.details)?.description;
  if (description) {
    const [first, ...rest] = decode(description).split('\n');
    return { kind: 'text', state: 'ready', text: first.trim(), ...(!rest.join('').trim() && { whole: true }) };
  }
  return (
    missing(game, ['meta'], 'text') ?? empty('text', noStorePage(game) ? 'Delisted: no description' : 'no description')
  );
}

export function tagsSummary(game: SummaryGame): CardSummary {
  const top = tagNames(game.details)[0];
  const meta = game.details?.meta;
  const items = [...new Set([top, ...(meta?.genres ?? [])].filter((v): v is string => !!v))];
  const line = items.length ? items : (meta?.categories ?? []);
  if (line.length) return { kind: 'text', state: 'ready', text: line.join(' · ') };
  return missing(game, ['tags', 'meta'], 'text') ?? empty('text', 'no tags');
}

// `library`: the cached taste's game count and closest owned games, null with no taste cached,
// undefined when not asked (no account, on Owned, a tagless game). `account`: its label.
export function similarSummary(
  game: SummaryGame,
  {
    library,
    account,
  }: { library: { size: number; closest: readonly string[] } | null | undefined; account: string | null },
): CardSummary {
  if (game.loading || !game.details) return loading('text');
  const ready = (text: string): CardSummary => ({ kind: 'text', state: 'ready', text });
  if (library?.size)
    return ready(library.closest.length ? library.closest.join(', ') : 'No close match in this library');
  if (library !== undefined && account) return ready(`needs ${account}'s Owned list`);
  const basics = metaOrBasics(game.details);
  // The meta line names the developer: a different publisher is the new information.
  const publisher = basics?.publishers?.find((p) => !basics.developers?.includes(p));
  return ready(publisher ? `More from ${publisher}` : 'More like this on Steam');
}

// No official posts: no card (null).
export function newsSummary(news: PanelNews | undefined): CardSummary | null {
  if (news === undefined) return loading('text');
  if (news === null) return failed('text');
  const [latest] = news;
  return latest ? { kind: 'text', state: 'ready', text: `${fmtLastPlayed(latest.date)} · ${latest.title}` } : null;
}
