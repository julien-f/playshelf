import {
  fmtAge,
  fmtPlaytime,
  scoreColor,
  fmtLastPlayed,
  computeSteamdbRating,
  focusGameRow,
  fadeInOnLoad,
  thumbPlaceholder,
  safeHref,
  fmtReleaseDate,
  metaOrBasics,
  isPlainClick,
  isTextEntry,
  refusalText,
  tagNames,
} from './utils.ts';
import { lightboxOpen } from './lightbox.tsx';
import { prefersReducedMotion } from './motion.ts';
import { Popover } from './Popover.tsx';
import { sampleArtTint } from './artTint.ts';
import { decideSwipeAxis, type SwipeAxis } from './lightboxSwipe.ts';
import { overlayClosesPage, pushOverlayEntry, popOverlayEntry } from './overlayHistory.ts';
import { STATUS_LABELS, getStatus, setStatus, type GameStatus } from './gameStatuses.ts';
import { sortOwners, ownerMeterPct } from './ownerList.ts';
import { accountDisplayLabel, getEffectiveCurrentAccount, showingMyAccount } from './accountsStore.ts';
import { criticsRefusal, isItadOff } from './panelData.ts';
import type { CriticScore, DlcEntry } from './panelData.ts';
import {
  DLC_PAGE,
  hasOwnerSource,
  panelGame,
  panelRefreshing,
  panelResources,
  refreshPanel,
  setPanelGame,
  setRouteOwners,
  shownValue,
  type RouteOwners,
} from './panelResources.ts';
import { NoteCard } from './PanelNote.tsx';
import { achievementsTile } from './PanelAchievements.tsx';
import { PriceCard } from './PanelPrice.tsx';
import { heroItems, heroOnTv, PanelHero, presentHero, resetHero } from './PanelHero.tsx';
import {
  aboutSummary,
  dlcSummary,
  newsSummary,
  ownedBySummary,
  similarSummary,
  tagsSummary,
  linuxDeckSummary,
  plural,
  ratingSummary,
  spacedHours,
  toBeatSummary,
} from './panelSummaries.ts';
import { PanelTileRow, PanelWideCard, SourceFailed, type PanelCardDef } from './panelCards.tsx';
import { nextHopHistory } from './panelHistory.ts';
import { similarInLibrary } from './tagTaste.ts';
import { loadTaste } from './tasteCache.ts';
import { clearPanelNav } from './panelNav.ts';
import type { PanelHistoryEntry } from './panelHistory.ts';
import { setGameTitle } from './pageTitle.ts';
import { absoluteUrl, withAccountParam, urlWithoutPanel } from './urlState.ts';
import { copyWithFeedback } from './clipboard.ts';
import type { DetailsAges, GameMeta, ReadonlyGame } from './types.ts';
import { listPriced } from './priceLoading.ts';

import { createSignal, createEffect, createMemo, createRoot, For, Show, type JSX } from 'solid-js';
import { render } from 'solid-js/web';
import { A, useLocation, useCurrentMatches } from '@solidjs/router';
import { creatorListPath, type CreatorRole } from './creatorData.ts';
import { stopPresenting } from './presentation.ts';
import Kbd from './Kbd.tsx';
import Chip from './Chip.tsx';
import ArrowUpDown from 'lucide-solid/icons/arrow-up-down';
import Check from 'lucide-solid/icons/check';
import ChevronLeft from 'lucide-solid/icons/chevron-left';
import CircleDollarSign from 'lucide-solid/icons/circle-dollar-sign';
import Ellipsis from 'lucide-solid/icons/ellipsis';
import ListPlus from 'lucide-solid/icons/list-plus';
import { announce } from './announce.ts';
import { addToManualList, getLists, removeAppidsFromList } from './listsStore.ts';
import Gamepad2 from 'lucide-solid/icons/gamepad-2';
import Globe from 'lucide-solid/icons/globe';
import Link from 'lucide-solid/icons/link';
import Newspaper from 'lucide-solid/icons/newspaper';
import Package from 'lucide-solid/icons/package';
import RefreshCw from 'lucide-solid/icons/refresh-cw';
import ShoppingCart from 'lucide-solid/icons/shopping-cart';
import Heart from 'lucide-solid/icons/heart';
import Timer from 'lucide-solid/icons/timer';
import Cast from 'lucide-solid/icons/cast';
import ThumbsUp from 'lucide-solid/icons/thumbs-up';
import Users from 'lucide-solid/icons/users';
import User from 'lucide-solid/icons/user';
import Network from 'lucide-solid/icons/network';
import Columns2 from 'lucide-solid/icons/columns-2';
import Swords from 'lucide-solid/icons/swords';
import Wifi from 'lucide-solid/icons/wifi';
import Cloud from 'lucide-solid/icons/cloud';
import House from 'lucide-solid/icons/house';
import MonitorSmartphone from 'lucide-solid/icons/monitor-smartphone';
import { missingFeatures, playModes, type MissingFeature, type PlayModeFeature } from './playModes.ts';
import Info from 'lucide-solid/icons/info';
import Tag from 'lucide-solid/icons/tag';
import Sparkles from 'lucide-solid/icons/sparkles';
import Wrench from 'lucide-solid/icons/wrench';
import X from 'lucide-solid/icons/x';
import { focusLost, focusVisible, handOffFocus } from './focusHandoff.ts';

// The shell's hooks, passed once to initPanel.
interface PanelOptions extends RouteOwners {
  onTagClick: (dim: string, val: string) => void;
  tagsFilterable: () => boolean; // false: tags render as plain pills
  isTagActive: (dim: string, val: string) => boolean;
  onRefresh: (game: ReadonlyGame) => void;
  onRetryPrice: (game: ReadonlyGame) => void; // a price the host route's own batch didn't get
  canRetryPrice: () => boolean; // false once the host route's price lookup was refused
  onListChanged: () => void; // a manual list gained or lost the open game
  onNavigateGame: (appid: number, name: string) => void;
  onClose: (opts?: { leavingRoute?: boolean }) => void;
  sourcesHolding: (appid: number) => string[]; // the names of the open combined list's sources with the game
  hasList: () => boolean;
  isOwnedList: () => boolean;
  similarTo: () => number | null;
  setSimilarTo: (appid: number | null) => void;
}

// One instance, mounted by AppShell's `initPanel(options)`; the routes only open and close it.
// How it behaves: docs/dev/panel-and-lightbox.md; its reactivity: docs/dev/frontend.md.
let panelOptions: PanelOptions;
let panelPrevFocus: HTMLElement | null = null;

// The games left through a DLC or base-game link, "← Back"'s stack; any other open starts a fresh one. Pairs, not
// game objects: going back reopens through the host (onNavigateGame), never a stale copy. The push/pop rule is panelHistory.ts's.
const [panelHistory, setPanelHistory] = createSignal<PanelHistoryEntry[]>([]);

// The appid of a hop this panel started, consumed by the next panelOpen so that open keeps the trail. Module state,
// not a panelOpen argument: the host may navigate to `/game/:appid` first, and no argument survives that.
let pendingHopAppid: number | null = null;

export function initPanel(options: PanelOptions) {
  panelOptions = options;
  setRouteOwners(options);

  document.getElementById('panel-close')!.addEventListener('click', () => panelClose());

  render(() => <PanelBody />, document.getElementById('panel-body')!);
  initPanelSwipe();

  // The one place document.title's "a game is open" layer is driven from (see pageTitle.ts).
  // `game.name` is read inside the effect, so a standalone lookup's placeholder title
  // (`App <appid>`, before store metadata resolves the real one) is replaced as soon as the
  // store row's `name` is written — the effect subscribes to that one field.
  createEffect(() => {
    const game = panelGame();
    setGameTitle(game ? game.name : null);
  });
}

export function isPanelOpen() {
  return panelGame() != null;
}
export function getPanelGame() {
  return panelGame();
}

// ↻, and the Retry of a card whose details source failed.
const refreshOpenGame = () => refreshPanel(panelOptions.onRefresh);

// ⋯'s Copy link — copies a link back to this exact game.
// Always `/game/<appid>` (the canonical, single, shareable link — see
// docs/dev/frontend.md's routing section and ListRoute.tsx's `recent` kind), never
// whatever route/list happened to have this game open (which may carry `u=`/filters/sort/a
// route-local `?game=` from whatever search led here) — someone sharing "check out this game"
// almost always means the game itself, not "reproduce my exact search too", and a route-local
// link wouldn't even resolve for a recipient who doesn't already have that same list loaded
// (an account's Owned/Wishlist, a specific bundle), unlike /game/<appid>, which works for anyone.
function copyPanelLink(e: MouseEvent, copied: Node) {
  const game = panelGame();
  if (!game) return;
  copyWithFeedback(e.currentTarget as HTMLElement, absoluteUrl(`/game/${game.appid}`), { copied });
}

// The ground's tint from the open game's table thumbnail, the image most likely cached already.
createRoot(() => {
  let tintedUrl: string | null | undefined;
  createEffect(() => {
    const g = panelGame();
    const url = g && (g.thumb || g.capsule);
    // Under the lightbox it's unseen, and each game step's capsule fetch competed with its picture: sampled on close.
    if (lightboxOpen() || url === tintedUrl) return;
    tintedUrl = url;
    const panel = document.getElementById('game-panel');
    panel?.style.removeProperty('--panel-tint');
    if (!panel || !url) return;
    void sampleArtTint(url).then((tint) => {
      if (panelGame() !== g) {
        if (tintedUrl === url) tintedUrl = undefined; // dropped: sampled again when this art is back
        return;
      }
      if (tint) panel.style.setProperty('--panel-tint', tint);
    });
  });
});

// Opens a DLC, the base game or a similar game through the host, the game left going on the trail. `name`, already
// known, avoids a title flash while the host fetches.
function navigateToGame(appid: number, name: string) {
  const game = panelGame();
  if (!game) return;
  // See nextHopHistory (panelHistory.ts) for the push-vs-pop rule.
  setPanelHistory((hist) => nextHopHistory(hist, { appid: game.appid, name: game.name }, appid));
  pendingHopAppid = appid;
  panelOptions.onNavigateGame(appid, name);
}

// The header's "← Back" button.
function panelGoBack() {
  const hist = panelHistory();
  if (!hist.length) return;
  const prev = hist[hist.length - 1];
  setPanelHistory(hist.slice(0, -1));
  pendingHopAppid = prev.appid;
  panelOptions.onNavigateGame(prev.appid, prev.name);
}

export function panelOpen(game: ReadonlyGame) {
  // Every opener (a table row, a search-box pick, prev/next/random, a deep link) starts a fresh
  // browsing trail — except the DLC/base-game hop this panel started itself, which arrives here
  // with `pendingHopAppid` armed (see its own comment above). Consumed either way: if some
  // *other* game opens first, that hop never completed and the trail it belonged to is stale.
  const isHop = pendingHopAppid === game.appid;
  pendingHopAppid = null;
  if (!isHop) setPanelHistory([]);
  pushOverlayEntry('panel', () => panelClose(), urlWithoutPanel);
  setPanelGame(game);
  resetHero();
  // A reopen from inside the panel or its lightbox (↑/↓, a DLC hop) keeps the original opener.
  const active = document.activeElement as HTMLElement | null;
  if (active && active !== document.body && !active.closest('#game-panel, #screenshot-lightbox'))
    panelPrevFocus = isTextEntry(active) ? null : active; // refocusing the search box would open a phone's keyboard
  document.getElementById('panel-body')!.scrollTop = 0;
  for (const ghost of document.querySelectorAll('.panel-ghost')) ghost.remove();
  document.getElementById('game-panel')!.classList.add('open');
  focusPanel();
}

// Every open lands on the title: it renders at once, announces the game, and Enter there triggers nothing.
function focusPanel() {
  document.getElementById('panel-title')?.focus();
  // Opened from inside an effect (a /game/:appid load), the body renders only once it ends;
  // focus a caller moved meanwhile (Search's stepping, onto the row) stays where it put it.
  const left = document.activeElement;
  queueMicrotask(() => {
    if (isPanelOpen() && (document.activeElement === left || focusLost()))
      document.getElementById('panel-title')?.focus();
  });
}

// `leavingRoute`: the route is unmounting under a navigation — its host keeps `?game=` on the
// history entry being left (see `onClose`), so Back to it reopens the game.
export function panelClose({ leavingRoute = false, animate = true } = {}) {
  const game = panelGame();
  if (!game) return;
  if (animate && !leavingRoute) leavePanelGhost();
  setPanelGame(null);
  // Closing the panel ends whatever DLC browsing trail was in progress — including a hop that
  // was handed off but never opened (a bad appid, a failed lookup), which must not be left armed
  // to attach a stale trail to some later, unrelated open of that same game.
  setPanelHistory([]);
  pendingHopAppid = null;
  document.getElementById('game-panel')!.classList.remove('open');
  clearPanelNav();
  // The shown game's row first: after ↑/↓ or a deep link, the opener is a stale row or the panel itself.
  // Neither when the page goes too, nor the page itself over focus already moved elsewhere (a link followed).
  const pageStays = !leavingRoute && !overlayClosesPage('panel');
  const refocused =
    pageStays && (focusGameRow(document.querySelector('main'), game.appid) || focusVisible(panelPrevFocus));
  if (!refocused && (focusLost() || document.activeElement?.closest('#game-panel'))) handOffFocus();
  panelPrevFocus = null;
  // Every close path funnels through here — the × button is bound straight to this function
  // (see initPanel above), and swipe-to-close calls it directly too — so this is the one place
  // host-specific close cleanup (clearing `?game=`/`&shot=` from the URL, resetting the host's
  // own "active game" state) can hook in without every
  // host having to remember to wrap all of those paths itself.
  panelOptions.onClose({ leavingRoute });
  popOverlayEntry('panel');
}

// Its content goes at once on close, so a copy slides out in its place; one stripped of ids and
// names, which would otherwise answer the live panel's lookups (and join its radio groups).
function leavePanelGhost() {
  if (prefersReducedMotion() || document.body.classList.contains('lb-open')) return;
  const panel = document.getElementById('game-panel')!;
  const ghost = panel.cloneNode(true) as HTMLElement;
  const refs = ['id', 'name', 'aria-labelledby', 'aria-controls'];
  for (const el of [ghost, ...ghost.querySelectorAll(refs.map((attr) => `[${attr}]`).join(', '))])
    for (const attr of refs) el.removeAttribute(attr);
  ghost.className = 'panel-ghost';
  ghost.inert = true;
  ghost.ariaHidden = 'true';
  ghost.addEventListener('animationend', () => ghost.remove(), { once: true });
  panel.after(ghost);
  ghost.querySelector('.panel-body')!.scrollTop = panel.querySelector('.panel-body')!.scrollTop;
}

// A YYYY-MM-DD date as a <time>, readable by machines; anything else (a coarse "Q4 2026") as plain text.
function DayText(props: { text: string }): JSX.Element {
  return (
    <Show when={/^\d{4}-\d{2}-\d{2}$/.test(props.text)} fallback={props.text}>
      <time datetime={props.text}>{props.text}</time>
    </Show>
  );
}

// "DLC for <Base Game>", only for a game that is itself DLC (`meta.fullgame`, see extractAppDetails in lib/steam.js).
function BaseGameLink(props: { game: ReadonlyGame }): JSX.Element {
  const fg = () => props.game.details?.meta?.fullgame;
  const onClick = (e: MouseEvent) => {
    const base = fg();
    if (!base || !isPlainClick(e)) return;
    e.preventDefault();
    navigateToGame(base.appid, base.name || '');
  };
  return (
    <Show when={fg()}>
      {(base) => (
        <>
          DLC for{' '}
          <a class="panel-basegame-link" href={withAccountParam(`/game/${base().appid}`)} onClick={onClick}>
            {base().name || `App ${base().appid}`}
          </a>
        </>
      )}
    </Show>
  );
}

function sortDlcByRelease(list: DlcEntry[]) {
  const sortKey = (d: DlcEntry) => {
    const t = d.releaseDate ? Date.parse(d.releaseDate) : NaN;
    return Number.isNaN(t) ? -Infinity : t;
  };
  return list.slice().sort((a, b) => {
    if (!!a.comingSoon !== !!b.comingSoon) return a.comingSoon ? -1 : 1;
    return sortKey(b) - sortKey(a);
  });
}

function DlcItem(props: { d: DlcEntry }): JSX.Element {
  const onClick = (e: MouseEvent) => {
    if (!isPlainClick(e)) return;
    e.preventDefault();
    navigateToGame(props.d.appid, props.d.name);
  };
  const [broken, setBroken] = createSignal(false);
  return (
    <li>
      <a class="panel-dlc-item" href={withAccountParam(`/game/${props.d.appid}`)} onClick={onClick}>
        <Show when={props.d.capsule && !broken()} fallback={thumbPlaceholder('panel-dlc-capsule', props.d.name)}>
          <img
            class="panel-dlc-capsule"
            ref={fadeInOnLoad}
            src={props.d.capsule}
            alt=""
            loading="lazy"
            onError={() => setBroken(true)}
          />
        </Show>
        <span class="panel-dlc-name">{props.d.name}</span>
      </a>
    </li>
  );
}

// ── The rest of the panel body ───────────────────────────────────────────────
// Small components, each reading only the fields it renders, so a field streaming in patches just what shows it.

// ── The tiles: Weighted Rating | Linux/Deck, To beat | Achievements ─────────────────────────────

const HLTB_PARTS = [
  ['main', 'Main Story'],
  ['extra', 'Main + Extra'],
  ['completionist', 'Completionist'],
] as const;

// A details source (the stream's) that didn't answer: ↻'s refetch is its retry. One refused for this client offers none.
const detailsFailed = (source: string, sources: string[]) => () =>
  sources.some((s) => panelGame()?.failedSources?.includes(s))
    ? { message: `${source} didn't answer`, retry: () => void refreshOpenGame() }
    : { message: refusalText() };

const steamRatingMissed = (game: ReadonlyGame) =>
  !!game.failedSources?.includes('rating') || !!game.refusedSources?.includes('rating');

// Why the press scores are missing: undefined when they came, are coming, or ITAD isn't configured.
function criticsMissed(game: ReadonlyGame): 'failed' | 'refused' | undefined {
  if (shownValue(panelResources.critics) !== null || isItadOff()) return undefined;
  return criticsRefusal(game.appid) ? 'refused' : 'failed';
}

interface ScoreFig {
  score: number;
  text: string;
  qualifier: string | null;
}

const criticFig = (s: CriticScore | null | undefined): ScoreFig | null =>
  s ? { score: s.score, text: String(s.score), qualifier: s.count ? plural(s.count, 'critic') : null } : null;

// A source's score linking its reviews, over how many it counts; `none` in its place when there is none.
function RatingFig(props: { name: string; url?: string | null; fig: ScoreFig | null; none: string }): JSX.Element {
  return (
    <div class="panel-fig">
      <dt>
        <Show when={safeHref(props.url)} fallback={props.name}>
          {(href) => (
            <a class="panel-fig-link" href={href()} target="_blank" rel="noopener">
              {props.name} ↗
            </a>
          )}
        </Show>
      </dt>
      <Show when={props.fig} fallback={<dd class="panel-fig-none">{props.none}</dd>}>
        {(f) => (
          <>
            <dd style={{ color: scoreColor(f().score) }}>{f().text}</dd>
            <Show when={f().qualifier}>{(q) => <dd class="panel-fig-none">{q()}</dd>}</Show>
          </>
        )}
      </Show>
    </div>
  );
}

const steamReviewsUrl = (appid: number) => `https://store.steampowered.com/app/${appid}/#app_reviews_hash`;

function RatingBody(props: { game: ReadonlyGame }): JSX.Element {
  const r = () => props.game.details?.rating;
  const weighted = () => Math.round(computeSteamdbRating(r()?.positive ?? 0, r()?.total ?? 0) ?? 0);
  const steamPct = () => (r()?.total ? Math.round((r()!.positive / r()!.total) * 100) : 0);
  const steam = (): ScoreFig | null =>
    r()
      ? {
          score: steamPct(),
          text: `${steamPct()}%`,
          qualifier: plural(r()!.total, 'review'),
        }
      : null;
  const critics = () => shownValue(panelResources.critics);
  // Steam's store page lacks many games' Metacritic score; it stands in when ITAD has none.
  const mc = (): CriticScore | null | undefined => {
    const meta = props.game.details?.meta?.metacritic;
    return critics()?.metacritic ?? (meta && { ...meta, count: null });
  };
  const noSteam = () => {
    if (props.game.pendingSources?.includes('rating')) return 'still loading';
    if (props.game.refusedSources?.includes('rating')) return 'not looked up';
    return steamRatingMissed(props.game) ? "didn't answer" : '—';
  };
  // Why a press score is missing, ITAD's answer being the last word.
  const noScore = (steamPending = false) => {
    if (critics() === undefined || steamPending) return 'still loading';
    const missed = criticsMissed(props.game);
    return missed ? (missed === 'refused' ? 'not looked up' : "didn't answer") : '—';
  };
  const failed = detailsFailed('Steam reviews', ['rating']);
  return (
    <>
      {/* Open with no Steam rating only for its press scores (ratingSummary). */}
      <Show when={!r() && steamRatingMissed(props.game)}>
        <SourceFailed {...failed()} />
      </Show>
      <dl class="panel-figs">
        <RatingFig name="Steam" url={steamReviewsUrl(props.game.appid)} fig={steam()} none={noSteam()} />
        <RatingFig
          name="Metacritic"
          url={mc()?.url}
          fig={criticFig(mc())}
          none={noScore(props.game.pendingSources?.includes('meta'))}
        />
        <Show when={!(critics() === null && isItadOff())}>
          <RatingFig
            name="OpenCritic"
            url={critics()?.opencritic?.url}
            fig={criticFig(critics()?.opencritic)}
            none={noScore()}
          />
        </Show>
      </dl>
      {/* The tile's figure, explained only where it isn't Steam's own. */}
      <Show when={r() && weighted() !== steamPct()}>
        <p class="panel-card-text">
          Weighted {weighted()}: Steam's {steamPct()}% pulled toward 50%, more so the fewer the reviews.
        </p>
      </Show>
    </>
  );
}

// The game's page, or a search for it when HLTB has no match.
function HltbLink(props: { game: ReadonlyGame }): JSX.Element {
  const id = () => props.game.details?.hltb?.id;
  return (
    <a
      class="panel-card-link"
      href={
        id()
          ? `https://howlongtobeat.com/game/${id()}`
          : `https://howlongtobeat.com/?q=${encodeURIComponent(props.game.name)}`
      }
      target="_blank"
      rel="noopener"
    >
      HowLongToBeat ↗
    </a>
  );
}

function ToBeatBody(props: { game: ReadonlyGame }): JSX.Element {
  const h = () => props.game.details?.hltb;
  return (
    <>
      <dl class="panel-figs">
        <For each={HLTB_PARTS}>
          {([key, label]) => (
            <Show when={h()?.[key]}>
              {(v) => (
                <div class="panel-fig">
                  <dt>{label}</dt>
                  <dd>{spacedHours(v())}</dd>
                </div>
              )}
            </Show>
          )}
        </For>
        <Show when={!HLTB_PARTS.some(([key]) => h()?.[key]) && h()?.all}>
          {(v) => (
            <div class="panel-fig">
              <dt>All PlayStyles</dt>
              <dd>{spacedHours(v())}</dd>
            </div>
          )}
        </Show>
      </dl>
      <HltbLink game={props.game} />
    </>
  );
}

function PanelTiles(props: { game: ReadonlyGame }): JSX.Element {
  const rating: PanelCardDef = {
    card: 'rating',
    title: 'Rating',
    icon: ThumbsUp,
    summary: () => ratingSummary(props.game, shownValue(panelResources.critics), criticsMissed(props.game)),
    body: <RatingBody game={props.game} />,
    emptyBody: (
      <a class="panel-card-link" href={steamReviewsUrl(props.game.appid)} target="_blank" rel="noopener">
        Steam reviews ↗
      </a>
    ),
    failed: () => {
      if (steamRatingMissed(props.game)) return detailsFailed('Steam reviews', ['rating'])();
      const refusal = criticsRefusal(props.game.appid);
      return refusal
        ? { message: refusal }
        : { message: "IsThereAnyDeal didn't answer", retry: () => void refreshOpenGame() };
    },
  };
  const linuxDeck: PanelCardDef = {
    card: 'linux-deck',
    title: 'Linux/Deck',
    icon: Gamepad2,
    summary: () => linuxDeckSummary(props.game),
    body: null,
    href: () => `https://www.protondb.com/app/${props.game.appid}`,
  };
  const toBeat: PanelCardDef = {
    card: 'to-beat',
    title: 'To beat',
    icon: Timer,
    summary: () => toBeatSummary(props.game),
    body: <ToBeatBody game={props.game} />,
    emptyBody: <HltbLink game={props.game} />,
    failed: detailsFailed('HowLongToBeat', ['hltb']),
    sectionId: 'panel-section-hltb',
  };
  return (
    <>
      <PanelTileRow first={rating} second={linuxDeck} />
      <PanelTileRow first={toBeat} second={achievementsTile(props)} />
    </>
  );
}

const SIMILAR_SHOWN = 5;

const steamMoreLikeUrl = (appid: number): string => `https://store.steampowered.com/recommended/morelike/app/${appid}/`;

// Each name once with every role it has here; a developer that also publishes opens as developer.
function gameCreators(
  meta: Pick<GameMeta, 'developers' | 'publishers'> | null | undefined,
): { name: string; role: CreatorRole; label: string }[] {
  const devs = meta?.developers ?? [];
  const pubs = meta?.publishers ?? [];
  return [
    ...devs.map((name) => ({
      name,
      role: 'developer' as const,
      label: pubs.includes(name) ? 'developer & publisher' : 'developer',
    })),
    ...pubs
      .filter((name) => !devs.includes(name))
      .map((name) => ({ name, role: 'publisher' as const, label: 'publisher' })),
  ];
}

function MoreFrom(props: { game: ReadonlyGame }): JSX.Element {
  const location = useLocation();
  const creators = createMemo(() => gameCreators(metaOrBasics(props.game.details)));
  const matches = useCurrentMatches();
  // The matched <Route>'s role (AppRoot.tsx), not pathname: the router ignores case and a trailing slash.
  const isOpen = (role: CreatorRole, name: string) =>
    matches().at(-1)?.route.info?.role === role && new URLSearchParams(location.search).get('name')?.trim() === name;
  return (
    <Show when={creators().length}>
      <div class="panel-similar-more">
        More from:{' '}
        <For each={creators()}>
          {(c, i) => (
            <>
              {i() > 0 && ' · '}
              <Show
                when={!isOpen(c.role, c.name)}
                fallback={
                  <span class="panel-similar-more-current" aria-current="page">
                    {c.name}
                  </span>
                }
              >
                <a
                  href={withAccountParam(`${creatorListPath(c.role, c.name)}&game=${props.game.appid}`)}
                  aria-label={`All games by ${c.name} (${c.label})`}
                >
                  {c.name}
                </a>
              </Show>{' '}
              <span class="panel-similar-role">({c.label})</span>
            </>
          )}
        </For>
      </div>
    </Show>
  );
}

// ── The lower cards: DLC | Owned by (DLC alone, wide, without owners), About, Tags, Similar, News ──

const decodeHtml = (html: string) => new DOMParser().parseFromString(html, 'text/html').body.textContent || '';

// Most recently played first. Steam's last-played can be 0 with a playtime; the other way round is assumed.
function OwnersBody(): JSX.Element {
  const sorted = createMemo(() => sortOwners((panelResources.owners() ?? []).flatMap((p) => p.owners)));
  const maxMinutes = createMemo(() => Math.max(...sorted().map((o) => o.minutes)));
  return (
    <ul class="panel-owners" role="list">
      <For each={sorted()}>
        {(o) => {
          const lastPlayed = fmtLastPlayed(o.lastPlayedSec);
          const playtime = fmtPlaytime(o.minutes);
          const lastPlayedText = lastPlayed || (o.minutes > 0 ? 'last played unknown' : '');
          const unplayed = lastPlayed ? 'no playtime recorded' : 'never played';
          return (
            <li class="panel-owner">
              <div class="panel-owner-top">
                <span class="panel-owner-name">{o.name}</span>
                <span class="panel-owner-lastplayed">
                  <DayText text={lastPlayedText} />
                </span>
              </div>
              <div class="panel-owner-meter-track">
                <div class="panel-owner-meter-fill" style={{ width: `${ownerMeterPct(o.minutes, maxMinutes())}%` }} />
              </div>
              <span class="panel-owner-playtime">{playtime ? `${playtime} played` : unplayed}</span>
            </li>
          );
        }}
      </For>
    </ul>
  );
}

function DlcBody(props: { game: ReadonlyGame }): JSX.Element {
  const dlcIds = () => props.game.details?.meta?.dlc ?? [];
  // Whichever entries have already resolved, tagged with their appid so another game's never show.
  const loaded = () => {
    const partial = panelResources.dlcPartial();
    return (partial?.appid === props.game.appid ? partial.entries : []).filter((d): d is DlcEntry => d != null);
  };
  // One list for streaming and done, sorted throughout: entries already shown keep their element.
  const entries = createMemo(() =>
    sortDlcByRelease(panelResources.dlc.loading ? loaded() : (panelResources.dlc() ?? [])),
  );
  const notShown = () => dlcIds().length - panelResources.dlcShown();
  return (
    <>
      <Show
        when={entries().length}
        fallback={
          <Show
            when={!panelResources.dlc.loading && panelResources.dlc() !== undefined}
            fallback={<span class="sk panel-card-body-sk" />}
          >
            <div class="panel-no-data">
              {panelResources.dlc() === null ? "Couldn't load DLC details." : 'No DLC details available.'}
            </div>
          </Show>
        }
      >
        <ul class="panel-dlc-items" role="list">
          <For each={entries()}>{(d) => <DlcItem d={d} />}</For>
        </ul>
        <Show
          when={panelResources.dlc.loading}
          fallback={
            <Show when={notShown() > 0}>
              <button
                type="button"
                class="btn btn--default btn--default-dlc"
                onClick={() => panelResources.showMoreDlc(props.game.appid)}
              >
                {notShown() > DLC_PAGE ? `Show ${DLC_PAGE} more of ${notShown()}` : `Show ${notShown()} more`}
              </button>
            </Show>
          }
        >
          <Show when={panelResources.dlcShown() - entries().length}>
            {(n) => <div class="panel-dlc-loading-more">Loading {n()} more…</div>}
          </Show>
        </Show>
      </Show>
      <a
        class="panel-card-link"
        href={`https://store.steampowered.com/dlc/${props.game.appid}/`}
        target="_blank"
        rel="noopener"
      >
        All DLC on Steam ↗
      </a>
    </>
  );
}

function NewsBody(props: { game: ReadonlyGame }): JSX.Element {
  return (
    <>
      <ul class="panel-news" role="list">
        <For each={panelResources.news.latest ?? []}>
          {(n) => (
            <li>
              <a class="panel-news-item" href={safeHref(n.url) || undefined} target="_blank" rel="noopener">
                <span class="panel-news-title">{n.title}</span>
                <span class="panel-news-meta">
                  <DayText text={fmtLastPlayed(n.date)} />
                  {n.feedLabel ? ` · ${n.feedLabel}` : ''}
                </span>
              </a>
            </li>
          )}
        </For>
      </ul>
      <a
        class="panel-card-link"
        href={`https://store.steampowered.com/news/app/${props.game.appid}`}
        target="_blank"
        rel="noopener"
      >
        All news on Steam ↗
      </a>
    </>
  );
}

// Grouped by kind, so a pill needs no colour key; a tag that is also a genre shows once, as the genre.
const TAG_GROUPS = [
  { key: 'genres', label: 'Genres', kind: 'genre' },
  { key: 'tags', label: 'Tags', kind: 'tag' },
  { key: 'categories', label: 'Features', kind: 'category' },
] as const;

// A pill filtering its column where the list can filter, else a label.
function TagChip(props: {
  dim: (typeof TAG_GROUPS)[number]['key'];
  kind: string;
  value: string;
  weight?: number | null;
  icon?: JSX.Element;
}): JSX.Element {
  // "Co-op" can be both a tag and a feature: two pills a screen reader must tell apart.
  const name = () => `${props.value}, ${props.kind}`;
  const title = () => (props.weight == null ? undefined : `${Math.round(props.weight * 100)}% of the top tag's votes`);
  const gauge = () =>
    props.weight == null ? null : <span class="tag-weight" style={{ width: `${props.weight * 100}%` }} />;
  return (
    <Show
      when={panelOptions.tagsFilterable()}
      fallback={
        <Chip kind="label" class="chip--label-tag" title={title()}>
          {props.icon}
          <span aria-hidden="true">{props.value}</span>
          <span class="visually-hidden">{name()}</span>
          {gauge()}
        </Chip>
      }
    >
      <Chip
        kind="filter"
        class="chip--filter-tag"
        pressed={panelOptions.isTagActive(props.dim, props.value)}
        aria-label={name()}
        title={title()}
        onClick={() => panelOptions.onTagClick(props.dim, props.value)}
      >
        {props.icon}
        {props.value}
        {gauge()}
      </Chip>
    </Show>
  );
}

function TagsBody(props: { game: ReadonlyGame }): JSX.Element {
  const groups = createMemo(() => {
    const meta = props.game.details?.meta;
    const genres = [...(meta?.genres ?? [])].sort((a, b) => a.localeCompare(b));
    const modes = new Set<string>(playModes(meta?.categories));
    const items = {
      genres,
      tags: tagNames(props.game.details).filter((t) => !genres.includes(t)),
      // Play modes already show under the panel's header.
      categories: (meta?.categories ?? []).filter((c) => !modes.has(c)).sort((a, b) => a.localeCompare(b)),
    };
    return TAG_GROUPS.map((g) => ({ ...g, items: items[g.key] })).filter((g) => g.items.length);
  });
  const weight = (dim: string, v: string) => (dim === 'tags' ? (props.game.details?.tagWeights?.[v] ?? null) : null);
  return (
    <dl class="panel-tag-groups">
      <For each={groups()}>
        {(group) => (
          <div class="panel-tag-group">
            <dt>{group.label}</dt>
            <dd class="panel-tags">
              <For each={group.items}>
                {(v) => <TagChip dim={group.key} kind={group.kind} value={v} weight={weight(group.key, v)} />}
              </For>
            </dd>
          </div>
        )}
      </For>
    </dl>
  );
}

const PLAY_MODE_ICONS: Record<PlayModeFeature, () => JSX.Element> = {
  'Single-player': () => <User />,
  'Multi-player': () => <Users />,
  MMO: () => <Globe />,
  'Co-op': () => <Users />,
  'Online Co-op': () => <Users />,
  'LAN Co-op': () => <Network />,
  'Shared/Split Screen Co-op': () => <Columns2 />,
  PvP: () => <Swords />,
  'Online PvP': () => <Swords />,
  'LAN PvP': () => <Network />,
  'Shared/Split Screen PvP': () => <Columns2 />,
  'Shared/Split Screen': () => <Columns2 />,
  'Cross-Platform Multiplayer': () => <MonitorSmartphone />,
  'Remote Play Together': () => <Wifi />,
  'Full controller support': () => <Gamepad2 />,
  'Partial Controller Support': () => <Gamepad2 />,
};

const MISSING_FEATURE_ICONS: Record<MissingFeature, () => JSX.Element> = {
  'No single-player': () => <User />,
  'No controller support': () => <Gamepad2 />,
  'No Steam Cloud': () => <Cloud />,
  'No Family Sharing': () => <House />,
};

// Who the game plays with and how, in plain view: the question a comparison is opened for. Then what it lacks, as
// labels: no column value to filter by.
function KeyFeatures(props: { game: ReadonlyGame }): JSX.Element {
  const modes = createMemo(() => playModes(props.game.details?.meta?.categories));
  const missing = createMemo(() => missingFeatures(props.game.details?.meta));
  return (
    <Show when={modes().length || missing().length}>
      <ul class="panel-key-features" aria-label="Key features">
        <For each={modes()}>
          {(m) => (
            <li>
              <TagChip dim="categories" kind="category" value={m} icon={PLAY_MODE_ICONS[m]()} />
            </li>
          )}
        </For>
        <For each={missing()}>
          {(m) => (
            <li>
              <Chip kind="label" class="chip--label-missing" title="Not listed on the game's Steam store page">
                <span class="crossed-icon">{MISSING_FEATURE_ICONS[m]()}</span>
                {m}
              </Chip>
            </li>
          )}
        </For>
      </ul>
    </Show>
  );
}

type SimilarLibrary = { taste: ReturnType<typeof loadTaste>; similar: ReturnType<typeof similarInLibrary> | null };

// The account's owned games closest by tags, from Owned's device cache; Steam's page covers the whole store.
function SimilarBody(props: {
  game: ReadonlyGame;
  shown: boolean;
  library: SimilarLibrary;
  account: string;
}): JSX.Element {
  const hasTags = () => tagNames(props.game.details).length > 0;
  return (
    <>
      <MoreFrom game={props.game} />
      <Show when={props.shown && hasTags()}>
        <Show
          when={props.library.similar?.length}
          fallback={
            <div class="panel-similar-empty">
              {props.library.taste?.games.length ? (
                'No close match in this library.'
              ) : (
                <>
                  Open <A href={withAccountParam('/lists/owned')}>{props.account}'s Owned list</A> once on this device
                  to compare.
                </>
              )}
            </div>
          }
        >
          <ul class="panel-similar-list" role="list">
            <For each={props.library.similar}>
              {(s) => (
                <li>
                  <button
                    class="panel-similar-item"
                    title={`${s.score}% similar by Steam tags`}
                    onClick={() => navigateToGame(s.game.appid, s.game.name)}
                  >
                    <span class="panel-similar-name">{s.game.name}</span>
                    <span class="panel-similar-score">{s.score}%</span>
                  </button>
                </li>
              )}
            </For>
          </ul>
        </Show>
      </Show>
      {/* A standalone lookup isn't a row, so the list has nothing to rank against it. */}
      <Show when={panelOptions.hasList() && !props.game.standalone && hasTags()}>
        <button
          class="btn btn--default btn--default-similar"
          onClick={() =>
            panelOptions.setSimilarTo(panelOptions.similarTo() === props.game.appid ? null : props.game.appid)
          }
        >
          <Show
            when={panelOptions.similarTo() === props.game.appid}
            fallback={
              <>
                <ArrowUpDown /> Sort list by similarity
              </>
            }
          >
            <X /> Stop sorting by similarity
          </Show>
        </button>
      </Show>
      <a class="panel-card-link" href={steamMoreLikeUrl(props.game.appid)} target="_blank" rel="noopener">
        More like this on Steam ↗
      </a>
    </>
  );
}

function PanelLowerCards(props: { game: ReadonlyGame }): JSX.Element {
  const storeFailed = detailsFailed('Steam store', ['meta']);
  const dlc: PanelCardDef = {
    card: 'dlc',
    title: 'DLC',
    icon: Package,
    summary: () =>
      dlcSummary(
        props.game,
        panelResources.dlcShown() && !panelResources.dlc.loading ? panelResources.dlc.latest : undefined,
      ),
    body: <DlcBody game={props.game} />,
    failed: storeFailed,
    sectionId: 'panel-section-dlc',
  };
  const ownedBy: PanelCardDef = {
    card: 'owned-by',
    title: 'Owned by',
    icon: Users,
    summary: () => ownedBySummary(panelResources.owners.loading ? undefined : panelResources.owners()),
    body: <OwnersBody />,
    failed: () => ({ message: "Steam didn't answer." }),
    wordFig: true,
    sectionId: 'panel-section-owners',
  };
  const about: PanelCardDef = {
    card: 'about',
    title: 'About',
    icon: Info,
    summary: () => aboutSummary(props.game, decodeHtml),
    body: (
      <p class="panel-desc" id="panel-desc">
        {decodeHtml(metaOrBasics(props.game.details)?.description ?? '')}
      </p>
    ),
    failed: storeFailed,
  };
  const tags: PanelCardDef = {
    card: 'tags',
    title: 'Tags & details',
    icon: Tag,
    summary: () => tagsSummary(props.game),
    body: <TagsBody game={props.game} />,
    failed: detailsFailed('Steam', ['tags', 'meta']),
  };
  const account = () => getEffectiveCurrentAccount();
  // On Owned, a row's closest owned games are the list's own Sort list by similarity.
  const similarShown = () => !!account() && !(panelOptions.isOwnedList() && !props.game.standalone);
  // Per game opened, so a library Owned cached meanwhile shows up.
  const library = createMemo((): SimilarLibrary => {
    const taste = similarShown() ? loadTaste(account()!.id) : null;
    return { taste, similar: taste && similarInLibrary(taste, props.game, SIMILAR_SHOWN) };
  });
  const accountLabel = () => (account() ? accountDisplayLabel(account()!) : '');
  const similar: PanelCardDef = {
    card: 'similar',
    title: 'Similar games',
    icon: Sparkles,
    summary: () =>
      similarSummary(props.game, {
        library:
          similarShown() && tagNames(props.game.details).length
            ? library().taste && {
                size: library().taste!.games.length,
                closest: library().similar?.map((s) => s.game.name) ?? [],
              }
            : undefined,
        account: similarShown() ? accountLabel() : null,
      }),
    body: <SimilarBody game={props.game} shown={similarShown()} library={library()} account={accountLabel()} />,
    sectionId: 'panel-section-similar',
  };
  const latestNews = () => shownValue(panelResources.news);
  const news: PanelCardDef = {
    card: 'news',
    title: 'News',
    icon: Newspaper,
    summary: () => newsSummary(latestNews()) ?? { kind: 'text', state: 'empty', text: 'no posts' },
    body: <NewsBody game={props.game} />,
    failed: () => ({ message: "Steam didn't answer.", retry: () => void panelResources.refetchNews() }),
    sectionId: 'panel-section-news',
  };
  // No loading row: most games have no posts, and a row that then went would jump the panel under ↓.
  const hasNews = createMemo(() => latestNews() !== undefined && newsSummary(latestNews()) !== null);
  return (
    <>
      <Show when={hasOwnerSource()} fallback={<PanelWideCard def={dlc} />}>
        <PanelTileRow first={dlc} second={ownedBy} />
      </Show>
      <PanelWideCard def={about} />
      <PanelWideCard def={tags} />
      <PanelWideCard def={similar} />
      <Show when={hasNews()}>
        <PanelWideCard def={news} />
      </Show>
    </>
  );
}

// ⋯ More actions: what leaves for elsewhere (ITAD, Workshop, the website), Present and Copy link,
// so the action row keeps the one primary action and Add to list.
function MoreActions(props: { game: ReadonlyGame; copied: Node }): JSX.Element {
  const links = () =>
    [
      {
        icon: CircleDollarSign,
        label: 'IsThereAnyDeal',
        href: `https://isthereanydeal.com/steam/app/${props.game.appid}`,
      },
      !props.game.loading &&
        (props.game.details?.meta?.categories || []).includes('Steam Workshop') && {
          icon: Wrench,
          label: 'Steam Workshop',
          href: `https://steamcommunity.com/app/${props.game.appid}/workshop/`,
        },
      props.game.details?.meta?.website && {
        icon: Globe,
        label: 'Official website',
        href: props.game.details.meta.website,
      },
    ].filter((it): it is { icon: typeof Globe; label: string; href: string } => !!it);
  // While the hero's media is what's on the second screen, Present turns into its stop.
  const onTv = createMemo(heroOnTv);
  return (
    <Popover
      id="panel-more-menu"
      class="icon-btn--outline icon-btn--outline-panel"
      label="More actions"
      title="More actions"
      panelClass="panel-menu"
      trigger={<Ellipsis />}
      closeOnFocusOut
    >
      <ul>
        <For each={links()}>
          {(it) => (
            <li>
              <a
                class="menu-item menu-item--panel"
                href={safeHref(it.href) || undefined}
                target="_blank"
                rel="noopener"
              >
                <it.icon /> {it.label} ↗
              </a>
            </li>
          )}
        </For>
        <li class="panel-present-item">
          <button
            type="button"
            class="menu-item menu-item--panel"
            classList={{ 'panel-present-btn--on': onTv() }}
            aria-keyshortcuts={onTv() ? undefined : 'P'}
            onClick={() => (onTv() ? stopPresenting() : presentHero())}
          >
            <Cast /> {onTv() ? 'Stop presenting' : 'Present on second screen'}
            <Show when={!onTv()}>
              <Kbd k="P" />
            </Show>
          </button>
        </li>
        <li>
          <button
            type="button"
            class="menu-item menu-item--panel"
            aria-label="Copy link to this game"
            onClick={(e) => copyPanelLink(e, props.copied)}
          >
            <Link /> Copy link
          </button>
        </li>
      </ul>
    </Popover>
  );
}

// The manual lists, each checked while it holds the game: a click adds or removes it, saved at once.
function ListsMenu(props: { appid: number }): JSX.Element {
  // getLists reads a tracked pref: a list made, renamed or synced elsewhere shows up here.
  const lists = createMemo(() => getLists().filter((l) => l.kind === 'manual'));
  // By id: each change stores new list objects, and re-rendering the row would drop its focus.
  const listIds = createMemo(() => lists().map((l) => l.id));
  const holds = (id: string) => lists().some((l) => l.id === id && l.appids?.includes(props.appid));
  const holding = createMemo(() => lists().filter((l) => l.appids?.includes(props.appid)).length);
  let nameInput: HTMLInputElement | undefined;
  const label = () => (holding() ? `In ${holding()} list${holding() === 1 ? '' : 's'}: add or remove` : 'Add to list');
  const toggle = (listId: string, name: string, add: boolean) => {
    if (add) addToManualList({ listId }, [props.appid]);
    else removeAppidsFromList(listId, [props.appid]);
    announce(add ? `Added to "${name}".` : `Removed from "${name}".`);
    panelOptions.onListChanged();
  };
  return (
    <Popover
      id="panel-lists-menu"
      class="btn btn--default btn--default-lists"
      label={label()}
      title={label()}
      panelClass="panel-menu panel-lists-menu"
      trigger={
        <>
          <ListPlus /> {holding() ? `In ${holding()} list${holding() === 1 ? '' : 's'}` : 'Add to list'}
        </>
      }
      closeOnFocusOut
    >
      <ul>
        <For each={listIds()}>
          {(id) => {
            const name = () => lists().find((l) => l.id === id)?.name ?? 'list';
            return (
              <li>
                <label class="menu-item menu-item--panel">
                  <input
                    type="checkbox"
                    checked={holds(id)}
                    onChange={(e) => toggle(id, name(), e.currentTarget.checked)}
                  />
                  {name()}
                </label>
              </li>
            );
          }}
        </For>
        <li>
          <form
            class="panel-lists-new"
            onSubmit={(e) => {
              e.preventDefault();
              const name = nameInput?.value.trim();
              if (!name || !nameInput) return;
              announce(addToManualList({ newName: name }, [props.appid]).message);
              nameInput.value = '';
            }}
          >
            <input ref={nameInput} type="text" aria-label="New list name" placeholder="New list name" />
            <button type="submit" class="btn">
              Create
            </button>
          </form>
        </li>
      </ul>
    </Popover>
  );
}

// The visible age is the oldest of these separately cached sources, so ↻'s tooltip breaks it down per source.
const DETAILS_SOURCES: [keyof DetailsAges, string][] = [
  ['rating', 'Reviews'],
  ['hltb', 'How Long To Beat'],
  ['meta', 'Store details'],
  ['tags', 'Tags'],
  ['protondb', 'ProtonDB'],
];

function refreshTitle(game: ReadonlyGame): string {
  const ages = game.detailsFetchedAts;
  const lines = ages
    ? DETAILS_SOURCES.filter(([key]) => ages[key] !== undefined).map(([key, label]) => `${label}: ${fmtAge(ages[key])}`)
    : [];
  const criticsAt = shownValue(panelResources.critics)?.fetchedAt;
  if (criticsAt !== undefined) lines.push(`Critic scores: ${fmtAge(criticsAt)}`);
  // The price is deliberately conditional: a game whose list already priced it is not re-priced
  // from here (see panelResources.ts's priceSource), which is exactly the case a reader would otherwise
  // have to discover by clicking and watching nothing happen.
  const pricedHere = !listPriced(game);
  return [
    ...lines,
    `${lines.length ? '\n' : ''}Click to re-fetch these, plus news, achievements${pricedHere ? ' and price' : ''}.`,
    // The server keeps a source fetched under FORCE_MIN_AGE_MINUTES ago (default.env).
    'A source fetched minutes ago is kept as it is.',
    ...(pricedHere ? [] : ["The price came from this list — refresh it on the list's own Prices tile."]),
  ].join('\n');
}

function RefreshButton(props: { game: ReadonlyGame }): JSX.Element {
  const age = () => (props.game.detailsFetchedAt === undefined ? '' : fmtAge(props.game.detailsFetchedAt));
  return (
    <Show when={!props.game.loading}>
      <button
        type="button"
        class="btn--sm btn--sm-refresh"
        disabled={panelRefreshing()}
        title={refreshTitle(props.game)}
        aria-label="Refresh details"
        onClick={refreshOpenGame}
      >
        <Show when={age() || panelRefreshing()}>
          <span class="panel-refresh-age">{panelRefreshing() ? 'Refreshing…' : age()}</span>
        </Show>
        <RefreshCw class={`panel-refresh-icon${panelRefreshing() ? ' is-refreshing' : ''}`} />
      </button>
    </Show>
  );
}

// The player's own status for any game (gameStatuses.ts): Steam can't tell it from hours, nor know of one played elsewhere.
function StatusSelect(props: { appid: number }): JSX.Element {
  const status = () => getStatus(props.appid);
  return (
    <select
      class="panel-status"
      classList={{ set: !!status() }}
      aria-label="Status"
      title="Marked finished or abandoned, Play next and a bundle's New to you leave it out"
      value={status() ?? ''}
      onChange={(e) => setStatus(props.appid, (e.currentTarget.value || null) as GameStatus | null)}
    >
      <option value="">{status() ? 'No status' : 'Mark…'}</option>
      <For each={Object.entries(STATUS_LABELS)}>{([value, label]) => <option value={value}>{label}</option>}</For>
    </select>
  );
}

// From the `ownership` resource, not the row's `inLibrary`/`onWishlist`, which a standalone lookup or a DLC hop lacks.
// The links carry `?u=`: they answer for the account on screen, unlike copyPanelLink's canonical address.
function OwnershipRow(props: { game: ReadonlyGame }): JSX.Element {
  const own = () => panelResources.ownership();
  return (
    <Show when={own()?.inLibrary || own()?.onWishlist}>
      <div class="panel-ownership-row">
        <Show when={own()?.inLibrary}>
          <A
            class="chip--status chip--status-owner owned"
            href={withAccountParam(`/lists/owned?game=${props.game.appid}`)}
            aria-label="In library"
            title="In library"
          >
            <Check /> <span class="panel-ownership-label">In library</span>
          </A>
        </Show>
        <Show when={own()?.onWishlist}>
          <A
            class="chip--status chip--status-owner wishlisted"
            href={withAccountParam(`/lists/wishlist?game=${props.game.appid}`)}
            aria-label="On wishlist"
            title="On wishlist"
          >
            <Heart class="wishlist-heart" /> <span class="panel-ownership-label">On wishlist</span>
          </A>
        </Show>
      </div>
    </Show>
  );
}

// Which of a combined list's sources hold the game: a flat list's table doesn't say.
function InSources(props: { appid: number }): JSX.Element {
  const names = createMemo(() => panelOptions.sourcesHolding(props.appid));
  return (
    <Show when={names().length}>
      <p class="panel-sources">In: {names().join(', ')}</p>
    </Show>
  );
}

function PanelRest(props: { game: ReadonlyGame }): JSX.Element {
  // The one deliberate capture of a "reactive variable" in this file: `props.game` is the game
  // *object*, and PanelBody renders this component under a `keyed` <Show>, so a different game
  // means a new PanelRest rather than a new value for this prop. The object itself is a Solid
  // store row, so every `g.field` read below is still tracked individually — capturing the row
  // is not the same thing as capturing a field of it.
  // eslint-disable-next-line solid/reactivity
  const g = props.game;
  const meta = () => g.details?.meta;

  // "← Back" only appears once a DLC hop is actually in progress — a plain table-row click never
  // gets this button, only a game reached by following a DLC link (or by going back through more
  // than one of them) does.
  // Shown by the copy-link button's flash: created here, where an owner can dispose of it.
  const copiedIcon = (
    <span class="panel-copied">
      <Check /> Copied
    </span>
  ) as Node;

  const back = () => {
    const hist = panelHistory();
    return hist.length ? hist[hist.length - 1] : null;
  };

  // Release date and "DLC for X" folded onto one line ("<date> · DLC for X") since both are
  // short, secondary metadata about the same thing. `hasBaseGame` is a plain boolean rather than
  // the rendered element's own truthiness (a `<Component/>` call is truthy regardless of what it
  // renders to, including `null`) so the separator and the link itself can never disagree about
  // whether there's a base game to show.
  const releaseDate = () => metaOrBasics(g.details)?.releaseDate;
  const hasBaseGame = () => !g.loading && !!meta()?.fullgame;
  const developer = () => metaOrBasics(g.details)?.developers?.[0];

  return (
    <>
      <div class="panel-header-sticky">
        <Show when={back()}>
          {(prev) => (
            <button
              type="button"
              class="btn--text btn--text-back"
              title={`Back to ${prev().name}`}
              aria-label={`Back to ${prev().name}`}
              onClick={panelGoBack}
            >
              <ChevronLeft /> {prev().name}
            </button>
          )}
        </Show>
        <div class="panel-title-row">
          <div>
            {/* The `App <appid>` fallback is presentational only — a game looked up by bare appid
                has no name at all until store metadata resolves one, and nothing persists this
                string as if it were a real title (see ListRoute.tsx's recents mapping). */}
            <h2 class="panel-title" id="panel-title" tabindex="-1">
              {g.name || `App ${g.appid}`}
            </h2>
            {/* date · developer · base game · ownership · Status · the details' age, which is ↻ */}
            <div class="panel-meta">
              <Show when={releaseDate()}>{(r) => <DayText text={fmtReleaseDate(r())} />}</Show>
              <Show when={developer()}>
                {(name) => (
                  <>
                    <Show when={releaseDate()}>
                      <span class="panel-meta-sep" aria-hidden="true">
                        ·
                      </span>
                    </Show>
                    <a
                      class="panel-developer"
                      href={withAccountParam(`${creatorListPath('developer', name())}&game=${g.appid}`)}
                      aria-label={`All games by ${name()} (developer)`}
                    >
                      {name()}
                    </a>
                  </>
                )}
              </Show>
              <Show when={hasBaseGame()}>
                <Show when={releaseDate() || developer()}>
                  <span class="panel-meta-sep" aria-hidden="true">
                    ·
                  </span>
                </Show>
                <BaseGameLink game={g} />
              </Show>
              <OwnershipRow game={g} />
              <Show when={showingMyAccount()}>
                <StatusSelect appid={g.appid} />
              </Show>
              <RefreshButton game={g} />
            </div>
          </div>
        </div>
        <div class="panel-actions">
          <a
            class="btn btn-primary btn--default btn--default-store"
            href={`https://store.steampowered.com/app/${g.appid}`}
            target="_blank"
            rel="noopener"
          >
            <ShoppingCart /> Steam Store
          </a>
          <ListsMenu appid={g.appid} />
          <MoreActions game={g} copied={copiedIcon} />
        </div>
      </div>
      <KeyFeatures game={g} />
      {/* A free demo is a "try before you buy" call to action, not supplementary info like the
          Website/Workshop links tucked into "⋯ More". */}
      <Show when={!g.loading && g.details?.demo}>
        {(demo) => (
          <a
            class="btn panel-demo-banner"
            href={safeHref(`https://store.steampowered.com/app/${demo()}`) || undefined}
            target="_blank"
            rel="noopener"
          >
            <Gamepad2 class="panel-demo-banner-icon" /> Try the Free Demo
          </a>
        )}
      </Show>
      <InSources appid={g.appid} />
      <NoteCard game={g} />
      <PanelTiles game={g} />
      <PriceCard
        game={g}
        retryRowPrice={panelOptions.canRetryPrice() ? () => panelOptions.onRetryPrice(g) : undefined}
      />
      <PanelLowerCards game={g} />
    </>
  );
}

function PanelBody(): JSX.Element {
  return (
    <>
      <PanelHero />
      {/* `keyed`, so the body below is rebuilt when the panel moves to a *different game* — and
          only then. Every field of the game itself is read reactively off the store row (see
          PanelRest), so data streaming in for the game already on screen patches the one thing it
          changed instead of re-rendering anything. */}
      <Show when={panelGame()} keyed>
        {(game) => <PanelRest game={game} />}
      </Show>
    </>
  );
}

function initPanelSwipe() {
  const panel = document.getElementById('game-panel')!;
  let startX = 0,
    startY = 0,
    tracking = false,
    axis: SwipeAxis | null = null;

  panel.addEventListener(
    'touchstart',
    (e) => {
      const target = e.target as Element;
      // A hero with something to step to has its own swipe, which decides later than this one.
      const heroSwipes = !!target.closest('.panel-hero') && heroItems().length > 1;
      if (e.touches.length !== 1 || target.closest('.panel-filmstrip, textarea') || heroSwipes) return;
      startX = e.touches[0].clientX;
      startY = e.touches[0].clientY;
      tracking = true;
      axis = null;
      panel.style.transition = 'none';
    },
    { passive: true },
  );

  panel.addEventListener(
    'touchmove',
    (e) => {
      if (!tracking || e.touches.length !== 1) return;
      const dx = e.touches[0].clientX - startX;
      const dy = e.touches[0].clientY - startY;
      axis ??= decideSwipeAxis(dx, dy, 6);
      if (axis !== 'x' || dx <= 0) return;
      e.preventDefault();
      panel.style.transform = `translateX(${dx}px)`;
    },
    { passive: false },
  );

  function finish(clientX: number) {
    if (!tracking) return;
    tracking = false;
    const dx = clientX - startX;
    if (axis === 'x' && dx > 80) {
      panel.style.transition = 'transform 0.2s ease';
      panel.style.transform = 'translateX(100%)';
      setTimeout(() => {
        panelClose({ animate: false }); // the swipe already slid it out
        panel.style.transition = '';
        panel.style.transform = '';
      }, 200);
    } else {
      if (panel.style.transform) {
        panel.style.transition = 'transform 0.25s ease';
        panel.style.transform = '';
        setTimeout(() => {
          panel.style.transition = '';
        }, 250);
      } else {
        panel.style.transition = '';
      }
    }
  }

  panel.addEventListener('touchend', (e) => finish(e.changedTouches[0].clientX), { passive: true });
  panel.addEventListener(
    'touchcancel',
    () => {
      tracking = false;
      panel.style.transition = 'transform 0.25s ease';
      panel.style.transform = '';
      setTimeout(() => {
        panel.style.transition = '';
      }, 250);
    },
    { passive: true },
  );
}
