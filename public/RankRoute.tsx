// The compare screen of a ranked list (/lists/:listId/rank, see docs/dev/lists-and-accounts.md's
// Ranked lists section): asks one "which do you prefer?" pair at a time and feeds each answer to
// ranking.ts's binary insertion. Every answer is stored right away (listsStore.ts's setRanking),
// so leaving at any point loses nothing; undo is an in-memory stack of previous states.
import { createSignal, createEffect, createMemo, on, onCleanup, onMount, untrack, Show, For, type JSX } from 'solid-js';
import { declareCopiedPrefs } from './prefs.ts';
import ArrowLeft from 'lucide-solid/icons/arrow-left';
import Info from 'lucide-solid/icons/info';
import { createStore } from 'solid-js/store';
import { A, useParams, useNavigate, useLocation } from '@solidjs/router';
import { getList, getRanking, setRanking } from './listsStore.ts';
import { resolveListWithSources, flattenCombineResult, createDefaultFetchers } from './listResolve.ts';
import { createDefaultNaming, listDisplayName } from './listLabels.ts';
import {
  nextPair,
  answer,
  progress,
  withFocus,
  pendingFocus,
  ranks,
  type RankingState,
  type RankingPair,
  type RankingAnswer,
  type RankingOptions,
} from './ranking.ts';
import { setBaseTitle } from './pageTitle.ts';
import { panelOpen, panelClose, isPanelOpen, getPanelGame } from './panel.tsx';
import { isLightboxOpen } from './lightbox.tsx';
import { currentAddress, parseUrlState, setPanelParam, withAccountParam } from './urlState.ts';
import {
  computeSteamdbRating,
  detailsFields,
  noteLimitMessage,
  fetchGameDetails,
  isPlainClick,
  isPrivateLibrary,
  isTextEntry,
  scoreColor,
  steamAppAsset,
} from './utils.ts';
import { registerRouteHandlers } from './AppShell.tsx';
import Kbd from './Kbd.tsx';
import { SteamPrivacyLink } from './SteamPrivacyLink.tsx';
import { focusFirst, focusLost, handOffFocus, keepFocus } from './focusHandoff.ts';
import type { Game, GameDetails, GameDetailsReply } from './types.ts';
import { createStaleGuard } from './staleGuard.ts';

// What a list page hands over as history state; a rank screen opened without it still works.
export type RankState = { rankFocus?: number[]; rankOrder?: number[] };

const MAX_UNDO = 100;
// Tie, Skip and Undo's keys, which wait while the details panel is open.
const ANSWER_KEYS = new Set(['ArrowDown', '=', 's', 'S', 'z', 'Z', 'Backspace']);

export default function RankRoute() {
  const params = useParams();
  const navigate = useNavigate();
  const location = useLocation<RankState | undefined>();
  // The chosen games — from the list page's "Compare selected"/"Rank N games" (history state),
  // stored on the ranking by load() so a later visit resumes on them.
  function focus(): Set<number> | undefined {
    const ids = state()?.focus;
    return ids?.length ? new Set(ids) : undefined;
  }
  // Plus the list page's table sort, which orders the games asked (ranking.ts's RankingOptions).
  function opts(): RankingOptions {
    const order = location.state?.rankOrder;
    return { focus: focus(), order: Array.isArray(order) ? order : undefined };
  }
  // Keeps the table order, drops only the choice.
  function compareAll(): void {
    const current = state();
    const src = source();
    const here = currentAddress();
    navigate(here.pathname + here.search, {
      replace: true,
      state: { rankOrder: location.state?.rankOrder },
    });
    if (!current || !src) return;
    showNext(nextPair(withFocus(current, undefined), src, { order: opts().order }));
  }
  const [title, setTitle] = createSignal('');
  const [status, setStatus] = createSignal('Resolving list…');
  const [isPrivate, setIsPrivate] = createSignal(false); // the status is a private library's
  // A failed Refresh outranks a `{ limited }` reply, until that game's next Refresh succeeds.
  const [refreshFailure, setRefreshFailure] = createSignal<{ appid: number; text: string } | null>(null);
  const [limited, setLimited] = createSignal('');
  const shownStatus = () => status() || refreshFailure()?.text || limited();
  const [source, setSource] = createSignal<Set<number> | null>(null);
  // "Haven't played" only fits games you own; a wishlist or a bundle is about wanting them.
  const excludeLabel = (): string =>
    getList(params.listId!)?.source?.kind === 'account-owned' ? "Haven't played — exclude" : 'Not interested — exclude';
  const [state, setState] = createSignal<RankingState | null>(null);
  const [pair, setPair] = createSignal<RankingPair | null>(null);
  const [undoStack, setUndoStack] = createSignal<RankingState[]>([]);
  const [undoDropped, setUndoDropped] = createSignal(false); // by another tab's write (followStored)
  // X (exclude) or I (details panel) arms an action; the next ←/→ says which side.
  const [armed, setArmed] = createSignal<'exclude' | 'info' | null>(null);
  const excludeArmed = () => armed() === 'exclude';
  // Store-backed, so the panel showing one of them updates in place when its details land or refresh.
  const [games, setGames] = createStore<Record<number, Game>>({});
  const loadGuard = createStaleGuard();

  // The ranking as this tab last stored or read it: the state shown can be ahead (a pair's cursor
  // isn't saved, a refused write isn't stored), so another tab's write is told apart from it.
  let lastStored = '';
  function store(listId: string, ranking: RankingState): void {
    lastStored = ''; // the write reruns followStored's effect at once: not another tab's
    setRanking(listId, ranking);
    lastStored = JSON.stringify(getRanking(listId));
  }
  // Shows the next pair; `save` also stores the ranking it came with.
  function showNext(next: { state: RankingState; pair: RankingPair | null }, save = true): void {
    setState(next.state);
    setPair(next.pair);
    if (save) store(params.listId!, next.state);
  }

  function listHref(): string {
    return withAccountParam(`/lists/${params.listId}`);
  }

  async function load(): Promise<void> {
    const token = loadGuard.next();
    lastStored = ''; // until this list's ranking is read
    setIsPrivate(false);
    const list = getList(params.listId!);
    if (!list || list.kind !== 'ranked') {
      setStatus("This ranked list isn't in this browser: it was deleted, or it was made in another one.");
      return;
    }
    const name = listDisplayName(list, createDefaultNaming());
    setTitle(name);
    setBaseTitle(`Rank — ${name}`);
    try {
      const { result } = await resolveListWithSources(list, createDefaultFetchers());
      if (loadGuard.isStale(token)) return;
      const appids = flattenCombineResult(result);
      // A new choice replaces the stored one; a used-up one is dropped rather than resumed.
      const incoming = location.state?.rankFocus;
      const saved = getRanking(list.id);
      let stored = saved;
      if (Array.isArray(incoming) && incoming.length) stored = withFocus(saved, incoming);
      else if (saved.focus && !pendingFocus(saved, appids)) stored = withFocus(saved, undefined);
      if (stored !== saved) store(list.id, stored);
      else lastStored = JSON.stringify(saved);
      setState(stored);
      setSource(appids);
      showNext(nextPair(stored, appids, opts()), false);
      restorePanel();
      setUndoStack([]);
      setUndoDropped(false);
      setStatus('');
      setRefreshFailure(null);
      setLimited('');
    } catch (err) {
      if (loadGuard.isStale(token)) return;
      setStatus(`Error: ${(err as Error).message}`);
      setIsPrivate(isPrivateLibrary(err));
    }
  }

  function setDetails(appid: number, data: GameDetailsReply): void {
    setGames(appid, { ...detailsFields(data), name: data.name || `App ${appid}` });
    noteLimitMessage(data.limited);
    if (data.limited) setLimited(data.limited);
  }

  // Cached per appid for this mount; the server's own cache makes a repeat cheap anyway.
  function fetchDetails(appid: number): void {
    if (appid in games) return;
    setGames(appid, { appid, name: `App ${appid}`, loading: true, details: null });
    fetchGameDetails(appid)
      .then((data) => setDetails(appid, data))
      .catch(() => {
        /* card falls back to the header image and appid */
      });
  }

  createEffect(() => {
    const p = pair();
    if (p) {
      fetchDetails(p.candidate);
      fetchDetails(p.opponent);
    }
  });

  // Arriving from a list's button (Rank N games, Re-rank, Continue ranking) leaves focus on <body>.
  let arrived = false;
  createEffect(() => {
    if (arrived || !pair()) return;
    arrived = true;
    if (focusLost()) handOffFocus(focusFirst('.rank-card-pick'));
  });

  // Focused before opening, so closing returns focus there however the panel was opened (I + ←/→ too).
  const detailsButtons = new Map<number, HTMLAnchorElement>();
  function openPanel(appid: number): void {
    fetchDetails(appid);
    detailsButtons.get(appid)?.focus();
    panelOpen(games[appid]);
    setPanelParam(appid);
  }
  // A reload or a copied address reopens its game, while it's still one of the pair.
  function restorePanel(): void {
    const appid = parseUrlState(untrack(currentAddress).search).game;
    if (!appid || isPanelOpen()) return;
    const p = pair();
    if (p && (appid === p.candidate || appid === p.opponent)) openPanel(appid);
    else setPanelParam(null);
  }
  // The panel's ↻ Refresh; tags stay plain pills, since nothing here filters by them.
  async function refreshGame(game: Game): Promise<void> {
    try {
      const data = await fetchGameDetails(game.appid, { refresh: true });
      if (refreshFailure()?.appid === game.appid) setRefreshFailure(null);
      setDetails(game.appid, data);
    } catch (err) {
      setRefreshFailure({ appid: game.appid, text: `Refresh failed: ${(err as Error).message}` });
    }
  }
  onMount(() => onCleanup(registerRouteHandlers({ refreshGame })));
  // The panel stays open only while its game is still one of the pair.
  function syncPanel(): void {
    const open = getPanelGame();
    const p = pair();
    if (open && (!p || (open.appid !== p.candidate && open.appid !== p.opponent))) panelClose();
  }

  // A new pair re-renders both cards, dropping focus held in one: the same side's pick takes it,
  // else the first pick, else (the last answer) the done screen's heading.
  let routeEl: HTMLDivElement | undefined;
  function keepPairFocus(change: () => void): void {
    const card = document.activeElement?.closest('.rank-card');
    const side = card?.parentElement ? [...card.parentElement.children].indexOf(card) + 1 : 0;
    void keepFocus(
      routeEl,
      change,
      focusFirst(`.rank-card:nth-child(${side}) .rank-card-pick`),
      focusFirst('.rank-card-pick'),
      focusFirst('.rank-done-heading'),
    );
  }

  function showAnswered(
    next: { state: RankingState; pair: RankingPair | null },
    stack: RankingState[],
    save = true,
  ): void {
    keepPairFocus(() => {
      setUndoStack(stack);
      showNext(next, save);
      setArmed(null);
    });
    syncPanel(); // after: its close would send the lost focus to the page rather than the next pair
  }

  onCleanup(
    declareCopiedPrefs(
      (key) => ['lists', 'recentGames', 'bundleSnapshots', 'region'].includes(key) || key.startsWith('ranking:'),
    ),
  );

  // Another tab ranking the same list wrote over this tab's copy: carry on from its state, with no
  // undo across it, rather than writing this copy back over its answers. True when it did.
  function followStored(): boolean {
    const src = source();
    const stored = getRanking(params.listId!);
    if (!src || !lastStored || JSON.stringify(stored) === lastStored) return false;
    lastStored = JSON.stringify(stored);
    setUndoDropped(true);
    showAnswered(nextPair(stored, src, opts()), [], false);
    return true;
  }
  // Out of the effect, whose writes would only render after keepPairFocus has looked for a lost focus.
  createEffect(
    on(
      () => getRanking(params.listId!),
      () => queueMicrotask(followStored),
      { defer: true },
    ),
  );

  function respond(ans: RankingAnswer): void {
    if (followStored()) return; // the pair answered may be gone: ask the current one
    const current = state();
    const src = source();
    if (!current || !src || !pair()) return;
    showAnswered(answer(current, src, ans, opts()), [...undoStack().slice(-(MAX_UNDO - 1)), current]);
  }

  function undo(): void {
    if (followStored()) return;
    const stack = undoStack();
    const src = source();
    if (!stack.length || !src) return;
    showAnswered(nextPair(stack[stack.length - 1], src, opts()), stack.slice(0, -1));
  }

  // Capture phase, so it runs before AppShell's own panel shortcuts: an armed I/X + ←/→ wins over
  // the panel's media stepping, and Esc can still see whether it's about to close the panel.
  function onKeydown(e: KeyboardEvent): void {
    if (isLightboxOpen()) return;
    if (isTextEntry(e.target as Element | null)) return;
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const key = e.key;
    // AppShell's handler closes the shortcuts dialog or the panel first, when one is open.
    if (key === 'Escape') {
      if (!e.defaultPrevented && !isPanelOpen() && !document.querySelector('.shortcuts-modal.open'))
        navigate(listHref());
      return;
    }
    // The open panel has the keyboard (↓ scrolls it); an answer would also close it under the reader.
    if (isPanelOpen() && ANSWER_KEYS.has(key)) {
      setArmed(null);
      return;
    }
    if (key === 'z' || key === 'Z' || key === 'Backspace') {
      e.preventDefault();
      undo();
      return;
    }
    const p = pair();
    if (!p) return;
    if (key === 'x' || key === 'X') {
      e.preventDefault();
      setArmed((a) => (a === 'exclude' ? null : 'exclude'));
      return;
    }
    if (key === 'i' || key === 'I') {
      e.preventDefault();
      setArmed((a) => (a === 'info' ? null : 'info'));
      return;
    }
    if (key === 'ArrowLeft' || key === 'ArrowRight') {
      const left = key === 'ArrowLeft';
      const action = armed();
      if (action) {
        e.preventDefault();
        e.stopImmediatePropagation();
        setArmed(null);
        if (action === 'info') openPanel(left ? p.candidate : p.opponent);
        else respond(left ? 'exclude-candidate' : 'exclude-opponent');
        return;
      }
      if (isPanelOpen()) return; // browses the panel's media instead
      e.preventDefault();
      respond(left ? 'candidate' : 'opponent');
      return;
    }
    if (key === 'ArrowDown' || key === '=') {
      e.preventDefault();
      respond('tie');
      return;
    }
    if (key === 's' || key === 'S') {
      e.preventDefault();
      respond('skip');
      return;
    }
    setArmed(null);
  }
  document.addEventListener('keydown', onKeydown, true);
  onCleanup(() => {
    document.removeEventListener('keydown', onKeydown, true);
    if (isPanelOpen()) panelClose({ leavingRoute: true });
    loadGuard.next();
    setBaseTitle(null);
  });

  // By content: closing the panel hands back an equal new state, and reloading would drop its returned focus.
  const rankStateKey = createMemo(() =>
    JSON.stringify([location.state?.rankFocus ?? null, location.state?.rankOrder ?? null]),
  );
  createEffect(
    on([() => params.listId, rankStateKey], () => {
      void load();
    }),
  );

  function currentProgress() {
    const s = state();
    const src = source();
    return s && src ? progress(s, src, opts()) : null;
  }

  function card(appid: number, side: 'candidate' | 'opponent', note: JSX.Element): JSX.Element {
    const d = (): GameDetails | null | undefined => games[appid]?.details;
    const meta = () => d()?.meta ?? null;
    const year = () => meta()?.releaseDate?.match(/\d{4}/)?.[0];
    // The table's default HLTB figure (all playstyles), so the card and the row agree.
    const hltb = () => d()?.hltb?.all;
    const rating = () => {
      const r = d()?.rating;
      const v = r ? computeSteamdbRating(r.positive, r.total) : null;
      return v == null ? null : Math.round(v);
    };
    return (
      <div class="rank-card" classList={{ 'rank-card-armed': excludeArmed() }}>
        <button
          type="button"
          class="rank-card-pick"
          onClick={() => {
            if (armed() === 'info') {
              setArmed(null);
              openPanel(appid);
            } else respond(excludeArmed() ? `exclude-${side}` : side);
          }}
        >
          <img src={steamAppAsset(appid, 'header.jpg')} alt="" width="460" height="215" loading="eager" />
          <span class="rank-card-name">
            {meta()?.name || `App ${appid}`}
            <Show when={rating() != null}>
              <span class="rank-card-rating" style={{ color: scoreColor(rating()) }} title="Weighted Rating">
                {rating()}
              </span>
            </Show>
          </span>
          <span class="rank-card-facts">
            {[
              year(),
              ...(meta()?.genres ?? []).slice(0, 2),
              hltb() ? `${Math.round(hltb()! * 10) / 10} h to beat` : null,
            ]
              .filter(Boolean)
              .join(' · ')}
          </span>
          <span class="rank-card-note">{note}</span>
        </button>
        <div class="rank-card-actions">
          <a
            class="btn"
            // The game's own page: this screen again in a new tab would answer the same ranking.
            href={withAccountParam(`/game/${appid}`, location.search)}
            title="Open this game's details in the side panel"
            ref={(el) => detailsButtons.set(appid, el)}
            onClick={(e) => {
              if (!isPlainClick(e)) return;
              e.preventDefault();
              openPanel(appid);
            }}
          >
            <Info /> Details
          </a>
          <button
            type="button"
            class="btn"
            title="Leave this game out of the ranking"
            onClick={() => respond(`exclude-${side}`)}
          >
            {excludeLabel()}
          </button>
        </div>
      </div>
    );
  }

  return (
    <div class="rank-route" ref={routeEl}>
      <header class="rank-header">
        <A href={listHref()} class="btn">
          <ArrowLeft /> Back to list
        </A>
        <h1>{title()}</h1>
      </header>
      <Show when={shownStatus()}>
        <div class="list-status">
          <span>
            {shownStatus()}
            <Show when={isPrivate()}>
              {' '}
              <SteamPrivacyLink />
            </Show>
          </span>
        </div>
      </Show>
      <Show when={focus()}>
        {(f) => (
          <div class="rank-focus-banner">
            Comparing {f().size} chosen games.
            <button type="button" class="btn" onClick={compareAll}>
              Rank all instead
            </button>
          </div>
        )}
      </Show>
      <Show when={currentProgress()}>
        {(p) => (
          <div class="rank-progress">
            <Show
              when={focus()}
              fallback={
                <>
                  <progress max={p().ranked + p().pending} value={p().ranked} />
                  <span>
                    {p().ranked} / {p().ranked + p().pending} ranked
                    {p().excluded ? ` · ${p().excluded} excluded` : ''}
                    {p().pending ? ` · ≈ ${p().remaining} comparison${p().remaining === 1 ? '' : 's'} left` : ''}
                  </span>
                </>
              }
            >
              {(f) => (
                <>
                  <progress max={f().size} value={f().size - p().pending} />
                  <span>
                    {p().pending} of {f().size} chosen games left
                    {p().pending ? ` · ≈ ${p().remaining} comparison${p().remaining === 1 ? '' : 's'}` : ''}
                  </span>
                </>
              )}
            </Show>
          </div>
        )}
      </Show>
      <Show
        when={pair()}
        fallback={
          <Show when={source()}>
            <div class="rank-done">
              {/* Headings by role only, so they keep the paragraph's look; the last answer's focus lands there. */}
              <Show
                when={focus()}
                fallback={
                  <p class="rank-done-heading" role="heading" aria-level="2" tabindex="-1">
                    Every game in this list is ranked. New games added to its source will show up here.
                  </p>
                }
              >
                <p class="rank-done-heading" role="heading" aria-level="2" tabindex="-1">
                  Every chosen game is ranked.
                </p>
                <Show when={source() && state() && progress(state()!, source()!).pending}>
                  <button type="button" class="btn" onClick={compareAll}>
                    Rank the rest
                  </button>
                </Show>
              </Show>
              <A href={listHref()} class="btn btn-primary">
                See the ranking
              </A>
              <Show when={undoStack().length}>
                <button type="button" class="btn" onClick={undo}>
                  Undo last answer
                </button>
              </Show>
            </div>
          </Show>
        }
      >
        {(p) => (
          <>
            <h2 class="rank-question">
              {armed() === 'exclude'
                ? 'Exclude which game? (← / →)'
                : armed() === 'info'
                  ? 'Show details of which game? (← / →)'
                  : 'Which do you prefer?'}
            </h2>
            <div class="rank-pair">
              {card(p().candidate, 'candidate', 'New to the ranking')}
              {card(p().opponent, 'opponent', `Currently #${ranks(state()!, source()!).get(p().opponent) ?? '?'}`)}
            </div>
            <div class="rank-actions">
              <button type="button" class="btn" onClick={() => respond('tie')}>
                Tie{' '}
                <Show when={!isPanelOpen()}>
                  <Kbd k="↓" />
                </Show>
              </button>
              <button type="button" class="btn" onClick={() => respond('skip')}>
                Skip, ask later{' '}
                <Show when={!isPanelOpen()}>
                  <kbd>S</kbd>
                </Show>
              </button>
              <button
                type="button"
                class="btn"
                disabled={!undoStack().length}
                aria-describedby={undoStack().length ? undefined : 'rank-undo-note'}
                onClick={undo}
              >
                Undo{' '}
                <Show when={!isPanelOpen()}>
                  <kbd>Z</kbd>
                </Show>
              </button>
            </div>
            <Show when={!undoStack().length}>
              <p id="rank-undo-note" class="rank-undo-note">
                {undoDropped()
                  ? "This ranking changed in another tab: earlier answers can't be undone here."
                  : 'Undo covers your answers from here on.'}
              </p>
            </Show>
            <p class="rank-hint">
              <For
                each={[
                  ['← / →', isPanelOpen() ? "browse the panel's media" : 'pick'],
                  ['X then ← / →', 'exclude'],
                  ['I then ← / →', 'details'],
                  ['Esc', isPanelOpen() ? 'close the panel' : 'stop — progress is saved'],
                ]}
              >
                {([k, v]) => (
                  <span>
                    <Kbd k={k} /> {v}
                  </span>
                )}
              </For>
            </p>
          </>
        )}
      </Show>
    </div>
  );
}
