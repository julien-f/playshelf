// /search?q=<term> — search for a game straight from a URL, e.g. as a Firefox keyword bookmark
// (docs/user/features.md). Not one of ListRoute's kinds — no ratings/HLTB/price of its own — but
// its results render through the same `@vates/data-table-solid` table every other list route
// uses (a minimal two-column config, not `gameColumns.ts`'s `CORE_COLUMNS`), which is what gets
// this page its keyboard row navigation for free; opening a result uses the same shared side
// panel every other route uses, and participates in its usual step/random/lightbox nav.
import { createSignal, createEffect, createMemo, on, onMount, onCleanup, Show, untrack } from 'solid-js';
import { createStore } from 'solid-js/store';
import { useLocation } from '@solidjs/router';
import { createTableState, DataTableView } from '@vates/data-table-solid';
import { cascadeFirstRows } from './motion.ts';
import type { ColumnDef } from '@vates/data-table-solid';
import { useBaseTitle } from './pageTitle.ts';
import { ListHero } from './ListHero.tsx';
import { registerRouteHandlers } from './AppShell.tsx';
import { panelOpen, panelClose, isPanelOpen, getPanelGame } from './panel.tsx';
import { pickRandomFrom } from './randomPick.ts';
import { listPosition, renderPanelNav, stepGameList } from './panelNav.ts';
import { setPanelParam, setSearchQueryParam, parseUrlState } from './urlState.ts';
import { addRecentGame } from './recentGames.ts';
import { peekMyOwnershipStatus } from './myOwnership.ts';
import { GAME_SEARCH_DEBOUNCE_MS, GAME_SEARCH_MIN_CHARS, ownershipMarkersHtml, searchGames } from './gameSearch.ts';
import type { GameSearchResult } from './gameSearch.ts';
import type { Game } from './types.ts';
import {
  detailsFields,
  failedLookupFields,
  fetchGameDetails,
  gameThumb,
  isPhoneWidth,
  noteLimitMessage,
} from './utils.ts';
import { SearchClearButton } from './SearchClearButton.tsx';
import { gameNameLink } from './gameLink.ts';
import { createStaleGuard } from './staleGuard.ts';

// CORE_COLUMNS' thumb + Name pair over a bare GameSearchResult; a cell is a tracked scope, so renderName's badge follows ownership landing.
function renderThumb(_value: unknown, row: GameSearchResult): Node {
  return gameThumb('game-search-thumb', row.name, [row.tinyImage]);
}

function renderName(row: GameSearchResult, closest: GameSearchResult | null): Node {
  const wrap = document.createElement('span');
  wrap.className = 'game-search-name';
  wrap.appendChild(gameNameLink(row.appid, row.name));
  wrap.insertAdjacentHTML('beforeend', ownershipMarkersHtml(peekMyOwnershipStatus(row.appid)));
  if (row === closest) {
    // Shown at phone width only (chip.css): above it, the closest match opens by itself.
    const mark = document.createElement('span');
    mark.className = 'chip--label chip--label-closest';
    mark.textContent = 'Closest match';
    wrap.append(' ', mark);
  }
  return wrap;
}

const searchColumns = (closest: () => GameSearchResult | null): ColumnDef<GameSearchResult>[] => [
  {
    key: 'thumb',
    label: '',
    width: 90,
    sortable: false,
    filterable: false,
    groupable: false,
    searchable: false,
    value: () => null,
    render: renderThumb,
  },
  // Steam's best matches, in relevance order, narrowed by the search box itself: no sort or filter to add.
  {
    key: 'name',
    label: 'Name',
    sortable: false,
    filterable: false,
    groupable: false,
    render: (_value, row) => renderName(row, closest()),
  },
];

// A fixed queue key: pickRandomFrom (randomPick.ts) already self-heals when the underlying list
// changes (it validates its queue against the current appid set), so there's no need for a
// per-query key the way ListRoute.tsx's randomQueueKey is scoped per list/account/group.
const RANDOM_QUEUE_KEY = 'search-route';

export default function SearchRoute() {
  const location = useLocation();
  // A local signal, not a `location.search` memo: the on-page box below writes `?q=` via
  // `history.replaceState` (setSearchQueryParam), which — like every other raw replaceState in
  // this app (see urlState.ts's own comment on this) — never touches @solidjs/router's reactive
  // location, so this route has to track its own query text and sync the URL as a side effect.
  const [query, setQuery] = createSignal(new URLSearchParams(location.search).get('q')?.trim() ?? '');

  const [results, setResults] = createSignal<GameSearchResult[]>([]);
  const [searching, setSearching] = createSignal(false);
  const [searchFailed, setSearchFailed] = createSignal(false);

  // For the keyboard bridges between the search box and the table's first row — see their
  // own onKeyDown handlers below.
  let inputEl: HTMLInputElement | undefined;

  useBaseTitle(() => 'Search');

  let hasAutoOpened = false;
  let debounceTimer: ReturnType<typeof setTimeout> | null = null;
  function handleInput(raw: string): void {
    hasAutoOpened = true; // typing is browsing: never yank focus into the panel
    if (debounceTimer != null) clearTimeout(debounceTimer);
    const term = raw.trim();
    debounceTimer = setTimeout(() => {
      setSearchQueryParam(term);
      setQuery(term);
    }, GAME_SEARCH_DEBOUNCE_MS);
  }
  onCleanup(() => {
    if (debounceTimer != null) clearTimeout(debounceTimer);
  });

  const searchGuard = createStaleGuard();
  createEffect(
    on(query, (term) => {
      const token = searchGuard.next();
      // Same floor as the nav-bar box (gameSearch.ts) — a 1-character query is expensive and
      // near-meaningless against an unofficial, unpaginated store-search endpoint.
      if (term.length < GAME_SEARCH_MIN_CHARS) {
        setResults([]);
        setSearching(false);
        return;
      }
      setSearching(true);
      setSearchFailed(false);
      searchGames(term)
        .then((list) => {
          if (!searchGuard.isStale(token)) setResults(list);
        })
        .catch(() => {
          if (searchGuard.isStale(token)) return;
          setResults([]);
          setSearchFailed(true);
        })
        .finally(() => {
          if (!searchGuard.isStale(token)) setSearching(false);
        });
    }),
  );

  const hasImages = createMemo(() => results().some((r) => r.tinyImage));
  const closest = createMemo(() => (results().length > 1 ? results()[0] : null));
  // eslint-disable-next-line solid/reactivity -- read by the Name cell's render, a tracked scope.
  const columns = searchColumns(closest);
  // Results without any image (Steam omitted them all) get no empty thumbnail column.
  const nameOnlyColumns = columns.slice(1);
  const table = createTableState<GameSearchResult>(results, () => (hasImages() ? columns : nameOnlyColumns), {
    getRowId: (row) => row.appid,
  });
  // The first results only: a cascade on every query would flicker as one types.
  let tableContainer: HTMLDivElement | undefined;
  cascadeFirstRows(
    () => table.processedData().length,
    () => tableContainer,
  );

  // The minimal Game[] shape panelNav.ts's stepGameList/renderPanelNav and randomPick.ts's
  // pickRandomFrom need — unrelated to what backs the visible table (GameSearchResult is enough
  // for that).
  function getGameList(): Game[] {
    return results().map((r) => ({ appid: r.appid, name: r.name, loading: true, details: null }) as Game);
  }

  // Stepping (↑/↓, R) moves real DOM focus too, so the row ring walks the results; any other open
  // leaves focus on the panel's title (panel.tsx's focusPanel), the row only marked current.
  function focusRow(appid: number, stepping: boolean): void {
    const row = results().find((r) => r.appid === appid);
    if (row) table.focus.moveTo(row, { focus: stepping });
  }

  // Store-backed, so the panel updates in place when details land rather than reopening (which drops its DLC trail).
  const [games, setGames] = createStore<Record<number, Game>>({});
  const [statusText, setStatusText] = createSignal('');
  const lookupGuard = createStaleGuard();
  async function openResult(
    appid: number,
    name: string,
    tinyImage: string | null,
    { standalone = false, stepping = false } = {},
  ): Promise<void> {
    const token = lookupGuard.next();
    setStatusText('');
    setGames(appid, { appid, name, loading: true, details: null, standalone });
    const game = games[appid];
    panelOpen(game);
    setPanelParam(appid);
    renderPanelNav({
      hasList: true,
      game,
      getGameList,
      onStep: stepGame,
      onReroll: pickRandomGame,
    });
    focusRow(appid, stepping);
    try {
      const data = await fetchGameDetails(appid);
      if (lookupGuard.isStale(token)) return; // a newer pick has since taken over
      setGames(appid, { ...detailsFields(data), name: data.name || name });
      noteLimitMessage(data.limited);
      setStatusText(data.limited ?? '');
      addRecentGame(appid, data.name || name, data.meta?.capsule || tinyImage);
    } catch (err) {
      if (lookupGuard.isStale(token)) return;
      setGames(appid, failedLookupFields());
      setStatusText(`Lookup failed: ${(err as Error).message}`);
    }
  }

  // The panel's ↻: forces fresh details onto the open game.
  async function refreshGame(game: Game): Promise<void> {
    const unresolved = !game.details?.meta;
    const token = lookupGuard.current(); // a pick meanwhile owns the status line
    try {
      const data = await fetchGameDetails(game.appid, { refresh: true });
      const name = data.name || game.name;
      setGames(game.appid, { ...detailsFields(data), name });
      noteLimitMessage(data.limited);
      if (!lookupGuard.isStale(token)) setStatusText(data.limited ?? '');
      // A lookup that failed lands only now.
      if (unresolved && data.meta) addRecentGame(game.appid, name, data.meta.capsule || null);
    } catch (err) {
      if (!lookupGuard.isStale(token)) setStatusText(`Refresh failed: ${(err as Error).message}`);
    }
  }

  function stepGame(dir: 1 | -1): boolean {
    const next = stepGameList(getGameList(), getPanelGame(), dir);
    if (!next) return false;
    openResult(next.appid, next.name, null, { stepping: true });
    return true;
  }

  function pickRandomGame(): boolean {
    if (getPanelGame()?.standalone) return false;
    const list = getGameList();
    if (!list.length) return false;
    const pick = pickRandomFrom(list, RANDOM_QUEUE_KEY, getPanelGame()?.appid ?? 0) as Game | null;
    if (!pick) return false;
    openResult(pick.appid, pick.name, null, { stepping: true });
    return true;
  }

  function gamePosition(): { index: number; total: number } | null {
    const game = getPanelGame();
    return game ? listPosition(getGameList(), game.appid) : null;
  }

  // Auto-open (top match, or `?game=`'s) is for a URL landing only, never once the box is edited.
  onMount(() => {
    const restoreAppid = parseUrlState(location.search).game;
    if (restoreAppid) {
      hasAutoOpened = true;
      openResult(restoreAppid, '', null);
    }
  });
  createEffect(() => {
    const list = results();
    if (hasAutoOpened || !list.length) return;
    hasAutoOpened = true;
    // A phone's panel would cover the other matches and the box to refine them.
    if (list.length > 1 && isPhoneWidth()) return;
    openResult(list[0].appid, list[0].name, list[0].tinyImage);
  });

  onMount(() => {
    const unregister = registerRouteHandlers({
      // A game from the panel (a DLC, a similar game) or the nav box, outside the results: no list nav, as on a list page.
      openGame: (appid) => {
        openResult(appid, '', null, { standalone: !results().some((r) => r.appid === appid) });
        return true;
      },
      stepGame,
      pickRandom: pickRandomGame,
      gamePosition,
      refreshGame,
    });
    onCleanup(() => {
      unregister();
      if (isPanelOpen()) panelClose({ leavingRoute: true });
    });
  });

  return (
    <div class="container">
      <ListHero title="Search" />

      <div class="game-search-wrap search-page-input">
        <input
          ref={inputEl}
          type="text"
          placeholder="Search for a game…"
          aria-label="Search for a game"
          enterkeyhint="search"
          // Seeded once: rebinding it to the trimmed query would eat a trailing space typed during the debounce.
          value={untrack(query)}
          onFocus={(e) => e.currentTarget.select()}
          onInput={(e) => handleInput(e.currentTarget.value)}
          // `on:keydown`, not `onKeyDown`: Solid delegates onX-style handlers for `keydown`
          // through one listener on `document` — registered lazily, the first time anything in
          // the app uses it, which is here, well after AppShell's own plain
          // `document.addEventListener('keydown', …)` (panelKeyboard.ts) — so a delegated
          // handler's `stopPropagation()` runs too late to preempt it (same-target listeners run
          // in registration order, not DOM order). `on:` attaches a real listener directly on
          // this element instead, which genuinely fires — and can stop the event — before it
          // ever reaches that later, document-level listener.
          on:keydown={(e) => {
            // ↓ out of the input and into the table's first row — the table itself already has
            // roving-tabindex Up/Down/Home/End (its own README) once focus is inside it; this is
            // just the bridge into that from the search box.
            if (e.key !== 'ArrowDown') return;
            const first = results()[0];
            if (!first) return;
            e.preventDefault();
            e.stopPropagation();
            table.focus.moveTo(first, { focus: true });
          }}
        />
        <SearchClearButton />
      </div>

      <Show when={statusText()}>
        <p class="search-page-status" role="status">
          {statusText()}
        </p>
      </Show>
      <Show when={query()} fallback={<p class="search-page-status">Type a game name to search.</p>}>
        <Show when={query().length >= GAME_SEARCH_MIN_CHARS} fallback={<p class="search-page-status">Keep typing…</p>}>
          <Show when={!searching()} fallback={<p class="search-page-status">Searching…</p>}>
            <Show
              when={results().length}
              fallback={
                <p class="search-page-status">
                  {searchFailed() ? 'Search failed — try again' : `No games found for "${query()}".`}
                </p>
              }
            >
              <div
                class="table-container search-table"
                ref={tableContainer}
                // `on:keydown`, not `onKeyDown` — see the search input's own comment on why:
                // same reasoning, and this one additionally needs to fire before the table
                // library's own internal row-focus handling can act on ArrowUp at row 0 (e.g.
                // wrap to the last row) — a direct, non-delegated listener on this wrapper still
                // runs after the row's own listener (bubble order: target first, then ancestors),
                // but "after" is what's wanted here: this overrides whatever that did, by moving
                // focus to the input last.
                on:keydown={(e) => {
                  // ↑ out of the table's first row and back to the input — the mirror of the
                  // bridge above.
                  if (e.key !== 'ArrowUp') return;
                  const row = (e.target as HTMLElement).closest<HTMLElement>('tr[data-proc-idx]');
                  if (row?.dataset.procIdx !== '0') return;
                  e.preventDefault();
                  e.stopPropagation();
                  inputEl?.focus();
                }}
              >
                <DataTableView<GameSearchResult>
                  table={table}
                  // This page's own box is the search, and its columns are fixed: with both off no
                  // toolbar control applies, so none renders.
                  showSearch={false}
                  showColumns={false}
                  onRowClick={(r) => openResult(r.appid, r.name, r.tinyImage)}
                  currentRow={results().find((r) => r.appid === getPanelGame()?.appid) ?? null}
                />
              </div>
            </Show>
          </Show>
        </Show>
      </Show>
    </div>
  );
}
